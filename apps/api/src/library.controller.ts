import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma } from "@kornhwa/database";
import type { IncomingMessage } from "node:http";
import { auth } from "./auth";
import { DatabaseService } from "./database.service";

type CollectionStatus =
  "FOLLOWING" | "PENDING" | "COMPLETED" | "ON_HOLD" | "DROPPED";
type WorkStatus =
  "ONGOING" | "COMPLETED" | "HIATUS" | "CANCELLED" | "DRAFT" | "WITHDRAWN";

type ReqWithHeaders = IncomingMessage & {
  headers: Record<string, string | string[] | undefined>;
};

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const COLLECTION_STATUSES = new Set<CollectionStatus>([
  "FOLLOWING",
  "PENDING",
  "COMPLETED",
  "ON_HOLD",
  "DROPPED",
]);

const visible = {
  status: { notIn: ["DRAFT", "WITHDRAWN"] as WorkStatus[] },
};
const published = {
  status: "PUBLISHED" as const,
  currentRevision: {
    is: { status: "PUBLISHED" as const, pageCount: { gt: 0 } },
  },
};

const progressSelect = {
  workId: true,
  chapterId: true,
  pageId: true,
  position: true,
  version: true,
  updatedAt: true,
} as const;

type ProgressRow = Prisma.ReadingProgressGetPayload<{
  select: typeof progressSelect;
}>;

const formatProgress = (row: Omit<ProgressRow, "workId">) => ({
  chapterId: row.chapterId,
  pageId: row.pageId,
  position: row.position.toString(),
  version: row.version,
  updatedAt: row.updatedAt.toISOString(),
});

const formatProgressWithWork = (row: ProgressRow) => ({
  workId: row.workId,
  ...formatProgress(row),
});

@Controller("library")
export class LibraryController {
  constructor(private readonly db: DatabaseService) {}

