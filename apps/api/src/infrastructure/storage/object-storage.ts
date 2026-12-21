import {
  ServiceUnavailableException,
  StreamableFile,
  NotFoundException,
} from "@nestjs/common";
import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Readable } from "node:stream";

export const Bucket = process.env.S3_BUCKET;
let client: S3Client | undefined;
export function storage() {
  const { S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY } = process.env;
  if (!Bucket || !S3_ENDPOINT || !S3_ACCESS_KEY || !S3_SECRET_KEY)
    throw new ServiceUnavailableException(
      "Falta configurar el almacenamiento.",
    );
  return (client ??= new S3Client({
    region: "us-east-1",
    endpoint: S3_ENDPOINT,
    forcePathStyle: true,
    credentials: { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY },
  }));
}
export async function checkBucket() {
  await storage().send(new HeadBucketCommand({ Bucket }), {
    abortSignal: AbortSignal.timeout(2000),
  });
}
export async function ensureBucket() {
  const s3 = storage();
  try {
    await s3.send(new HeadBucketCommand({ Bucket }));
  } catch (error) {
    if (
      (error as { name?: string }).name !== "NotFound" ||
      process.env.NODE_ENV === "production"
    )
      throw error;
    try {
      await s3.send(new CreateBucketCommand({ Bucket }));
    } catch {
      await s3.send(new HeadBucketCommand({ Bucket }));
    }
  }
}
export async function discardFiles(files: { key: string }[]) {
  for (const { key } of files)
    await storage()
      .send(new DeleteObjectCommand({ Bucket, Key: key }))
      .catch(() => console.error("No se pudo retirar un original temporal."));
}
export async function copyObject(sourceKey: string, destinationKey: string) {
  await storage().send(
    new CopyObjectCommand({
      Bucket,
      CopySource: `${Bucket}/${sourceKey.split("/").map(encodeURIComponent).join("/")}`,
      Key: destinationKey,
    }),
  );
}
export async function openPage(key: string): Promise<StreamableFile> {
  try {
    const { Body, ContentLength } = await storage().send(
      new GetObjectCommand({ Bucket, Key: key }),
    );
    if (!(Body instanceof Readable)) throw new Error();
    return new StreamableFile(Body, {
      type: "image/webp",
      length: ContentLength,
    });
  } catch (error) {
    if ((error as { name?: string }).name === "NoSuchKey")
      throw new NotFoundException("La página no está disponible.");
    throw new ServiceUnavailableException("No se pudo leer la página.");
  }
}
