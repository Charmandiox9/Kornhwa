import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma } from "@kornhwa/database";
import type { IncomingMessage } from "node:http";
import type { AuthService } from "../auth/auth.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import { LibraryAccessService } from "./library-access.service";
import { CollectionService } from "./collection.service";
import { ReadingService } from "./reading.service";
import { RecommendationsService } from "./recommendations.service";
import { OrganizerService } from "./organizer.service";
import { NotificationsService } from "./notifications.service";
import { CacheService } from "../../infrastructure/cache/cache.service";

jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
jest.mock("@kornhwa/database", () => {
  class PrismaClientKnownRequestError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return { Prisma: { PrismaClientKnownRequestError } };
});

const req = (url = "/api/library/notifications") =>
  ({
    url,
    headers: { "x-kornhwa": "library" },
  }) as unknown as IncomingMessage;

function setup(userId: string | null = "reader-1") {
  const db = {
    work: {
      findFirst: jest.fn().mockResolvedValue({ id: "work-1" }),
      findMany: jest.fn().mockResolvedValue([{ id: "work-1" }]),
    },
    favorite: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    workRating: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    readingProgress: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    personalList: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: "list-1", name: "Favoritas" }),
      update: jest.fn().mockResolvedValue({ id: "list-1", name: "Top" }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    personalListItem: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    collection: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({
        workId: "work-1",
        status: "READING",
        note: "Muy buena",
        updatedAt: new Date("2026-12-20T00:00:00Z"),
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    chapter: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue({ id: "ch-1" }),
      count: jest.fn().mockResolvedValue(0),
    },
    readNotification: {
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
      upsert: jest.fn().mockResolvedValue({}),
    },
    readChapter: {
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const auth = {
    getSession: async () => (userId ? { user: { id: userId } } : null),
  };
  const database = db as unknown as DatabaseService;
  const access = new LibraryAccessService(auth as unknown as AuthService);
  const cache = CacheService.withClient(null);
  const bump = jest.spyOn(cache, "bumpNamespace");
  return {
    bump,
    db,
    service: {
      collection: new CollectionService(database, access, cache),
      reading: new ReadingService(database, access),
      recommendations: new RecommendationsService(database, access),
      organizer: new OrganizerService(database, access, cache),
      notifications: new NotificationsService(database, access),
    },
  };
}

describe("Library Phase 18 (favorites, personal lists, notifications)", () => {
  it("requires authentication", async () => {
    const { service } = setup(null);
    await expect(service.organizer.listFavorites(req())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      service.notifications.listNotifications(req()),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("validates list name and handles duplicate conflict", async () => {
    const { service, db } = setup();
    await expect(
      service.organizer.createPersonalList(req(), { name: "   " }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.organizer.createPersonalList(req(), { name: "a".repeat(81) }),
    ).rejects.toBeInstanceOf(BadRequestException);
    db.personalList.create.mockRejectedValueOnce(
      new (
        Prisma.PrismaClientKnownRequestError as unknown as new (
          code: string,
        ) => Error
      )("P2002"),
    );
    await expect(
      service.organizer.createPersonalList(req(), { name: "Pendientes" }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("enforces list ownership when reading or updating", async () => {
    const { service, db } = setup("reader-2");
    db.personalList.findFirst.mockResolvedValue(null);
    await expect(
      service.organizer.listPersonalListWorks(
        req("/api/library/lists/other/works"),
        "other",
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.organizer.addWorkToPersonalList(req(), "other", "work-1"),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.organizer.renamePersonalList(req(), "other", { name: "Nueva" }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("returns empty notifications when user follows nothing", async () => {
    const { service, db } = setup();
    await expect(
      service.notifications.listNotifications(
        req("/api/library/notifications"),
      ),
    ).resolves.toEqual({ unread: 0, total: 0, items: [] });
    expect(db.chapter.findMany).not.toHaveBeenCalled();
  });

  it("filters notifications by followed works and marks all read", async () => {
    const { service, db } = setup("reader-1");
    const followedAt = new Date("2026-12-01T00:00:00Z");
    const publishedAt = new Date("2026-12-10T00:00:00Z");
    db.collection.findMany.mockResolvedValue([
      { workId: "work-1", createdAt: followedAt },
    ]);
    db.chapter.findMany
      .mockResolvedValueOnce([
        {
          id: "ch-2",
          number: { toString: () => "2" },
          title: "Nuevo",
          publishedAt,
          work: { title: "Luna" },
          readNotifications: [],
        },
      ])
      .mockResolvedValueOnce([{ id: "ch-2" }]);
    db.chapter.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

    const res = await service.notifications.listNotifications(
      req("/api/library/notifications?limit=20&offset=0"),
    );
    expect(res).toEqual({
      unread: 1,
      total: 1,
      items: [
        {
          id: "ch-2",
          workTitle: "Luna",
          number: "2",
          title: "Nuevo",
          publishedAt: publishedAt.toISOString(),
          read: false,
        },
      ],
    });
    expect(db.chapter.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ workId: "work-1", publishedAt: { gte: followedAt } }],
        }),
      }),
    );

    db.readNotification.createMany.mockResolvedValueOnce({ count: 1 });
    const markAll = await service.notifications.markAllNotificationsRead(req());
    expect(markAll).toEqual({ readAll: true, marked: 1 });
    expect(db.readNotification.createMany).toHaveBeenCalledWith({
      data: [{ userId: "reader-1", chapterId: "ch-2" }],
      skipDuplicates: true,
    });
  });

  it("rejects marking an unavailable chapter notification as read", async () => {
    const { service, db } = setup();
    db.chapter.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.notifications.markNotificationRead(req(), "missing"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("validates, stores and removes work ratings", async () => {
    const { service, db, bump } = setup();
    await expect(
      service.organizer.upsertRating(req(), "work-1", { score: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.organizer.upsertRating(req(), "work-1", { score: 6 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.organizer.upsertRating(req(), "work-1", { score: 4.5 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.organizer.upsertRating(req(), "work-1", { score: 5 }),
    ).resolves.toEqual({ workId: "work-1", score: 5 });
    expect(db.workRating.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_workId: { userId: "reader-1", workId: "work-1" } },
        create: { userId: "reader-1", workId: "work-1", score: 5 },
      }),
    );

    await expect(
      service.organizer.removeRating(req(), "work-1"),
    ).resolves.toEqual({
      workId: "work-1",
      score: null,
    });
    expect(db.workRating.deleteMany).toHaveBeenCalledWith({
      where: { userId: "reader-1", workId: "work-1" },
    });
    expect(bump.mock.calls).toEqual([["catalog"], ["catalog"]]);
  });

  it("marks all published chapters up to target editorialOrder as read", async () => {
    const { service, db } = setup();
    db.chapter.findFirst.mockResolvedValueOnce({
      id: "ch-3",
      workId: "work-1",
      editorialOrder: 3,
    });
    db.chapter.findMany.mockResolvedValueOnce([
      { id: "ch-1" },
      { id: "ch-2" },
      { id: "ch-3" },
    ]);

    await expect(service.reading.markReadUpTo(req(), "ch-3")).resolves.toEqual({
      workId: "work-1",
      chapterIds: ["ch-1", "ch-2", "ch-3"],
      markedCount: 3,
    });
    expect(db.readChapter.createMany).toHaveBeenCalledWith({
      data: [
        { userId: "reader-1", chapterId: "ch-1" },
        { userId: "reader-1", chapterId: "ch-2" },
        { userId: "reader-1", chapterId: "ch-3" },
      ],
      skipDuplicates: true,
    });
  });

  it("supports READING status, private notes, batch updates, export and import", async () => {
    const { service, db } = setup();
    await expect(
      service.collection.upsertCollection(req(), "work-1", {
        status: "READING",
        note: "  Muy buena  ",
      }),
    ).resolves.toMatchObject({
      workId: "work-1",
      status: "READING",
      note: "Muy buena",
    });

    await expect(
      service.collection.batchCollection(req(), {
        workIds: ["work-1", "work-2"],
        action: "status",
        status: "COMPLETED",
      }),
    ).resolves.toEqual({ updatedCount: 2 });

    db.collection.findMany.mockResolvedValueOnce([
      {
        workId: "work-1",
        status: "READING",
        note: "Nota",
        updatedAt: new Date("2026-12-20T00:00:00Z"),
      },
    ]);
    db.favorite.findMany.mockResolvedValueOnce([{ workId: "work-1" }]);
    const exported = await service.collection.exportLibrary(req());
    expect(exported.collection).toEqual([
      { workId: "work-1", status: "READING", note: "Nota" },
    ]);
    expect(exported.favorites).toEqual(["work-1"]);

    await expect(
      service.collection.importLibrary(req(), {
        collection: [
          { workId: "work-1", status: "READING", note: "Importada" },
        ],
        favorites: ["work-1"],
      }),
    ).resolves.toEqual({
      importedCollection: 1,
      importedFavorites: 1,
      omittedCollection: 0,
      omittedFavorites: 0,
    });
  });

  it("imports beyond 500, bounding visibility queries and reporting invalid entries", async () => {
    const { service, db } = setup();
    const ids = Array.from({ length: 501 }, (_, i) => "work-" + i);
    db.work.findMany.mockImplementation(({ where }) => {
      expect(where.id.in.length).toBeLessThanOrEqual(100);
      return where.id.in.map((id: string) => ({ id }));
    });
    expect(
      await service.collection.importLibrary(req(), {
        collection: [
          ...ids.map((workId) => ({ workId, status: "READING" })),
          null,
        ],
        favorites: [...ids, "bad id"],
      }),
    ).toEqual({
      importedCollection: 501,
      importedFavorites: 501,
      omittedCollection: 1,
      omittedFavorites: 1,
    });
    expect(db.collection.upsert).toHaveBeenCalledTimes(501);
    expect(db.favorite.upsert).toHaveBeenCalledTimes(501);
  });

  it("marks beyond 500 and counts only inserts won by this request", async () => {
    const { service, db } = setup();
    db.collection.findMany.mockResolvedValue([
      { workId: "work-1", createdAt: new Date(0) },
    ]);
    db.chapter.findMany
      .mockResolvedValueOnce(
        Array.from({ length: 500 }, (_, i) => ({ id: "c-" + i })),
      )
      .mockResolvedValueOnce([{ id: "c-500" }]);
    db.readNotification.createMany
      .mockResolvedValueOnce({ count: 499 })
      .mockResolvedValueOnce({ count: 1 });
    expect(await service.notifications.markAllNotificationsRead(req())).toEqual(
      {
        readAll: true,
        marked: 500,
      },
    );
    expect(db.readNotification.createMany).toHaveBeenCalledTimes(2);
  });

  it("recommends unseen works ranked by the user's top genres", async () => {
    const { service, db } = setup();
    db.favorite.findMany.mockResolvedValueOnce([{ workId: "seed-1" }]);
    db.work.findMany
      .mockResolvedValueOnce([
        { id: "seed-1", genres: [{ genre: { name: "Fantasía" } }] },
      ])
      .mockResolvedValueOnce([
        {
          id: "rec-1",
          title: "Nueva Fantasía",
          synopsis: "Aventura",
          type: "MANHWA",
          status: "ONGOING",
          demography: "Shonen",
          featured: false,
          coverObjectKey: null,
          updatedAt: new Date("2026-12-20T00:00:00Z"),
          genres: [{ genre: { name: "Fantasía" } }],
          _count: { chapters: 12, collections: 5 },
          chapters: [
            {
              id: "ch-12",
              title: "Cap 12",
              number: { toString: () => "12" },
              publishedAt: new Date("2026-12-20T00:00:00Z"),
              editorialOrder: 12,
              coverObjectKey: null,
              currentRevision: { pages: [{ id: "p1" }] },
            },
          ],
        },
      ]);

    const res = await service.recommendations.recommendations(
      req("/api/library/recommendations?limit=6"),
    );
    expect(res.basedOnGenres).toEqual(["Fantasía"]);
    expect(res.items).toHaveLength(1);
    expect(res.items[0].id).toBe("rec-1");
    expect(db.work.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { notIn: ["seed-1"] },
        }),
      }),
    );
  });
});
