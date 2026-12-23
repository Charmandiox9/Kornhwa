import { BadRequestException, Injectable } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { visible, published, parsePagination } from "./library.shared";
import { excludeAdultContentFilter } from "../catalog/catalog-criteria";
import { LibraryAccessService } from "./library-access.service";

type WorkTypeFilter = "MANGA" | "MANHWA" | "MANHUA" | "COMIC";

const WORK_TYPES = new Set<WorkTypeFilter>([
  "MANGA",
  "MANHWA",
  "MANHUA",
  "COMIC",
]);

@Injectable()
export class RecommendationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: LibraryAccessService,
  ) {}

  async recommendations(req: IncomingMessage) {
    const userId = await this.access.requireUser(req);
    const { limit, url } = parsePagination(req, 6);
    const boundedLimit = Math.min(limit, 24);

    const rawType = url.searchParams.get("type")?.trim() ?? "";
    let parsedType: WorkTypeFilter | null = null;
    if (rawType.length > 0) {
      const normalized = rawType.toUpperCase() as WorkTypeFilter;
      if (!WORK_TYPES.has(normalized)) {
        throw new BadRequestException("Tipo de obra no válido.");
      }
      parsedType = normalized;
    }

    const extraExcludedIds = (url.searchParams.get("excludeIds") ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => id.length > 0)
      .slice(0, 50);

    const [collections, favorites, ratings, progresses, userPref] =
      await Promise.all([
        this.db.collection.findMany({
          where: { userId },
          select: { workId: true, status: true },
        }),
        this.db.favorite.findMany({
          where: { userId },
          select: { workId: true },
        }),
        this.db.workRating.findMany({
          where: { userId },
          select: { workId: true, score: true },
        }),
        this.db.readingProgress.findMany({
          where: { userId },
          select: { workId: true },
        }),
        this.db.user?.findUnique?.({
          where: { id: userId },
          select: { showAdultContent: true },
        }),
      ]);
    const includeAdult = Boolean(userPref?.showAdultContent);

    const workWeights = new Map<string, number>();
    for (const c of collections) {
      if (c.status === "DROPPED") {
        workWeights.set(c.workId, (workWeights.get(c.workId) ?? 0) - 2);
        continue;
      }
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
      if (r.score >= 4) {
        workWeights.set(r.workId, (workWeights.get(r.workId) ?? 0) + 3);
      } else if (r.score <= 2) {
        workWeights.set(r.workId, (workWeights.get(r.workId) ?? 0) - 2);
      }
    }

    const seedWorkIds = Array.from(workWeights.keys());
    if (seedWorkIds.length === 0) {
      return { basedOnGenres: [], basedOnTypes: [], items: [] };
    }

    const seedWorks = await this.db.work.findMany({
      where: { id: { in: seedWorkIds } },
      select: {
        id: true,
        type: true,
        demography: true,
        genres: { select: { genre: { select: { name: true } } } },
      },
    });
    const genreScores = new Map<string, number>();
    const typeScores = new Map<string, number>();
    const demographyScores = new Map<string, number>();
    for (const sw of seedWorks) {
      const weight = workWeights.get(sw.id) ?? 1;
      for (const g of sw.genres) {
        genreScores.set(
          g.genre.name,
          (genreScores.get(g.genre.name) ?? 0) + weight,
        );
      }
      if (weight > 0) {
        if (sw.type) {
          const typeKey = String(sw.type);
          typeScores.set(typeKey, (typeScores.get(typeKey) ?? 0) + weight);
        }
        if (sw.demography) {
          demographyScores.set(
            sw.demography,
            (demographyScores.get(sw.demography) ?? 0) + weight,
          );
        }
      }
    }
    const topGenres = Array.from(genreScores.entries())
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))
      .slice(0, 5)
      .map(([name]) => name);
    const basedOnTypes = Array.from(typeScores.entries())
      .filter(([, score]) => score > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))
      .slice(0, 2)
      .map(([type]) => type);

    if (topGenres.length === 0) {
      return { basedOnGenres: [], basedOnTypes: [], items: [] };
    }

    const excludedIds = Array.from(
      new Set([
        ...collections.map((c) => c.workId),
        ...favorites.map((f) => f.workId),
        ...progresses.map((p) => p.workId),
        ...extraExcludedIds,
      ]),
    );

    const candidates = await this.db.work.findMany({
      where: {
        ...visible,
        ...(parsedType ? { type: parsedType } : {}),
        ...(!includeAdult ? excludeAdultContentFilter : {}),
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

    const ratingStats = new Map<
      string,
      { average: number | null; count: number }
    >();
    if (
      candidates.length > 0 &&
      typeof this.db.workRating?.groupBy === "function"
    ) {
      const grouped = await this.db.workRating.groupBy({
        by: ["workId"],
        where: { workId: { in: candidates.map((c) => c.id) } },
        _avg: { score: true },
        _count: { score: true },
      });
      for (const row of grouped) {
        const rawAvg = row._avg?.score;
        const average =
          typeof rawAvg === "number" && Number.isFinite(rawAvg)
            ? Math.round(rawAvg * 10) / 10
            : null;
        const count =
          typeof row._count === "object" && row._count !== null
            ? (row._count.score ?? 0)
            : 0;
        ratingStats.set(row.workId, { average, count });
      }
    }

    const topGenreSet = new Set(topGenres);
    const ranked = candidates
      .map((work) => {
        let score = 0;
        for (const g of work.genres) {
          score += genreScores.get(g.genre.name) ?? 0;
        }
        if ((typeScores.get(String(work.type)) ?? 0) > 0) {
          score += 1.5;
        }
        if (
          work.demography &&
          (demographyScores.get(work.demography) ?? 0) > 0
        ) {
          score += 1;
        }
        const stats = ratingStats.get(work.id) ?? { average: null, count: 0 };
        if (stats.average !== null && stats.average >= 4) {
          score += 1;
        }
        const matchedGenres = Array.from(
          new Set(
            work.genres
              .map((g) => g.genre.name)
              .filter((name) => topGenreSet.has(name)),
          ),
        )
          .sort(
            (a, b) =>
              (genreScores.get(b) ?? 0) - (genreScores.get(a) ?? 0) ||
              a.localeCompare(b, "es"),
          )
          .slice(0, 3);
        const reason =
          matchedGenres.length > 0
            ? `Por tu afinidad con ${matchedGenres.slice(0, 2).join(" y ")}`
            : "Coincide con tu historial de lectura";
        return { work, score, matchedGenres, reason, stats };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.work.updatedAt.getTime() - a.work.updatedAt.getTime(),
      )
      .slice(0, boundedLimit);

    return {
      basedOnGenres: topGenres.slice(0, 3),
      basedOnTypes,
      items: ranked.map(({ work, matchedGenres, reason, stats }) => {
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
          ratingAverage: stats.average,
          ratingCount: stats.count,
          matchedGenres,
          reason,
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
}
