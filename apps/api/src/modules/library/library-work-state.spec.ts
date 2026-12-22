import { LibraryAccessService } from "./library-access.service";
import { ReadingService } from "./reading.service";
import type { IncomingMessage } from "node:http";

jest.mock("@kornhwa/database", () => ({
  Prisma: {
    PrismaClientKnownRequestError: class extends Error {
      code = "";
    },
  },
}));
jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));

describe("ReadingService workState chapter reconciliation", () => {
  it("returns the saved published chapter and first unread published chapter in editorial order", async () => {
    const db = {
      collection: { findUnique: jest.fn().mockResolvedValue(null) },
      readingProgress: {
        findUnique: jest.fn().mockResolvedValue({
          workId: "work-1",
          chapterId: "ch-2",
          pageId: "page-2",
          position: { toString: () => "0.5" },
          pageOffset: null,
          version: 1,
          updatedAt: new Date("2026-12-01T00:00:00Z"),
        }),
      },
      readChapter: {
        findMany: jest.fn().mockResolvedValue([{ chapterId: "ch-1" }]),
      },
      chapter: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: "ch-2",
            number: { toString: () => "2" },
          })
          .mockResolvedValueOnce({
            id: "ch-2",
            number: { toString: () => "2" },
          }),
      },
    };
    const auth = { getSession: async () => ({ user: { id: "reader-1" } }) };
    const service = new ReadingService(
      db as never,
      new LibraryAccessService(auth as never),
    );
    const request = {
      url: "/api/library/works/work-1",
      headers: {},
    } as unknown as IncomingMessage;

    const result = await service.workState(request, "work-1");

    expect(db.chapter.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workId: "work-1",
          readBy: { none: { userId: "reader-1" } },
          work: { status: { notIn: ["DRAFT", "WITHDRAWN"] } },
        }),
        orderBy: [{ editorialOrder: "asc" }, { id: "asc" }],
      }),
    );
    expect(result).toMatchObject({
      savedChapter: { id: "ch-2", number: "2" },
      nextUnreadChapter: { id: "ch-2", number: "2" },
    });
  });
});
