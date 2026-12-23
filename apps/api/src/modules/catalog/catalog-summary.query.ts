import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { published, normalizeQuery, buildWorkFilter } from "./catalog-criteria";
import { workCardSelect, WorkCardRow, toWorkCard } from "./catalog-projections";
import { encodeCursor, decodeCursor, parseLimit } from "./catalog-pagination";

export type SummaryParams = {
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
  includeAdult?: boolean;
};
export async function runSummary(db: DatabaseService, params: SummaryParams) {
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
  const where = buildWorkFilter(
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
      includeAdult: params.includeAdult,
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
      throw new BadRequestException("Cantidad mínima de capítulos no válida.");
    }
    const minChapters = Number(rawMinChapters);
    if (db.chapter?.groupBy) {
      const eligible = await db.chapter.groupBy({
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

  if (params.sort === "rating" && db.workRating?.groupBy) {
    const candidates = await db.work.findMany({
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
    const grouped = await db.workRating.groupBy({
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
      ? await db.work.findMany({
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
    db.work.findMany({
      where,
      orderBy,
      ...(requestedPage ? { skip: (requestedPage - 1) * limit } : {}),
      take: limit + 1,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      select: workCardSelect,
    }),
    requestedPage ? db.work.count({ where }) : undefined,
  ]);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor =
    hasMore && page.length > 0 ? encodeCursor(page[page.length - 1].id) : null;

  const ratingMap = new Map<
    string,
    { average: number | null; count: number }
  >();
  const pageIds = page.map((w) => w.id);
  if (pageIds.length > 0 && db.workRating?.groupBy) {
    const grouped = await db.workRating.groupBy({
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
