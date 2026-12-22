import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "@kornhwa/database";
import { Queue, Worker } from "bullmq";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import sharp from "sharp";
import { processImages, processPdf } from "./index.js";
import {
  downloadManhwaWebChapter,
  downloadManhwaWebCover,
  isValidChapterSlug,
} from "./manhwaweb.js";
import {
  cleanupOrphanTempDirs,
  createSemaphore,
  hashStreamBody,
  loadWorkerLimits,
  streamBodyToFile,
} from "./storage-stream.js";

type InputFile = { key: string; name: string };
type UploadedPayload = {
  kind: "pdf" | "images";
  files: InputFile[];
  replacePageId?: string;
  progress?: unknown;
};
type RemotePayload = {
  kind: "remote-images";
  source: "manhwaweb";
  chapterSlug: string;
  sourceWorkId?: string;
  chapterNumber?: string;
  coverUrl?: string;
  progress?: unknown;
};
type Payload = UploadedPayload | RemotePayload;
const required = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(`Falta configurar ${key}.`);
  return value;
};
const db = new PrismaClient();
const bucket = required("S3_BUCKET");
const s3 = new S3Client({
  endpoint: required("S3_ENDPOINT"),
  region: process.env.S3_REGION ?? "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: required("S3_ACCESS_KEY"),
    secretAccessKey: required("S3_SECRET_KEY"),
  },
});
const redis = {
  host: process.env.REDIS_HOST ?? "127.0.0.1",
  port: Number(process.env.REDIS_PORT ?? 6379),
  password: process.env.REDIS_PASSWORD || undefined,
};
const queue = new Queue("chapter-import", { connection: redis });
const JOB_LEASE_MS = Math.max(
  10_000,
  Number(process.env.JOB_LEASE_MS ?? 60_000),
);
const JOB_MAX_ATTEMPTS = Math.max(1, Number(process.env.JOB_MAX_ATTEMPTS ?? 3));
const JOB_RETRY_BASE_MS = Math.max(
  500,
  Number(process.env.JOB_RETRY_BASE_MS ?? 2_000),
);
const JOB_RETRY_MAX_MS = Math.max(
  JOB_RETRY_BASE_MS,
  Number(process.env.JOB_RETRY_MAX_MS ?? 60_000),
);
const RECONCILE_BATCH_SIZE = Math.max(
  1,
  Math.min(500, Number(process.env.RECONCILE_BATCH_SIZE ?? 100)),
);
const WORKER_LIMITS = loadWorkerLimits(process.env);
const runPdfLimited = createSemaphore(WORKER_LIMITS.pdfConcurrency);

const TERMINAL_ERROR_CODES = new Set([
  "REVOKED",
  "STALE_REVISION",
  "REPLACEMENT_PAGE_NOT_FOUND",
  "STALE_JOB",
  "STALE_REPLACEMENT_PAGE",
  "LIMIT",
  "INVALID",
  "UNSUPPORTED",
  "NoSuchKey",
  "S3_EMPTY_BODY",
]);

function extractErrorCode(error: unknown): string {
  if (error instanceof Error && error.message === "REVOKED") return "REVOKED";
  if (error instanceof Error && error.message === "STALE_JOB")
    return "STALE_JOB";
  if (error instanceof Error && error.message === "STALE_REPLACEMENT_PAGE")
    return "STALE_REPLACEMENT_PAGE";
  if (error instanceof Error && error.message === "S3_EMPTY_BODY")
    return "S3_EMPTY_BODY";
  if (error instanceof Error && "code" in error && error.code) {
    return String(error.code).slice(0, 100);
  }
  if (error instanceof Error && error.name === "NoSuchKey") return "NoSuchKey";
  return "PROCESSING_FAILED";
}

function isTerminalError(errorCode: string): boolean {
  return TERMINAL_ERROR_CODES.has(errorCode);
}

function retryDelayMs(attempt: number): number {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(JOB_RETRY_MAX_MS, JOB_RETRY_BASE_MS * 2 ** exponent);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const current = nextIndex;
        nextIndex += 1;
        if (current >= items.length) break;
        results[current] = await fn(items[current]!, current);
      }
    }),
  );
  return results;
}

