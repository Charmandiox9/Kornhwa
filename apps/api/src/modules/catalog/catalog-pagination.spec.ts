import { BadRequestException } from "@nestjs/common";
import { CatalogService } from "./catalog.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";

jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));

describe("CatalogService pagination", () => {
  it("returns summary cards with chapterCount and latestChapter without full chapter lists", async () => {
    const captured: Array<Record<string, unknown>> = [];
    const fakeDb = {
      work: {
        findMany: async (args: Record<string, unknown>) => {
          captured.push(args);
          return [
            {
              id: "work-1",
              slug: "obra-1",
              title: "Obra 1",
              author: "Autor",
              artist: null,
              demography: null,
              category: null,
              contentRating: null,
              releaseYear: 2025,
              synopsis: "Sinopsis",
              type: "MANHWA",
              status: "ONGOING",
              coverObjectKey: "covers/work-1.webp",
              downloadsEnabled: false,
              updatedAt: new Date("2026-12-20T10:00:00Z"),
              aliases: [{ value: "Alias Uno" }],
              genres: [{ genre: { name: "Acción" } }],
              _count: { chapters: 42 },
              chapters: [
                {
                  id: "cap-42",
                  title: "Final",
                  number: { toString: () => "42" },
                  publishedAt: new Date("2026-12-20T09:00:00Z"),
                  editorialOrder: 42,
                  currentRevision: {
                    chapterId: "cap-42",
                    pages: [{ id: "page-1" }],
                  },
                },
              ],
            },
            {
              id: "work-2",
              slug: "obra-2",
              title: "Obra 2",
              author: null,
              artist: null,
              demography: null,
              category: null,
              contentRating: null,
              releaseYear: null,
              synopsis: "",
              type: "MANGA",
              status: "COMPLETED",
              coverObjectKey: null,
              downloadsEnabled: true,
              updatedAt: new Date("2026-12-19T10:00:00Z"),
              aliases: [],
              genres: [],
              _count: { chapters: 1 },
              chapters: [],
            },
          ];
        },
      },
    } as unknown as DatabaseService;

    const service = new CatalogService(fakeDb);
    const page = await service.summary({ limit: "1", sort: "title" });

    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBeTruthy();
    expect(page.items).toHaveLength(1);
    expect(page.items[0].chapterCount).toBe(42);
    expect(page.items[0].latestChapter?.id).toBe("cap-42");
    expect("chapters" in page.items[0]).toBe(false);
    expect(captured[0].take).toBe(2);

    await expect(service.summary({ limit: "0" })).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.summary({ cursor: "not-a-valid-cursor!!!" }),
    ).rejects.toThrow(BadRequestException);
  });
});
