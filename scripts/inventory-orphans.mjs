import { createRequire } from "node:module";
import {
  buildReferencedKeySet,
  chunkKeys,
  classifyOrphans,
  parseOrphanArgs,
} from "./orphans-lib.mjs";

async function loadPrismaClient() {
  try {
    const mod = await import("@kornhwa/database");
    if (mod?.PrismaClient) return mod.PrismaClient;
  } catch {
    // Fallback al paquete compilado cuando se ejecuta desde la raíz.
  }
  const localUrl = new URL(
    "../packages/database/dist/index.js",
    import.meta.url,
  );
  const mod = await import(localUrl.href);
  return mod.PrismaClient;
}

async function loadS3() {
  try {
    return await import("@aws-sdk/client-s3");
  } catch {
    const req = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    return req("@aws-sdk/client-s3");
  }
}

const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`Falta configurar ${key}.`);
  return value;
};

const options = parseOrphanArgs(process.argv.slice(2), process.env);
const { mode, shouldDelete, prefix, graceHours } = options;
const graceCutoff = new Date(Date.now() - graceHours * 3_600_000);
const bucket = required("S3_BUCKET");

const PrismaClient = await loadPrismaClient();
const { DeleteObjectsCommand, ListObjectsV2Command, S3Client } = await loadS3();

const s3 = new S3Client({
  endpoint: required("S3_ENDPOINT"),
  region: process.env.S3_REGION ?? "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: required("S3_ACCESS_KEY"),
    secretAccessKey: required("S3_SECRET_KEY"),
  },
});

const db = new PrismaClient();

try {
  const [works, chapters, pages, activeJobs] = await Promise.all([
    db.work.findMany({
      where: { coverObjectKey: { not: null } },
      select: { coverObjectKey: true },
    }),
    db.chapter.findMany({
      where: { coverObjectKey: { not: null } },
      select: { coverObjectKey: true },
    }),
    db.page.findMany({
      select: { objectKey: true },
    }),
    db.job.findMany({
      where: { status: { in: ["QUEUED", "RUNNING"] } },
      select: { payload: true },
    }),
  ]);

  const referenced = buildReferencedKeySet({
    works,
    chapters,
    pages,
    activeJobs,
  });

  const objects = [];
  let continuationToken;

  do {
    const res = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ...(prefix ? { Prefix: prefix } : {}),
        ContinuationToken: continuationToken,
      }),
    );
    for (const obj of res.Contents ?? []) {
      objects.push(obj);
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);

  const { totalObjects, totalBytes, orphanBytes, orphans } = classifyOrphans(
    objects,
    referenced,
    { graceCutoff, prefix },
  );

  const report = {
    mode,
    bucket,
    ...(prefix ? { prefix } : {}),
    graceHours,
    graceCutoff: graceCutoff.toISOString(),
    totalObjects,
    totalBytes,
    referencedCount: referenced.size,
    orphanCount: orphans.length,
    orphanBytes,
    orphans: orphans.slice(0, 200),
  };

  if (shouldDelete) {
    let deletedCount = 0;
    const failedDeletes = [];

    for (const batch of chunkKeys(
      orphans.map((item) => item.key),
      1000,
    )) {
      const res = await s3.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: {
            Objects: batch.map((Key) => ({ Key })),
            Quiet: false,
          },
        }),
      );
      deletedCount += res.Deleted?.length ?? 0;
      for (const err of res.Errors ?? []) {
        failedDeletes.push({
          key: err.Key,
          code: err.Code,
          message: err.Message,
        });
      }
    }

    report.deletedCount = deletedCount;
    report.failedDeletes = failedDeletes;

    if (failedDeletes.length > 0) {
      process.exitCode = 1;
    }
  }

  console.log(JSON.stringify(report, null, 2));
} finally {
  await db.$disconnect();
}
