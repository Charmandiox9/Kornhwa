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
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IncomingMessage } from "node:http";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { inflateRawSync } from "node:zlib";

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
export async function checkBucket() {
  await storage().send(new HeadBucketCommand({ Bucket }), {
    abortSignal: AbortSignal.timeout(2000),
  });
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

const maxCover = 10 * MB;
const COVER_MIME_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

function detectCoverFormat(
  buf: Buffer,
): { ext: "jpg" | "png" | "webp"; mimeType: string } | null {
  if (
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  ) {
    return { ext: "jpg", mimeType: "image/jpeg" };
  }
  if (
    buf.length >= 4 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { ext: "png", mimeType: "image/png" };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", mimeType: "image/webp" };
  }
  return null;
}

function inferCoverMimeType(key: string, contentType?: string): string {
  if (contentType && COVER_MIME_TYPES.has(contentType)) {
    return contentType;
  }
  const lower = key.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  return "image/webp";
}

export async function openCover(key: string): Promise<StreamableFile> {
  try {
    const { Body, ContentLength, ContentType } = await storage().send(
      new GetObjectCommand({ Bucket, Key: key }),
    );
    if (!(Body instanceof Readable)) throw new Error();
    return new StreamableFile(Body, {
      type: inferCoverMimeType(key, ContentType),
      length: ContentLength,
    });
  } catch (error) {
    if ((error as { name?: string }).name === "NoSuchKey")
      throw new NotFoundException("La portada no está disponible.");
    throw new ServiceUnavailableException("No se pudo leer la portada.");
  }
}

export async function saveCover(
  workId: string,
  req: IncomingMessage,
): Promise<{ key: string; mimeType: string }> {
  const limitError = () =>
    new PayloadTooLargeException("La portada supera el máximo de 10 MB.");
  if (Number(req.headers["content-length"]) > maxCover + MB) throw limitError();
  let parser: ReturnType<typeof busboy>;
  try {
    parser = busboy({
      headers: req.headers,
      defParamCharset: "utf8",
      limits: { files: 1, fields: 0, fileSize: maxCover + 1 },
    });
  } catch {
    throw new BadRequestException("Se esperaba una carga multipart.");
  }
  let invalid: Error | undefined;
  let fileBuffer: Buffer | undefined;
  let fileSeen = false;
  let wireBytes = 0;
  const reads: Promise<void>[] = [];
  parser.on("fieldsLimit", () => {
    invalid = new BadRequestException("Solo se acepta el archivo de portada.");
  });
  parser.on("filesLimit", () => {
    invalid = new BadRequestException("Solo se permite un archivo de portada.");
  });
  parser.on("file", (field, stream, { filename }) => {
    if (fileSeen) {
      invalid = new BadRequestException(
        "Solo se permite un archivo de portada.",
      );
      stream.resume();
      return;
    }
    fileSeen = true;
    const name = filename?.normalize("NFC") || "";
    if ((field !== "file" && field !== "files") || name.length > 240) {
      invalid = new BadRequestException(
        "Usa el campo file o files con una imagen válida.",
      );
      stream.resume();
      return;
    }
    let size = 0;
    const chunks: Buffer[] = [];
    stream.on("limit", () => {
      invalid = limitError();
    });
    reads.push(
      new Promise<void>((resolve) => {
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxCover) {
            invalid = limitError();
            return;
          }
          if (!invalid) chunks.push(chunk);
        });
        stream.on("end", () => {
          if (!size && !invalid) {
            invalid = new BadRequestException(
              "El archivo de portada está vacío.",
            );
          } else if (!invalid) {
            fileBuffer = Buffer.concat(chunks);
          }
          resolve();
        });
        stream.on("error", () => {
          invalid = new BadRequestException("La carga se interrumpió.");
          resolve();
        });
      }),
    );
  });
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      wireBytes += chunk.length;
      if (wireBytes > maxCover + MB) done(limitError());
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
    await Promise.all(reads);
  }
  if (invalid) throw invalid;
  if (!fileBuffer)
    throw new BadRequestException("Selecciona una imagen de portada.");
  const detected = detectCoverFormat(fileBuffer);
  if (!detected)
    throw new BadRequestException(
      "Formato de portada no válido. Usa JPEG, PNG o WebP.",
    );
  const key = `covers/${workId}/${randomUUID()}.${detected.ext}`;
  try {
    await ensureBucket();
    await storage().send(
      new PutObjectCommand({
        Bucket,
        Key: key,
        Body: fileBuffer,
        ContentType: detected.mimeType,
      }),
    );
    return { key, mimeType: detected.mimeType };
  } catch {
    throw new ServiceUnavailableException(
      "No se pudo guardar la portada. Vuelve a intentarlo.",
    );
  }
}

