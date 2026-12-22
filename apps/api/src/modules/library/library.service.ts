import {
  BatchCollectionDto,
  ImportLibraryDto,
  PersonalListNameDto,
  UpsertCollectionDto,
  UpsertRatingDto,
  UpdateProgressDto,
} from "./library.dto";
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
import { CacheService } from "../../infrastructure/cache/cache.service";

type CollectionStatus =
  "FOLLOWING" | "PENDING" | "READING" | "COMPLETED" | "ON_HOLD" | "DROPPED";
type WorkStatus =
  "ONGOING" | "COMPLETED" | "HIATUS" | "CANCELLED" | "DRAFT" | "WITHDRAWN";

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const COLLECTION_STATUSES = new Set<CollectionStatus>([
  "FOLLOWING",
  "PENDING",
  "READING",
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
    private readonly cache?: CacheService,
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
        note: true,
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
        note: entry.note ?? null,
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
      return {
        collection: null,
        progress: null,
        readChapterIds: [],
        savedChapter: null,
        nextUnreadChapter: null,
      };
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

    const [saved, nextUnread] = await Promise.all([
      progress?.chapterId
        ? this.db.chapter.findFirst({
            where: {
              id: progress.chapterId,
              workId,
              ...published,
              work: visible,
            },
            select: { id: true, number: true },
          })
        : Promise.resolve(null),
      this.db.chapter.findFirst({
        where: {
          workId,
          ...published,
          work: visible,
          readBy: { none: { userId } },
        },
        orderBy: [{ editorialOrder: "asc" }, { id: "asc" }],
        select: { id: true, number: true },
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
      savedChapter: saved
        ? { id: saved.id, number: saved.number.toString() }
        : null,
      nextUnreadChapter: nextUnread
        ? { id: nextUnread.id, number: nextUnread.number.toString() }
        : null,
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
    let noteUpdate: string | null | undefined = undefined;
    if (body.note !== undefined) {
      if (body.note === null || body.note === "") {
        noteUpdate = null;
      } else if (typeof body.note === "string") {
        const clean = body.note.trim();
        if (clean.length > 1000) {
          throw new BadRequestException(
            "La nota privada no puede superar los 1000 caracteres.",
          );
        }
        noteUpdate = clean || null;
      } else {
        throw new BadRequestException("Nota privada no válida.");
      }
    }
    const saved = await this.db.collection.upsert({
      where: { userId_workId: { userId, workId } },
      create: {
        userId,
        workId,
        status,
        ...(noteUpdate !== undefined ? { note: noteUpdate } : {}),
      },
      update: {
        status,
        ...(noteUpdate !== undefined ? { note: noteUpdate } : {}),
      },
      select: { workId: true, status: true, note: true, updatedAt: true },
    });

    await this.cache?.bumpNamespace("catalog");
    return {
      workId: saved.workId,
      status: String(saved.status),
      note: saved.note ?? null,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  async batchCollection(req: IncomingMessage, body: BatchCollectionDto) {
    const userId = await this.requireUser(req, true);
    if (!Array.isArray(body?.workIds)) {
      throw new BadRequestException("Selecciona al menos una obra.");
    }
    const workIds = Array.from(
      new Set(
        body.workIds.filter(
          (id): id is string => typeof id === "string" && idPattern.test(id),
        ),
      ),
    ).slice(0, 100);
    if (workIds.length === 0) {
      throw new BadRequestException("Selecciona al menos una obra.");
    }
    if (body.action === "remove") {
      const deleted = await this.db.collection.deleteMany({
        where: { userId, workId: { in: workIds } },
      });
      if (deleted.count) await this.cache?.bumpNamespace("catalog");
      return { updatedCount: deleted.count };
    }
    if (body.action === "status") {
      if (
        typeof body.status !== "string" ||
        !COLLECTION_STATUSES.has(body.status as CollectionStatus)
      ) {
        throw new BadRequestException("Estado de colección no válido.");
      }
      const updated = await this.db.collection.updateMany({
        where: { userId, workId: { in: workIds } },
        data: { status: body.status as CollectionStatus },
      });
      if (updated.count) await this.cache?.bumpNamespace("catalog");
      return { updatedCount: updated.count };
    }
    throw new BadRequestException("Acción de edición múltiple no válida.");
  }

  async exportLibrary(req: IncomingMessage) {
    const userId = await this.requireUser(req);
    const [collection, favorites] = await Promise.all([
      this.db.collection.findMany({
        where: { userId, work: visible },
        orderBy: [{ updatedAt: "desc" }, { workId: "asc" }],
        select: { workId: true, status: true, note: true, updatedAt: true },
      }),
      this.db.favorite.findMany({
        where: { userId, work: visible },
        orderBy: [{ createdAt: "desc" }, { workId: "asc" }],
        select: { workId: true },
      }),
    ]);
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      collection: collection.map((c) => ({
        workId: c.workId,
        status: String(c.status),
        note: c.note ?? null,
      })),
      favorites: favorites.map((f) => f.workId),
    };
  }

  async importLibrary(req: IncomingMessage, body: ImportLibraryDto) {
    const userId = await this.requireUser(req, true);
    const rawCollection = body?.collection ?? [];
    const rawFavorites = body?.favorites ?? [];
    if (
      !Array.isArray(rawCollection) ||
      !Array.isArray(rawFavorites) ||
      (body?.collection == null && body?.favorites == null)
    ) {
      throw new BadRequestException("El archivo de biblioteca no es válido.");
    }

    const validEntries: {
      workId: string;
      status: CollectionStatus;
      note: string | null;
    }[] = [];
    for (const item of rawCollection) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (
        typeof rec.workId !== "string" ||
        !idPattern.test(rec.workId) ||
        typeof rec.status !== "string" ||
        !COLLECTION_STATUSES.has(rec.status as CollectionStatus)
      ) {
        continue;
      }
      if (
        rec.note != null &&
        (typeof rec.note !== "string" || rec.note.trim().length > 1000)
      )
        continue;
      const note =
        typeof rec.note === "string" ? rec.note.trim() || null : null;
      validEntries.push({
        workId: rec.workId,
        status: rec.status as CollectionStatus,
        note,
      });
    }
    const favoriteIds = Array.from(
      new Set(
        rawFavorites.filter(
          (id): id is string => typeof id === "string" && idPattern.test(id),
        ),
      ),
    );

    let importedCollection = 0;
    for (let offset = 0; offset < validEntries.length; offset += 100) {
      const batch = validEntries.slice(offset, offset + 100);
      const works = await this.db.work.findMany({
        where: { id: { in: batch.map((entry) => entry.workId) }, ...visible },
        select: { id: true },
      });
      const visibleSet = new Set(works.map((work) => work.id));
      for (const entry of batch) {
        if (!visibleSet.has(entry.workId)) continue;
        await this.db.collection.upsert({
          where: { userId_workId: { userId, workId: entry.workId } },
          create: {
            userId,
            workId: entry.workId,
            status: entry.status,
            note: entry.note,
          },
          update: { status: entry.status, note: entry.note },
        });
        importedCollection += 1;
      }
    }

    if (importedCollection) await this.cache?.bumpNamespace("catalog");
    let importedFavorites = 0;
    for (let offset = 0; offset < favoriteIds.length; offset += 100) {
      const batch = favoriteIds.slice(offset, offset + 100);
      const works = await this.db.work.findMany({
        where: { id: { in: batch }, ...visible },
        select: { id: true },
      });
      const visibleSet = new Set(works.map((work) => work.id));
      for (const workId of batch) {
        if (!visibleSet.has(workId)) continue;
        await this.db.favorite.upsert({
          where: { userId_workId: { userId, workId } },
          create: { userId, workId },
          update: {},
        });
        importedFavorites += 1;
      }
    }

    return {
      importedCollection,
      importedFavorites,
      omittedCollection: rawCollection.length - importedCollection,
      omittedFavorites: rawFavorites.length - importedFavorites,
    };
  }

  async recommendations(req: IncomingMessage) {
    const userId = await this.requireUser(req);
    const { limit } = this.parsePagination(req, 6);
    const boundedLimit = Math.min(limit, 24);

    const [collections, favorites, ratings, progresses] = await Promise.all([
      this.db.collection.findMany({
        where: { userId },
        select: { workId: true, status: true },
      }),
      this.db.favorite.findMany({
        where: { userId },
        select: { workId: true },
      }),
      this.db.workRating.findMany({
        where: { userId, score: { gte: 4 } },
        select: { workId: true, score: true },
      }),
      this.db.readingProgress.findMany({
        where: { userId },
        select: { workId: true },
      }),
    ]);

    const workWeights = new Map<string, number>();
    for (const c of collections) {
      if (c.status === "DROPPED") continue;
      const w =
        c.status === "FOLLOWING" ||
        c.status === "READING" ||
        c.status === "COMPLETED"
          ? 2
          : 1;
      workWeights.set(c.workId, (workWeights.get(c.workId) ?? 0) + w);
    }
    for (const f of favorites) {
      workWeights.set(f.workId, (workWeights.get(f.workId) ?? 0) + 3);
    }
    for (const r of ratings) {
      workWeights.set(r.workId, (workWeights.get(r.workId) ?? 0) + 3);
    }

    const seedWorkIds = Array.from(workWeights.keys());
    if (seedWorkIds.length === 0) {
      return { basedOnGenres: [], items: [] };
    }

    const seedWorks = await this.db.work.findMany({
      where: { id: { in: seedWorkIds } },
      select: {
        id: true,
        genres: { select: { genre: { select: { name: true } } } },
      },
    });
    const genreScores = new Map<string, number>();
    for (const sw of seedWorks) {
      const weight = workWeights.get(sw.id) ?? 1;
      for (const g of sw.genres) {
        genreScores.set(
          g.genre.name,
          (genreScores.get(g.genre.name) ?? 0) + weight,
        );
      }
    }
    const topGenres = Array.from(genreScores.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))
      .slice(0, 5)
      .map(([name]) => name);
    if (topGenres.length === 0) {
      return { basedOnGenres: [], items: [] };
    }

    const excludedIds = Array.from(
      new Set([
        ...collections.map((c) => c.workId),
        ...favorites.map((f) => f.workId),
        ...progresses.map((p) => p.workId),
      ]),
    );

    const candidates = await this.db.work.findMany({
      where: {
        ...visible,
        chapters: { some: published },
        id: { notIn: excludedIds },
        genres: { some: { genre: { name: { in: topGenres } } } },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: boundedLimit * 3,
      select: {
        id: true,
        title: true,
        synopsis: true,
        type: true,
        status: true,
        demography: true,
        featured: true,
        coverObjectKey: true,
        updatedAt: true,
        genres: { select: { genre: { select: { name: true } } } },
        _count: {
          select: {
            chapters: { where: published },
            collections: { where: { status: "FOLLOWING" } },
          },
        },
        chapters: {
          where: published,
          orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
          take: 1,
          select: {
            id: true,
            title: true,
            number: true,
            publishedAt: true,
            editorialOrder: true,
            coverObjectKey: true,
            currentRevision: {
              select: {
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
    });

    const ranked = candidates
      .map((work) => {
        let score = 0;
        for (const g of work.genres) {
          score += genreScores.get(g.genre.name) ?? 0;
        }
        return { work, score };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.work.updatedAt.getTime() - a.work.updatedAt.getTime(),
      )
      .slice(0, boundedLimit);

    return {
      basedOnGenres: topGenres.slice(0, 3),
      items: ranked.map(({ work }) => {
        const latest = work.chapters[0] ?? null;
        const fallbackPageId = latest?.currentRevision?.pages[0]?.id ?? null;
        return {
          id: work.id,
          title: work.title,
          synopsis: work.synopsis,
          type: String(work.type),
          status: String(work.status),
          demography: work.demography,
          featured: work.featured,
          cover: fallbackPageId,
          coverUrl: work.coverObjectKey
            ? `/api/media/covers/${work.id}`
            : fallbackPageId
              ? `/media/pages/${fallbackPageId}`
              : null,
          chapterCount: work._count.chapters,
          followers: work._count.collections ?? 0,
          latestChapter: latest
            ? {
                id: latest.id,
                title: latest.title,
                number: latest.number.toString(),
                publishedAt: latest.publishedAt
                  ? latest.publishedAt.toISOString()
                  : new Date().toISOString(),
                editorialOrder: latest.editorialOrder,
                coverUrl: latest.coverObjectKey
                  ? `/api/media/chapters/${latest.id}/cover`
                  : null,
              }
            : null,
        };
      }),
    };
  }

  async removeCollection(req: IncomingMessage, workId: string) {
    const userId = await this.requireUser(req, true);
    if (idPattern.test(workId)) {
      await this.db.collection.deleteMany({
        where: { userId, workId },
      });
      await this.cache?.bumpNamespace("catalog");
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

  async markReadUpTo(req: IncomingMessage, chapterId: string) {
    const userId = await this.requireUser(req, true);
    if (!idPattern.test(chapterId)) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }
    const target = await this.db.chapter.findFirst({
      where: { id: chapterId, ...published, work: visible },
      select: { id: true, workId: true, editorialOrder: true },
    });
    if (!target) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }
    const chapters = await this.db.chapter.findMany({
      where: {
        workId: target.workId,
        editorialOrder: { lte: target.editorialOrder },
        ...published,
      },
      select: { id: true },
    });
    const chapterIds = chapters.map((c) => c.id);
    if (chapterIds.length > 0) {
      await this.db.readChapter.createMany({
        data: chapterIds.map((id) => ({ userId, chapterId: id })),
        skipDuplicates: true,
      });
    }
    return {
      workId: target.workId,
      chapterIds,
      markedCount: chapterIds.length,
    };
  }

  private parsePagination(req: IncomingMessage, defaultLimit = 24) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const limitRaw = Number.parseInt(
      url.searchParams.get("limit") ?? String(defaultLimit),
      10,
    );
    const limit = Number.isFinite(limitRaw)
      ? Math.max(1, Math.min(100, limitRaw))
      : defaultLimit;
    const offsetRaw = Number.parseInt(
      url.searchParams.get("offset") ?? "0",
      10,
    );
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    return { limit, offset, url };
  }

  private parseListName(body: PersonalListNameDto): string {
    if (typeof body?.name !== "string") {
      throw new BadRequestException("Indica un nombre válido para la lista.");
    }
    const clean = body.name.trim();
    if (!clean || clean.length > 80) {
      throw new BadRequestException(
        "El nombre de la lista debe tener entre 1 y 80 caracteres.",
      );
    }
    return clean;
  }

  private formatWorkSummary(work: {
    id: string;
    title: string;
    type: string;
    coverObjectKey: string | null;
  }) {
    return {
      id: work.id,
      title: work.title,
      coverUrl: work.coverObjectKey ? `/api/media/covers/${work.id}` : null,
      type: String(work.type),
    };
  }

  async organizer(req: IncomingMessage) {
    const userId = await this.requireUser(req);
    const url = new URL(req.url ?? "/", "http://localhost");
    const workId = (url.searchParams.get("workId") ?? "").trim();
    if (!idPattern.test(workId)) {
      return { favorite: false, rating: null, lists: [] };
    }
    const [favorite, rating, lists] = await Promise.all([
      this.db.favorite.findUnique({
        where: { userId_workId: { userId, workId } },
        select: { workId: true },
      }),
      this.db.workRating.findUnique({
        where: { userId_workId: { userId, workId } },
        select: { score: true },
      }),
      this.db.personalList.findMany({
        where: { userId },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          items: { where: { workId }, select: { workId: true }, take: 1 },
        },
      }),
    ]);
    return {
      favorite: Boolean(favorite),
      rating: rating?.score ?? null,
      lists: lists.map((list) => ({
        id: list.id,
        name: list.name,
        included: list.items.length > 0,
      })),
    };
  }

  async upsertRating(
    req: IncomingMessage,
    workId: string,
    body: UpsertRatingDto,
  ) {
    const userId = await this.requireUser(req, true);
    if (
      typeof body?.score !== "number" ||
      !Number.isInteger(body.score) ||
      body.score < 1 ||
      body.score > 5
    ) {
      throw new BadRequestException(
        "La valoración debe ser un entero de 1 a 5.",
      );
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
    await this.db.workRating.upsert({
      where: { userId_workId: { userId, workId } },
      create: { userId, workId, score: body.score },
      update: { score: body.score },
    });
    await this.cache?.bumpNamespace("catalog");
    return { workId, score: body.score };
  }

  async removeRating(req: IncomingMessage, workId: string) {
    const userId = await this.requireUser(req, true);
    if (idPattern.test(workId)) {
      await this.db.workRating.deleteMany({ where: { userId, workId } });
      await this.cache?.bumpNamespace("catalog");
    }
    return { workId, score: null };
  }

  async listFavorites(req: IncomingMessage) {
    const userId = await this.requireUser(req);
    const { limit, offset } = this.parsePagination(req, 24);
    const where: Prisma.FavoriteWhereInput = { userId, work: visible };
    const [rows, total] = await Promise.all([
      this.db.favorite.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { workId: "asc" }],
        skip: offset,
        take: limit,
        select: {
          work: {
            select: {
              id: true,
              title: true,
              type: true,
              coverObjectKey: true,
            },
          },
        },
      }),
      this.db.favorite.count({ where }),
    ]);
    return {
      items: rows.map((row) => this.formatWorkSummary(row.work)),
      total,
    };
  }

  async addFavorite(req: IncomingMessage, workId: string) {
    const userId = await this.requireUser(req, true);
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
    await this.db.favorite.upsert({
      where: { userId_workId: { userId, workId } },
      create: { userId, workId },
      update: {},
    });
    return { favorite: true };
  }

  async removeFavorite(req: IncomingMessage, workId: string) {
    const userId = await this.requireUser(req, true);
    if (idPattern.test(workId)) {
      await this.db.favorite.deleteMany({ where: { userId, workId } });
    }
    return { favorite: false };
  }

  async listPersonalLists(req: IncomingMessage) {
    const userId = await this.requireUser(req);
    const lists = await this.db.personalList.findMany({
      where: { userId },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        _count: {
          select: { items: { where: { work: visible } } },
        },
      },
    });
    return lists.map((list) => ({
      id: list.id,
      name: list.name,
      count: list._count.items,
    }));
  }

  async createPersonalList(req: IncomingMessage, body: PersonalListNameDto) {
    const userId = await this.requireUser(req, true);
    const name = this.parseListName(body);
    try {
      const created = await this.db.personalList.create({
        data: { userId, name },
        select: { id: true, name: true },
      });
      return { id: created.id, name: created.name, count: 0 };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Ya tienes una lista con ese nombre.");
      }
      throw error;
    }
  }

  async renamePersonalList(
    req: IncomingMessage,
    listId: string,
    body: PersonalListNameDto,
  ) {
    const userId = await this.requireUser(req, true);
    if (!idPattern.test(listId)) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const name = this.parseListName(body);
    const existing = await this.db.personalList.findFirst({
      where: { id: listId, userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    try {
      const updated = await this.db.personalList.update({
        where: { id: listId },
        data: { name },
        select: { id: true, name: true },
      });
      return updated;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Ya tienes una lista con ese nombre.");
      }
      throw error;
    }
  }

  async deletePersonalList(req: IncomingMessage, listId: string) {
    const userId = await this.requireUser(req, true);
    if (!idPattern.test(listId)) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const deleted = await this.db.personalList.deleteMany({
      where: { id: listId, userId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    return { removed: true };
  }

  async listPersonalListWorks(req: IncomingMessage, listId: string) {
    const userId = await this.requireUser(req);
    if (!idPattern.test(listId)) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const list = await this.db.personalList.findFirst({
      where: { id: listId, userId },
      select: { id: true },
    });
    if (!list) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const { limit, offset } = this.parsePagination(req, 24);
    const where: Prisma.PersonalListItemWhereInput = { listId, work: visible };
    const [rows, total] = await Promise.all([
      this.db.personalListItem.findMany({
        where,
        orderBy: [{ addedAt: "desc" }, { workId: "asc" }],
        skip: offset,
        take: limit,
        select: {
          work: {
            select: {
              id: true,
              title: true,
              type: true,
              coverObjectKey: true,
            },
          },
        },
      }),
      this.db.personalListItem.count({ where }),
    ]);
    return {
      items: rows.map((row) => this.formatWorkSummary(row.work)),
      total,
    };
  }

  async addWorkToPersonalList(
    req: IncomingMessage,
    listId: string,
    workId: string,
  ) {
    const userId = await this.requireUser(req, true);
    if (!idPattern.test(listId) || !idPattern.test(workId)) {
      throw new NotFoundException("Lista u obra no disponible.");
    }
    const [list, work] = await Promise.all([
      this.db.personalList.findFirst({
        where: { id: listId, userId },
        select: { id: true },
      }),
      this.db.work.findFirst({
        where: { id: workId, ...visible },
        select: { id: true },
      }),
    ]);
    if (!list || !work) {
      throw new NotFoundException("Lista u obra no disponible.");
    }
    await this.db.personalListItem.upsert({
      where: { listId_workId: { listId, workId } },
      create: { listId, workId },
      update: {},
    });
    return { included: true };
  }

  async removeWorkFromPersonalList(
    req: IncomingMessage,
    listId: string,
    workId: string,
  ) {
    const userId = await this.requireUser(req, true);
    if (!idPattern.test(listId)) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    const list = await this.db.personalList.findFirst({
      where: { id: listId, userId },
      select: { id: true },
    });
    if (!list) {
      throw new NotFoundException("Esta lista no está disponible.");
    }
    if (idPattern.test(workId)) {
      await this.db.personalListItem.deleteMany({
        where: { listId, workId },
      });
    }
    return { included: false };
  }

  private async notificationWhere(
    userId: string,
  ): Promise<Prisma.ChapterWhereInput | null> {
    const followed = await this.db.collection.findMany({
      where: { userId, status: "FOLLOWING", work: visible },
      select: { workId: true, createdAt: true },
    });
    if (!followed.length) return null;
    return {
      ...published,
      publishedAt: { not: null },
      work: visible,
      OR: followed.map((entry) => ({
        workId: entry.workId,
        publishedAt: { gte: entry.createdAt },
      })),
    };
  }

  async listNotifications(req: IncomingMessage) {
    const userId = await this.requireUser(req);
    const { limit, offset } = this.parsePagination(req, 20);
    const where = await this.notificationWhere(userId);
    if (!where) {
      return { unread: 0, total: 0, items: [] };
    }
    const [chapters, total, unread] = await Promise.all([
      this.db.chapter.findMany({
        where,
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        skip: offset,
        take: limit,
        select: {
          id: true,
          number: true,
          title: true,
          publishedAt: true,
          work: { select: { title: true } },
          readNotifications: {
            where: { userId },
            select: { chapterId: true },
            take: 1,
          },
        },
      }),
      this.db.chapter.count({ where }),
      this.db.chapter.count({
        where: {
          ...where,
          NOT: { readNotifications: { some: { userId } } },
        },
      }),
    ]);
    return {
      unread,
      total,
      items: chapters.map((chapter) => ({
        id: chapter.id,
        workTitle: chapter.work.title,
        number: chapter.number.toString(),
        title: chapter.title,
        publishedAt: (chapter.publishedAt ?? new Date()).toISOString(),
        read: chapter.readNotifications.length > 0,
      })),
    };
  }

  async markAllNotificationsRead(req: IncomingMessage) {
    const userId = await this.requireUser(req, true);
    const where = await this.notificationWhere(userId);
    if (!where) {
      return { readAll: true, marked: 0 };
    }
    const cutoff = new Date();
    let marked = 0;
    while (true) {
      const unreadChapters = await this.db.chapter.findMany({
        where: {
          ...where,
          publishedAt: { lte: cutoff },
          NOT: { readNotifications: { some: { userId } } },
        },
        orderBy: [{ publishedAt: "asc" }, { id: "asc" }],
        select: { id: true },
        take: 500,
      });
      if (!unreadChapters.length) break;
      const result = await this.db.readNotification.createMany({
        data: unreadChapters.map((chapter) => ({
          userId,
          chapterId: chapter.id,
        })),
        skipDuplicates: true,
      });
      marked += result.count;
      if (unreadChapters.length < 500) break;
    }
    return { readAll: true, marked };
  }

  async markNotificationRead(req: IncomingMessage, chapterId: string) {
    const userId = await this.requireUser(req, true);
    if (!idPattern.test(chapterId)) {
      throw new NotFoundException("Esta notificación no está disponible.");
    }
    const chapter = await this.db.chapter.findFirst({
      where: { id: chapterId, ...published, work: visible },
      select: { id: true },
    });
    if (!chapter) {
      throw new NotFoundException("Esta notificación no está disponible.");
    }
    await this.db.readNotification.upsert({
      where: { userId_chapterId: { userId, chapterId } },
      create: { userId, chapterId },
      update: {},
    });
    return { read: true };
  }
}
