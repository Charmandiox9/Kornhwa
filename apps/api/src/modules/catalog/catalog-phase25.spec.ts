import { BadRequestException, NotFoundException } from "@nestjs/common";
import { CatalogService } from "./catalog.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import type { CacheService } from "../../infrastructure/cache/cache.service";

jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));

const makeWorkCard = (overrides: Record<string, unknown> = {}) => ({
  id: "work-1",
  slug: "work-1",
  title: "Obra 1",
  author: "Autor A",
  artist: null,
  demography: "Shonen",
  category: null,
  contentRating: null,
  releaseYear: 2024,
  synopsis: "",
  type: "MANGA",
  status: "ONGOING",
  coverObjectKey: null,
  downloadsEnabled: false,
  featured: false,
  updatedAt: new Date("2026-02-01T00:00:00Z"),
  aliases: [],
  genres: [],
  _count: { chapters: 5, collections: 10 },
  chapters: [
    {
      id: "chapter-1",
      title: "Cap 1",
      number: { toString: () => "1" },
      publishedAt: new Date("2026-02-01T00:00:00Z"),
      editorialOrder: 1,
      coverObjectKey: null,
      currentRevision: { chapterId: "chapter-1", pages: [{ id: "page-1" }] },
    },
  ],
  ...overrides,
});

describe("catalog phase 25 discovery", () => {
  it("filters trending by valid normalized type and includes type in cache key", async () => {
    const readFindMany = jest.fn().mockResolvedValue([
      { userId: "u1", chapter: { workId: "work-manhwa" } },
      { userId: "u2", chapter: { workId: "work-manhwa" } },
    ]);
    const workFindMany = jest
      .fn()
      .mockResolvedValue([makeWorkCard({ id: "work-manhwa", type: "MANHWA" })]);
    const versionedKey = jest.fn(async (_ns: string, key: string) => key);
    const getOrSet = jest.fn(
      async (_key: string, _ttl: number, loader: () => Promise<unknown>) =>
        loader(),
    );

    const service = new CatalogService(
      {
        readChapter: { findMany: readFindMany },
        work: { findMany: workFindMany },
      } as unknown as DatabaseService,
      { versionedKey, getOrSet } as unknown as CacheService,
    );

    const result = await service.trending("month", "10", " manhwa ");

    expect(versionedKey).toHaveBeenCalledWith(
      "catalog",
      "trending:month:10:MANHWA",
    );
    expect(readFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          chapter: expect.objectContaining({
            work: expect.objectContaining({ type: "MANHWA" }),
          }),
        }),
      }),
    );
    expect(workFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ type: "MANHWA" }),
      }),
    );
    expect(result).toMatchObject({
      period: "month",
      items: [{ id: "work-manhwa", readers: 2 }],
    });
  });

  it("rejects trending with an invalid work type", async () => {
    const service = new CatalogService({} as unknown as DatabaseService);

    await expect(service.trending("week", "5", "novela")).rejects.toThrow(
      new BadRequestException("Tipo de obra no válido."),
    );
  });

  it("throws 404 in relatedWorks when the base work does not exist or is hidden", async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const service = new CatalogService({
      work: { findFirst },
    } as unknown as DatabaseService);

    await expect(service.relatedWorks("missing-work")).rejects.toThrow(
      new NotFoundException("Obra no encontrada."),
    );
  });

  it("ranks relatedWorks by shared genres, author, type and demography and attaches ratings", async () => {
    const baseWork = {
      id: "base-work",
      type: "MANHWA",
      demography: "Seinen",
      author: "Kim Autor",
      genres: [{ genre: { name: "Acción" } }, { genre: { name: "Fantasía" } }],
    };
    const candTop = makeWorkCard({
      id: "cand-top",
      title: "Top Relacionada",
      type: "MANHWA",
      demography: "seinen",
      author: "  kim autor ",
      genres: [{ genre: { name: "Acción" } }, { genre: { name: "Fantasía" } }],
      _count: { chapters: 12, collections: 5 },
      updatedAt: new Date("2026-01-10T00:00:00Z"),
    }); // 2*3 + 2 + 1 + 1 = 10
    const candMid = makeWorkCard({
      id: "cand-mid",
      title: "Media Relacionada",
      type: "MANGA",
      demography: "Shonen",
      author: "Otro Autor",
      genres: [{ genre: { name: "Acción" } }],
      _count: { chapters: 8, collections: 100 },
      updatedAt: new Date("2026-02-15T00:00:00Z"),
    }); // 1*3 = 3
    const candLow = makeWorkCard({
      id: "cand-low",
      title: "Baja Relacionada",
      type: "MANHWA",
      demography: "Shonen",
      author: "Otro",
      genres: [{ genre: { name: "Romance" } }],
      _count: { chapters: 3, collections: 2 },
      updatedAt: new Date("2026-02-20T00:00:00Z"),
    }); // 1 (type only)

    const findFirst = jest.fn().mockResolvedValue(baseWork);
    const findMany = jest.fn().mockResolvedValue([candLow, candMid, candTop]);
    const groupBy = jest.fn().mockResolvedValue([
      { workId: "cand-top", _avg: { score: 4.66 }, _count: { score: 9 } },
      { workId: "cand-mid", _avg: { score: 3.5 }, _count: { score: 2 } },
    ]);

    const service = new CatalogService({
      work: { findFirst, findMany },
      workRating: { groupBy },
    } as unknown as DatabaseService);

    const result = await service.relatedWorks("base-work", "2");

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 60,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        where: expect.objectContaining({
          id: { not: "base-work" },
          OR: expect.any(Array),
        }),
      }),
    );
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ["workId"],
        where: { workId: { in: ["cand-top", "cand-mid"] } },
      }),
    );
    expect(result.total).toBe(2);
    expect(result.items.map((item) => item.id)).toEqual([
      "cand-top",
      "cand-mid",
    ]);
    expect(result.items[0]).toMatchObject({
      sharedGenres: ["Acción", "Fantasía"],
      ratingAverage: 4.7,
      ratingCount: 9,
    });
    expect(result.items[1]).toMatchObject({
      sharedGenres: ["Acción"],
      ratingAverage: 3.5,
      ratingCount: 2,
    });
  });
});
