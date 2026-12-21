import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpException,
  NotFoundException,
  Param,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { crc32 } from "node:zlib";
import { auth } from "./auth";
import { DatabaseService } from "./database.service";
import { openPage } from "./studio-storage";

type ZipEntryMeta = {
  name: string;
  crc: number;
  size: number;
  offset: number;
};

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;

function toRequestHeaders(
  headers: Record<string, string | string[] | undefined>,
): globalThis.Headers {
  const result = new globalThis.Headers();
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) {
      result.set(key, Array.isArray(value) ? value.join(", ") : value);
    }
  }
  return result;
}

async function consumeStream(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function dosTimestamp(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getUTCFullYear());
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  return { dosTime, dosDate };
}

function buildLocalHeader(
  nameBytes: Buffer,
  crc: number,
  size: number,
  dosTime: number,
  dosDate: number,
): Buffer {
  const localHeader = Buffer.allocUnsafe(30 + nameBytes.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0x0800, 6);
  localHeader.writeUInt16LE(0, 8);
  localHeader.writeUInt16LE(dosTime, 10);
  localHeader.writeUInt16LE(dosDate, 12);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(size, 18);
  localHeader.writeUInt32LE(size, 22);
  localHeader.writeUInt16LE(nameBytes.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBytes.copy(localHeader, 30);
  return localHeader;
}

function buildCentralHeader(
  entry: ZipEntryMeta,
  dosTime: number,
  dosDate: number,
): Buffer {
  const nameBytes = Buffer.from(entry.name, "utf8");
  const centralHeader = Buffer.allocUnsafe(46 + nameBytes.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0x0800, 8);
  centralHeader.writeUInt16LE(0, 10);
  centralHeader.writeUInt16LE(dosTime, 12);
  centralHeader.writeUInt16LE(dosDate, 14);
  centralHeader.writeUInt32LE(entry.crc, 16);
  centralHeader.writeUInt32LE(entry.size, 20);
  centralHeader.writeUInt32LE(entry.size, 24);
  centralHeader.writeUInt16LE(nameBytes.length, 28);
  centralHeader.writeUInt16LE(0, 30);
  centralHeader.writeUInt16LE(0, 32);
  centralHeader.writeUInt16LE(0, 34);
  centralHeader.writeUInt16LE(0, 36);
  centralHeader.writeUInt32LE(0, 38);
  centralHeader.writeUInt32LE(entry.offset, 42);
  nameBytes.copy(centralHeader, 46);
  return centralHeader;
}

function buildEndOfCentralDir(
  entryCount: number,
  centralDirSize: number,
  centralDirOffset: number,
): Buffer {
  const endOfCentralDir = Buffer.allocUnsafe(22);
  endOfCentralDir.writeUInt32LE(0x06054b50, 0);
  endOfCentralDir.writeUInt16LE(0, 4);
  endOfCentralDir.writeUInt16LE(0, 6);
  endOfCentralDir.writeUInt16LE(entryCount, 8);
  endOfCentralDir.writeUInt16LE(entryCount, 10);
  endOfCentralDir.writeUInt32LE(centralDirSize, 12);
  endOfCentralDir.writeUInt32LE(centralDirOffset, 16);
  endOfCentralDir.writeUInt16LE(0, 20);
  return endOfCentralDir;
}

async function writeChunk(res: ServerResponse, chunk: Buffer): Promise<void> {
  if (res.destroyed || res.writableEnded) {
    throw new Error(
      "La respuesta HTTP se cerró antes de completar la descarga.",
    );
  }
  if (res.write(chunk)) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      res.off("drain", onDrain);
      res.off("close", onClose);
      res.off("error", onError);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new Error("El cliente cerró la conexión."));
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    res.once("drain", onDrain);
    res.once("close", onClose);
    res.once("error", onError);
  });
}

function sanitizeSlug(slug: string): string {
  const cleaned = slug
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || "obra";
}

