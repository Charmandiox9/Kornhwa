import type { IncomingMessage } from "node:http";
import type { AuthService } from "../auth/auth.service";
import { CatalogController } from "./catalog.controller";
import { UnauthorizedException } from "@nestjs/common";
jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
import { BadRequestException } from "@nestjs/common";
import { CatalogService } from "./catalog.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";

jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));

describe("CatalogService pagination", () => {
  it("orders newly added works by creation date with a stable tie-breaker", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = new CatalogService({
      work: { findMany },
    } as unknown as DatabaseService);
    await service.summary({ sort: "new", limit: "6" });
    expect(findMany.mock.calls[0][0].orderBy).toEqual([
      { createdAt: "desc" },
      { id: "desc" },
    ]);
  });
  it("filters followed chapters before pagination using only the session identity", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = new CatalogService({
      chapter: { findMany },
    } as unknown as DatabaseService);
    const getSession = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ user: { id: "reader" } })
      .mockResolvedValueOnce(null);
    const controller = new CatalogController(service, {
      getSession,
    } as unknown as AuthService);
    const req = { headers: {} } as IncomingMessage;
    await expect(controller.latest(req, "following")).rejects.toThrow(
      UnauthorizedException,
    );
    expect(findMany).not.toHaveBeenCalled();
    await controller.latest(req, "following");
    expect(findMany.mock.calls[0][0].where.work.collections).toEqual({
      some: { userId: "reader", status: "FOLLOWING" },
    });
    await controller.latest(req);
    expect(findMany.mock.calls[1][0].where.work.collections).toBeUndefined();
    expect(getSession).toHaveBeenCalledTimes(3);
  });
  it("keeps hidden works out of page totals and restricts featured rows and counts", async () => {
    const count = jest.fn().mockResolvedValue(0),
      findMany = jest.fn().mockResolvedValue([]);
    const service = new CatalogService({
      work: { count, findMany },
    } as unknown as DatabaseService);
    await expect(
      service.summary({ page: "1", status: "DRAFT" }),
    ).resolves.toMatchObject({ items: [], total: 0, page: 1 });
    expect(count).not.toHaveBeenCalled();
    await service.summary({ page: "1", featured: "true" });
    expect(count.mock.calls[0][0].where.featured).toBe(true);
    expect(count.mock.calls[0][0].where).toEqual(
      findMany.mock.calls[0][0].where,
    );
  });
  it("returns a numbered page with filtered total, offset, stable ordering, and empty results", async () => {
    const findMany = jest.fn(async () => []);
    const count = jest.fn(async () => 7);
    const service = new CatalogService({
      work: { findMany, count },
    } as unknown as DatabaseService);

    const result = await service.summary({
      page: "3",
      limit: "2",
      sort: "title",
      type: "MANGA",
      genre: "Acción",
    });

    expect(result).toEqual({
      items: [],
      total: 7,
      page: 3,
      hasMore: false,
      nextCursor: null,
    });
    expect(count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        type: "MANGA",
        genres: { some: { genre: { name: "Acción" } } },
      }),
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 4,
        take: 3,
        orderBy: [{ title: "asc" }, { id: "asc" }],
      }),
    );
  });

  it("rejects combining cursor with page and invalid page values", async () => {
    const service = new CatalogService({
      work: { findMany: jest.fn(), count: jest.fn() },
    } as unknown as DatabaseService);
    for (const page of ["0", "-1", "1.5", "abc", "9007199254740992"]) {
      await expect(service.summary({ page })).rejects.toThrow(
        BadRequestException,
      );
    }
    await expect(service.summary({ page: "1", cursor: "YQ" })).rejects.toThrow(
      BadRequestException,
    );
  });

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

  it("applies multi-genre, exclusion, year, author, minChapters, readState and popular sort", async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const groupBy = jest.fn().mockResolvedValue([{ workId: "work-1" }]);
    const service = new CatalogService({
      work: { findMany, count },
      chapter: { groupBy },
    } as unknown as DatabaseService);

    await service.summary({
      page: "1",
      genre: "Acción,Fantasía",
      excludeGenre: "Terror",
      demography: "Seinen",
      year: "2024",
      author: "Kim",
      minChapters: "30",
      readState: "unread",
      userId: "reader-1",
      sort: "popular",
    });

    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        having: { id: { _count: { gte: 30 } } },
      }),
    );
    const where = findMany.mock.calls[0][0].where;
    expect(where.releaseYear).toBe(2024);
    expect(where.demography).toEqual({ equals: "Seinen", mode: "insensitive" });
    expect(where.id).toEqual({ in: ["work-1"] });
    expect(where.AND).toEqual(
      expect.arrayContaining([
        { genres: { some: { genre: { name: "Acción" } } } },
        { genres: { some: { genre: { name: "Fantasía" } } } },
        { NOT: { genres: { some: { genre: { name: { in: ["Terror"] } } } } } },
      ]),
    );
    expect(findMany.mock.calls[0][0].orderBy).toEqual([
      { collections: { _count: "desc" } },
      { updatedAt: "desc" },
      { id: "desc" },
    ]);

    await expect(service.summary({ year: "1800" })).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.summary({ minChapters: "0" })).rejects.toThrow(
      BadRequestException,
    );
  });

  it("requires session when filtering summary by readState", async () => {
    const service = new CatalogService({
      work: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as DatabaseService);
    const controller = new CatalogController(service, {
      getSession: jest.fn().mockResolvedValue(null),
    } as unknown as AuthService);
    const req = { headers: {} } as IncomingMessage;
    await expect(
      controller.summary(
        req,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        "unread",
      ),
    ).rejects.toThrow(UnauthorizedException);
  });
});
