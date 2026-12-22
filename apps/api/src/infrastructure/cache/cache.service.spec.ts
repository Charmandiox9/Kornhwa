import { CacheService, type CacheClient } from "./cache.service";

describe("CacheService", () => {
  it("returns cached value on hit without calling loader", async () => {
    const client: CacheClient = {
      get: jest.fn().mockResolvedValue(JSON.stringify({ ok: true })),
      set: jest.fn(),
    };
    const cache = new CacheService(client);
    const loader = jest.fn().mockResolvedValue({ ok: false });
    await expect(cache.getOrSet("k1", 30, loader)).resolves.toEqual({
      ok: true,
    });
    expect(loader).not.toHaveBeenCalled();
  });

  it("loads and caches value on miss", async () => {
    const client: CacheClient = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue("OK"),
    };
    const cache = new CacheService(client);
    const loader = jest.fn().mockResolvedValue(["Fantasía"]);
    await expect(cache.getOrSet("genres", 60, loader)).resolves.toEqual([
      "Fantasía",
    ]);
    expect(client.set).toHaveBeenCalledWith(
      "genres",
      JSON.stringify(["Fantasía"]),
      "EX",
      60,
    );
  });

  it("degrades gracefully to loader when Redis fails or is disabled", async () => {
    const broken: CacheClient = {
      get: jest.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      set: jest.fn().mockRejectedValue(new Error("ECONNREFUSED")),
    };
    const cache = new CacheService(broken);
    await expect(
      cache.getOrSet("k2", 30, async () => ({ items: [1, 2] })),
    ).resolves.toEqual({ items: [1, 2] });

    const disabled = new CacheService(null);
    await expect(disabled.getOrSet("k3", 30, async () => "live")).resolves.toBe(
      "live",
    );
  });
});
