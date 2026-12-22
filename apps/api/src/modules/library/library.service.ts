import { UpsertCollectionDto, UpdateProgressDto } from "./library.dto";
import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma } from "@kornhwa/database";
import type { IncomingMessage } from "node:http";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";

type CollectionStatus =
  "FOLLOWING" | "PENDING" | "COMPLETED" | "ON_HOLD" | "DROPPED";
type WorkStatus =
  "ONGOING" | "COMPLETED" | "HIATUS" | "CANCELLED" | "DRAFT" | "WITHDRAWN";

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
  pageOffset: true,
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
  pageOffset: row.pageOffset?.toString() ?? null,
  version: row.version,
  updatedAt: row.updatedAt.toISOString(),
});

const formatProgressWithWork = (row: ProgressRow) => ({
  workId: row.workId,
  ...formatProgress(row),
});

@Injectable()
export class LibraryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  private async requireUser(
    req: IncomingMessage,
    mutation = false,
  ): Promise<string> {
    const session = await this.auth.getSession(req.headers);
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

  async listCollection(req: IncomingMessage) {
    const userId = await this.requireUser(req);
    const collections = await this.db.collection.findMany({
      where: { userId, work: visible },
      orderBy: [{ updatedAt: "desc" }, { workId: "asc" }],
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

  async listHistory(req: IncomingMessage) {
    const userId = await this.requireUser(req);
    const url = new URL(req.url ?? "/", "http://localhost");
    const q = (url.searchParams.get("q") ?? "").trim();
    const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "30", 10);
    const limit = Number.isFinite(limitRaw)
      ? Math.max(1, Math.min(100, limitRaw))
      : 30;
    const offsetRaw = Number.parseInt(
      url.searchParams.get("offset") ?? "0",
      10,
    );
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;

    const where: Prisma.ReadChapterWhereInput = {
      userId,
      chapter: {
        work: {
          ...visible,
          ...(q
            ? { title: { contains: q, mode: "insensitive" as const } }
            : {}),
        },
      },
    };

    const rows = await this.db.readChapter.findMany({
      where,
      orderBy: [{ readAt: "desc" }, { chapterId: "desc" }],
      skip: offset,
      take: limit + 1,
      select: {
        chapterId: true,
        readAt: true,
        chapter: {
          select: {
            id: true,
            number: true,
            title: true,
            work: {
              select: {
                id: true,
                slug: true,
                title: true,
                type: true,
                coverObjectKey: true,
              },
            },
          },
        },
      },
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: page.map((row) => ({
        chapterId: row.chapterId,
        readAt: row.readAt.toISOString(),
        chapter: {
          id: row.chapter.id,
          number: row.chapter.number.toString(),
          title: row.chapter.title,
        },
        work: {
          id: row.chapter.work.id,
          slug: row.chapter.work.slug,
          title: row.chapter.work.title,
          type: String(row.chapter.work.type),
          coverUrl: row.chapter.work.coverObjectKey
            ? `/api/media/covers/${row.chapter.work.id}`
            : null,
        },
      })),
      nextOffset: hasMore ? offset + limit : null,
      hasMore,
    };
  }

  async removeHistoryEntry(req: IncomingMessage, chapterId: string) {
    const userId = await this.requireUser(req, true);
    if (!idPattern.test(chapterId)) {
      return { removed: false };
    }
    const deleted = await this.db.readChapter.deleteMany({
      where: { userId, chapterId },
    });
    return { removed: deleted.count > 0 };
  }

  async clearHistory(req: IncomingMessage) {
    const userId = await this.requireUser(req, true);
    const deleted = await this.db.readChapter.deleteMany({
      where: { userId },
    });
    return { removedCount: deleted.count };
  }

  async batchWorkStates(req: IncomingMessage) {
    const userId = await this.requireUser(req);
    const url = new URL(req.url ?? "/", "http://localhost");
    const raw = url.searchParams.get("workIds") ?? "";
    const workIds = Array.from(
      new Set(
        raw
          .split(",")
          .map((id) => id.trim())
          .filter((id) => idPattern.test(id)),
      ),
    ).slice(0, 100);

    if (workIds.length === 0) {
      return { states: {} };
    }

    const [collections, progressRows, readChapters] = await Promise.all([
      this.db.collection.findMany({
        where: { userId, workId: { in: workIds } },
        select: { workId: true, status: true, updatedAt: true },
      }),
      this.db.readingProgress.findMany({
        where: { userId, workId: { in: workIds } },
        select: progressSelect,
      }),
      this.db.readChapter.findMany({
        where: { userId, chapter: { workId: { in: workIds } } },
        select: { chapter: { select: { workId: true } } },
      }),
    ]);

    const readCounts = new Map<string, number>();
    for (const row of readChapters) {
      const wid = row.chapter.workId;
      readCounts.set(wid, (readCounts.get(wid) ?? 0) + 1);
    }

    const collectionByWork = new Map(collections.map((c) => [c.workId, c]));
    const progressByWork = new Map(progressRows.map((p) => [p.workId, p]));

    const states: Record<
      string,
      {
        collection: { status: string; updatedAt: string } | null;
        progress: ReturnType<typeof formatProgress> | null;
        readCount: number;
      }
    > = {};

    for (const workId of workIds) {
      const collection = collectionByWork.get(workId);
      const progress = progressByWork.get(workId);
      states[workId] = {
        collection: collection
          ? {
              status: String(collection.status),
              updatedAt: collection.updatedAt.toISOString(),
            }
          : null,
        progress: progress ? formatProgress(progress) : null,
        readCount: readCounts.get(workId) ?? 0,
      };
    }

    return { states };
  }

  async workState(req: IncomingMessage, workId: string) {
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

  async upsertCollection(
    req: IncomingMessage,
    workId: string,
    body: UpsertCollectionDto,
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

  async removeCollection(req: IncomingMessage, workId: string) {
    const userId = await this.requireUser(req, true);
    if (idPattern.test(workId)) {
      await this.db.collection.deleteMany({
        where: { userId, workId },
      });
    }
    return { removed: true };
  }

  async updateProgress(
    req: IncomingMessage,
    workId: string,

    body: UpdateProgressDto,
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
      (body.pageOffset !== undefined &&
        (typeof body.pageOffset !== "number" ||
          !Number.isFinite(body.pageOffset) ||
          body.pageOffset < 0 ||
          body.pageOffset > 1)) ||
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
    const pageOffset = body.pageOffset?.toFixed(5) ?? null;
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
              pageOffset,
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
            pageOffset,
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

  async markRead(req: IncomingMessage, chapterId: string) {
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

  async unmarkRead(req: IncomingMessage, chapterId: string) {
    const userId = await this.requireUser(req, true);
    if (idPattern.test(chapterId)) {
      await this.db.readChapter.deleteMany({
        where: { userId, chapterId },
      });
    }
    return { chapterId, read: false };
  }
}
