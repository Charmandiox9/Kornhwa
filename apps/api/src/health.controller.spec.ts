jest.mock("./database.service", () => ({ DatabaseService: class {} }));
import { HealthController } from "./health.controller";
describe("readiness", () => {
  const check = ($queryRaw: () => Promise<unknown>) =>
    new HealthController({ $queryRaw } as never).ready();
  it("accepts an empty migrated catalog", async () => {
    await expect(check(async () => [])).resolves.toEqual({ status: "ok" });
  });
  it("does not expose schema errors", async () => {
    await expect(
      check(async () => {
        throw Error("missing Work.artist");
      }),
    ).rejects.toMatchObject({ status: 503, response: { status: "not_ready" } });
  });
  it("bounds a stalled check", async () => {
    jest.useFakeTimers();
    try {
      const result = expect(
        check(() => new Promise(() => {})),
      ).rejects.toMatchObject({ status: 503 });
      await jest.advanceTimersByTimeAsync(2000);
      await result;
    } finally {
      jest.useRealTimers();
    }
  });
});