function sanitizeNumber(numberText: string): string {
  const cleaned = numberText.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 30);
  return cleaned || "0";
}

@Controller("downloads")
export class DownloadsController {
  constructor(private readonly db: DatabaseService) {}

  @Get("chapters/:chapterId")
  async downloadChapter(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("chapterId") chapterId: string,
    @Res() res: ServerResponse,
  ): Promise<void> {
    const session = await auth.api.getSession({
      headers: toRequestHeaders(headers),
    });
    if (!session) {
      throw new UnauthorizedException(
        "Inicia sesión para descargar capítulos.",
      );
    }

    if (!idPattern.test(chapterId)) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }

    const chapter = await this.db.chapter.findUnique({
      where: { id: chapterId },
      select: {
        id: true,
        number: true,
        status: true,
        work: {
          select: {
            id: true,
            slug: true,
            status: true,
            downloadsEnabled: true,
          },
        },
        currentRevision: {
          select: {
            id: true,
            chapterId: true,
            status: true,
            pageCount: true,
            pages: {
              orderBy: { position: "asc" },
              select: { objectKey: true },
            },
          },
        },
      },
    });

    if (
      !chapter ||
      chapter.status !== "PUBLISHED" ||
      chapter.work.status === "DRAFT" ||
      chapter.work.status === "WITHDRAWN" ||
      !chapter.currentRevision ||
      chapter.currentRevision.status !== "PUBLISHED" ||
      chapter.currentRevision.pageCount <= 0 ||
      chapter.currentRevision.chapterId !== chapterId ||
      chapter.currentRevision.pages.length === 0
    ) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }

    if (chapter.work.downloadsEnabled !== true) {
      throw new ForbiddenException(
        "Las descargas están deshabilitadas para esta obra.",
      );
    }

    const filename = `${sanitizeSlug(chapter.work.slug)}-cap-${sanitizeNumber(chapter.number.toString())}.zip`;
    const { dosTime, dosDate } = dosTimestamp(new Date());
    const entries: ZipEntryMeta[] = [];
    let offset = 0;
    let started = false;

    try {
      for (const [index, page] of chapter.currentRevision.pages.entries()) {
        const streamable = await openPage(page.objectKey);
        const data = await consumeStream(streamable.getStream());

        if (!started) {
          started = true;
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/zip");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="${filename}"`,
          );
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("X-Content-Type-Options", "nosniff");
        }

        const name = `${String(index + 1).padStart(3, "0")}.webp`;
        const nameBytes = Buffer.from(name, "utf8");
        const size = data.length;
        const crc = crc32(data) >>> 0;
        const localHeader = buildLocalHeader(
          nameBytes,
          crc,
          size,
          dosTime,
          dosDate,
        );

        await writeChunk(res, localHeader);
        await writeChunk(res, data);

        entries.push({ name, crc, size, offset });
        offset += localHeader.length + size;
      }

      let centralDirSize = 0;
      for (const entry of entries) {
        const centralHeader = buildCentralHeader(entry, dosTime, dosDate);
        centralDirSize += centralHeader.length;
        await writeChunk(res, centralHeader);
      }

      const endOfCentralDir = buildEndOfCentralDir(
        entries.length,
        centralDirSize,
        offset,
      );
      await writeChunk(res, endOfCentralDir);

      await this.db.auditEvent.create({
        data: {
          actorId: session.user.id,
          action: "CHAPTER_DOWNLOADED",
          subjectType: "CHAPTER",
          subjectId: chapterId,
          metadata: {
            workId: chapter.work.id,
            pageCount: entries.length,
          },
        },
      });

      if (!res.writableEnded) {
        res.end();
      }
    } catch (error) {
      if (!started) {
        if (error instanceof HttpException) throw error;
        throw new ServiceUnavailableException("No se pudo leer la página.");
      }
      if (!res.destroyed) {
        if (res.headersSent) {
          res.destroy();
        } else if (!res.writableEnded) {
          res.statusCode = 503;
          res.end();
        }
      }
    }
  }
}
