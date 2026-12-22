import { BadRequestException, ConflictException } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { CacheService } from "../../infrastructure/cache/cache.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import type { StudioAccessService } from "./studio-access.service";
import { ChaptersService } from "./chapters.service";

jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
jest.mock("../../infrastructure/cache/cache.service", () => ({
  CacheService: class {},
}));
jest.mock("./studio-access.service", () => ({
  StudioAccessService: class {},
}));

const req = { headers: {} } as unknown as IncomingMessage;

type MockChapter = {
  id: string;
  workId: string;
  status: string;
  currentRevisionId: string | null;
  publishedAt: Date | null;
  revisions: Array<{
    id: string;
    status: string;
    version: number;
    pageCount: number;
    pages: Array<{ id: string; position: number; objectKey: string }>;
  }>;
};

function makeChapter(
  id: string,
  overrides: Partial<MockChapter> = {},
): MockChapter {
  return {
    id,
    workId: "w-1",
    status: "DRAFT",
    currentRevisionId: null,
    publishedAt: null,
    revisions: [
      {
        id: `rev-${id}`,
        status: "READY",
        version: 2,
        pageCount: 2,
        pages: [
          { id: `p-${id}-1`, position: 1, objectKey: `pages/${id}/1.webp` },
          { id: `p-${id}-2`, position: 2, objectKey: `pages/${id}/2.webp` },
        ],
      },
    ],
    ...overrides,
  };
}

function setup(
  work: { id: string; status: string; coverObjectKey: string | null } = {
    id: "w-1",
    status: "DRAFT",
    coverObjectKey: null,
  },
  chapters: MockChapter[] = [makeChapter("ch-1"), makeChapter("ch-2")],
) {
  const tx = {
    chapterRevision: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    chapter: {
      update: jest.fn().mockResolvedValue({}),
    },
    auditEvent: {
      create: jest.fn().mockResolvedValue({}),
    },
  };
  const db = {
    work: {
      findUnique: jest.fn().mockResolvedValue(work),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    chapter: {
      findMany: jest.fn().mockResolvedValue(chapters),
    },
    $transaction: jest.fn((fn: (client: unknown) => unknown) => fn(tx)),
  };
  const access = {
    user: jest.fn().mockResolvedValue({ id: "pub-1", admin: false }),
    authorizeWrite: jest.fn().mockResolvedValue(undefined),
  };
  const cache = {
    bumpNamespace: jest.fn().mockResolvedValue(undefined),
  };
  return {
    db,
    tx,
    access,
    cache,
    service: new ChaptersService(
      db as unknown as DatabaseService,
      access as unknown as StudioAccessService,
      cache as unknown as CacheService,
    ),
  };
}

describe("Studio batch publish", () => {
  it("publishes multiple READY chapters, transitions DRAFT -> ONGOING, sets default cover, and bumps catalog cache once", async () => {
    const ch1 = makeChapter("ch-1", { currentRevisionId: "old-rev-1" });
    const ch2 = makeChapter("ch-2");
    const { service, db, tx, cache } = setup(
      { id: "w-1", status: "DRAFT", coverObjectKey: null },
      [ch1, ch2],
    );

    const result = await service.publishBatch(req, "w-1", {
      confirmed: true,
      chapters: [
        { chapterId: "ch-1", revisionId: "rev-ch-1", version: 2 },
        { chapterId: "ch-2", revisionId: "rev-ch-2", version: 2 },
        // duplicate should be ignored keeping order
        { chapterId: "ch-1", revisionId: "rev-ch-1", version: 2 },
      ],
    });

    expect(result).toEqual({
      publishedCount: 2,
      publishedIds: ["ch-1", "ch-2"],
      skipped: [],
    });
    expect(tx.chapter.update).toHaveBeenCalledTimes(2);
    expect(tx.chapterRevision.updateMany).toHaveBeenCalledWith({
      where: { id: "old-rev-1", status: "PUBLISHED" },
      data: { status: "WITHDRAWN" },
    });
    expect(tx.auditEvent.create).toHaveBeenCalledTimes(2);
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: "pub-1",
        action: "CHAPTER_PUBLISHED",
        subjectType: "Chapter",
        subjectId: "ch-1",
        metadata: { revisionId: "rev-ch-1", batch: true },
      }),
    });
    expect(db.work.updateMany).toHaveBeenCalledTimes(1);
    expect(db.work.updateMany).toHaveBeenCalledWith({
      where: { id: "w-1", status: { not: "WITHDRAWN" } },
      data: expect.objectContaining({
        status: "ONGOING",
        coverObjectKey: "pages/ch-1/1.webp",
      }),
    });
    expect(cache.bumpNamespace).toHaveBeenCalledTimes(1);
    expect(cache.bumpNamespace).toHaveBeenCalledWith("catalog");
  });

  it("publishes valid chapters and reports invalid ones in skipped", async () => {
    const valid = makeChapter("ch-valid");
    const stale = makeChapter("ch-stale", {
      revisions: [
        {
          id: "rev-ch-stale",
          status: "READY",
          version: 5,
          pageCount: 1,
          pages: [
            { id: "p-s-1", position: 1, objectKey: "pages/ch-stale/1.webp" },
          ],
        },
      ],
    });
    const draft = makeChapter("ch-draft", {
      revisions: [
        {
          id: "rev-ch-draft",
          status: "DRAFT",
          version: 1,
          pageCount: 0,
          pages: [],
        },
      ],
    });
    const { service, cache } = setup(
      { id: "w-1", status: "ONGOING", coverObjectKey: "covers/w-1.webp" },
      [valid, stale, draft],
    );

    const result = await service.publishBatch(req, "w-1", {
      confirmed: true,
      chapters: [
        { chapterId: "ch-valid", revisionId: "rev-ch-valid", version: 2 },
        { chapterId: "ch-stale", revisionId: "rev-ch-stale", version: 4 },
        { chapterId: "ch-draft", revisionId: "rev-ch-draft", version: 1 },
        { chapterId: "ch-missing", revisionId: "rev-missing", version: 1 },
      ],
    });

    expect(result).toEqual({
      publishedCount: 1,
      publishedIds: ["ch-valid"],
      skipped: [
        {
          chapterId: "ch-stale",
          reason: "La revisión cambió antes de publicar.",
        },
        {
          chapterId: "ch-draft",
          reason: "La revisión debe estar lista y con páginas válidas.",
        },
        {
          chapterId: "ch-missing",
          reason: "Capítulo no encontrado en esta obra.",
        },
      ],
    });
    expect(cache.bumpNamespace).toHaveBeenCalledTimes(1);
  });

  it("rejects with 400 when unconfirmed, empty, or over 200 items, and 409 when work is WITHDRAWN", async () => {
    const { service } = setup();

    await expect(
      service.publishBatch(req, "w-1", {
        confirmed: false,
        chapters: [{ chapterId: "ch-1", revisionId: "rev-ch-1", version: 2 }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.publishBatch(req, "w-1", {
        confirmed: true,
        chapters: [],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const tooMany = Array.from({ length: 201 }, (_, i) => ({
      chapterId: `ch-${i}`,
      revisionId: `rev-${i}`,
      version: 1,
    }));
    await expect(
      service.publishBatch(req, "w-1", {
        confirmed: true,
        chapters: tooMany,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const withdrawn = setup({
      id: "w-1",
      status: "WITHDRAWN",
      coverObjectKey: null,
    });
    await expect(
      withdrawn.service.publishBatch(req, "w-1", {
        confirmed: true,
        chapters: [{ chapterId: "ch-1", revisionId: "rev-ch-1", version: 2 }],
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
