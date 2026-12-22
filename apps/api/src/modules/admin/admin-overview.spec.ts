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
        count: jest.fn().mockResolvedValueOnce(12).mockResolvedValueOnce(80),
      },
      auditEvent: {
        count: jest
          .fn()
          .mockResolvedValueOnce(3)
          .mockResolvedValueOnce(14)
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
    expect(res.activity.downloads24h).toBe(3);
    expect(res.activity.downloads7d).toBe(14);
    expect(res.activity.audits24h).toBe(7);
  });
});
