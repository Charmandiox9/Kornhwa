import type { IncomingMessage } from "node:http";
import { ChaptersService } from "./chapters.service";
import { WorksService } from "./works.service";
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
jest.mock("./studio-access.service", () => ({ StudioAccessService: class {} }));
describe("studio import snapshots", () => {
  it("reads pages and job status from the same snapshot in both endpoints", async () => {
    const job = { id: "job", status: "SUCCEEDED", errorCode: null };
    const chapter = {
      id: "chapter",
      workId: "work",
      number: 1,
      revisions: [{ id: "revision", pages: [{ id: "page", position: 1 }] }],
    };
    const tx = {
      chapter: { findUnique: jest.fn().mockResolvedValue(chapter) },
      work: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: "work", aliases: [], genres: [], chapters: [chapter] },
          ]),
      },
      job: {
        findFirst: jest.fn().mockResolvedValue(job),
        findMany: jest
          .fn()
          .mockResolvedValue([{ ...job, revisionId: "revision" }]),
      },
    };
    const db = {
      $transaction: jest.fn((read, options) => {
        expect(options.isolationLevel).toBe("RepeatableRead");
        return read(tx);
      }),
    };
    const access = {
      user: jest.fn().mockResolvedValue({ id: "user", admin: false }),
      assigned: jest.fn(),
    };
    const req = {} as IncomingMessage;
    const detail = await new ChaptersService(
      db as never,
      access as never,
    ).getChapter(req, "chapter");
    expect(detail).toMatchObject({ job, pages: [{ id: "page" }] });
    expect(access.assigned).toHaveBeenCalledWith("work", "user", false, tx);
    const list = await new WorksService(db as never, access as never).works(
      req,
    );
    expect(list).toMatchObject([
      { chapters: [{ job, pages: [{ id: "page" }] }] },
    ]);
    expect(db.$transaction).toHaveBeenCalledTimes(2);
  });
});
