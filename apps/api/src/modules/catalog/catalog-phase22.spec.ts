import { CatalogService } from "./catalog.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";

jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));

const firstChapter = {
  id: "chapter-1",
  title: "Inicio",
  number: { toString: () => "1" },
  publishedAt: new Date("2026-01-01T00:00:00Z"),
  editorialOrder: 1,
  coverObjectKey: null,
  currentRevision: { chapterId: "chapter-1", pages: [{ id: "page-1" }] },
};

const workRow = {
  id: "work-1",
  title: "Obra",
  author: null,
  artist: null,
  demography: null,
  category: null,
  contentRating: null,
  releaseYear: null,
  synopsis: "",
  type: "MANHWA",
  status: "ONGOING",
  coverObjectKey: null,
  downloadsEnabled: false,
  featured: false,
  aliases: [{ value: "Alias" }],
  genres: [{ genre: { name: "Acción" } }],
  _count: { chapters: 37 },
  chapters: [firstChapter],
};

describe("catalog phase 22 bounded chapter queries", () => {
  it("finds the adjacent published chapters without loading the full series", async () => {
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce({
        ...firstChapter,
        work: { id: "work-1", title: "Obra", type: "MANGA" },
      })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "chapter-3",
        currentRevision: { chapterId: "chapter-3", pages: [{ id: "p3" }] },
      });
    const service = new CatalogService({
      chapter: { findFirst },
    } as unknown as DatabaseService);
    expect(await service.chapter("chapter-1")).toMatchObject({
      prevChapterId: null,
      nextChapterId: "chapter-3",
    });
    expect(findFirst.mock.calls[1][0]).toMatchObject({
      where: {
        workId: "work-1",
        status: "PUBLISHED",
        editorialOrder: { lt: 1 },
      },
      orderBy: { editorialOrder: "desc" },
    });
    expect(findFirst.mock.calls[2][0]).toMatchObject({
      where: {
        workId: "work-1",
        status: "PUBLISHED",
        editorialOrder: { gt: 1 },
      },
      orderBy: { editorialOrder: "asc" },
    });
  });
  it("lists only one editorial-first chapter per work and keeps the legacy array response", async () => {
    const findMany = jest.fn().mockResolvedValue([workRow]);
    const service = new CatalogService({
      work: { findMany },
    } as unknown as DatabaseService);

    const result = await service.list(
      "titulo",
      "MANHWA",
      "Acción",
      "ONGOING",
      undefined,
      "2",
      "3",
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 2,
        skip: 4,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        where: expect.objectContaining({ type: "MANHWA", status: "ONGOING" }),
        select: expect.objectContaining({
          _count: { select: { chapters: { where: expect.any(Object) } } },
          chapters: expect.objectContaining({
            take: 1,
            orderBy: [{ editorialOrder: "asc" }, { id: "asc" }],
          }),
        }),
      }),
    );
    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      chapterCount: 37,
      chapters: [{ id: "chapter-1", number: "1" }],
    });
  });

  it("bounds work detail to the first chapter and separately queries the latest cover", async () => {
    const findFirstWork = jest.fn().mockResolvedValue(workRow);
    const findFirstChapter = jest.fn().mockResolvedValue({
      id: "chapter-37",
      coverObjectKey: "covers/chapter-37.webp",
    });
    const service = new CatalogService({
      work: { findFirst: findFirstWork },
      chapter: { findFirst: findFirstChapter },
    } as unknown as DatabaseService);

    const result = await service.work("work-1");

    expect(findFirstWork.mock.calls[0][0].select.chapters).toMatchObject({
      take: 1,
      orderBy: [{ editorialOrder: "asc" }, { id: "asc" }],
    });
    expect(findFirstWork.mock.calls[0][0].select._count).toBeDefined();
    expect(findFirstChapter).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ editorialOrder: "desc" }, { id: "desc" }],
        select: { id: true, coverObjectKey: true },
      }),
    );
    expect(result).toMatchObject({
      chapterCount: 37,
      chapters: [{ id: "chapter-1" }],
      latestChapterCoverUrl: "/api/media/chapters/chapter-37/cover",
    });
  });
});