  private async requireUser(
    req: ReqWithHeaders,
    mutation = false,
  ): Promise<string> {
    const requestHeaders = new globalThis.Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value !== undefined) {
        requestHeaders.set(
          key,
          Array.isArray(value) ? value.join(", ") : value,
        );
      }
    }
    const session = await auth.api.getSession({ headers: requestHeaders });
    if (!session) {
      throw new UnauthorizedException("Inicia sesión para continuar.");
    }

    if (mutation) {
      const origin = req.headers.origin;
      const expected = process.env.BETTER_AUTH_URL;
      let expectedOrigin: string | null = null;
      if (expected) {
        try {
          expectedOrigin = new URL(expected).origin;
        } catch {
          expectedOrigin = null;
        }
      }
      const validOrigin =
        typeof origin === "string" &&
        expectedOrigin !== null &&
        origin === expectedOrigin;
      if (
        !validOrigin &&
        (origin !== undefined || req.headers["x-kornhwa"] !== "library")
      ) {
        throw new ForbiddenException("Origen de solicitud no permitido.");
      }
    }

    return session.user.id;
  }

  @Get("collection")
  @Header("Cache-Control", "no-store")
  async listCollection(@Req() req: ReqWithHeaders) {
    const userId = await this.requireUser(req);
    const collections = await this.db.collection.findMany({
      where: { userId, work: visible },
      orderBy: { updatedAt: "desc" },
      select: {
        workId: true,
        status: true,
        updatedAt: true,
        work: {
          select: {
            id: true,
            title: true,
            type: true,
            status: true,
            coverObjectKey: true,
            chapters: {
              where: published,
              orderBy: { editorialOrder: "asc" },
              select: {
                id: true,
                number: true,
                title: true,
                publishedAt: true,
                editorialOrder: true,
                currentRevision: {
                  select: {
                    chapterId: true,
                    pages: {
                      orderBy: { position: "asc" },
                      take: 1,
                      select: { id: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!collections.length) return [];

    const progresses = await this.db.readingProgress.findMany({
      where: {
        userId,
        workId: { in: collections.map((c) => c.workId) },
      },
      select: progressSelect,
    });
    const progressByWork = new Map(progresses.map((p) => [p.workId, p]));

    const allChapterIds = collections.flatMap((c) =>
      c.work.chapters.map((ch) => ch.id),
    );
    const readRows = allChapterIds.length
      ? await this.db.readChapter.findMany({
          where: { userId, chapterId: { in: allChapterIds } },
          select: { chapterId: true },
        })
      : [];
    const readSet = new Set(readRows.map((r) => r.chapterId));

    return collections.map((entry) => {
      const liveChapters = entry.work.chapters.filter(
        (c) =>
          c.currentRevision?.chapterId === c.id &&
          c.currentRevision.pages.length,
      );
      const cover = liveChapters[0]?.currentRevision?.pages[0]?.id ?? null;
      const coverUrl = entry.work.coverObjectKey
        ? "/api/media/covers/" + entry.work.id
        : null;
      const latest = liveChapters.length
        ? liveChapters[liveChapters.length - 1]
        : null;
      const progress = progressByWork.get(entry.workId);
      const readCount = liveChapters.filter((c) => readSet.has(c.id)).length;
      const nextUnread = liveChapters.find((c) => !readSet.has(c.id)) ?? null;

      return {
        workId: entry.workId,
        status: String(entry.status),
        updatedAt: entry.updatedAt.toISOString(),
        chapterCount: liveChapters.length,
        readCount,
        nextUnreadChapter: nextUnread
          ? {
              id: nextUnread.id,
              number: nextUnread.number.toString(),
              title: nextUnread.title,
            }
          : null,
        work: {
          id: entry.work.id,
          title: entry.work.title,
          type: String(entry.work.type),
          status: String(entry.work.status),
          cover,
          coverUrl,
          latestChapter: latest
            ? {
                id: latest.id,
                number: latest.number.toString(),
                title: latest.title,
                publishedAt: latest.publishedAt
                  ? latest.publishedAt.toISOString()
                  : null,
              }
            : null,
        },
        progress: progress ? formatProgress(progress) : null,
      };
    });
  }

  @Get("works/:workId")
  @Header("Cache-Control", "no-store")
  async workState(@Req() req: ReqWithHeaders, @Param("workId") workId: string) {
    const userId = await this.requireUser(req);
    if (!idPattern.test(workId)) {
      return { collection: null, progress: null, readChapterIds: [] };
    }

    const [collection, progress, readChapters] = await Promise.all([
      this.db.collection.findUnique({
        where: { userId_workId: { userId, workId } },
        select: { status: true, updatedAt: true },
      }),
      this.db.readingProgress.findUnique({
        where: { userId_workId: { userId, workId } },
        select: progressSelect,
      }),
      this.db.readChapter.findMany({
        where: { userId, chapter: { workId } },
        select: { chapterId: true },
      }),
    ]);

    return {
      collection: collection
        ? {
            status: String(collection.status),
            updatedAt: collection.updatedAt.toISOString(),
          }
        : null,
      progress: progress ? formatProgress(progress) : null,
      readChapterIds: readChapters.map((r) => r.chapterId),
    };
  }

  @Put("collection/:workId")
  @Header("Cache-Control", "no-store")
  async upsertCollection(
    @Req() req: ReqWithHeaders,
    @Param("workId") workId: string,
    @Body() body: { status?: unknown },
  ) {
    const userId = await this.requireUser(req, true);
    if (
      typeof body?.status !== "string" ||
      !COLLECTION_STATUSES.has(body.status as CollectionStatus)
    ) {
      throw new BadRequestException("Estado de colección no válido.");
    }
    if (!idPattern.test(workId)) {
      throw new NotFoundException("Esta obra no está disponible.");
    }

    const work = await this.db.work.findFirst({
      where: { id: workId, ...visible },
      select: { id: true },
    });
    if (!work) {
      throw new NotFoundException("Esta obra no está disponible.");
    }

    const status = body.status as CollectionStatus;
    const saved = await this.db.collection.upsert({
      where: { userId_workId: { userId, workId } },
      create: { userId, workId, status },
      update: { status },
      select: { workId: true, status: true, updatedAt: true },
    });

    return {
      workId: saved.workId,
      status: String(saved.status),
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  @Delete("collection/:workId")
  @Header("Cache-Control", "no-store")
  async removeCollection(
    @Req() req: ReqWithHeaders,
    @Param("workId") workId: string,
  ) {
    const userId = await this.requireUser(req, true);
    if (idPattern.test(workId)) {
      await this.db.collection.deleteMany({
        where: { userId, workId },
      });
    }
    return { removed: true };
  }

  @Put("progress/:workId")
  @Header("Cache-Control", "no-store")
  async updateProgress(
    @Req() req: ReqWithHeaders,
    @Param("workId") workId: string,
    @Body()
    body: {
      chapterId?: unknown;
      pageId?: unknown;
      position?: unknown;
      version?: unknown;
    },
  ) {
    const userId = await this.requireUser(req, true);
    if (
      typeof body?.chapterId !== "string" ||
      !idPattern.test(body.chapterId) ||
      typeof body.pageId !== "string" ||
      !idPattern.test(body.pageId) ||
      typeof body.position !== "number" ||
      !Number.isFinite(body.position) ||
      body.position < 0 ||
      body.position > 1 ||
      typeof body.version !== "number" ||
      !Number.isInteger(body.version) ||
      body.version < 0
    ) {
      throw new BadRequestException("Datos de progreso no válidos.");
    }

    if (!idPattern.test(workId)) {
      throw new NotFoundException(
        "El capítulo o la página indicada no está disponible.",
      );
    }

    const chapterId = body.chapterId;
    const pageId = body.pageId;
    const version = body.version;
    const normalizedPosition = body.position.toFixed(5);

    const chapter = await this.db.chapter.findFirst({
      where: {
        id: chapterId,
        workId,
        ...published,
        work: visible,
      },
      select: {
        id: true,
        currentRevision: {
          select: {
            chapterId: true,
            pages: {
              where: { stableId: pageId },
              select: { stableId: true },
              take: 1,
            },
          },
        },
      },
    });
    if (
      !chapter?.currentRevision ||
      chapter.currentRevision.chapterId !== chapter.id ||
      chapter.currentRevision.pages.length === 0
    ) {
      throw new NotFoundException(
        "El capítulo o la página indicada no está disponible.",
      );
    }

    try {
      return await this.db.$transaction(async (tx) => {
        const existing = await tx.readingProgress.findUnique({
          where: { userId_workId: { userId, workId } },
          select: progressSelect,
        });

        if (!existing) {
          if (version !== 0) {
            throw new ConflictException({
              message: "Tu progreso cambió en otro dispositivo.",
              current: null,
            });
          }
          const created = await tx.readingProgress.create({
            data: {
              userId,
              workId,
              chapterId,
              pageId,
              position: normalizedPosition,
              version: 1,
            },
            select: progressSelect,
          });
          return formatProgressWithWork(created);
        }

        if (existing.version !== version) {
          throw new ConflictException({
            message: "Tu progreso cambió en otro dispositivo.",
            current: formatProgress(existing),
          });
        }

        const updated = await tx.readingProgress.updateMany({
          where: { userId, workId, version },
          data: {
            chapterId,
            pageId,
            position: normalizedPosition,
            version: { increment: 1 },
          },
        });
        if (updated.count === 0) {
          const latest = await tx.readingProgress.findUnique({
            where: { userId_workId: { userId, workId } },
            select: progressSelect,
          });
          throw new ConflictException({
            message: "Tu progreso cambió en otro dispositivo.",
            current: latest ? formatProgress(latest) : null,
          });
        }

        const saved = await tx.readingProgress.findUniqueOrThrow({
          where: { userId_workId: { userId, workId } },
          select: progressSelect,
        });
        return formatProgressWithWork(saved);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const latest = await this.db.readingProgress.findUnique({
          where: { userId_workId: { userId, workId } },
          select: progressSelect,
        });
        throw new ConflictException({
          message: "Tu progreso cambió en otro dispositivo.",
          current: latest ? formatProgress(latest) : null,
        });
      }
      throw error;
    }
  }

  @Post("read/:chapterId")
  @Header("Cache-Control", "no-store")
  async markRead(
    @Req() req: ReqWithHeaders,
    @Param("chapterId") chapterId: string,
  ) {
    const userId = await this.requireUser(req, true);
    if (!idPattern.test(chapterId)) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }

    const chapter = await this.db.chapter.findFirst({
      where: { id: chapterId, ...published, work: visible },
      select: {
        id: true,
        currentRevision: {
          select: {
            chapterId: true,
            pages: { take: 1, select: { id: true } },
          },
        },
      },
    });
    if (
      !chapter?.currentRevision?.pages.length ||
      chapter.currentRevision.chapterId !== chapterId
    ) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }

    await this.db.readChapter.upsert({
      where: { userId_chapterId: { userId, chapterId } },
      create: { userId, chapterId },
      update: {},
    });

    return { chapterId, read: true };
  }

  @Delete("read/:chapterId")
  @Header("Cache-Control", "no-store")
  async unmarkRead(
    @Req() req: ReqWithHeaders,
    @Param("chapterId") chapterId: string,
  ) {
    const userId = await this.requireUser(req, true);
    if (idPattern.test(chapterId)) {
      await this.db.readChapter.deleteMany({
        where: { userId, chapterId },
      });
    }
    return { chapterId, read: false };
  }
}
