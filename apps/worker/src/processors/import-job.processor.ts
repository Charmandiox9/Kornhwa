import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@kornhwa/database";
import type { Queue } from "bullmq";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import sharp from "sharp";
import { DEFAULT_LIMITS, processImages, processPdf } from "../index.js";
import { createMissingPagePlaceholder } from "../manhwaweb.js";
import {
  downloadRemoteSourceChapter,
  downloadRemoteSourceCover,
  isRemoteImportSource,
  isValidRemoteChapterRef,
  type RemoteImportSource,
} from "../import-sources.js";
import {
  createSemaphore,
  hashStreamBody,
  streamBodyToFile,
} from "../storage-stream.js";
import type { WorkerConfig } from "../config/worker.config.js";
import { logWorker } from "../observability/logger.js";
import {
  extractErrorCode,
  isTerminalError,
  mapWithConcurrency,
  retryDelayMs,
} from "../services/job-recovery.service.js";

type InputFile = { key: string; name: string };
type UploadedPayload = {
  kind: "pdf" | "images";
  files: InputFile[];
  replacePageId?: string;
  progress?: unknown;
  lastError?: string;
};
type RemotePayload = {
  kind: "remote-images";
  source: RemoteImportSource;
  chapterRef?: string;
  chapterSlug?: string;
  sourceWorkId?: string;
  chapterNumber?: string;
  coverUrl?: string;
  progress?: unknown;
  lastError?: string;
};
export type JobPayload = UploadedPayload | RemotePayload;

