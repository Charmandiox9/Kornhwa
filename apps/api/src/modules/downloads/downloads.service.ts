import {
  Injectable,
  ForbiddenException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { crc32 } from "node:zlib";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { openPage } from "../../infrastructure/storage/object-storage";
import {
  ZipEntryMeta,
  consumeStream,
  dosTimestamp,
  buildLocalHeader,
  buildCentralHeader,
  buildEndOfCentralDir,
  writeChunk,
  sanitizeSlug,
  sanitizeNumber,
} from "./zip";

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;

@Injectable()
export class DownloadsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  async downloadChapter(
    headers: Record<string, string | string[] | undefined>,
    chapterId: string,
    res: ServerResponse,
  ): Promise<void> {
    const session = await this.auth.getSession(headers);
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
