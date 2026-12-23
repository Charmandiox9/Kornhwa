import { NotFoundException } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { WorksService } from "./works.service";
import { workInclude, workLightInclude } from "./studio.mapper";

jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
jest.mock("./studio-access.service", () => ({ StudioAccessService: class {} }));

describe("studio light queries", () => {
  const req = {} as IncomingMessage;

  function buildLightWork(pageCount = 12) {
    return {
      id: "work-1",
      title: "Obra Uno",
      synopsis: "Sinopsis",
      author: "Autor",
      artist: null,
      demography: null,
      category: null,
      contentRating: null,
      releaseYear: 2024,
      coverObjectKey: null,
      type: "MANHWA",
      status: "ONGOING",
      downloadsEnabled: false,
      aliases: [{ value: "Alias 1" }],
      genres: [{ genre: { name: "Acción" } }],
      chapters: [
        {
          id: "chapter-1",
          number: 1,
          title: "Capítulo 1",
          coverObjectKey: null,
          status: "DRAFT",
          currentRevisionId: null,
          revisions: [
            {
              id: "revision-1",
              status: "DRAFT",
              version: 2,
              pageCount: 10,
              scheduledAt: null,
              scheduledTimezone: null,
              _count: { pages: pageCount },
            },
          ],
        },
      ],
    };
  }

  function buildFullWork() {
    return {
      ...buildLightWork(),
      chapters: [
        {
          id: "chapter-1",
          number: 1,
          title: "Capítulo 1",
          coverObjectKey: null,
          status: "DRAFT",
          currentRevisionId: null,
          revisions: [
            {
              id: "revision-1",
              status: "DRAFT",
              version: 2,
              pageCount: 0,
              scheduledAt: null,
              scheduledTimezone: null,
              pages: [
                { id: "page-1", position: 1, warning: null },
                { id: "page-2", position: 2, warning: null },
              ],
            },
          ],
        },
      ],
    };
  }

  it("uses workLightInclude without pages when works(req, true) is called", async () => {
    const job = {
      id: "job-1",
      revisionId: "revision-1",
      status: "SUCCEEDED",
      errorCode: null,
      payload: null,
    };
    const tx = {
      work: {
        findMany: jest.fn().mockResolvedValue([buildLightWork(12)]),
      },
      job: {
        findMany: jest.fn().mockResolvedValue([job]),
      },
    };
    const db = {
      $transaction: jest.fn((read, options) => {
        expect(options.isolationLevel).toBe("RepeatableRead");
        return read(tx);
      }),
    };
    const access = {
      user: jest.fn().mockResolvedValue({ id: "user-1", admin: false }),
    };

    const result = await new WorksService(db as never, access as never).works(
      req,
      true,
    );

    expect(tx.work.findMany).toHaveBeenCalledWith({
      where: { assignments: { some: { userId: "user-1" } } },
      include: workLightInclude,
      orderBy: { updatedAt: "desc" },
    });
    expect("include" in workLightInclude.chapters.include.revisions).toBe(
      false,
    );
    expect(result).toHaveLength(1);
    expect(result[0].chapters[0]).toMatchObject({
      id: "chapter-1",
      pageCount: 12,
      pages: [],
      pageWarnings: [],
      job: {
        id: "job-1",
        status: "SUCCEEDED",
        errorCode: null,
        progress: null,
      },
    });
  });

  it("includes pageWarnings in light mode while keeping pages empty", async () => {
    const work = buildLightWork(12);
    const warnings = [
      { id: "page-3", position: 3, warning: "No se pudo descargar la imagen" },
      { id: "page-7", position: 7, warning: "Formato no soportado" },
    ];
    Object.assign(work.chapters[0].revisions[0], {
      pages: [
        warnings[0],
        { id: "page-5", position: 5, warning: null },
        { id: "page-6", position: 6, warning: "" },
        warnings[1],
      ],
    });
    const tx = {
      work: {
        findMany: jest.fn().mockResolvedValue([work]),
      },
      job: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const db = {
      $transaction: jest.fn((read) => read(tx)),
    };
    const access = {
      user: jest.fn().mockResolvedValue({ id: "user-1", admin: false }),
    };

    const result = await new WorksService(db as never, access as never).works(
      req,
      true,
    );

    expect(workLightInclude.chapters.include.revisions.select.pages).toEqual({
      where: { warning: { not: null } },
      orderBy: { position: "asc" },
      select: { id: true, position: true, warning: true },
    });
    expect(result[0].chapters[0]).toMatchObject({
      id: "chapter-1",
      pageCount: 12,
      pages: [],
      pageWarnings: warnings,
    });
  });

  it("keeps full pages and pageCount when works(req, false) is called", async () => {
    const tx = {
      work: {
        findMany: jest.fn().mockResolvedValue([buildFullWork()]),
      },
      job: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const db = {
      $transaction: jest.fn((read) => read(tx)),
    };
    const access = {
      user: jest.fn().mockResolvedValue({ id: "admin-1", admin: true }),
    };

    const result = await new WorksService(db as never, access as never).works(
      req,
      false,
    );

    expect(tx.work.findMany).toHaveBeenCalledWith({
      where: {},
      include: workInclude,
      orderBy: { updatedAt: "desc" },
    });
    expect(result[0].chapters[0]).toMatchObject({
      id: "chapter-1",
      pageCount: 2,
      pages: [
        { id: "page-1", position: 1 },
        { id: "page-2", position: 2 },
      ],
    });
  });

  it("returns a single work in light mode with work(req, id, true)", async () => {
    const tx = {
      work: {
        findFirst: jest.fn().mockResolvedValue(buildLightWork(7)),
      },
      job: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const db = {
      $transaction: jest.fn((read) => read(tx)),
    };
    const access = {
      user: jest.fn().mockResolvedValue({ id: "pub-1", admin: false }),
    };

    const result = await new WorksService(db as never, access as never).work(
      req,
      "work-1",
      true,
    );

    expect(tx.work.findFirst).toHaveBeenCalledWith({
      where: {
        id: "work-1",
        assignments: { some: { userId: "pub-1" } },
      },
      include: workLightInclude,
    });
    expect(result.chapters[0]).toMatchObject({
      pageCount: 7,
      pages: [],
    });
  });

  it("throws NotFoundException when work does not exist or publisher lacks assignment", async () => {
    const tx = {
      work: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      job: {
        findMany: jest.fn(),
      },
    };
    const db = {
      $transaction: jest.fn((read) => read(tx)),
    };
    const access = {
      user: jest.fn().mockResolvedValue({ id: "pub-1", admin: false }),
    };

    await expect(
      new WorksService(db as never, access as never).work(req, "work-1", true),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      new WorksService(db as never, access as never).work(
        req,
        "invalid id!",
        true,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.work.findFirst).toHaveBeenCalledTimes(1);
  });

  it("computes lightweight studio summary counts scoped to the user", async () => {
    const tx = {
      work: {
        count: jest.fn().mockResolvedValueOnce(5).mockResolvedValueOnce(3),
      },
      chapter: {
        groupBy: jest.fn().mockResolvedValue([
          { status: "PUBLISHED", _count: { _all: 10 } },
          { status: "DRAFT", _count: { _all: 4 } },
          { status: "READY", _count: { _all: 2 } },
          { status: "PROCESSING", _count: { _all: 1 } },
          { status: "FAILED", _count: { _all: 1 } },
          { status: "WITHDRAWN", _count: { _all: 3 } },
        ]),
        count: jest.fn().mockResolvedValue(2),
      },
      job: {
        groupBy: jest.fn().mockResolvedValue([
          { status: "QUEUED", _count: { _all: 2 } },
          { status: "RUNNING", _count: { _all: 1 } },
          { status: "FAILED", _count: { _all: 4 } },
        ]),
      },
    };
    const db = {
      $transaction: jest.fn((read, options) => {
        expect(options.isolationLevel).toBe("RepeatableRead");
        return read(tx);
      }),
    };
    const access = {
      user: jest.fn().mockResolvedValue({ id: "pub-1", admin: false }),
    };

    const result = await new WorksService(db as never, access as never).summary(
      req,
    );

    expect(tx.work.count).toHaveBeenNthCalledWith(1, {
      where: { assignments: { some: { userId: "pub-1" } } },
    });
    expect(tx.chapter.groupBy).toHaveBeenCalledWith({
      by: ["status"],
      where: { work: { assignments: { some: { userId: "pub-1" } } } },
      _count: { _all: true },
    });
    expect(tx.job.groupBy).toHaveBeenCalledWith({
      by: ["status"],
      where: {
        type: "IMPORT_PROCESSING",
        status: { in: ["QUEUED", "RUNNING", "FAILED"] },
        ownerId: "pub-1",
      },
      _count: { _all: true },
    });
    expect(result).toEqual({
      totalWorks: 5,
      publishedWorks: 3,
      totalChapters: 21,
      publishedChapters: 10,
      draftReviewChapters: 8,
      queuedJobs: 3,
      failedJobs: 4,
      chaptersWithImageWarnings: 2,
    });
  });

  it("paginates works and filters by title/alias in worksPage()", async () => {
    const tx = {
      work: {
        count: jest.fn().mockResolvedValue(25),
        findMany: jest.fn().mockResolvedValue([buildLightWork(4)]),
      },
      job: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const db = {
      $transaction: jest.fn((read) => read(tx)),
    };
    const access = {
      user: jest.fn().mockResolvedValue({ id: "admin-1", admin: true }),
    };

    const result = await new WorksService(
      db as never,
      access as never,
    ).worksPage(req, true, { page: "1", pageSize: "10", q: "Obra" });

    expect(tx.work.count).toHaveBeenCalledWith({
      where: {
        AND: [
          {},
          {
            OR: [
              { title: { contains: "Obra", mode: "insensitive" } },
              {
                aliases: {
                  some: { value: { contains: "Obra", mode: "insensitive" } },
                },
              },
            ],
          },
        ],
      },
    });
    expect(tx.work.findMany).toHaveBeenCalledWith({
      where: {
        AND: [
          {},
          {
            OR: [
              { title: { contains: "Obra", mode: "insensitive" } },
              {
                aliases: {
                  some: { value: { contains: "Obra", mode: "insensitive" } },
                },
              },
            ],
          },
        ],
      },
      include: workLightInclude,
      orderBy: { updatedAt: "desc" },
      skip: 0,
      take: 10,
    });
    expect(result).toMatchObject({
      total: 25,
      page: 1,
      pageSize: 10,
      hasMore: true,
    });
    expect(result.items).toHaveLength(1);
  });
});
