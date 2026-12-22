import { BadRequestException, ConflictException } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { AuthService } from "../auth/auth.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import { LibraryAccessService } from "./library-access.service";
import { ReadingService } from "./reading.service";
jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
jest.mock("@kornhwa/database", () => ({
  Prisma: { PrismaClientKnownRequestError: class extends Error {} },
}));
const req = {
  headers: { "x-kornhwa": "library" },
} as unknown as IncomingMessage;
const point = {
  chapterId: "chapter",
  pageId: "page",
  position: 0.5,
  version: 0,
};
function setup() {
  const model = {
    findUnique: jest.fn().mockResolvedValue(null),
    create: jest.fn(({ data }) => ({ ...data, updatedAt: new Date() })),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    findUniqueOrThrow: jest.fn(),
  };
  const db = {
    chapter: {
      findFirst: jest.fn().mockResolvedValue({
        id: "chapter",
        currentRevision: {
          chapterId: "chapter",
          pages: [{ stableId: "page" }],
        },
      }),
    },
    $transaction: (fn: (tx: unknown) => unknown) =>
      fn({ readingProgress: model }),
  };
  const auth = { getSession: async () => ({ user: { id: "reader" } }) };
  return {
    model,
    service: new ReadingService(
      db as unknown as DatabaseService,
      new LibraryAccessService(auth as unknown as AuthService),
    ),
  };
}
describe("Reading progress offsets", () => {
  it.each([-1, 1.01, NaN, Infinity, "0.4", null])(
    "rejects invalid offsets %p",
    async (pageOffset) => {
      await expect(
        setup().service.updateProgress(req, "book", { ...point, pageOffset }),
      ).rejects.toThrow(BadRequestException);
    },
  );
  it("rounds offsets to five digits and preserves legacy writes", async () => {
    const { service } = setup();
    await expect(
      service.updateProgress(req, "book", { ...point, pageOffset: 0.876543 }),
    ).resolves.toMatchObject({ pageOffset: "0.87654", position: "0.50000" });
    await expect(
      service.updateProgress(req, "book", point),
    ).resolves.toMatchObject({ pageOffset: null });
  });
  it("returns the remote offset on conflict and accepts a versioned update", async () => {
    const { service, model } = setup();
    const existing = {
      ...point,
      workId: "book",
      updatedAt: new Date(),
      version: 3,
      pageOffset: 0.4,
    };
    model.findUnique.mockResolvedValue(existing);
    await expect(
      service.updateProgress(req, "book", point),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.updateProgress(req, "book", point),
    ).rejects.toMatchObject({
      response: { current: { pageOffset: "0.4", version: 3 } },
    });
    expect(model.updateMany).not.toHaveBeenCalled();
    model.findUniqueOrThrow.mockResolvedValue({
      ...existing,
      version: 4,
      pageOffset: 0.8,
    });
    await expect(
      service.updateProgress(req, "book", {
        ...point,
        version: 3,
        pageOffset: 0.8,
      }),
    ).resolves.toMatchObject({ pageOffset: "0.8", version: 4 });
    expect(model.updateMany).toHaveBeenCalledWith({
      where: { userId: "reader", workId: "book", version: 3 },
      data: expect.objectContaining({ pageOffset: "0.80000" }),
    });
  });
});
