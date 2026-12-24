import {
  Injectable,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { ServerResponse } from "node:http";
import type { Readable } from "node:stream";
import { crc32 } from "node:zlib";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { openPage } from "../../infrastructure/storage/object-storage";
import {
  ZipEntryMeta,
  ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
  dosTimestamp,
  buildLocalHeader,
  buildDataDescriptor,
  buildCentralHeader,
  buildEndOfCentralDir,
  writeChunk,
  sanitizeSlug,
  sanitizeNumber,
} from "./zip";

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const MAX_CONCURRENT_GLOBAL = Math.max(
  1,
  Number(process.env.DOWNLOAD_MAX_CONCURRENT_GLOBAL ?? 10),
);
const MAX_CONCURRENT_PER_USER = Math.max(
  1,
  Number(process.env.DOWNLOAD_MAX_CONCURRENT_PER_USER ?? 2),
);

@Injectable()
export class DownloadsService {
  private activeGlobal = 0;
  private readonly activeByUser = new Map<string, number>();

  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  private async canBypassDownloadFlag(
    userId: string,
    workId: string,
  ): Promise<boolean> {
    const roles = await this.db.userRole.findMany({
      where: { userId },
      select: { role: true },
    });
    if (roles.some((r) => r.role === "ADMIN")) return true;
    if (!roles.some((r) => r.role === "PUBLISHER")) return false;
    const assignment = await this.db.workAssignment.findUnique({
      where: { workId_userId: { workId, userId } },
      select: { workId: true },
    });
    return Boolean(assignment);
  }

  private acquireSlot(userId: string): () => void {
    const userCount = this.activeByUser.get(userId) ?? 0;
    if (
      this.activeGlobal >= MAX_CONCURRENT_GLOBAL ||
      userCount >= MAX_CONCURRENT_PER_USER
    ) {
      throw new HttpException(
        "Demasiadas descargas simultáneas. Intenta de nuevo en unos segundos.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.activeGlobal += 1;
    this.activeByUser.set(userId, userCount + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeGlobal = Math.max(0, this.activeGlobal - 1);
      const current = this.activeByUser.get(userId) ?? 1;
      if (current <= 1) {
        this.activeByUser.delete(userId);
      } else {
        this.activeByUser.set(userId, current - 1);
      }
    };
  }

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

    if (
      chapter.work.downloadsEnabled !== true &&
      !(await this.canBypassDownloadFlag(session.user.id, chapter.work.id))
    ) {
      throw new ForbiddenException(
        "Las descargas están deshabilitadas para esta obra.",
      );
    }

    const filename = `${sanitizeSlug(chapter.work.slug)}-cap-${sanitizeNumber(chapter.number.toString())}.zip`;
    const pages = chapter.currentRevision.pages.map((page, index) => ({
      name: `${String(index + 1).padStart(3, "0")}.webp`,
      objectKey: page.objectKey,
    }));

    await this.streamZip(res, session.user.id, filename, pages, (pageCount) =>
      this.db.auditEvent.create({
        data: {
          actorId: session.user.id,
          action: "CHAPTER_DOWNLOADED",
          subjectType: "CHAPTER",
          subjectId: chapterId,
          metadata: {
            workId: chapter.work.id,
            pageCount,
          },
        },
      }),
    );
  }

  async downloadWork(
    headers: Record<string, string | string[] | undefined>,
    workId: string,
    res: ServerResponse,
  ): Promise<void> {
    const session = await this.auth.getSession(headers);
    if (!session) {
      throw new UnauthorizedException(
        "Inicia sesión para descargar esta obra.",
      );
    }

    if (!idPattern.test(workId)) {
      throw new NotFoundException(
        "Esta obra no está disponible para descarga.",
      );
    }

    const work = await this.db.work.findUnique({
      where: { id: workId },
      select: {
        id: true,
        slug: true,
        status: true,
        downloadsEnabled: true,
        chapters: {
          where: { status: "PUBLISHED" },
          orderBy: [{ editorialOrder: "asc" }, { id: "asc" }],
          select: {
            id: true,
            number: true,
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
        },
      },
    });

    const validChapters = (work?.chapters ?? []).filter(
      (c) =>
        c.currentRevision &&
        c.currentRevision.status === "PUBLISHED" &&
        c.currentRevision.chapterId === c.id &&
        c.currentRevision.pageCount > 0 &&
        c.currentRevision.pages.length > 0,
    );

    if (
      !work ||
      work.status === "DRAFT" ||
      work.status === "WITHDRAWN" ||
      validChapters.length === 0
    ) {
      throw new NotFoundException(
        "Esta obra no está disponible para descarga.",
      );
    }

    if (
      work.downloadsEnabled !== true &&
      !(await this.canBypassDownloadFlag(session.user.id, work.id))
    ) {
      throw new ForbiddenException(
        "Las descargas están deshabilitadas para esta obra.",
      );
    }

    const filename = `${sanitizeSlug(work.slug)}-completa.zip`;
    const pages: Array<{ name: string; objectKey: string }> = [];
    for (const chapter of validChapters) {
      const chapterFolder = `cap-${sanitizeNumber(chapter.number.toString())}`;
      for (const [
        pageIndex,
        page,
      ] of chapter.currentRevision!.pages.entries()) {
        pages.push({
          name: `${chapterFolder}/${String(pageIndex + 1).padStart(3, "0")}.webp`,
          objectKey: page.objectKey,
        });
      }
    }

    await this.streamZip(
      res,
      session.user.id,
      filename,
      pages,
      async (pageCount) => {
        await this.db.auditEvent
          .create({
            data: {
              actorId: session.user.id,
              action: "WORK_DOWNLOADED",
              subjectType: "Work",
              subjectId: work.id,
              metadata: {
                chapterCount: validChapters.length,
                pageCount,
              },
            },
          })
          .catch(() => undefined);
      },
    );
  }

  private async streamZip(
    res: ServerResponse,
    userId: string,
    filename: string,
    pages: Array<{ name: string; objectKey: string }>,
    onComplete: (pageCount: number) => Promise<unknown>,
  ): Promise<void> {
    const releaseSlot = this.acquireSlot(userId);
    const { dosTime, dosDate } = dosTimestamp(new Date());
    const entries: ZipEntryMeta[] = [];
    let offset = 0;
    let started = false;
    let activeStream: Readable | null = null;
    let aborted = false;

    const onClientClose = () => {
      aborted = true;
      if (activeStream && !activeStream.destroyed) {
        activeStream.destroy();
      }
      releaseSlot();
    };
    res.once("close", onClientClose);

    try {
      for (const page of pages) {
        if (aborted || res.destroyed || res.writableEnded) {
          throw new Error("El cliente cerró la conexión.");
        }
        const streamable = await openPage(page.objectKey);
        activeStream = streamable.getStream();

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

        const nameBytes = Buffer.from(page.name, "utf8");
        const localHeader = buildLocalHeader(
          nameBytes,
          0,
          0,
          dosTime,
          dosDate,
          ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
        );
        await writeChunk(res, localHeader);

        let crc = 0;
        let size = 0;
        for await (const rawChunk of activeStream) {
          if (aborted || res.destroyed || res.writableEnded) {
            throw new Error("El cliente cerró la conexión.");
          }
          const chunk = Buffer.isBuffer(rawChunk)
            ? rawChunk
            : Buffer.from(rawChunk);
          crc = crc32(chunk, crc) >>> 0;
          size += chunk.length;
          await writeChunk(res, chunk);
        }
        activeStream = null;

        const descriptor = buildDataDescriptor(crc, size);
        await writeChunk(res, descriptor);

        entries.push({ name: page.name, crc, size, offset });
        offset += localHeader.length + size + descriptor.length;
      }

      let centralDirSize = 0;
      for (const entry of entries) {
        const centralHeader = buildCentralHeader(
          entry,
          dosTime,
          dosDate,
          ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
        );
        centralDirSize += centralHeader.length;
        await writeChunk(res, centralHeader);
      }

      const endOfCentralDir = buildEndOfCentralDir(
        entries.length,
        centralDirSize,
        offset,
      );
      await writeChunk(res, endOfCentralDir);

      await onComplete(entries.length);

      if (!res.writableEnded) {
        res.end();
      }
    } catch (error) {
      if (activeStream && !activeStream.destroyed) {
        activeStream.destroy();
      }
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
    } finally {
      res.off("close", onClientClose);
      if (activeStream && !activeStream.destroyed) {
        activeStream.destroy();
      }
      releaseSlot();
    }
  }
}
