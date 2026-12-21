import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PrismaClient } from "@kornhwa/database";
import {
  S3Client,
  CreateBucketCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
const db = new PrismaClient();
const origin = "http://127.0.0.1:4000/api/media/pages/";
const edge = "http://127.0.0.1:" + (process.env.MEDIA_PORT || 8088);
const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY } = process.env;
assert.equal(new URL(S3_ENDPOINT).hostname, "127.0.0.1");
assert.equal(new URL(process.env.DATABASE_URL).hostname, "127.0.0.1");
const s3 = new S3Client({
  region: "us-east-1",
  endpoint: S3_ENDPOINT,
  forcePathStyle: true,
  credentials: { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY },
});
const id = randomUUID(),
  Key = "test/" + id + ".webp",
  Bucket = S3_BUCKET;
const bytes = await readFile(
  new URL("../../web/public/art/0.webp", import.meta.url),
);
const url = edge + "/media/pages/" + id;
try {
  for (const path of [
    "/",
    "/api/me",
    "/media/originals/private.pdf",
    "/media/demo/0.webp?token=abc",
    "/_published",
  ]) {
    assert.equal((await fetch(edge + path)).status, 404, path);
  }
  assert.equal((await fetch(url, { method: "POST" })).status, 405);
  try {
    await s3.send(new CreateBucketCommand({ Bucket }));
  } catch (err) {
    if (!["BucketAlreadyOwnedByYou", "BucketAlreadyExists"].includes(err.name))
      throw err;
  }
  await s3.send(
    new PutObjectCommand({
      Bucket,
      Key,
      Body: bytes,
      ContentType: "image/webp",
    }),
  );
  await db.work.create({
    data: {
      id,
      slug: id,
      title: "Prueba multimedia",
      type: "MANGA",
      synopsis: "Prueba",
      status: "DRAFT",
      coverObjectKey: Key,
      chapters: {
        create: {
          id,
          number: 1,
          editorialOrder: 1,
          revisions: {
            create: {
              id,
              revision: 1,
              pageCount: 1,
              pages: {
                create: {
                  id,
                  position: 1,
                  width: 500,
                  height: 720,
                  mimeType: "image/webp",
                  objectKey: Key,
                  bytes: bytes.length,
                },
              },
            },
          },
        },
      },
    },
  });
  const cover = new URL("../covers/" + id, origin);
  assert.equal((await fetch(cover)).status, 404);
  await db.work.update({ where: { id }, data: { status: "ONGOING" } });
  assert.equal((await fetch(cover)).status, 200);
  assert.equal((await fetch(origin + id)).status, 404);
  assert.equal((await fetch(url)).status, 403);
  await db.chapter.update({
    where: { id },
    data: {
      currentRevisionId: id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });
  for (const [endpoint, cache] of [
    [origin + id, null],
    [url, "MISS"],
    [url, "HIT"],
  ]) {
    const response = await fetch(endpoint);
    assert.equal(response.status, 200, endpoint);
    assert.equal(response.headers.get("x-media-cache"), cache);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  }
  await db.chapter.update({ where: { id }, data: { status: "WITHDRAWN" } });
  assert.equal((await fetch(url)).status, 403, "Retirada con copia en caché");
  assert.equal((await fetch(origin + id)).status, 404);
  console.log(
    "OK · objeto S3 privado, borrador, publicación, MISS, HIT y retirada",
  );
} finally {
  await db.work.deleteMany({ where: { id } });
  await db.$disconnect();
  await s3.send(new DeleteObjectCommand({ Bucket, Key }));
  s3.destroy();
}
