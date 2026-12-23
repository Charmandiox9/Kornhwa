import type { IncomingMessage } from "node:http";
import type { AuthService } from "../auth/auth.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import { buildWorkFilter, excludeAdultContentFilter } from "./catalog-criteria";
import { CatalogController } from "./catalog.controller";
import { CatalogService } from "./catalog.service";

jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));

describe("Adult content (+18) catalog filtering", () => {
  it("excludes adult content by default in buildWorkFilter and includes it when includeAdult is true", () => {
    const defaultWhere = buildWorkFilter();
    expect(defaultWhere?.AND).toEqual([excludeAdultContentFilter]);

    const explicitFalseWhere = buildWorkFilter(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { includeAdult: false },
    );
    expect(explicitFalseWhere?.AND).toEqual([excludeAdultContentFilter]);

    const includeAdultWhere = buildWorkFilter(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { includeAdult: true },
    );
    expect(includeAdultWhere?.AND).toBeUndefined();
  });

  it("passes includeAdult: false for guests and users with showAdultContent: false, and true when enabled in summary and latest", async () => {
    const userFindUnique = jest.fn();
    const workFindMany = jest.fn().mockResolvedValue([]);
    const chapterFindMany = jest.fn().mockResolvedValue([]);
    const service = new CatalogService({
      user: { findUnique: userFindUnique },
      work: { findMany: workFindMany },
      chapter: { findMany: chapterFindMany },
    } as unknown as DatabaseService);

    const summarySpy = jest.spyOn(service, "summary");
    const latestSpy = jest.spyOn(service, "latest");

    const getSession = jest.fn();
    const controller = new CatalogController(service, {
      getSession,
    } as unknown as AuthService);
    const req = { headers: {} } as IncomingMessage;

    // 1. Guest (no session)
    getSession.mockResolvedValueOnce(null);
    await controller.summary(req);
    expect(summarySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeAdult: false }),
    );
    expect(workFindMany.mock.calls[0][0].where.AND).toContainEqual(
      excludeAdultContentFilter,
    );

    getSession.mockResolvedValueOnce(null);
    await controller.latest(req);
    expect(latestSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeAdult: false }),
      undefined,
    );
    expect(chapterFindMany.mock.calls[0][0].where.work.OR).toEqual(
      excludeAdultContentFilter.OR,
    );
    expect(userFindUnique).not.toHaveBeenCalled();

    // 2. Authenticated user with showAdultContent: false
    getSession.mockResolvedValueOnce({ user: { id: "user-safe" } });
    userFindUnique.mockResolvedValueOnce({ showAdultContent: false });
    await controller.summary(req);
    expect(summarySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeAdult: false }),
    );
    expect(workFindMany.mock.calls[1][0].where.AND).toContainEqual(
      excludeAdultContentFilter,
    );

    getSession.mockResolvedValueOnce({ user: { id: "user-safe" } });
    userFindUnique.mockResolvedValueOnce({ showAdultContent: false });
    await controller.latest(req);
    expect(latestSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeAdult: false }),
      undefined,
    );
    expect(chapterFindMany.mock.calls[1][0].where.work.OR).toEqual(
      excludeAdultContentFilter.OR,
    );

    // 3. Authenticated user with showAdultContent: true
    getSession.mockResolvedValueOnce({ user: { id: "user-adult" } });
    userFindUnique.mockResolvedValueOnce({ showAdultContent: true });
    await controller.summary(req);
    expect(summarySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeAdult: true }),
    );
    expect(workFindMany.mock.calls[2][0].where.AND).toBeUndefined();

    getSession.mockResolvedValueOnce({ user: { id: "user-adult" } });
    userFindUnique.mockResolvedValueOnce({ showAdultContent: true });
    await controller.latest(req);
    expect(latestSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeAdult: true }),
      undefined,
    );
    expect(chapterFindMany.mock.calls[2][0].where.work.OR).toBeUndefined();

    // 4. Reuses resolved session without calling getSession twice
    getSession.mockClear();
    getSession.mockResolvedValueOnce({ user: { id: "user-adult" } });
    userFindUnique.mockResolvedValueOnce({ showAdultContent: true });
    await controller.summary(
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
    );
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(summarySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: "user-adult", includeAdult: true }),
    );

    getSession.mockClear();
    getSession.mockResolvedValueOnce({ user: { id: "user-adult" } });
    userFindUnique.mockResolvedValueOnce({ showAdultContent: true });
    await controller.latest(req, "following");
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(latestSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ includeAdult: true }),
      "user-adult",
    );
  });
});
