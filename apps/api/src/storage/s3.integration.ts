import { randomUUID } from "node:crypto";
import {
  AbortMultipartUploadCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteBucketCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";

const endpoint = process.env.S3_ENDPOINT ?? "http://127.0.0.1:8333";
const bucket = `kornhwa-test-${randomUUID()}`;
const client = new S3Client({
  endpoint,
  region: "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY ?? "kornhwa-local-access",
    secretAccessKey: process.env.S3_SECRET_KEY ?? "local-secret-change-me",
  },
});

async function bodyText(body: unknown): Promise<string> {
  if (!body || typeof body !== "object" || !("transformToString" in body)) {
    throw new Error("S3 devolvió un cuerpo no legible");
  }
  return (
    body as { transformToString: () => Promise<string> }
  ).transformToString();
}

async function main(): Promise<void> {
  const suffix = randomUUID();
  const key = `integration/${suffix}.txt`;
  const multipartKey = `integration/${suffix}-multipart.bin`;
  const abortKey = `integration/${suffix}-abort.bin`;
  let createdBucket = false;
  let multipartUploadId: string | undefined;
  let abortUploadId: string | undefined;
  try {
    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
      createdBucket = true;
    } catch (error) {
      if ((error as { name?: string }).name !== "BucketAlreadyOwnedByYou")
        throw error;
    }
    const payload = "kornhwa-private-s3-integration";
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: payload,
        ContentType: "text/plain",
      }),
    );
    const anonymousResponse = await fetch(`${endpoint}/${bucket}/${key}`);
    if (anonymousResponse.status !== 403) {
      throw new Error(
        `Lectura anónima devolvió HTTP ${anonymousResponse.status}`,
      );
    }
    const head = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (head.ContentLength !== Buffer.byteLength(payload))
      throw new Error("HeadObject bytes incorrectos");
    const got = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    if ((await bodyText(got.Body)) !== payload)
      throw new Error("GetObject no coincide");
    const ranged = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key, Range: "bytes=0-6" }),
    );
    if ((await bodyText(ranged.Body)) !== payload.slice(0, 7))
      throw new Error("GetObject Range incorrecto");
    const listed = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: key }),
    );
    if (!listed.Contents?.some((item) => item.Key === key))
      throw new Error("Objeto ausente en listado autenticado");

    const mp = await client.send(
      new CreateMultipartUploadCommand({ Bucket: bucket, Key: multipartKey }),
    );
    multipartUploadId = mp.UploadId;
    if (!multipartUploadId) throw new Error("No se obtuvo UploadId");
    const part = Buffer.alloc(5 * 1024 * 1024, 0x6b);
    const uploaded = await client.send(
      new UploadPartCommand({
        Bucket: bucket,
        Key: multipartKey,
        UploadId: multipartUploadId,
        PartNumber: 1,
        Body: part,
      }),
    );
    if (!uploaded.ETag) throw new Error("Multipart sin ETag");
    await client.send(
      new AbortMultipartUploadCommand({
        Bucket: bucket,
        Key: multipartKey,
        UploadId: multipartUploadId,
      }),
    );
    multipartUploadId = undefined;
    const abortMp = await client.send(
      new CreateMultipartUploadCommand({ Bucket: bucket, Key: abortKey }),
    );
    abortUploadId = abortMp.UploadId;
    if (!abortUploadId) throw new Error("No se obtuvo UploadId para abort");
    await client.send(
      new AbortMultipartUploadCommand({
        Bucket: bucket,
        Key: abortKey,
        UploadId: abortUploadId,
      }),
    );
    abortUploadId = undefined;

    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    try {
      await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      throw new Error("DeleteObject no eliminó el objeto");
    } catch (error) {
      if ((error as { name?: string }).name === "Error") throw error;
      const status = (error as { $metadata?: { httpStatusCode?: number } })
        .$metadata?.httpStatusCode;
      if (status !== 404)
        throw new Error(
          `HeadObject tras borrar devolvió HTTP ${status ?? "desconocido"}`,
        );
    }
    console.log(
      `S3 OK: put/head/get/range/list/delete y multipart abort en ${endpoint}`,
    );
  } finally {
    if (multipartUploadId)
      await client
        .send(
          new AbortMultipartUploadCommand({
            Bucket: bucket,
            Key: multipartKey,
            UploadId: multipartUploadId,
          }),
        )
        .catch(() => undefined);
    if (abortUploadId)
      await client
        .send(
          new AbortMultipartUploadCommand({
            Bucket: bucket,
            Key: abortKey,
            UploadId: abortUploadId,
          }),
        )
        .catch(() => undefined);
    await client
      .send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
      .catch(() => undefined);
    if (createdBucket)
      await client
        .send(new DeleteBucketCommand({ Bucket: bucket }))
        .catch(() => undefined);
    client.destroy();
  }
}

void main().catch((error: unknown) => {
  console.error("S3 integration failed:", error);
  process.exitCode = 1;
});
