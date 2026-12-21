import {
  BadRequestException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  StreamableFile,
  NotFoundException,
} from "@nestjs/common";
import busboy = require("busboy");
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IncomingMessage } from "node:http";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

type Source = { key: string; name: string };
type Batch = { files: Source[]; kind: "pdf" | "images" };
const MB = 1024 * 1024;
const max = 150 * MB;
const Bucket = process.env.S3_BUCKET;
let client: S3Client | undefined;
function storage() {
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
async function ensureBucket() {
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

// Keep the request bounded even for chunked multipart bodies. Files are staged on
// disk with opaque names, then streamed to S3 only after validating the whole batch.
async function parse(req: IncomingMessage, dir: string): Promise<Batch> {
  const files: Source[] = [];
  let kind: Batch["kind"] = "images";
  let bytes = 0,
    wireBytes = 0;
  const writes: Promise<void>[] = [];
  let invalid: Error | undefined;
  const limitError = () =>
    new PayloadTooLargeException(
      "Máximo 150 MB, 200 páginas y 15 MB por imagen.",
    );
  if (Number(req.headers["content-length"]) > max + MB) throw limitError();
  let parser: ReturnType<typeof busboy>;
  try {
    parser = busboy({
      headers: req.headers,
      defParamCharset: "utf8",
      limits: { files: 200, fields: 0, fileSize: max + 1 },
    });
  } catch {
    throw new BadRequestException("Se esperaba una carga multipart.");
  }
  parser.on("fieldsLimit", () => {
    invalid = new BadRequestException("Solo se acepta el campo files.");
  });
  parser.on("filesLimit", () => {
    invalid = limitError();
  });
  parser.on("file", (field, stream, { filename }) => {
    const name = filename?.normalize("NFC") || "";
    const pdf = /\.pdf$/i.test(name);
    if (
      field !== "files" ||
      name.length > 240 ||
      !name ||
      (!pdf && !/\.(jpe?g|png|webp)$/i.test(name)) ||
      (files.length && (kind === "pdf" || pdf))
    ) {
      invalid = new BadRequestException(
        "Elige un PDF o un lote de JPG, PNG o WebP.",
      );
      stream.resume();
      return;
    }
    if (pdf) kind = "pdf";
    const key = "originals/" + randomUUID() + "/" + files.length;
    const path = join(dir, String(files.length));
    files.push({ key, name });
    let size = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        bytes += chunk.length;
        if (size > (pdf ? max : 15 * MB) || bytes > max) invalid = limitError();
        done(null, invalid ? undefined : chunk);
      },
    });
    stream.on("limit", () => {
      invalid = limitError();
    });
    writes.push(
      pipeline(stream, meter, createWriteStream(path, { flags: "wx" }))
        .then(() => {
          if (!size)
            invalid = new BadRequestException(
              "El lote contiene un archivo vacío.",
            );
        })
        .catch(() => {
          invalid = new BadRequestException("La carga se interrumpió.");
        }),
    );
  });
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      wireBytes += chunk.length;
      if (wireBytes > max + MB) done(limitError());
      else done(null, chunk);
    },
  });
  try {
    await pipeline(req, meter, parser);
  } catch (error) {
    throw error instanceof PayloadTooLargeException
      ? error
      : new BadRequestException("La carga está incompleta.");
  } finally {
    await Promise.all(writes);
  }
  if (invalid) throw invalid;
  if (!files.length)
    throw new BadRequestException("Selecciona al menos un archivo.");
  return { files, kind };
}
export async function receiveFiles(req: IncomingMessage): Promise<Batch> {
  const dir = await mkdtemp(join(tmpdir(), "kornhwa-import-"));
  try {
    const batch = await parse(req, dir);
    try {
      await ensureBucket();
      for (const [i, file] of batch.files.entries()) {
        await storage().send(
          new PutObjectCommand({
            Bucket,
            Key: file.key,
            Body: createReadStream(join(dir, String(i))),
            ContentType: "application/octet-stream",
          }),
        );
      }
      return batch;
    } catch {
      await discardFiles(batch.files);
      throw new ServiceUnavailableException(
        "No se pudo guardar el lote. Vuelve a intentarlo.",
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
