import { Injectable } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { visible, published, parsePagination } from "./library.shared";
import { LibraryAccessService } from "./library-access.service";
@Injectable()
export class RecommendationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: LibraryAccessService,
  ) {}

  async recommendations(req: IncomingMessage) {
    const userId = await this.access.requireUser(req);
    const { limit } = parsePagination(req, 6);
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
}