const sha = (bytes: Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");
function validPayload(value: unknown): value is Payload {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  if (p.kind === "remote-images") {
    return (
      p.source === "manhwaweb" &&
      isValidChapterSlug(p.chapterSlug) &&
      p.replacePageId === undefined &&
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

async function processJob(id: string): Promise<void> {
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
  const stored: Payload = job.payload;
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
        where: {
          id: replacePageId,
          revisionId: revision.id,
        },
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
  const staleBefore = new Date(Date.now() - JOB_LEASE_MS);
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
  const leaseIntervalMs = Math.max(1_000, Math.floor(JOB_LEASE_MS / 3));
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
      .catch(() => {
        // Un fallo transitorio al renovar se reevaluará en el siguiente latido o en el CAS final.
      });
  }, leaseIntervalMs);
  leaseTimer.unref();
  const temp = await mkdtemp(path.join(os.tmpdir(), "kornhwa-"));
  let uploadedCoverKey: string | null = null;
  try {
    const inputs: string[] = [];
    let orderedNames: string[];
    if (stored.kind === "remote-images") {
      const downloaded = await downloadManhwaWebChapter(
        stored.chapterSlug,
        temp,
      );
      orderedNames = downloaded.map((file) => file.name);
      inputs.push(...downloaded.map((file) => file.path));
    } else {
      const orderedFiles = [...stored.files].sort((a, b) =>
        new Intl.Collator("es", { numeric: true, sensitivity: "base" }).compare(
          a.name,
          b.name,
        ),
      );
      orderedNames = orderedFiles.map((file) => file.name);
      const perFileLimit =
        stored.kind === "pdf"
          ? WORKER_LIMITS.maxPdfBytes
          : WORKER_LIMITS.maxImageBytes;
      let cumulativeBytes = 0;
      const downloadedInputs = await mapWithConcurrency(
        orderedFiles,
        WORKER_LIMITS.imageUploadConcurrency,
        async (file, i) => {
          const target = path.join(temp, `${String(i).padStart(4, "0")}.input`);
          const response = await s3.send(
            new GetObjectCommand({ Bucket: bucket, Key: file.key }),
          );
          const written = await streamBodyToFile(
            response.Body,
            target,
            perFileLimit,
          );
          cumulativeBytes += written;
          if (cumulativeBytes > WORKER_LIMITS.maxJobTotalBytes) {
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
    const result =
      stored.kind === "pdf"
        ? await runPdfLimited(() =>
            processPdf(inputs[0]!, path.join(temp, "out")),
          )
        : await processImages(inputs, path.join(temp, "out"));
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
          remoteCover = await downloadManhwaWebCover(stored.coverUrl);
        } catch (error) {
          console.warn(
            `No se pudo descargar la portada del capítulo ${chapter.id}; se usará la primera página.`,
            error instanceof Error ? error.message : error,
          );
        }
      }
      if (!remoteCover && result.pages[0]) {
        remoteCover = {
          bytes: await readFile(result.pages[0].image),
          ext: ".webp",
          contentType: "image/webp",
        };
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
        await hashStreamBody(response.Body, WORKER_LIMITS.maxImageBytes),
        p.stableId,
      );
    }
    const created: Array<{
      stableId?: string;
      revisionId: string;
      position: number;
      objectKey: string;
      width: number;
      height: number;
      bytes: bigint;
      mimeType: string;
      warning?: string;
      originalName?: string;
    }> = [];
    const usedStableIds = new Set<string>();
    const seenContent = new Set<string>();
    const totalPages = result.pages.length;
    await db.job
      .updateMany({
        where: { id, status: "RUNNING", attempts: claimedAttempt },
        data: {
          payload: { ...stored, progress: { done: 0, total: totalPages } },
        },
      })
      .catch(() => undefined);
    let doneCount = 0;
    const prepared = await mapWithConcurrency(
      result.pages,
      4,
      async (p, idx) => {
        const [image, thumb] = await Promise.all([
          readFile(p.image),
          readFile(p.thumbnail),
        ]);
        const smallThumb = await sharp(thumb)
          .resize({ width: 180, withoutEnlargement: true })
          .webp({ quality: 72 })
          .toBuffer();
        const key = replacePageId
          ? `revisions/${revision.id}/replacements/${id}/${p.index}.webp`
          : `revisions/${revision.id}/pages/${p.index}.webp`;
        const [, , , stats, fallbackMeta] = await Promise.all([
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
          s3.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: `${key}.thumb-sm.webp`,
              Body: smallThumb,
              ContentType: "image/webp",
            }),
          ),
          sharp(image).stats(),
          p.width && p.height ? Promise.resolve(null) : sharp(image).metadata(),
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
      const duplicate = seenContent.has(digest);
      seenContent.add(digest);
      const warnings = [
        ...(duplicate ? ["Esta página repite una página anterior."] : []),
        ...(uniform ? ["Esta página parece vacía o de color uniforme."] : []),
      ];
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
  } catch (error) {
    const errorCode = extractErrorCode(error);
    const shouldRetry =
      !isTerminalError(errorCode) && claimedAttempt < JOB_MAX_ATTEMPTS;
    if (shouldRetry) {
      const delay = retryDelayMs(claimedAttempt);
      await db.job.updateMany({
        where: { id, status: "RUNNING", attempts: claimedAttempt },
        data: { status: "QUEUED", errorCode },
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
        data: { status: "FAILED", errorCode },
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
    throw error;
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
}

const worker = new Worker(
  "chapter-import",
  async (task) => processJob(String(task.data.id)),
  { connection: redis, concurrency: WORKER_LIMITS.workerConcurrency },
);
void cleanupOrphanTempDirs(os.tmpdir(), "kornhwa-", 6 * 3600_000).catch(
  () => undefined,
);
worker.on("error", (error) => console.error("Error del worker BullMQ", error));
queue.on("error", (error) => console.error("Error de la cola BullMQ", error));
let stopping = false;
async function reconcile(): Promise<void> {
  const staleBefore = new Date(Date.now() - JOB_LEASE_MS);
  let cursorId: string | undefined;
  while (!stopping) {
    const batch = await db.job.findMany({
      where: {
        type: "IMPORT_PROCESSING",
        OR: [
          { status: "QUEUED" },
          { status: "RUNNING", updatedAt: { lt: staleBefore } },
        ],
      },
      select: { id: true, attempts: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: RECONCILE_BATCH_SIZE,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    if (batch.length === 0) break;
    for (const { id, attempts } of batch) {
      if (stopping) break;
      await queue.add(
        "process",
        { id },
        {
          jobId: attempts > 0 ? `${id}-r${attempts}` : id,
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
    }
    if (batch.length < RECONCILE_BATCH_SIZE) break;
    cursorId = batch[batch.length - 1]!.id;
  }
}
async function publishScheduledRevisions(): Promise<void> {
  const now = new Date();
  const due = await db.chapterRevision.findMany({
    where: {
      status: "READY",
      scheduledAt: { lte: now },
      pageCount: { gt: 0 },
    },
    select: {
      id: true,
      chapterId: true,
      version: true,
      scheduledById: true,
      chapter: {
        select: {
          id: true,
          workId: true,
          publishedAt: true,
          work: { select: { status: true } },
        },
      },
    },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
    take: 50,
  });

  for (const rev of due) {
    if (stopping) break;
    await db.$transaction(async (tx) => {
      if (rev.chapter.work.status === "WITHDRAWN") {
        await tx.chapterRevision.updateMany({
          where: { id: rev.id, status: "READY", version: rev.version },
          data: {
            scheduledAt: null,
            scheduledById: null,
            scheduledTimezone: null,
            version: { increment: 1 },
          },
        });
        return;
      }

      const actorId = rev.scheduledById;
      let permitted = false;
      if (actorId) {
        const roles = await tx.userRole.findMany({
          where: { userId: actorId, role: { in: ["ADMIN", "PUBLISHER"] } },
        });
        const assigned = await tx.workAssignment.findFirst({
          where: { workId: rev.chapter.workId, userId: actorId },
        });
        permitted =
          roles.some((r) => r.role === "ADMIN") ||
          (roles.some((r) => r.role === "PUBLISHER") && Boolean(assigned));
      }

      if (!permitted) {
        await tx.chapterRevision.updateMany({
          where: { id: rev.id, status: "READY", version: rev.version },
          data: {
            scheduledAt: null,
            scheduledById: null,
            scheduledTimezone: null,
            version: { increment: 1 },
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actorId ?? null,
            action: "CHAPTER_SCHEDULE_REVOKED",
            subjectType: "Chapter",
            subjectId: rev.chapterId,
            metadata: { revisionId: rev.id },
          },
        });
        return;
      }

      const cas = await tx.chapterRevision.updateMany({
        where: { id: rev.id, status: "READY", version: rev.version },
        data: {
          status: "PUBLISHED",
          scheduledAt: null,
          scheduledById: null,
          scheduledTimezone: null,
          version: { increment: 1 },
        },
      });
      if (cas.count !== 1) return;

      await tx.chapter.update({
        where: { id: rev.chapterId },
        data: {
          status: "PUBLISHED",
          currentRevisionId: rev.id,
          publishedAt: rev.chapter.publishedAt ?? now,
        },
      });

      if (rev.chapter.work.status === "DRAFT") {
        await tx.work.update({
          where: { id: rev.chapter.workId },
          data: { status: "ONGOING" },
        });
      }

      await tx.auditEvent.create({
        data: {
          actorId: actorId ?? null,
          action: "CHAPTER_PUBLISHED",
          subjectType: "Chapter",
          subjectId: rev.chapterId,
          metadata: { revisionId: rev.id, scheduled: true },
        },
      });
    });
  }
}

async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  await worker.close();
  await queue.close();
  await db.$disconnect();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
await reconcile();
await publishScheduledRevisions().catch((e: unknown) =>
  console.error("No se pudieron procesar publicaciones programadas", e),
);
setInterval(() => {
  if (!stopping) {
    void reconcile().catch((e: unknown) =>
      console.error("No se pudo reconciliar la cola", e),
    );
    void publishScheduledRevisions().catch((e: unknown) =>
      console.error("No se pudieron procesar publicaciones programadas", e),
    );
  }
}, 5_000).unref();
