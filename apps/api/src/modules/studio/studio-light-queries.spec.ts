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
      job: {
        id: "job-1",
        status: "SUCCEEDED",
        errorCode: null,
        progress: null,
      },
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
});
