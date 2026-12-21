import { PrismaClient } from "@kornhwa/database";
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";

const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`Falta configurar ${key}.`);
  return value;
};

const graceHours = Math.max(0, Number(process.env.ORPHAN_GRACE_HOURS ?? 24));
const graceCutoff = new Date(Date.now() - graceHours * 3_600_000);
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

const db = new PrismaClient();

try {
  const referenced = new Set();

  const [works, pages, activeJobs] = await Promise.all([
    db.work.findMany({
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

  for (const w of works) {
    if (w.coverObjectKey) referenced.add(w.coverObjectKey);
  }
  for (const p of pages) {
    referenced.add(p.objectKey);
    referenced.add(`${p.objectKey}.thumb.webp`);
  }
  for (const job of activeJobs) {
    const files = job.payload?.files;
    if (Array.isArray(files)) {
      for (const f of files) {
        if (f && typeof f.key === "string") referenced.add(f.key);
      }
    }
  }

  const orphans = [];
  let totalObjects = 0;
  let totalBytes = 0;
  let orphanBytes = 0;
  let continuationToken;

  do {
    const res = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ContinuationToken: continuationToken,
      }),
    );
    for (const obj of res.Contents ?? []) {
      const key = obj.Key;
      const size = Number(obj.Size ?? 0);
      totalObjects += 1;
      totalBytes += size;
      if (!key || referenced.has(key)) continue;
      const lastModified = obj.LastModified ?? new Date();
      if (lastModified > graceCutoff) continue;
      orphanBytes += size;
      orphans.push({
        key,
        size,
        lastModified: lastModified.toISOString(),
      });
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);

  console.log(
    JSON.stringify(
      {
        mode: "dry-run",
        bucket,
        graceHours,
        graceCutoff: graceCutoff.toISOString(),
        totalObjects,
        totalBytes,
        referencedCount: referenced.size,
        orphanCount: orphans.length,
        orphanBytes,
        orphans: orphans.slice(0, 200),
      },
      null,
      2,
    ),
  );
} finally {
  await db.$disconnect();
}
