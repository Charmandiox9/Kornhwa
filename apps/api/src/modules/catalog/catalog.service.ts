import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { CacheService } from "../../infrastructure/cache/cache.service";
import {
  idPattern,
  visible,
  published,
  normalizeQuery,
  buildWorkFilter,
  WORK_TYPES,
  excludeAdultContentFilter,
  type WorkType,
} from "./catalog-criteria";
import {
  chapterFields,
  workSummarySelect,
  toWorkSummary,
  workCardSelect,
  toWorkCard,
} from "./catalog-projections";
import { encodeCursor, decodeCursor, parseLimit } from "./catalog-pagination";
import { SummaryParams, runSummary } from "./catalog-summary.query";
import { LatestParams, runLatest } from "./catalog-latest.query";

@Injectable()
export class CatalogService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private async cachedPublic<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.cache) return loader();
    const versioned = await this.cache.versionedKey("catalog", key);
    return this.cache.getOrSet(versioned, ttlSeconds, loader);
  }

  async userAllowsAdultContent(userId: string): Promise<boolean> {
    const row = await this.db.user?.findUnique?.({
      where: { id: userId },
      select: { showAdultContent: true },
    });
    return Boolean(row?.showAdultContent);
  }

  async list(
    q?: string,
    type?: string,
    genre?: string,
    status?: string,
    demography?: string,
    limitParam?: string,
    pageParam?: string,
    includeAdult = false,
  ) {
    const take = parseLimit(limitParam, 24, 100);
    const page = Number(pageParam ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
      throw new BadRequestException("Página no válida.");
    }
    const where = buildWorkFilter(q, type, genre, status, demography, {
      includeAdult,
    });
    if (!where) return [];

    const rows = await this.db.work.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take,
      skip: (page - 1) * take,
      select: workSummarySelect,
    });
    return rows.flatMap((row) => {
      const summary = toWorkSummary(row);
      return summary ? [summary] : [];
    });
  }

  async summary(params: SummaryParams) {
    const canCache = !params.readState && !params.userId;
    if (canCache && this.cache) {
      const ttl = params.featured === "true" ? 600 : 60;
      const cacheKey = `summary:${JSON.stringify({
        q: params.q ?? "",
        type: params.type ?? "",
        genre: params.genre ?? "",
        excludeGenre: params.excludeGenre ?? "",
        status: params.status ?? "",
        demography: params.demography ?? "",
        year: params.year ?? "",
        author: params.author ?? "",
        minChapters: params.minChapters ?? "",
        sort: params.sort ?? "",
        limit: params.limit ?? "",
        cursor: params.cursor ?? "",
        page: params.page ?? "",
        featured: params.featured ?? "",
        includeAdult: Boolean(params.includeAdult),
      })}`;
      return this.cachedPublic(cacheKey, ttl, () =>
        runSummary(this.db, params),
      );
    }
    return runSummary(this.db, params);
  }

  async latest(params: LatestParams, followingUserId?: string) {
    if (!followingUserId && this.cache) {
      const key = `latest:${params.type ?? ""}:${params.limit ?? ""}:${params.cursor ?? ""}:${params.includeAdult ? "adult" : "safe"}`;
      return this.cachedPublic(key, 30, () => runLatest(this.db, params));
    }
    return runLatest(this.db, params, followingUserId);
  }

  async workChapters(
    id: string,
    params: { order?: string; q?: string; limit?: string; cursor?: string },
  ) {
    if (!idPattern.test(id)) {
      throw new NotFoundException("Esta obra no está disponible.");
    }
    const workExists = await this.db.work.findFirst({
      where: { id, ...visible, chapters: { some: published } },
      select: { id: true },
    });
    if (!workExists) {
      throw new NotFoundException("Esta obra no está disponible.");
    }

    const limit = parseLimit(params.limit, 50, 200);
    const cursorId = decodeCursor(params.cursor);
    if (params.cursor && !cursorId) {
      throw new BadRequestException("Cursor de paginación no válido.");
    }

    const direction: Prisma.SortOrder =
      params.order === "desc" ? "desc" : "asc";
    const where: Prisma.ChapterWhereInput = { workId: id, ...published };
    const queryText = normalizeQuery(params.q);
    if (queryText) {
      const numeric = Number(queryText);
      where.OR = [
        { title: { contains: queryText, mode: "insensitive" } },
        ...(Number.isFinite(numeric) ? [{ number: numeric }] : []),
      ];
    }

    const rows = await this.db.chapter.findMany({
      where,
      orderBy: [{ editorialOrder: direction }, { id: direction }],
      take: limit + 1,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      select: chapterFields,
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor =
      hasMore && page.length > 0
        ? encodeCursor(page[page.length - 1].id)
        : null;

    return {
      items: page.map((c) => ({
        id: c.id,
        title: c.title,
        number: c.number.toString(),
        publishedAt: c.publishedAt ? c.publishedAt.toISOString() : null,
        editorialOrder: c.editorialOrder,
        coverUrl: c.coverObjectKey ? `/api/media/chapters/${c.id}/cover` : null,
      })),
      nextCursor,
      hasMore,
    };
  }

  async genres() {
    return this.cachedPublic("genres", 3600, async () => {
      const rows = await this.db.genre.findMany({
        where: {
          works: {
            some: {
              work: {
                ...visible,
                chapters: { some: published },
              },
            },
          },
        },
        select: { name: true },
        orderBy: { name: "asc" },
      });
      return rows.map((g) => g.name).sort((a, b) => a.localeCompare(b, "es"));
    });
  }

  async trending(
    period?: string,
    limitRaw?: string,
    typeRaw?: string,
    includeAdult = false,
  ) {
    const limit = parseLimit(limitRaw, 12, 50);
    const days = period === "day" ? 1 : period === "month" ? 30 : 7;
    const normalizedPeriod =
      days === 1 ? "day" : days === 30 ? "month" : "week";
    const cleanedType = normalizeQuery(typeRaw);
    let normalizedType: WorkType | undefined;
    if (cleanedType) {
      const upperType = cleanedType.toUpperCase();
      if (!WORK_TYPES.has(upperType as WorkType)) {
        throw new BadRequestException("Tipo de obra no válido.");
      }
      normalizedType = upperType as WorkType;
    }

    return this.cachedPublic(
      `trending:${normalizedPeriod}:${limit}:${normalizedType || "all"}${includeAdult ? ":adult" : ""}`,
      900,
      async () => {
        const since = new Date(Date.now() - days * 86_400_000);
        const workWhere: Prisma.WorkWhereInput = {
          ...visible,
          ...(normalizedType ? { type: normalizedType } : {}),
          ...(!includeAdult ? excludeAdultContentFilter : {}),
        };

        const recentReads = await this.db.readChapter.findMany({
          where: {
            readAt: { gte: since },
            chapter: {
              ...published,
              work: workWhere,
            },
          },
          select: {
            userId: true,
            chapter: { select: { workId: true } },
          },
        });

        const uniqueReadersByWork = new Map<string, Set<string>>();
        for (const row of recentReads) {
          const workId = row.chapter.workId;
          let set = uniqueReadersByWork.get(workId);
          if (!set) {
            set = new Set();
            uniqueReadersByWork.set(workId, set);
          }
          set.add(row.userId);
        }

        const ranked = Array.from(uniqueReadersByWork.entries())
          .map(([workId, readers]) => ({ workId, readers: readers.size }))
          .sort((a, b) => b.readers - a.readers)
          .slice(0, limit);

        if (ranked.length === 0) {
          return { period: normalizedPeriod, items: [] };
        }

        const works = await this.db.work.findMany({
          where: { id: { in: ranked.map((r) => r.workId) }, ...workWhere },
          select: workCardSelect,
        });
        const byId = new Map(works.map((w) => [w.id, toWorkCard(w)]));

        return {
          period: normalizedPeriod,
          items: ranked.flatMap(({ workId, readers }) => {
            const card = byId.get(workId);
            return card ? [{ ...card, readers }] : [];
          }),
        };
      },
    );
  }

  async relatedWorks(workId: string, limitRaw?: string, includeAdult = false) {
    if (!idPattern.test(workId)) {
      throw new NotFoundException("Obra no encontrada.");
    }
    const limit = parseLimit(limitRaw, 4, 12);
    return this.cachedPublic(
      `related:${workId}:${limit}:${includeAdult ? "adult" : "safe"}`,
      900,
      async () => {
        const baseWork = await this.db.work.findFirst({
          where: { id: workId, ...visible },
          select: {
            id: true,
            type: true,
            demography: true,
            author: true,
            genres: { select: { genre: { select: { name: true } } } },
          },
        });
        if (!baseWork) {
          throw new NotFoundException("Obra no encontrada.");
        }

        const baseGenreNames = Array.from(
          new Set(
            baseWork.genres.map((g) => g.genre.name.trim()).filter(Boolean),
          ),
        );
        const baseGenreSet = new Set(
          baseGenreNames.map((name) => name.toLowerCase()),
        );
        const baseAuthorRaw = baseWork.author?.trim() ?? "";
        const baseAuthor = baseAuthorRaw.toLowerCase();
        const baseDemography = baseWork.demography?.trim().toLowerCase() ?? "";

        const orClauses: Prisma.WorkWhereInput[] = [];
        if (baseGenreNames.length > 0) {
          orClauses.push({
            genres: {
              some: { genre: { name: { in: baseGenreNames } } },
            },
          });
        }
        if (baseAuthorRaw) {
          orClauses.push({
            author: { equals: baseAuthorRaw, mode: "insensitive" },
          });
        }
        if (baseWork.type) {
          orClauses.push({ type: baseWork.type });
        }
        if (orClauses.length === 0) {
          return { items: [], total: 0 };
        }

        const candidates = await this.db.work.findMany({
          where: {
            id: { not: workId },
            ...visible,
            chapters: { some: published },
            OR: orClauses,
            ...(!includeAdult ? { AND: [excludeAdultContentFilter] } : {}),
          },
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          take: 60,
          select: workCardSelect,
        });

        const scored = candidates.map((candidate) => {
          const seenShared = new Set<string>();
          const sharedGenres: string[] = [];
          for (const item of candidate.genres) {
            const name = item.genre.name.trim();
            const key = name.toLowerCase();
            if (name && baseGenreSet.has(key) && !seenShared.has(key)) {
              seenShared.add(key);
              sharedGenres.push(name);
            }
          }

          let score = sharedGenres.length * 3;
          const candidateAuthor = candidate.author?.trim().toLowerCase() ?? "";
          if (baseAuthor && candidateAuthor && candidateAuthor === baseAuthor) {
            score += 2;
          }
          if (candidate.type === baseWork.type) {
            score += 1;
          }
          const candidateDemography =
            candidate.demography?.trim().toLowerCase() ?? "";
          if (
            baseDemography &&
            candidateDemography &&
            candidateDemography === baseDemography
          ) {
            score += 1;
          }

          return {
            work: candidate,
            sharedGenres,
            score,
            followers: candidate._count.collections ?? 0,
          };
        });

        const selected = scored
          .sort(
            (a, b) =>
              b.score - a.score ||
              b.followers - a.followers ||
              b.work.updatedAt.getTime() - a.work.updatedAt.getTime() ||
              b.work.id.localeCompare(a.work.id),
          )
          .slice(0, limit);

        const ratingsByWork = new Map<
          string,
          { average: number | null; count: number }
        >();
        if (
          selected.length > 0 &&
          typeof this.db.workRating?.groupBy === "function"
        ) {
          const grouped = await this.db.workRating.groupBy({
            by: ["workId"],
            where: { workId: { in: selected.map((entry) => entry.work.id) } },
            _avg: { score: true },
            _count: { score: true },
          });
          for (const row of grouped) {
            const count = row._count.score;
            const average =
              count > 0 && row._avg.score !== null
                ? Math.round(row._avg.score * 10) / 10
                : null;
            ratingsByWork.set(row.workId, { average, count });
          }
        }

        const items = selected.map((entry) => ({
          ...toWorkCard(entry.work, ratingsByWork.get(entry.work.id)),
          sharedGenres: entry.sharedGenres,
        }));

        return { items, total: items.length };
      },
    );
  }

  async popularGenres(limitRaw?: string) {
    const limit = parseLimit(limitRaw, 12, 50);
    return this.cachedPublic(`popular-genres:${limit}`, 3600, async () => {
      const rows = await this.db.genre.findMany({
        where: {
          works: {
            some: {
              work: { ...visible, chapters: { some: published } },
            },
          },
        },
        select: {
          name: true,
          _count: {
            select: {
              works: {
                where: {
                  work: { ...visible, chapters: { some: published } },
                },
              },
            },
          },
        },
      });
      return rows
        .map((g) => ({ name: g.name, workCount: g._count.works }))
        .sort(
          (a, b) =>
            b.workCount - a.workCount || a.name.localeCompare(b.name, "es"),
        )
        .slice(0, limit);
    });
  }

  async workStats(id: string) {
    if (!idPattern.test(id)) {
      throw new NotFoundException("Esta obra no está disponible.");
    }
    return this.cachedPublic(`work-stats:${id}`, 300, async () => {
      const workExists = await this.db.work.findFirst({
        where: { id, ...visible, chapters: { some: published } },
        select: { id: true },
      });
      if (!workExists) {
        throw new NotFoundException("Esta obra no está disponible.");
      }
      const [followers, readEvents, publishedChapters, ratings] =
        await Promise.all([
          this.db.collection.count({
            where: { workId: id, status: "FOLLOWING" },
          }),
          this.db.readChapter.count({ where: { chapter: { workId: id } } }),
          this.db.chapter.count({ where: { workId: id, ...published } }),
          this.db.workRating.aggregate({
            where: { workId: id },
            _avg: { score: true },
            _count: { score: true },
          }),
        ]);
      const ratingCount = ratings._count.score;
      const ratingAverage =
        ratingCount > 0 && ratings._avg.score !== null
          ? Math.round(ratings._avg.score * 10) / 10
          : null;
      return {
        workId: id,
        followers,
        readEvents,
        publishedChapters,
        ratingAverage,
        ratingCount,
      };
    });
  }

  async work(id: string) {
    if (!idPattern.test(id)) {
      throw new NotFoundException("Esta obra no está disponible.");
    }
    return this.cachedPublic(`work:v2:${id}`, 300, async () => {
      const row = await this.db.work.findFirst({
        where: { id, ...visible, chapters: { some: published } },
        select: workSummarySelect,
      });
      const summary = row ? toWorkSummary(row) : null;
      if (!summary) {
        throw new NotFoundException("Esta obra no está disponible.");
      }
      const latest = await this.db.chapter.findFirst({
        where: { workId: id, ...published, work: visible },
        orderBy: [{ editorialOrder: "desc" }, { id: "desc" }],
        select: { id: true, coverObjectKey: true },
      });
      return {
        ...summary,
        latestChapterCoverUrl: latest?.coverObjectKey
          ? `/api/media/chapters/${latest.id}/cover`
          : null,
      };
    });
  }

  async chapter(id: string) {
    if (!idPattern.test(id)) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }
    const chapter = await this.db.chapter.findFirst({
      where: { id, ...published, work: visible },
      select: {
        ...chapterFields,
        work: {
          select: { id: true, title: true, type: true, coverObjectKey: true },
        },
        currentRevision: {
          select: {
            chapterId: true,
            pages: {
              orderBy: { position: "asc" },
              select: { id: true, stableId: true, width: true, height: true },
            },
          },
        },
      },
    });
    if (
      !chapter?.currentRevision?.pages.length ||
      chapter.currentRevision.chapterId !== id
    ) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }

    const neighbor = async (previous: boolean) => {
      const row = await this.db.chapter.findFirst({
        where: {
          workId: chapter.work.id,
          ...published,
          editorialOrder: previous
            ? { lt: chapter.editorialOrder }
            : { gt: chapter.editorialOrder },
        },
        orderBy: { editorialOrder: previous ? "desc" : "asc" },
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
      return row &&
        row.currentRevision?.chapterId === row.id &&
        row.currentRevision.pages.length
        ? row.id
        : null;
    };
    const [prevChapterId, nextChapterId] = await Promise.all([
      neighbor(true),
      neighbor(false),
    ]);

    const { currentRevision, coverObjectKey, ...info } = chapter;
    return {
      ...info,
      number: chapter.number.toString(),
      publishedAt: chapter.publishedAt
        ? chapter.publishedAt.toISOString()
        : null,
      coverUrl: coverObjectKey
        ? `/api/media/chapters/${chapter.id}/cover`
        : null,
      work: {
        id: chapter.work.id,
        title: chapter.work.title,
        type: String(chapter.work.type),
        coverUrl: chapter.work.coverObjectKey
          ? `/api/media/covers/${chapter.work.id}`
          : null,
      },
      prevChapterId,
      nextChapterId,
      pages: currentRevision.pages,
    };
  }
}
