import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export type WorkerLimits = {
  workerConcurrency: number;
  pdfConcurrency: number;
  imageUploadConcurrency: number;
  maxPdfBytes: number;
  maxImageBytes: number;
  maxJobTotalBytes: number;
  maxImageWidth: number;
  webpQuality: number;
};

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function parseMaxImageWidth(raw: string | undefined, fallback = 2000): number {
  if (raw !== undefined && raw.trim() === "0") return 0;
  return parsePositiveInt(raw, fallback, 400, 8000);
}

export function loadWorkerLimits(
  env: Record<string, string | undefined> = process.env,
): WorkerLimits {
  return {
    workerConcurrency: parsePositiveInt(env.WORKER_CONCURRENCY, 2, 1, 8),
    pdfConcurrency: parsePositiveInt(env.WORKER_PDF_CONCURRENCY, 1, 1, 4),
    imageUploadConcurrency: parsePositiveInt(
      env.WORKER_IMAGE_CONCURRENCY,
      6,
      1,
      8,
    ),
    maxPdfBytes: parsePositiveInt(
      env.WORKER_MAX_PDF_BYTES,
      100 * 1024 * 1024,
      1024 * 1024,
      512 * 1024 * 1024,
    ),
    maxImageBytes: parsePositiveInt(
      env.WORKER_MAX_IMAGE_BYTES,
      25 * 1024 * 1024,
      512 * 1024,
      100 * 1024 * 1024,
    ),
    maxJobTotalBytes: parsePositiveInt(
      env.WORKER_MAX_JOB_BYTES,
      300 * 1024 * 1024,
      5 * 1024 * 1024,
      1024 * 1024 * 1024,
    ),
    maxImageWidth: parseMaxImageWidth(env.WORKER_MAX_IMAGE_WIDTH, 2000),
    webpQuality: parsePositiveInt(env.WORKER_WEBP_QUALITY, 82, 50, 95),
  };
}

function makeLimitError(message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = "LIMIT";
  return err;
}

function toNodeReadable(body: unknown): Readable {
  if (!body || typeof body !== "object") {
    throw new Error("S3_EMPTY_BODY");
  }
  if (body instanceof Readable) return body;
  if (
    "getReader" in body &&
    typeof (body as { getReader?: unknown }).getReader === "function"
  ) {
    return Readable.fromWeb(
      body as unknown as import("node:stream/web").ReadableStream,
    );
  }
  if (Symbol.asyncIterator in body) {
    return Readable.from(body as AsyncIterable<Uint8Array | Buffer>);
  }
  if (
    "transformToByteArray" in body &&
    typeof (body as { transformToByteArray?: unknown }).transformToByteArray ===
      "function"
  ) {
    const loader = body as { transformToByteArray(): Promise<Uint8Array> };
    return Readable.from(
      (async function* () {
        yield Buffer.from(await loader.transformToByteArray());
      })(),
    );
  }
  throw new Error("S3_EMPTY_BODY");
}

export async function streamBodyToFile(
  body: unknown,
  destPath: string,
  maxBytes: number,
): Promise<number> {
  const source = toNodeReadable(body);
  let totalBytes = 0;
  const limiter = new Transform({
    transform(chunk: Buffer | Uint8Array, _enc, cb) {
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        cb(makeLimitError(`El archivo excede el límite de ${maxBytes} bytes.`));
        return;
      }
      cb(null, chunk);
    },
  });
  const sink = createWriteStream(destPath, { flags: "wx" });
  try {
    await pipeline(source, limiter, sink);
    return totalBytes;
  } catch (error) {
    await rm(destPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export async function hashStreamBody(
  body: unknown,
  maxBytes: number,
): Promise<string> {
  const source = toNodeReadable(body);
  const hash = createHash("sha256");
  let totalBytes = 0;
  for await (const chunk of source) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.byteLength;
    if (totalBytes > maxBytes) {
      throw makeLimitError(`El objeto excede el límite de ${maxBytes} bytes.`);
    }
    hash.update(buf);
  }
  return hash.digest("hex");
}

export function createSemaphore(limit: number) {
  let active = 0;
  const waiters: Array<() => void> = [];
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= limit) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    active += 1;
    try {
      return await fn();
    } finally {
      active -= 1;
      waiters.shift()?.();
    }
  };
}

export async function cleanupOrphanTempDirs(
  baseDir: string,
  prefix = "kornhwa-",
  maxAgeMs = 6 * 3600_000,
): Promise<number> {
  let removed = 0;
  const cutoff = Date.now() - maxAgeMs;
  const entries = await readdir(baseDir, { withFileTypes: true }).catch(
    () => [],
  );
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue;
    const fullPath = path.join(baseDir, entry.name);
    const info = await stat(fullPath).catch(() => null);
    if (info && info.mtimeMs <= cutoff) {
      await rm(fullPath, { recursive: true, force: true }).catch(
        () => undefined,
      );
      removed += 1;
    }
  }
  return removed;
}
