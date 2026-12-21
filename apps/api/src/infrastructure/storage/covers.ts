import { detectImageFormat } from "./image-format";
import {
  BadRequestException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  StreamableFile,
  NotFoundException,
} from "@nestjs/common";
import busboy = require("busboy");
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { IncomingMessage } from "node:http";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Bucket, storage, ensureBucket } from "./object-storage";

const MB = 1024 * 1024;
const maxCover = 10 * MB;
const COVER_MIME_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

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

export type CoverScope = "work" | "chapter";

export async function saveCoverBuffer(
  ownerId: string,
  buffer: Buffer,
  scope: CoverScope = "work",
): Promise<{ key: string; mimeType: string }> {
  if (!buffer.length) {
    throw new BadRequestException("La portada está vacía.");
  }
  if (buffer.length > maxCover) {
    throw new PayloadTooLargeException("La portada supera el máximo de 10 MB.");
  }
  const detected = detectImageFormat(buffer);
  if (!detected) {
    throw new BadRequestException(
      "Formato de portada no válido. Usa JPEG, PNG o WebP.",
    );
  }
  const key =
    scope === "chapter"
      ? `covers/chapters/${ownerId}/${randomUUID()}.${detected.ext}`
      : `covers/${ownerId}/${randomUUID()}.${detected.ext}`;
  try {
    await ensureBucket();
    await storage().send(
      new PutObjectCommand({
        Bucket,
        Key: key,
        Body: buffer,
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

export async function saveCover(
  ownerId: string,
  req: IncomingMessage,
  scope: CoverScope = "work",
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
  return saveCoverBuffer(ownerId, fileBuffer, scope);
}

export async function saveChapterCover(
  chapterId: string,
  req: IncomingMessage,
): Promise<{ key: string; mimeType: string }> {
  return saveCover(chapterId, req, "chapter");
}
