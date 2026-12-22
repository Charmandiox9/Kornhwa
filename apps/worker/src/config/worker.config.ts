import { S3Client } from "@aws-sdk/client-s3";
import { loadWorkerLimits, type WorkerLimits } from "../storage-stream.js";

export type WorkerConfig = {
  bucket: string;
  redis: { host: string; port: number; password?: string | undefined };
  jobLeaseMs: number;
  jobMaxAttempts: number;
  jobRetryBaseMs: number;
  jobRetryMaxMs: number;
  reconcileBatchSize: number;
  limits: WorkerLimits;
};

function required(
  key: string,
  env: Record<string, string | undefined>,
): string {
  const value = env[key];
  if (!value) throw new Error(`Falta configurar ${key}.`);
  return value;
}

export function loadWorkerConfig(
  env: Record<string, string | undefined> = process.env,
): WorkerConfig {
  const jobRetryBaseMs = Math.max(500, Number(env.JOB_RETRY_BASE_MS ?? 2_000));
  return {
    bucket: required("S3_BUCKET", env),
    redis: {
      host: env.REDIS_HOST ?? "127.0.0.1",
      port: Number(env.REDIS_PORT ?? 6379),
      password: env.REDIS_PASSWORD || undefined,
    },
    jobLeaseMs: Math.max(10_000, Number(env.JOB_LEASE_MS ?? 60_000)),
    jobMaxAttempts: Math.max(1, Number(env.JOB_MAX_ATTEMPTS ?? 3)),
    jobRetryBaseMs,
    jobRetryMaxMs: Math.max(
      jobRetryBaseMs,
      Number(env.JOB_RETRY_MAX_MS ?? 60_000),
    ),
    reconcileBatchSize: Math.max(
      1,
      Math.min(500, Number(env.RECONCILE_BATCH_SIZE ?? 100)),
    ),
    limits: loadWorkerLimits(env),
  };
}

export function createS3Client(
  env: Record<string, string | undefined> = process.env,
): S3Client {
  return new S3Client({
    endpoint: required("S3_ENDPOINT", env),
    region: env.S3_REGION ?? "us-east-1",
    forcePathStyle: true,
    credentials: {
      accessKeyId: required("S3_ACCESS_KEY", env),
      secretAccessKey: required("S3_SECRET_KEY", env),
    },
  });
}
