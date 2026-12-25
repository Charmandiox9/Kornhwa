import {
  BadRequestException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from "@nestjs/common";
import busboy = require("busboy");
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IncomingMessage } from "node:http";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  Bucket,
  storage,
  ensureBucket,
  discardFiles,
} from "../../infrastructure/storage/object-storage";
import { extractWorkZipChapters, extractZipImages } from "./archive";

type Source = { key: string; name: string };
type Batch = { files: Source[]; kind: "pdf" | "images" };
export type WorkZipChapterBatch = {
  folder: string;
  number: string;
  files: Source[];
};
const MB = 1024 * 1024;
const max = 150 * MB;
const UPLOAD_CONCURRENCY = 6;
// Keep the request bounded even for chunked multipart bodies. Files are staged on
// disk with opaque names, then streamed to S3 only after validating the whole batch.
async function parse(req: IncomingMessage, dir: string): Promise<Batch> {
  const files: Source[] = [];
  let kind: Batch["kind"] = "images";
  let archive = false;
  let bytes = 0,
    wireBytes = 0;
  const writes: Promise<void>[] = [];
  let invalid: Error | undefined;
  const limitError = () =>
    new PayloadTooLargeException(
      "Máximo 150 MB, 450 páginas y 25 MB por imagen.",
    );
  if (Number(req.headers["content-length"]) > max + MB) throw limitError();
  let parser: ReturnType<typeof busboy>;
  try {
    parser = busboy({
      headers: req.headers,
      defParamCharset: "utf8",
      limits: { files: 450, fields: 0, fileSize: max + 1 },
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
    const zip = /\.(cbz|zip)$/i.test(name);
    if (
      field !== "files" ||
      name.length > 240 ||
      !name ||
      (!pdf && !zip && !/\.(jpe?g|png|webp)$/i.test(name)) ||
      (files.length && (kind === "pdf" || archive || pdf || zip))
    ) {
      invalid = new BadRequestException(
        "Elige un PDF, un archivo CBZ/ZIP o un lote de JPG, PNG o WebP.",
      );
      stream.resume();
      return;
    }
    if (pdf) kind = "pdf";
    if (zip) archive = true;
    const key = "originals/" + randomUUID() + "/" + files.length;
    const path = join(dir, String(files.length));
    files.push({ key, name });
    let size = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        bytes += chunk.length;
        if (size > (pdf || zip ? max : 25 * MB) || bytes > max)
          invalid = limitError();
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
  if (archive) {
    const archivePath = join(dir, "0");
    const archiveBuffer = await readFile(archivePath);
    await rm(archivePath, { force: true });
    const extracted = extractZipImages(archiveBuffer);
    const extractedFiles: Source[] = [];
    for (let i = 0; i < extracted.length; i++) {
      const item = extracted[i]!;
      await writeFile(join(dir, String(i)), item.data, { flag: "wx" });
      extractedFiles.push({
        key: "originals/" + randomUUID() + "/" + i,
        name: item.name,
      });
    }
    return { files: extractedFiles, kind: "images" };
  }
  return { files, kind };
}
async function uploadWithConcurrency(
  files: Source[],
  dir: string,
  concurrency: number,
): Promise<void> {
  let nextIndex = 0;
  let aborted = false;
  let firstError: unknown;
  const worker = async () => {
    while (!aborted) {
      const i = nextIndex++;
      if (i >= files.length) return;
      const file = files[i]!;
      const filePath = join(dir, String(i));
      try {
        const { size } = await stat(filePath);
        await storage().send(
          new PutObjectCommand({
            Bucket,
            Key: file.key,
            Body: createReadStream(filePath),
            ContentLength: size,
            ContentType: "application/octet-stream",
          }),
        );
      } catch (error) {
        if (!aborted) {
          aborted = true;
          firstError = error;
        }
        return;
      }
    }
  };
  const count = Math.min(concurrency, files.length);
  await Promise.all(Array.from({ length: count }, () => worker()));
  if (aborted) throw firstError;
}

export async function receiveFiles(req: IncomingMessage): Promise<Batch> {
  const dir = await mkdtemp(join(tmpdir(), "kornhwa-import-"));
  try {
    const batch = await parse(req, dir);
    try {
      await ensureBucket();
      await uploadWithConcurrency(batch.files, dir, UPLOAD_CONCURRENCY);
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

const WORK_ZIP_MAX_BYTES = 500 * MB;

export async function receiveWorkZip(
  req: IncomingMessage,
): Promise<WorkZipChapterBatch[]> {
  const dir = await mkdtemp(join(tmpdir(), "kornhwa-work-zip-"));
  const uploadedFiles: Source[] = [];
  try {
    const limitError = () =>
      new PayloadTooLargeException(
        "El archivo ZIP no puede superar los 500 MB.",
      );
    if (Number(req.headers["content-length"]) > WORK_ZIP_MAX_BYTES + MB) {
      throw limitError();
    }
    let parser: ReturnType<typeof busboy>;
    try {
      parser = busboy({
        headers: req.headers,
        defParamCharset: "utf8",
        limits: { files: 1, fields: 0, fileSize: WORK_ZIP_MAX_BYTES + 1 },
      });
    } catch {
      throw new BadRequestException("Se esperaba una carga multipart.");
    }
    let invalid: Error | undefined;
    let fileCount = 0;
    let wireBytes = 0;
    let archiveSize = 0;
    const archivePath = join(dir, "work.zip");
    const writes: Promise<void>[] = [];
    parser.on("fieldsLimit", () => {
      invalid = new BadRequestException("Solo se acepta el campo file o files.");
    });
    parser.on("filesLimit", () => {
      invalid = new BadRequestException("Sube un único archivo ZIP.");
    });
    parser.on("file", (field, stream, { filename }) => {
      const name = filename?.normalize("NFC") || "";
      if (
        (field !== "file" && field !== "files") ||
        !name ||
        !/\.zip$/i.test(name) ||
        fileCount > 0
      ) {
        invalid = new BadRequestException(
          "Selecciona un único archivo .zip de obra completa.",
        );
        stream.resume();
        return;
      }
      fileCount += 1;
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          archiveSize += chunk.length;
          if (archiveSize > WORK_ZIP_MAX_BYTES) invalid = limitError();
          done(null, invalid ? undefined : chunk);
        },
      });
      stream.on("limit", () => {
        invalid = limitError();
      });
      writes.push(
        pipeline(stream, meter, createWriteStream(archivePath, { flags: "wx" }))
          .then(() => {
            if (!archiveSize) {
              invalid = new BadRequestException("El archivo ZIP está vacío.");
            }
          })
          .catch(() => {
            invalid = new BadRequestException("La carga se interrumpió.");
          }),
      );
    });
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        wireBytes += chunk.length;
        if (wireBytes > WORK_ZIP_MAX_BYTES + MB) done(limitError());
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
    if (!fileCount) {
      throw new BadRequestException("Selecciona un archivo .zip.");
    }

    const archiveBuffer = await readFile(archivePath);
    await rm(archivePath, { force: true });
    const chapters = extractWorkZipChapters(archiveBuffer);

    const batches: WorkZipChapterBatch[] = [];
    let fileIndex = 0;
    for (const chapter of chapters) {
      const batchId = randomUUID();
      const chapterFiles: Source[] = [];
      for (let i = 0; i < chapter.images.length; i += 1) {
        const image = chapter.images[i]!;
        const diskPath = join(dir, String(fileIndex));
        await writeFile(diskPath, image.data, { flag: "wx" });
        const source: Source = {
          key: `originals/${batchId}/${i}`,
          name: image.name,
        };
        chapterFiles.push(source);
        uploadedFiles.push(source);
        fileIndex += 1;
      }
      batches.push({
        folder: chapter.folder,
        number: chapter.number,
        files: chapterFiles,
      });
    }

    try {
      await ensureBucket();
      await uploadWithConcurrency(uploadedFiles, dir, UPLOAD_CONCURRENCY);
      return batches;
    } catch {
      await discardFiles(uploadedFiles);
      throw new ServiceUnavailableException(
        "No se pudo guardar el lote del ZIP. Vuelve a intentarlo.",
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
