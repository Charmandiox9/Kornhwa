import { PrismaClient } from "@kornhwa/database";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { createS3Client, loadWorkerConfig } from "./config/worker.config.js";
import { logWorker } from "./observability/logger.js";
import { createImportJobProcessor } from "./processors/import-job.processor.js";
import { startTempCleanupScheduler } from "./schedulers/orphan-cleanup.js";
import { publishScheduledRevisions } from "./schedulers/scheduled-publishing.js";
import { reconcilePendingJobs } from "./services/job-recovery.service.js";

const config = loadWorkerConfig(process.env);
const db = new PrismaClient();
const s3 = createS3Client(process.env);
const queue = new Queue("chapter-import", { connection: config.redis });
const processJob = createImportJobProcessor({ db, s3, queue, config });

const worker = new Worker(
  "chapter-import",
  async (task) => processJob(String(task.data.id)),
  { connection: config.redis, concurrency: config.limits.workerConcurrency },
);

worker.on("error", (error) =>
  logWorker("error", "bullmq_worker_error", { message: error.message }),
);
queue.on("error", (error) =>
  logWorker("error", "bullmq_queue_error", { message: error.message }),
);

let stopping = false;
const isStopping = () => stopping;
const cacheUrl = process.env.REDIS_URL?.trim();
const cacheOptions = {
  commandTimeout: 800,
  connectTimeout: 800,
  maxRetriesPerRequest: 1,
};
const cache = cacheUrl
  ? new Redis(cacheUrl, cacheOptions)
  : new Redis({ ...config.redis, ...cacheOptions });
cache.on("error", () => logWorker("warn", "catalog_cache_connection_error"));
const invalidateCatalog = async () => {
  await cache.incr("kornhwa:cache:ver:catalog");
};

const reconcile = () =>
  reconcilePendingJobs({
    db,
    queue,
    jobLeaseMs: config.jobLeaseMs,
    batchSize: config.reconcileBatchSize,
    isStopping,
  });

async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  logWorker("info", "worker_shutdown");
  await worker.close();
  await queue.close();
  cache.disconnect();
  await db.$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

startTempCleanupScheduler();
await reconcile();
await publishScheduledRevisions(db, isStopping, invalidateCatalog).catch(
  (error: unknown) =>
    logWorker("error", "scheduled_publish_failed", {
      message: error instanceof Error ? error.message : String(error),
    }),
);

setInterval(() => {
  if (stopping) return;
  void reconcile().catch((error: unknown) =>
    logWorker("error", "reconcile_failed", {
      message: error instanceof Error ? error.message : String(error),
    }),
  );
  void publishScheduledRevisions(db, isStopping, invalidateCatalog).catch(
    (error: unknown) =>
      logWorker("error", "scheduled_publish_failed", {
        message: error instanceof Error ? error.message : String(error),
      }),
  );
}, 5_000).unref();