const MAX_ZIP_PAGES = 200;
const MAX_ZIP_IMAGE_BYTES = 15 * MB;
const MAX_ZIP_TOTAL_BYTES = 150 * MB;
const naturalCollator = new Intl.Collator("es", {
  numeric: true,
  sensitivity: "base",
});

type ZipImageEntry = {
  sortKey: string;
  baseName: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

function decodeZipEntryName(nameBytes: Buffer, flags: number): string {
  if ((flags & 0x0800) !== 0) {
    return nameBytes.toString("utf8");
  }
  const utf8Candidate = nameBytes.toString("utf8");
  return Buffer.from(utf8Candidate, "utf8").equals(nameBytes)
    ? utf8Candidate
    : nameBytes.toString("latin1");
}

function findZipEocdOffset(buffer: Buffer): number {
  if (buffer.length < 22) {
    throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
  }
  const minOffset = Math.max(0, buffer.length - 22 - 0xffff);
  for (let pos = buffer.length - 22; pos >= minOffset; pos--) {
    if (buffer.readUInt32LE(pos) !== 0x06054b50) continue;
    const commentLen = buffer.readUInt16LE(pos + 20);
    if (pos + 22 + commentLen === buffer.length) {
      return pos;
    }
  }
  throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
}

export function extractZipImages(
  archiveBuffer: Buffer,
): Array<{ name: string; data: Buffer }> {
  const limitError = () =>
    new PayloadTooLargeException(
      "Máximo 150 MB, 200 páginas y 15 MB por imagen.",
    );
  const eocdOffset = findZipEocdOffset(archiveBuffer);
  const diskNumber = archiveBuffer.readUInt16LE(eocdOffset + 4);
  const cdDisk = archiveBuffer.readUInt16LE(eocdOffset + 6);
  const diskEntries = archiveBuffer.readUInt16LE(eocdOffset + 8);
  const totalEntries = archiveBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = archiveBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = archiveBuffer.readUInt32LE(eocdOffset + 16);

  if (diskNumber !== 0 || cdDisk !== 0 || diskEntries !== totalEntries) {
    throw new BadRequestException(
      "No se admiten archivos ZIP/CBZ multivolumen.",
    );
  }
  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new BadRequestException("El formato ZIP64 no está soportado.");
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
  }

  const entries: ZipImageEntry[] = [];
  let cursor = cdOffset;
  let declaredTotalBytes = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (
      cursor + 46 > cdOffset + cdSize ||
      archiveBuffer.readUInt32LE(cursor) !== 0x02014b50
    ) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }
    const versionMadeBy = archiveBuffer.readUInt16LE(cursor + 4);
    const flags = archiveBuffer.readUInt16LE(cursor + 8);
    const compressionMethod = archiveBuffer.readUInt16LE(cursor + 10);
    const compressedSize = archiveBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = archiveBuffer.readUInt32LE(cursor + 24);
    const fileNameLen = archiveBuffer.readUInt16LE(cursor + 28);
    const extraLen = archiveBuffer.readUInt16LE(cursor + 30);
    const commentLen = archiveBuffer.readUInt16LE(cursor + 32);
    const externalAttrs = archiveBuffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = archiveBuffer.readUInt32LE(cursor + 42);
    const recordEnd = cursor + 46 + fileNameLen + extraLen + commentLen;
    if (recordEnd > cdOffset + cdSize) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }

    const nameBytes = archiveBuffer.subarray(
      cursor + 46,
      cursor + 46 + fileNameLen,
    );
    const normalizedPath = decodeZipEntryName(nameBytes, flags).replace(
      /\\/g,
      "/",
    );
    cursor = recordEnd;

    if (
      normalizedPath.includes("\0") ||
      normalizedPath.startsWith("/") ||
      /^[a-zA-Z]:/.test(normalizedPath) ||
      normalizedPath.split("/").includes("..")
    ) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ contiene rutas no permitidas.",
      );
    }

    if (!normalizedPath || normalizedPath.endsWith("/")) {
      continue;
    }

    const cleanPath = normalizedPath.replace(/^(\.\/)+/, "");
    const segments = cleanPath
      .split("/")
      .filter((segment) => segment.length > 0 && segment !== ".");
    if (!segments.length) {
      continue;
    }
    if (
      segments.some(
        (segment) => segment === "__MACOSX" || segment.startsWith("."),
      )
    ) {
      continue;
    }

    const hostOs = versionMadeBy >> 8;
    if (
      (hostOs === 3 || hostOs === 19) &&
      ((externalAttrs >>> 16) & 0o170000) === 0o120000
    ) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ contiene enlaces no permitidos.",
      );
    }

    const baseName = segments[segments.length - 1]!.normalize("NFC");
    if (!/\.(jpe?g|png|webp)$/i.test(baseName)) {
      continue;
    }

    if ((flags & 0x0041) !== 0) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ está encriptado y no se puede procesar.",
      );
    }
    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ usa un método de compresión no soportado.",
      );
    }
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new BadRequestException("El formato ZIP64 no está soportado.");
    }

    if (entries.length >= MAX_ZIP_PAGES) {
      throw limitError();
    }
    if (uncompressedSize === 0) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ contiene una imagen vacía.",
      );
    }
    if (uncompressedSize > MAX_ZIP_IMAGE_BYTES) {
      throw limitError();
    }
    declaredTotalBytes += uncompressedSize;
    if (declaredTotalBytes > MAX_ZIP_TOTAL_BYTES) {
      throw limitError();
    }

    entries.push({
      sortKey: segments.join("/").normalize("NFC"),
      baseName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  if (!entries.length) {
    throw new BadRequestException(
      "El archivo ZIP/CBZ no contiene imágenes válidas.",
    );
  }

  entries.sort((a, b) => naturalCollator.compare(a.sortKey, b.sortKey));

  let actualTotalBytes = 0;
  const extracted: Array<{ name: string; data: Buffer }> = [];

  for (const entry of entries) {
    if (
      entry.localHeaderOffset + 30 > cdOffset ||
      archiveBuffer.readUInt32LE(entry.localHeaderOffset) !== 0x04034b50
    ) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }
    const lfhFlags = archiveBuffer.readUInt16LE(entry.localHeaderOffset + 6);
    const lfhMethod = archiveBuffer.readUInt16LE(entry.localHeaderOffset + 8);
    if ((lfhFlags & 0x0041) !== 0) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ está encriptado y no se puede procesar.",
      );
    }
    if (lfhMethod !== entry.compressionMethod) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }
    const lfhNameLen = archiveBuffer.readUInt16LE(entry.localHeaderOffset + 26);
    const lfhExtraLen = archiveBuffer.readUInt16LE(
      entry.localHeaderOffset + 28,
    );
    const dataStart = entry.localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataStart > dataEnd || dataEnd > cdOffset) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }

    const compressedSlice = archiveBuffer.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (entry.compressionMethod === 0) {
      if (entry.compressedSize !== entry.uncompressedSize) {
        throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
      }
      data = Buffer.from(compressedSlice);
    } else {
      try {
        data = inflateRawSync(compressedSlice, {
          maxOutputLength: MAX_ZIP_IMAGE_BYTES,
        });
      } catch (error) {
        if ((error as { code?: string })?.code === "ERR_BUFFER_TOO_LARGE") {
          throw limitError();
        }
        throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
      }
    }

    if (data.length === 0 || data.length !== entry.uncompressedSize) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }
    if (data.length > MAX_ZIP_IMAGE_BYTES) {
      throw limitError();
    }
    actualTotalBytes += data.length;
    if (actualTotalBytes > MAX_ZIP_TOTAL_BYTES) {
      throw limitError();
    }
    if (!detectCoverFormat(data)) {
      throw new BadRequestException(
        `La imagen "${entry.baseName}" del archivo ZIP/CBZ no es válida.`,
      );
    }

    extracted.push({ name: entry.sortKey, data });
  }

  return extracted;
}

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
        if (size > (pdf || zip ? max : 15 * MB) || bytes > max)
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
