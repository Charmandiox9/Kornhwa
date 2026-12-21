import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { PrismaClient } from "@kornhwa/database";
import { Queue, Worker } from "bullmq";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import sharp from "sharp";
import { processImages, processPdf } from "./index.js";

type InputFile = { key: string; name: string };
type Payload = {
  files: InputFile[];
  kind: "pdf" | "images";
  replacePageId?: string;
};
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
const data = async (body: unknown): Promise<Buffer> => {
  if (!body || typeof body !== "object" || !("transformToByteArray" in body))
    throw new Error("S3_EMPTY_BODY");
  return Buffer.from(
    await (
      body as { transformToByteArray(): Promise<Uint8Array> }
    ).transformToByteArray(),
  );
};
const sha = (bytes: Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");
function validPayload(value: unknown): value is Payload {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<Payload>;
  return (
    (p.kind === "pdf" || p.kind === "images") &&
    Array.isArray(p.files) &&
    p.files.length > 0 &&
    p.files.every(
      (f) => !!f && typeof f.key === "string" && typeof f.name === "string",
    ) &&
    (p.replacePageId === undefined ||
      (typeof p.replacePageId === "string" &&
        p.replacePageId.length > 0 &&
        p.kind === "images" &&
        p.files.length === 1))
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
  const payload = job.payload;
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
          status: payload.replacePageId ? "READY" : "FAILED",
          version: { increment: 1 },
        },
      });
      if (!payload.replacePageId && !chapter.currentRevisionId)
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
          status: payload.replacePageId ? "READY" : "FAILED",
          version: { increment: 1 },
        },
      });
    });
    return;
  }
  const replacementTarget = payload.replacePageId
    ? await db.page.findFirst({
        where: {
          id: payload.replacePageId,
          revisionId: revision.id,
        },
      })
    : null;
  if (payload.replacePageId && !replacementTarget) {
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
  const claimed = await db.job.updateMany({
    where: { id, status: { in: ["QUEUED", "RUNNING"] } },
    data: { status: "RUNNING", attempts: { increment: 1 } },
  });
  if (!claimed.count) return;
  const temp = await mkdtemp(path.join(os.tmpdir(), "kornhwa-"));
  try {
    const inputs: string[] = [];
    const orderedFiles = [...payload.files].sort((a, b) =>
      new Intl.Collator("es", { numeric: true, sensitivity: "base" }).compare(
        a.name,
        b.name,
      ),
    );
    for (let i = 0; i < orderedFiles.length; i++) {
      const file = orderedFiles[i]!;
      const bytes = await data(
        (await s3.send(new GetObjectCommand({ Bucket: bucket, Key: file.key })))
          .Body,
      );
      const target = path.join(temp, `${String(i).padStart(4, "0")}.input`);
      await writeFile(target, bytes, { flag: "wx" });
      inputs.push(target);
    }
    const result =
      payload.kind === "pdf"
        ? await processPdf(inputs[0]!, path.join(temp, "out"))
        : await processImages(inputs, path.join(temp, "out"));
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
    const prior = payload.replacePageId
      ? await db.page.findMany({ where: { revisionId: revision.id } })
      : chapter.currentRevisionId
        ? await db.page.findMany({
            where: { revision: { id: chapter.currentRevisionId } },
          })
        : [];
    const priorHashes = new Map<string, string>();
    for (const p of prior)
      priorHashes.set(
        sha(
          await data(
            (
              await s3.send(
                new GetObjectCommand({ Bucket: bucket, Key: p.objectKey }),
              )
            ).Body,
          ),
        ),
        p.stableId,
      );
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
    }> = [];
    const usedStableIds = new Set<string>();
    const seenContent = new Set<string>();
    for (const p of result.pages) {
      const image = await readFile(p.image);
      const thumb = await readFile(p.thumbnail);
      const key = payload.replacePageId
        ? `revisions/${revision.id}/replacements/${id}/${p.index}.webp`
        : `revisions/${revision.id}/pages/${p.index}.webp`;
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: image,
          ContentType: "image/webp",
        }),
      );
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: `${key}.thumb.webp`,
          Body: thumb,
          ContentType: "image/webp",
        }),
      );
      const meta = await sharp(image).metadata();
      const digest = sha(image);
      const duplicate = seenContent.has(digest);
      seenContent.add(digest);
      const stats = await sharp(image).stats();
      const uniform = stats.channels
        .slice(0, 3)
        .every((channel) => channel.stdev < 2);
      const warnings = [
        ...(duplicate ? ["Esta página repite una página anterior."] : []),
        ...(uniform ? ["Esta página parece vacía o de color uniforme."] : []),
      ];
      const candidate = payload.replacePageId
        ? replacementTarget?.stableId
        : priorHashes.get(sha(image));
      const stableId =
        candidate && !usedStableIds.has(candidate) ? candidate : undefined;
      if (stableId) usedStableIds.add(stableId);
      created.push({
        ...(stableId ? { stableId } : {}),
        ...(warnings.length ? { warning: warnings.join(" ") } : {}),
        revisionId: revision.id,
        position: replacementTarget?.position ?? p.index,
        objectKey: key,
        width: meta.width!,
        height: meta.height!,
        bytes: BigInt(image.byteLength),
        mimeType: "image/webp",
      });
    }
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
      const cas = await tx.chapterRevision.updateMany({
        where: {
          id: revision.id,
          status: "PROCESSING",
          version: revision.version,
        },
        data: {
          status: "READY",
          version: { increment: 1 },
          ...(payload.replacePageId ? {} : { pageCount: created.length }),
        },
      });
      const jobCas = await tx.job.updateMany({
        where: { id, status: "RUNNING" },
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
    });
  } catch (error) {
    const errorCode =
      error instanceof Error && error.message === "REVOKED"
        ? "REVOKED"
        : error instanceof Error && "code" in error
          ? String(error.code)
          : "PROCESSING_FAILED";
    await db.$transaction(async (tx) => {
      await tx.job.updateMany({
        where: { id, status: { in: ["QUEUED", "RUNNING"] } },
        data: { status: "FAILED", errorCode: errorCode.slice(0, 100) },
      });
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
    await rm(temp, { recursive: true, force: true });
  }
}

const worker = new Worker(
  "chapter-import",
  async (task) => processJob(String(task.data.id)),
  { connection: redis, concurrency: 1 },
);
worker.on("error", (error) => console.error("Error del worker BullMQ", error));
queue.on("error", (error) => console.error("Error de la cola BullMQ", error));
let stopping = false;
async function reconcile(): Promise<void> {
  const pending = await db.job.findMany({
    where: { type: "IMPORT_PROCESSING", status: { in: ["QUEUED", "RUNNING"] } },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  for (const { id } of pending)
    await queue.add(
      "process",
      { id },
      { jobId: id, attempts: 1, removeOnComplete: true, removeOnFail: true },
    );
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
setInterval(() => {
  if (!stopping)
    void reconcile().catch((e: unknown) =>
      console.error("No se pudo reconciliar la cola", e),
    );
}, 5_000).unref();
