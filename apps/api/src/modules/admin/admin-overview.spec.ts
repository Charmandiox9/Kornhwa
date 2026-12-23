import type { AuthService } from "../auth/auth.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import { AdminService } from "./admin.service";

jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));

describe("AdminService overview indicators", () => {
  it("computes activeUsers24h, downloads and avgProcessingMs", async () => {
    const db = {
      userRole: { findUnique: jest.fn().mockResolvedValue({ role: "ADMIN" }) },
      user: { count: jest.fn().mockResolvedValue(25) },
      session: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ userId: "u1" }, { userId: "u2" }]),
      },
      work: {
        count: jest.fn().mockResolvedValueOnce(10).mockResolvedValueOnce(8),
      },
      chapter: {
        count: jest.fn().mockResolvedValueOnce(50).mockResolvedValueOnce(45),
        findMany: jest.fn().mockResolvedValue([
          {
            id: "ch-1",
            number: "1",
            title: "Inicio",
            workId: "w-1",
            work: {
              id: "w-1",
              title: "Obra Uno",
              coverObjectKey: "covers/w-1.webp",
            },
          },
          {
            id: "ch-2",
            number: "2",
            title: "Giro",
            workId: "w-1",
            work: {
              id: "w-1",
              title: "Obra Uno",
              coverObjectKey: "covers/w-1.webp",
            },
          },
          {
            id: "ch-3",
            number: "5",
            title: null,
            workId: "w-2",
            work: { id: "w-2", title: "Obra Dos", coverObjectKey: null },
          },
        ]),
      },
      page: {
        aggregate: jest.fn().mockResolvedValue({
          _count: { _all: 900 },
          _sum: { bytes: BigInt(1048576) },
        }),
      },
      job: {
        groupBy: jest
          .fn()
          .mockResolvedValue([{ status: "SUCCEEDED", _count: { _all: 2 } }]),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([
          {
            createdAt: new Date("2026-12-22T00:00:00.000Z"),
            updatedAt: new Date("2026-12-22T00:00:02.000Z"),
          },
          {
            createdAt: new Date("2026-12-22T00:01:00.000Z"),
            updatedAt: new Date("2026-12-22T00:01:04.000Z"),
          },
        ]),
      },
      readChapter: {
        count: jest
          .fn()
          .mockResolvedValueOnce(12)
          .mockResolvedValueOnce(80)
          .mockResolvedValueOnce(240),
        groupBy: jest.fn().mockResolvedValue([
          { chapterId: "ch-1", _count: { _all: 40 } },
          { chapterId: "ch-3", _count: { _all: 35 } },
          { chapterId: "ch-2", _count: { _all: 20 } },
        ]),
      },
      auditEvent: {
        count: jest
          .fn()
          .mockResolvedValueOnce(3)
          .mockResolvedValueOnce(14)
          .mockResolvedValueOnce(50)
          .mockResolvedValueOnce(7),
      },
    };
    const auth = {
      getSession: jest.fn().mockResolvedValue({ user: { id: "admin-1" } }),
    };
    const service = new AdminService(
      db as unknown as DatabaseService,
      auth as unknown as AuthService,
    );
    const res = await service.overview({});
    expect(res.counts.activeUsers24h).toBe(2);
    expect(res.jobs.avgProcessingMs).toBe(3000);
    expect(res.activity.reads30d).toBe(240);
    expect(res.activity.downloads24h).toBe(3);
    expect(res.activity.downloads7d).toBe(14);
    expect(res.activity.downloads30d).toBe(50);
    expect(res.activity.audits24h).toBe(7);
    expect(res.reading.topChapters).toEqual([
      {
        id: "ch-1",
        number: "1",
        title: "Inicio",
        workId: "w-1",
        workTitle: "Obra Uno",
        reads30d: 40,
      },
      {
        id: "ch-3",
        number: "5",
        title: null,
        workId: "w-2",
        workTitle: "Obra Dos",
        reads30d: 35,
      },
      {
        id: "ch-2",
        number: "2",
        title: "Giro",
        workId: "w-1",
        workTitle: "Obra Uno",
        reads30d: 20,
      },
    ]);
    expect(res.reading.topWorks).toEqual([
      {
        id: "w-1",
        title: "Obra Uno",
        coverUrl: "/api/media/covers/w-1",
        reads30d: 60,
      },
      {
        id: "w-2",
        title: "Obra Dos",
        coverUrl: null,
        reads30d: 35,
      },
    ]);
  });
});
