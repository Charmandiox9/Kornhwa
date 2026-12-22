import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { CacheService } from "../../infrastructure/cache/cache.service";

type WorkType = "MANGA" | "MANHWA" | "MANHUA" | "COMIC";
type WorkStatus =
  "ONGOING" | "COMPLETED" | "HIATUS" | "CANCELLED" | "DRAFT" | "WITHDRAWN";

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const WORK_TYPES = new Set<WorkType>(["MANGA", "MANHWA", "MANHUA", "COMIC"]);
const PUBLIC_WORK_STATUSES = new Set<WorkStatus>([
  "ONGOING",
  "COMPLETED",
  "HIATUS",
  "CANCELLED",
]);
const HIDDEN_WORK_STATUSES = new Set<WorkStatus>(["DRAFT", "WITHDRAWN"]);

const visible = {
  status: { notIn: ["DRAFT", "WITHDRAWN"] as WorkStatus[] },
};
const published = {
  status: "PUBLISHED" as const,
  currentRevision: {
    is: { status: "PUBLISHED" as const, pageCount: { gt: 0 } },
  },
};
const chapterFields = {
  id: true,
  title: true,
  number: true,
  publishedAt: true,
  editorialOrder: true,
  coverObjectKey: true,
};
const workSummarySelect = {
  id: true,
  title: true,
  author: true,
  artist: true,
  demography: true,
  category: true,
  contentRating: true,
  releaseYear: true,
  synopsis: true,
  type: true,
  status: true,
  coverObjectKey: true,
  downloadsEnabled: true,
  featured: true,
  aliases: { orderBy: { value: "asc" as const }, select: { value: true } },
  genres: { select: { genre: { select: { name: true } } } },
  _count: { select: { chapters: { where: published } } },
  chapters: {
    where: published,
    orderBy: [{ editorialOrder: "asc" as const }, { id: "asc" as const }],
    take: 1,
    select: {
      ...chapterFields,
      currentRevision: {
        select: {
          chapterId: true,
          pages: {
            orderBy: { position: "asc" as const },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  },
};

type WorkSummaryRow = Prisma.WorkGetPayload<{
  select: typeof workSummarySelect;
}>;

const normalizeQuery = (value: string | undefined): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const toWorkSummary = ({
  genres,
  aliases,
  chapters,
  coverObjectKey,
  ...work
}: WorkSummaryRow) => {
  const { _count, ...metadata } = work;
  const live = chapters.filter(
    (c) =>
      c.currentRevision?.chapterId === c.id && c.currentRevision.pages.length,
  );
  if (!live.length) return null;
  const firstPublishedPageId = live[0].currentRevision!.pages[0].id;
  return {
    ...metadata,
    chapterCount: _count.chapters,
    type: String(work.type),
    status: String(work.status),
    genres: genres.map((g) => g.genre.name),
    aliases: aliases.map((a) => a.value),
    cover: firstPublishedPageId,
    coverUrl: coverObjectKey
      ? `/api/media/covers/${work.id}`
      : `/media/pages/${firstPublishedPageId}`,
    chapters: live.map(({ currentRevision, ...c }) => ({
      id: c.id,
      title: c.title,
      number: c.number.toString(),
      publishedAt: c.publishedAt ? c.publishedAt.toISOString() : null,
      editorialOrder: c.editorialOrder,
      coverUrl: c.coverObjectKey ? `/api/media/chapters/${c.id}/cover` : null,
    })),
  };
};

const workCardSelect = {
  id: true,
  slug: true,
  title: true,
  author: true,
  artist: true,
  demography: true,
  category: true,
  contentRating: true,
  releaseYear: true,
  synopsis: true,
  type: true,
  status: true,
  coverObjectKey: true,
  downloadsEnabled: true,
  featured: true,
  updatedAt: true,
  aliases: { orderBy: { value: "asc" as const }, select: { value: true } },
  genres: { select: { genre: { select: { name: true } } } },
  _count: {
    select: {
      chapters: { where: published },
      collections: { where: { status: "FOLLOWING" as const } },
    },
  },
  chapters: {
    where: published,
    orderBy: [{ publishedAt: "desc" as const }, { id: "desc" as const }],
    take: 1,
    select: {
      ...chapterFields,
      currentRevision: {
        select: {
          chapterId: true,
          pages: {
            orderBy: { position: "asc" as const },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  },
};

type WorkCardRow = Prisma.WorkGetPayload<{ select: typeof workCardSelect }>;

const encodeCursor = (value: string): string =>
  Buffer.from(value, "utf8").toString("base64url");

const decodeCursor = (cursor: string | undefined): string | null => {
  if (typeof cursor !== "string" || !cursor.trim()) return null;
  try {
    const decoded = Buffer.from(cursor.trim(), "base64url").toString("utf8");
    return idPattern.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
};

const parseLimit = (
  raw: string | undefined,
  fallback: number,
  max: number,
): number => {
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw new BadRequestException("Límite de paginación no válido.");
  }
  return Math.min(parsed, max);
};

const toWorkCard = (
  {
    genres,
    aliases,
    chapters,
    _count,
    coverObjectKey,
    updatedAt,
    ...work
  }: WorkCardRow,
  rating?: { average: number | null; count: number },
) => {
  const latest = chapters[0] ?? null;
  const fallbackPageId = latest?.currentRevision?.pages[0]?.id ?? null;
  return {
    ...work,
    type: String(work.type),
    status: String(work.status),
    genres: genres.map((g) => g.genre.name),
    aliases: aliases.map((a) => a.value),
    cover: fallbackPageId,
    coverUrl: coverObjectKey
      ? `/api/media/covers/${work.id}`
      : fallbackPageId
        ? `/media/pages/${fallbackPageId}`
        : null,
    chapterCount: _count.chapters,
    followers: _count.collections ?? 0,
    ratingAverage: rating?.average ?? null,
    ratingCount: rating?.count ?? 0,
    latestChapter: latest
      ? {
          id: latest.id,
          coverUrl: latest.coverObjectKey
            ? "/api/media/chapters/" + latest.id + "/cover"
            : null,
          title: latest.title,
          number: latest.number.toString(),
          publishedAt: latest.publishedAt
            ? latest.publishedAt.toISOString()
            : null,
          editorialOrder: latest.editorialOrder,
        }
      : null,
    updatedAt: updatedAt.toISOString(),
  };
};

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

  private buildWorkFilter(
    q?: string,
    type?: string,
    genre?: string,
    status?: string,
    demography?: string,
    extra?: {
      excludeGenre?: string;
      year?: string;
      author?: string;
      readState?: string;
      userId?: string;
    },
  ): Prisma.WorkWhereInput | null {
    const where: Prisma.WorkWhereInput = {
      ...visible,
      chapters: { some: published },
    };
    const andFilters: Prisma.WorkWhereInput[] = [];

    const queryText = normalizeQuery(q);
    if (queryText) {
      const normalizedQuery = queryText
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      where.OR = [
        { title: { contains: queryText, mode: "insensitive" } },
        { author: { contains: queryText, mode: "insensitive" } },
        { artist: { contains: queryText, mode: "insensitive" } },
        { aliases: { some: { normalized: { contains: normalizedQuery } } } },
      ];
    }

    const workType = normalizeQuery(type);
    if (workType) {
      if (!WORK_TYPES.has(workType as WorkType)) {
        throw new BadRequestException("Tipo de obra no válido.");
      }
      where.type = workType as WorkType;
    }

    const workStatus = normalizeQuery(status);
    if (workStatus) {
      if (!PUBLIC_WORK_STATUSES.has(workStatus as WorkStatus)) {
        if (HIDDEN_WORK_STATUSES.has(workStatus as WorkStatus)) {
          return null;
        }
        throw new BadRequestException("Estado de obra no válido.");
      }
      where.status = workStatus as WorkStatus;
    }

    const includedGenres = (genre ?? "")
      .split(",")
      .map((item) => normalizeQuery(item))
      .filter((item): item is string => Boolean(item));
    if (includedGenres.length === 1) {
      where.genres = { some: { genre: { name: includedGenres[0] } } };
    } else if (includedGenres.length > 1) {
      for (const name of Array.from(new Set(includedGenres))) {
        andFilters.push({ genres: { some: { genre: { name } } } });
      }
    }

    const excludedGenres = (extra?.excludeGenre ?? "")
      .split(",")
      .map((item) => normalizeQuery(item))
      .filter((item): item is string => Boolean(item));
    if (excludedGenres.length > 0) {
      andFilters.push({
        NOT: {
          genres: {
            some: {
              genre: { name: { in: Array.from(new Set(excludedGenres)) } },
            },
          },
        },
      });
    }

    const workDemography = normalizeQuery(demography);
    if (workDemography) {
      where.demography = { equals: workDemography, mode: "insensitive" };
    }

    const rawYear = normalizeQuery(extra?.year);
    if (rawYear) {
      if (!/^\d{4}$/.test(rawYear)) {
        throw new BadRequestException("Año de publicación no válido.");
      }
      const parsedYear = Number(rawYear);
      if (parsedYear < 1900 || parsedYear > 2100) {
        throw new BadRequestException("Año de publicación no válido.");
      }
      where.releaseYear = parsedYear;
    }

    const authorQuery = normalizeQuery(extra?.author);
    if (authorQuery) {
      andFilters.push({
        OR: [
          { author: { contains: authorQuery, mode: "insensitive" } },
          { artist: { contains: authorQuery, mode: "insensitive" } },
        ],
      });
    }

    if (extra?.readState) {
      if (extra.readState !== "read" && extra.readState !== "unread") {
        throw new BadRequestException("Estado de lectura no válido.");
      }
      if (extra.userId) {
        const readClause: Prisma.WorkWhereInput = {
          chapters: {
            some: { ...published, readBy: { some: { userId: extra.userId } } },
          },
        };
        andFilters.push(
          extra.readState === "read" ? readClause : { NOT: readClause },
        );
      }
    }

    if (andFilters.length > 0) {
      where.AND = andFilters;
    }

    return where;
  }

  async list(
    q?: string,
    type?: string,
    genre?: string,
    status?: string,
    demography?: string,
    limitParam?: string,
    pageParam?: string,
  ) {
    const take = parseLimit(limitParam, 24, 100);
    const page = Number(pageParam ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
      throw new BadRequestException("Página no válida.");
    }
    const where = this.buildWorkFilter(q, type, genre, status, demography);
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

  async summary(params: {
    q?: string;
    type?: string;
    genre?: string;
    excludeGenre?: string;
    status?: string;
    demography?: string;
    year?: string;
    author?: string;
    minChapters?: string;
    readState?: string;
    userId?: string;
    sort?: string;
    limit?: string;
    cursor?: string;
    page?: string;
    featured?: string;
  }) {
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
      })}`;
      return this.cachedPublic(cacheKey, ttl, () => this.runSummary(params));
    }
    return this.runSummary(params);
  }

  private async runSummary(params: {
    q?: string;
    type?: string;
    genre?: string;
    excludeGenre?: string;
    status?: string;
    demography?: string;
    year?: string;
    author?: string;
    minChapters?: string;
    readState?: string;
    userId?: string;
    sort?: string;
    limit?: string;
    cursor?: string;
    page?: string;
    featured?: string;
  }) {
    const limit = parseLimit(params.limit, 24, 100);
    const requestedPage =
      params.page === undefined ? undefined : Number(params.page);
    if (requestedPage !== undefined) {
      if (params.cursor !== undefined)
        throw new BadRequestException("No se puede combinar page y cursor.");
      if (
        typeof params.page !== "string" ||
        !/^[1-9]\d*$/.test(params.page) ||
        !Number.isSafeInteger(requestedPage) ||
        requestedPage * limit > 2147483647
      )
        throw new BadRequestException("Página no válida.");
    }
    const where = this.buildWorkFilter(
      params.q,
      params.type,
      params.genre,
      params.status,
      params.demography,
      {
        excludeGenre: params.excludeGenre,
        year: params.year,
        author: params.author,
        readState: params.readState,
        userId: params.userId,
      },
    );
    if (!where)
      return {
        items: [],
        hasMore: false,
        nextCursor: null,
        ...(requestedPage ? { page: requestedPage, total: 0 } : {}),
      };
    if (params.featured === "true") where.featured = true;

    const rawMinChapters = normalizeQuery(params.minChapters);
    if (rawMinChapters) {
      if (!/^[1-9]\d*$/.test(rawMinChapters)) {
        throw new BadRequestException(
          "Cantidad mínima de capítulos no válida.",
        );
      }
      const minChapters = Number(rawMinChapters);
      if (this.db.chapter?.groupBy) {
        const eligible = await this.db.chapter.groupBy({
          by: ["workId"],
          where: published,
          _count: { id: true },
          having: { id: { _count: { gte: minChapters } } },
        });
        const eligibleIds = eligible.map((row) => row.workId);
        if (eligibleIds.length === 0) {
          return {
            items: [],
            hasMore: false,
            nextCursor: null,
            ...(requestedPage ? { page: requestedPage, total: 0 } : {}),
          };
        }
        where.id = { in: eligibleIds };
      }
    }

    const cursorId = decodeCursor(params.cursor);
    if (params.cursor && !cursorId) {
      throw new BadRequestException("Cursor de paginación no válido.");
    }

    if (params.sort === "rating" && this.db.workRating?.groupBy) {
      const candidates = await this.db.work.findMany({
        where,
        select: { id: true, updatedAt: true },
      });
      const candidateIds = candidates.map((c) => c.id);
      const total = candidateIds.length;
      if (total === 0) {
        return {
          items: [],
          ...(requestedPage ? { total: 0, page: requestedPage } : {}),
          nextCursor: null,
          hasMore: false,
        };
      }
      const grouped = await this.db.workRating.groupBy({
        by: ["workId"],
        where: { workId: { in: candidateIds } },
        _avg: { score: true },
        _count: { score: true },
      });
      const ratingMap = new Map<
        string,
        { average: number | null; count: number }
      >();
      for (const row of grouped) {
        const count = row._count.score;
        const average =
          count > 0 && row._avg.score !== null
            ? Math.round(row._avg.score * 10) / 10
            : null;
        ratingMap.set(row.workId, { average, count });
      }
      candidates.sort((a, b) => {
        const ra = ratingMap.get(a.id);
        const rb = ratingMap.get(b.id);
        const avgDiff = (rb?.average ?? -1) - (ra?.average ?? -1);
        if (avgDiff !== 0) return avgDiff;
        const countDiff = (rb?.count ?? 0) - (ra?.count ?? 0);
        if (countDiff !== 0) return countDiff;
        const timeDiff = b.updatedAt.getTime() - a.updatedAt.getTime();
        if (timeDiff !== 0) return timeDiff;
        return b.id.localeCompare(a.id);
      });
      const startIndex = requestedPage
        ? (requestedPage - 1) * limit
        : cursorId
          ? Math.max(0, candidates.findIndex((c) => c.id === cursorId) + 1)
          : 0;
      const sliced = candidates.slice(startIndex, startIndex + limit + 1);
      const hasMore = sliced.length > limit;
      const pageIds = (hasMore ? sliced.slice(0, limit) : sliced).map(
        (c) => c.id,
      );
      const rows = pageIds.length
        ? await this.db.work.findMany({
            where: { id: { in: pageIds } },
            select: workCardSelect,
          })
        : [];
      const rowById = new Map(rows.map((r) => [r.id, r]));
      const ordered = pageIds
        .map((id) => rowById.get(id))
        .filter((r): r is WorkCardRow => Boolean(r));
      const nextCursor =
        hasMore && ordered.length > 0
          ? encodeCursor(ordered[ordered.length - 1].id)
          : null;
      return {
        items: ordered.map((row) => toWorkCard(row, ratingMap.get(row.id))),
        ...(requestedPage ? { total, page: requestedPage } : {}),
        nextCursor,
        hasMore,
      };
    }

    const orderBy: Prisma.WorkOrderByWithRelationInput[] =
      params.sort === "title"
        ? [{ title: "asc" }, { id: "asc" }]
        : params.sort === "new"
          ? [{ createdAt: "desc" }, { id: "desc" }]
          : params.sort === "popular"
            ? [
                { collections: { _count: "desc" } },
                { updatedAt: "desc" },
                { id: "desc" },
              ]
            : [{ updatedAt: "desc" }, { id: "desc" }];

    const [rows, total] = await Promise.all([
      this.db.work.findMany({
        where,
        orderBy,
        ...(requestedPage ? { skip: (requestedPage - 1) * limit } : {}),
        take: limit + 1,
        ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
        select: workCardSelect,
      }),
      requestedPage ? this.db.work.count({ where }) : undefined,
    ]);

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor =
      hasMore && page.length > 0
        ? encodeCursor(page[page.length - 1].id)
        : null;

    const ratingMap = new Map<
      string,
      { average: number | null; count: number }
    >();
    const pageIds = page.map((w) => w.id);
    if (pageIds.length > 0 && this.db.workRating?.groupBy) {
      const grouped = await this.db.workRating.groupBy({
        by: ["workId"],
        where: { workId: { in: pageIds } },
        _avg: { score: true },
        _count: { score: true },
      });
      for (const row of grouped) {
        const count = row._count.score;
        const average =
          count > 0 && row._avg.score !== null
            ? Math.round(row._avg.score * 10) / 10
            : null;
        ratingMap.set(row.workId, { average, count });
      }
    }

    return {
      items: page.map((row) => toWorkCard(row, ratingMap.get(row.id))),
      ...(requestedPage ? { total, page: requestedPage } : {}),
      nextCursor,
      hasMore,
    };
  }

  async latest(
    params: { type?: string; limit?: string; cursor?: string },
    followingUserId?: string,
  ) {
    if (!followingUserId && this.cache) {
      const key = `latest:${params.type ?? ""}:${params.limit ?? ""}:${params.cursor ?? ""}`;
      return this.cachedPublic(key, 30, () => this.runLatest(params));
    }
    return this.runLatest(params, followingUserId);
  }

  private async runLatest(
    params: { type?: string; limit?: string; cursor?: string },
    followingUserId?: string,
  ) {
    const limit = parseLimit(params.limit, 24, 100);
    const cursorId = decodeCursor(params.cursor);
    if (params.cursor && !cursorId) {
      throw new BadRequestException("Cursor de paginación no válido.");
    }

    const workWhere: Prisma.WorkWhereInput = { ...visible };
    if (followingUserId)
      workWhere.collections = {
        some: { userId: followingUserId, status: "FOLLOWING" },
      };
    const workType = normalizeQuery(params.type);
    if (workType) {
      if (!WORK_TYPES.has(workType as WorkType)) {
        throw new BadRequestException("Tipo de obra no válido.");
      }
      workWhere.type = workType as WorkType;
    }

    const rows = await this.db.chapter.findMany({
      where: { ...published, work: workWhere },
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      select: {
        ...chapterFields,
        work: {
          select: {
            id: true,
            slug: true,
            synopsis: true,
            _count: { select: { chapters: { where: published } } },
            title: true,
            type: true,
            status: true,
            coverObjectKey: true,
          },
        },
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
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor =
      hasMore && page.length > 0
        ? encodeCursor(page[page.length - 1].id)
        : null;

    return {
      items: page.map(({ currentRevision, work, ...chapter }) => {
        const fallbackPageId = currentRevision?.pages[0]?.id ?? null;
        return {
          id: chapter.id,
          title: chapter.title,
          number: chapter.number.toString(),
          publishedAt: chapter.publishedAt
            ? chapter.publishedAt.toISOString()
            : null,
          editorialOrder: chapter.editorialOrder,
          coverUrl: chapter.coverObjectKey
            ? `/api/media/chapters/${chapter.id}/cover`
            : null,
          work: {
            id: work.id,
            slug: work.slug,
            synopsis: work.synopsis,
            chapterCount: work._count.chapters,
            title: work.title,
            type: String(work.type),
            status: String(work.status),
            cover: fallbackPageId,
            coverUrl: work.coverObjectKey
              ? `/api/media/covers/${work.id}`
              : fallbackPageId
                ? `/media/pages/${fallbackPageId}`
                : null,
          },
        };
      }),
      nextCursor,
      hasMore,
    };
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

  async trending(period?: string, limitRaw?: string) {
    const limit = parseLimit(limitRaw, 12, 50);
    const days = period === "day" ? 1 : period === "month" ? 30 : 7;
    const normalizedPeriod =
      days === 1 ? "day" : days === 30 ? "month" : "week";
    return this.cachedPublic(
      `trending:${normalizedPeriod}:${limit}`,
      900,
      async () => {
        const since = new Date(Date.now() - days * 86_400_000);

        const recentReads = await this.db.readChapter.findMany({
          where: {
            readAt: { gte: since },
            chapter: {
              ...published,
              work: visible,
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
          where: { id: { in: ranked.map((r) => r.workId) }, ...visible },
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