const sha = (bytes: Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");

export function validPayload(value: unknown): value is JobPayload {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  if (p.kind === "remote-images") {
    if (!isRemoteImportSource(p.source)) return false;
    const chapterRef =
      p.source === "manhwaweb" ? (p.chapterRef ?? p.chapterSlug) : p.chapterRef;
    return (
      isValidRemoteChapterRef(p.source, chapterRef) &&
      p.replacePageId === undefined &&
      (p.sourceWorkId === undefined ||
        (typeof p.sourceWorkId === "string" && p.sourceWorkId.length <= 200)) &&
      (p.chapterNumber === undefined ||
        (typeof p.chapterNumber === "string" &&
          p.chapterNumber.length <= 40)) &&
      (p.coverUrl === undefined ||
        (typeof p.coverUrl === "string" && p.coverUrl.length <= 2000))
    );
  }
  if (p.kind !== "pdf" && p.kind !== "images") return false;
  const files = p.files;
  if (
    !Array.isArray(files) ||
    files.length === 0 ||
    !files.every(
      (f) =>
        !!f &&
        typeof (f as { key?: unknown }).key === "string" &&
        typeof (f as { name?: unknown }).name === "string",
    )
  ) {
    return false;
  }
  return (
    p.replacePageId === undefined ||
    (typeof p.replacePageId === "string" &&
      p.replacePageId.length > 0 &&
      p.kind === "images" &&
      files.length === 1)
  );
}

export function createImportJobProcessor(deps: {
  db: PrismaClient;
  s3: S3Client;
  queue: Queue;
  config: WorkerConfig;
}) {
  const { db, s3, queue, config } = deps;
  const { bucket, limits } = config;
  const runPdfLimited = createSemaphore(limits.pdfConcurrency);

  return async function processJob(id: string): Promise<void> {
    const job = await db.job.findUnique({ where: { id } });
    if (
      !job ||
      job.type !== "IMPORT_PROCESSING" ||
      !job.chapterId ||
      !job.revisionId ||
      (job.status !== "QUEUED" && job.status !== "RUNNING") ||
      !validPayload(job.payload)
    )
      return;

    const stored: JobPayload = job.payload;
    const replacePageId =
      stored.kind === "remote-images" ? undefined : stored.replacePageId;
    const chapter = await db.chapter.findUnique({
      where: { id: job.chapterId },
      include: { work: { include: { assignments: true } } },
    });
    const revision = await db.chapterRevision.findUnique({
      where: { id: job.revisionId },
    });
    const owner = await db.user.findUnique({
      where: { id: job.ownerId },
      include: { roles: true },
    });
    if (!chapter || !revision || !owner) return;

    const permitted = owner.roles.some(
      (r) =>
        r.role === "ADMIN" ||
        (r.role === "PUBLISHER" &&
          chapter.work.assignments.some((a) => a.userId === job.ownerId)),
    );
    if (!permitted || chapter.currentRevisionId === revision.id) {
      await db.$transaction(async (tx) => {
        await tx.job.updateMany({
          where: { id, status: { in: ["QUEUED", "RUNNING"] } },
          data: { status: "FAILED", errorCode: "REVOKED" },
        });
        await tx.chapterRevision.updateMany({
          where: { id: revision.id, status: "PROCESSING" },
          data: {
            status: replacePageId ? "READY" : "FAILED",
            version: { increment: 1 },
          },
        });
        if (!replacePageId && !chapter.currentRevisionId)
          await tx.chapter.updateMany({
            where: { id: chapter.id, status: "PROCESSING" },
            data: { status: "FAILED" },
          });
      });
      return;
    }

    const latest = await db.chapterRevision.findFirst({
      where: { chapterId: chapter.id },
      orderBy: [{ revision: "desc" }, { createdAt: "desc" }],
    });
    if (
      !latest ||
      latest.id !== revision.id ||
      revision.status !== "PROCESSING"
    ) {
      await db.$transaction(async (tx) => {
        await tx.job.updateMany({
          where: { id, status: { in: ["QUEUED", "RUNNING"] } },
          data: { status: "FAILED", errorCode: "STALE_REVISION" },
        });
        await tx.chapterRevision.updateMany({
          where: { id: revision.id, status: "PROCESSING" },
          data: {
            status: replacePageId ? "READY" : "FAILED",
            version: { increment: 1 },
          },
        });
      });
      return;
    }

    const replacementTarget = replacePageId
      ? await db.page.findFirst({
          where: { id: replacePageId, revisionId: revision.id },
        })
      : null;
    if (replacePageId && !replacementTarget) {
      await db.$transaction(async (tx) => {
        await tx.job.updateMany({
          where: { id, status: { in: ["QUEUED", "RUNNING"] } },
          data: { status: "FAILED", errorCode: "REPLACEMENT_PAGE_NOT_FOUND" },
        });
        await tx.chapterRevision.updateMany({
          where: {
            id: revision.id,
            status: "PROCESSING",
            version: revision.version,
          },
          data: { status: "READY", version: { increment: 1 } },
        });
      });
      return;
    }

    const staleBefore = new Date(Date.now() - config.jobLeaseMs);
    const currentAttempt = job.attempts;
    const claimed = await db.job.updateMany({
      where: {
        id,
        attempts: currentAttempt,
        OR: [
          { status: "QUEUED" },
          { status: "RUNNING", updatedAt: { lt: staleBefore } },
        ],
      },
      data: { status: "RUNNING", attempts: { increment: 1 } },
    });
    if (!claimed.count) return;

    const claimedAttempt = currentAttempt + 1;
    const leaseIntervalMs = Math.max(1_000, Math.floor(config.jobLeaseMs / 3));
    let leaseLost = false;
    const leaseTimer = setInterval(() => {
      void db.job
        .updateMany({
          where: { id, status: "RUNNING", attempts: claimedAttempt },
          data: { updatedAt: new Date() },
        })
        .then((res) => {
          if (res.count !== 1) leaseLost = true;
        })
        .catch(() => undefined);
    }, leaseIntervalMs);
    leaseTimer.unref();

    const temp = await mkdtemp(path.join(os.tmpdir(), "kornhwa-"));
    let uploadedCoverKey: string | null = null;
    try {
      const inputs: string[] = [];
      let orderedNames: string[];
      let missingWarnings: (string | undefined)[] = [];
      if (stored.kind === "remote-images") {
        const downloaded = await downloadRemoteSourceChapter(stored, temp);
        orderedNames = downloaded.map((file) => file.name);
        missingWarnings = downloaded.map((file) => file.missingWarning);
        inputs.push(...downloaded.map((file) => file.path));
      } else {
        const orderedFiles = [...stored.files].sort((a, b) =>
          new Intl.Collator("es", {
            numeric: true,
            sensitivity: "base",
          }).compare(a.name, b.name),
        );
        orderedNames = orderedFiles.map((file) => file.name);
        const perFileLimit =
          stored.kind === "pdf" ? limits.maxPdfBytes : limits.maxImageBytes;
        let cumulativeBytes = 0;
        const downloadedInputs = await mapWithConcurrency(
          orderedFiles,
          limits.imageUploadConcurrency,
          async (file, i) => {
            const target = path.join(
              temp,
              `${String(i).padStart(4, "0")}.input`,
            );
            const response = await s3.send(
              new GetObjectCommand({ Bucket: bucket, Key: file.key }),
            );
            const written = await streamBodyToFile(
              response.Body,
              target,
              perFileLimit,
            );
            cumulativeBytes += written;
            if (cumulativeBytes > limits.maxJobTotalBytes) {
              const err = new Error(
                "El tamaño total del trabajo excede el límite permitido.",
              ) as Error & { code: string };
              err.code = "LIMIT";
              throw err;
            }
            return target;
          },
        );
        inputs.push(...downloadedInputs);
      }

      const processingLimits = {
        ...DEFAULT_LIMITS,
        maxWidth: limits.maxImageWidth,
        webpQuality: limits.webpQuality,
        concurrency: limits.imageUploadConcurrency,
        ...(stored.kind === "remote-images"
          ? { onInvalidPage: createMissingPagePlaceholder }
          : {}),
      };
      const result =
        stored.kind === "pdf"
          ? await runPdfLimited(() =>
              processPdf(inputs[0]!, path.join(temp, "out"), processingLimits),
            )
          : await processImages(
              inputs,
              path.join(temp, "out"),
              processingLimits,
            );
      await Promise.all(
        inputs.map((inputPath) =>
          rm(inputPath, { force: true }).catch(() => undefined),
        ),
      );

      let remoteCover: {
        bytes: Buffer;
        ext: ".jpg" | ".png" | ".webp";
        contentType: "image/jpeg" | "image/png" | "image/webp";
      } | null = null;
      if (stored.kind === "remote-images" && !chapter.coverObjectKey) {
        if (stored.coverUrl) {
          try {
            remoteCover = await downloadRemoteSourceCover(
              stored.source,
              stored.coverUrl,
            );
          } catch (error) {
            logWorker("warn", "remote_cover_download_failed", {
              chapterId: chapter.id,
              message: error instanceof Error ? error.message : String(error),
            });
          }
        }
        if (!remoteCover) {
          const fallbackPage =
            result.pages.find(
              (_p, i) => !missingWarnings[i] && !result.pages[i]?.warning,
            ) ?? result.pages[0];
          if (fallbackPage) {
            remoteCover = {
              bytes: await readFile(fallbackPage.image),
              ext: ".webp",
              contentType: "image/webp",
            };
          }
        }
      }

      const now = await db.chapterRevision.findFirst({
        where: { id: revision.id, status: "PROCESSING" },
      });
      const fresh = await db.userRole.findMany({
        where: { userId: job.ownerId, role: { in: ["ADMIN", "PUBLISHER"] } },
      });
      const assigned = await db.workAssignment.findFirst({
        where: { workId: chapter.workId, userId: job.ownerId },
      });
      if (
        !now ||
        !(
          fresh.some((r) => r.role === "ADMIN") ||
          (fresh.some((r) => r.role === "PUBLISHER") && assigned)
        )
      )
        throw new Error("REVOKED");

      const prior = replacePageId
        ? await db.page.findMany({ where: { revisionId: revision.id } })
        : chapter.currentRevisionId
          ? await db.page.findMany({
              where: { revision: { id: chapter.currentRevisionId } },
            })
          : [];
      const priorHashes = new Map<string, string>();
      for (const p of prior) {
        const response = await s3.send(
          new GetObjectCommand({ Bucket: bucket, Key: p.objectKey }),
        );
        priorHashes.set(
          await hashStreamBody(response.Body, limits.maxImageBytes),
          p.stableId,
        );
      }

      const usedStableIds = new Set<string>();
      const seenContent = new Set<string>();
      const created: {
        stableId?: string;
        warning?: string;
        originalName?: string;
        revisionId: string;
        position: number;
        objectKey: string;
        width: number;
        height: number;
        bytes: bigint;
        mimeType: string;
      }[] = [];
      const totalPages = result.pages.length;
      let doneCount = 0;

      const prepared = await mapWithConcurrency(
        result.pages,
        limits.imageUploadConcurrency,
        async (p, idx) => {
          const [image, thumb] = await Promise.all([
            readFile(p.image),
            readFile(p.thumbnail),
          ]);
          const key = replacePageId
            ? `revisions/${revision.id}/replacements/${id}/${p.index}.webp`
            : `revisions/${revision.id}/pages/${p.index}.webp`;
          const [, , stats, fallbackMeta] = await Promise.all([
            s3.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: key,
                Body: image,
                ContentType: "image/webp",
              }),
            ),
            s3.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: `${key}.thumb.webp`,
                Body: thumb,
                ContentType: "image/webp",
              }),
            ),
            sharp(thumb).stats(),
            p.width && p.height
              ? Promise.resolve(null)
              : sharp(image).metadata(),
          ]);
          const width = p.width ?? fallbackMeta?.width ?? 0;
          const height = p.height ?? fallbackMeta?.height ?? 0;
          const digest = sha(image);
          const uniform = stats.channels
            .slice(0, 3)
            .every((channel) => channel.stdev < 2);
          doneCount += 1;
          if (doneCount === totalPages || doneCount % 3 === 0) {
            await db.job
              .updateMany({
                where: { id, status: "RUNNING", attempts: claimedAttempt },
                data: {
                  payload: {
                    ...stored,
                    progress: { done: doneCount, total: totalPages },
                  },
                },
              })
              .catch(() => undefined);
          }
          return { p, idx, key, image, width, height, digest, uniform };
        },
      );

      for (const item of prepared) {
        const { p, idx, key, image, width, height, digest, uniform } = item;
        const missingWarning = !replacePageId
          ? (missingWarnings[idx] ?? p.warning)
          : undefined;
        let warnings: string[];
        if (missingWarning) {
          warnings = [missingWarning];
        } else {
          const duplicate = seenContent.has(digest);
          seenContent.add(digest);
          warnings = [
            ...(duplicate ? ["Esta página repite una página anterior."] : []),
            ...(uniform
              ? ["Esta página parece vacía o de color uniforme."]
              : []),
          ];
        }
        const candidate = replacePageId
          ? replacementTarget?.stableId
          : priorHashes.get(digest);
        const stableId =
          candidate && !usedStableIds.has(candidate) ? candidate : undefined;
        if (stableId) usedStableIds.add(stableId);
        const originalName =
          stored.kind !== "pdf"
            ? orderedNames[replacePageId ? 0 : idx]
            : `Página ${p.index}`;
        created.push({
          ...(stableId ? { stableId } : {}),
          ...(warnings.length ? { warning: warnings.join(" ") } : {}),
          ...(originalName ? { originalName: originalName.slice(0, 200) } : {}),
          revisionId: revision.id,
          position: replacementTarget?.position ?? p.index,
          objectKey: key,
          width,
          height,
          bytes: BigInt(image.byteLength),
          mimeType: "image/webp",
        });
      }

      let committedCoverKey: string | null = null;
      await db.$transaction(async (tx) => {
        const allowed = await tx.userRole.findMany({
          where: { userId: job.ownerId, role: { in: ["ADMIN", "PUBLISHER"] } },
        });
        const assignedNow = await tx.workAssignment.findFirst({
          where: { workId: chapter.workId, userId: job.ownerId },
        });
        if (!(
          allowed.some((r) => r.role === "ADMIN") ||
          (allowed.some((r) => r.role === "PUBLISHER") && assignedNow)
        ))
          throw new Error("REVOKED");
        if (leaseLost) throw new Error("STALE_JOB");
        const cas = await tx.chapterRevision.updateMany({
          where: {
            id: revision.id,
            status: "PROCESSING",
            version: revision.version,
          },
          data: {
            status: "READY",
            version: { increment: 1 },
            ...(replacePageId ? {} : { pageCount: created.length }),
          },
        });
        const jobCas = await tx.job.updateMany({
          where: { id, status: "RUNNING", attempts: claimedAttempt },
          data: { status: "SUCCEEDED", errorCode: null },
        });
        if (cas.count !== 1 || jobCas.count !== 1) throw new Error("STALE_JOB");
        if (replacementTarget) {
          const pageCas = await tx.page.updateMany({
            where: {
              id: replacementTarget.id,
              revisionId: revision.id,
              stableId: replacementTarget.stableId,
              objectKey: replacementTarget.objectKey,
            },
            data: { ...created[0]!, warning: created[0]!.warning ?? null },
          });
          if (pageCas.count !== 1) throw new Error("STALE_REPLACEMENT_PAGE");
        } else {
          await tx.page.createMany({ data: created });
        }
        if (!replacementTarget && !chapter.currentRevisionId)
          await tx.chapter.update({
            where: { id: chapter.id },
            data: { status: "READY" },
          });
        if (remoteCover) {
          const freshChapter = await tx.chapter.findUnique({
            where: { id: chapter.id },
            select: { coverObjectKey: true },
          });
          if (!freshChapter?.coverObjectKey) {
            const coverKey = `covers/chapters/${chapter.id}/${randomUUID()}${remoteCover.ext}`;
            await s3.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: coverKey,
                Body: remoteCover.bytes,
                ContentType: remoteCover.contentType,
              }),
            );
            uploadedCoverKey = coverKey;
            const coverUpdated = await tx.chapter.updateMany({
              where: { id: chapter.id, coverObjectKey: null },
              data: { coverObjectKey: coverKey },
            });
            if (coverUpdated.count === 1) committedCoverKey = coverKey;
          }
        }
      });
      if (committedCoverKey) uploadedCoverKey = null;
      if (
        (stored.kind === "images" || stored.kind === "pdf") &&
        stored.files.length > 0
      ) {
        const originalKeys = stored.files
          .map((file) => file.key)
          .filter((key) => key.startsWith("originals/"));
        if (originalKeys.length > 0) {
          await mapWithConcurrency(
            originalKeys,
            limits.imageUploadConcurrency,
            async (origKey) => {
              await s3
                .send(
                  new DeleteObjectCommand({
                    Bucket: bucket,
                    Key: origKey,
                  }),
                )
                .catch(() => undefined);
            },
          );
        }
      }
    } catch (error) {
      const errorCode = extractErrorCode(error);
      const errorMessage =
        error instanceof Error
          ? error.message.trim().slice(0, 300)
          : String(error).trim().slice(0, 300);
      const { lastError: _previousError, ...basePayload } = stored;
      const errorPayload = (
        errorMessage ? { ...basePayload, lastError: errorMessage } : basePayload
      ) as Prisma.InputJsonValue;
      const shouldRetry =
        !isTerminalError(errorCode) && claimedAttempt < config.jobMaxAttempts;
      if (shouldRetry) {
        const delay = retryDelayMs(
          claimedAttempt,
          config.jobRetryBaseMs,
          config.jobRetryMaxMs,
        );
        await db.job.updateMany({
          where: { id, status: "RUNNING", attempts: claimedAttempt },
          data: { status: "QUEUED", errorCode, payload: errorPayload },
        });
        await queue.add(
          "process",
          { id },
          {
            jobId: `${id}-r${claimedAttempt}`,
            delay,
            attempts: 1,
            removeOnComplete: true,
            removeOnFail: true,
          },
        );
        return;
      }
      await db.$transaction(async (tx) => {
        const failed = await tx.job.updateMany({
          where: { id, status: "RUNNING", attempts: claimedAttempt },
          data: { status: "FAILED", errorCode, payload: errorPayload },
        });
        if (failed.count !== 1) return;
        await tx.chapterRevision.updateMany({
          where: { id: revision.id, status: "PROCESSING" },
          data: {
            status: replacementTarget ? "READY" : "FAILED",
            version: { increment: 1 },
          },
        });
        if (!replacementTarget && !chapter.currentRevisionId)
          await tx.chapter.updateMany({
            where: { id: chapter.id, status: "PROCESSING" },
            data: { status: "FAILED" },
          });
      });
    } finally {
      clearInterval(leaseTimer);
      if (uploadedCoverKey) {
        await s3
          .send(
            new DeleteObjectCommand({ Bucket: bucket, Key: uploadedCoverKey }),
          )
          .catch(() => undefined);
      }
      await rm(temp, { recursive: true, force: true });
    }
  };
}
