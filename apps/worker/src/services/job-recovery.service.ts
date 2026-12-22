import type { PrismaClient } from "@kornhwa/database";
import type { Queue } from "bullmq";

export const TERMINAL_ERROR_CODES = new Set([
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

export function extractErrorCode(error: unknown): string {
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

export function isTerminalError(errorCode: string): boolean {
  return TERMINAL_ERROR_CODES.has(errorCode);
}

export function retryDelayMs(
  attempt: number,
  baseMs: number,
  maxMs: number,
): number {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

export async function mapWithConcurrency<T, R>(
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

export async function reconcilePendingJobs(params: {
  db: PrismaClient;
  queue: Queue;
  jobLeaseMs: number;
  batchSize: number;
  isStopping: () => boolean;
}): Promise<void> {
  const { db, queue, jobLeaseMs, batchSize, isStopping } = params;
  const staleBefore = new Date(Date.now() - jobLeaseMs);
  let cursorId: string | undefined;
  while (!isStopping()) {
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
      take: batchSize,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    if (batch.length === 0) break;
    for (const { id, attempts } of batch) {
      if (isStopping()) break;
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
    if (batch.length < batchSize) break;
    cursorId = batch[batch.length - 1]!.id;
  }
}
