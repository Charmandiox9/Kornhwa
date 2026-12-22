import { CacheService, type CacheClient } from "./cache.service";

describe("CacheService resilience", () => {
  it("fails open in getOrSet when Redis get rejects with a connection or timeout error", async () => {
    const client: CacheClient = {
      get: jest.fn().mockRejectedValue(new Error("Command timed out")),
      set: jest.fn().mockResolvedValue("OK"),
    };
    const cache = CacheService.withClient(client);
    const loader = jest.fn().mockResolvedValue({ items: ["a", "b"] });

    await expect(cache.getOrSet("catalog:list", 60, loader)).resolves.toEqual({
      items: ["a", "b"],
    });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(client.set).not.toHaveBeenCalled();
  });

  it("returns fresh data in getOrSet when Redis set rejects after a cache miss", async () => {
    const client: CacheClient = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockRejectedValue(new Error("ECONNRESET")),
    };
    const cache = CacheService.withClient(client);
    const loader = jest.fn().mockResolvedValue({ total: 42 });

    await expect(cache.getOrSet("catalog:count", 60, loader)).resolves.toEqual({
      total: 42,
    });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(client.set).toHaveBeenCalledTimes(1);
  });

  it("does not throw an unhandled exception in bumpNamespace when Redis incr fails", async () => {
    const client: CacheClient = {
      get: jest.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      set: jest.fn().mockRejectedValue(new Error("ECONNREFUSED")),
      incr: jest.fn().mockRejectedValue(new Error("ECONNREFUSED")),
    };
    const cache = CacheService.withClient(client);

    await expect(cache.bumpNamespace("catalog")).resolves.toBeUndefined();
    expect(client.incr).toHaveBeenCalledWith("kornhwa:cache:ver:catalog");
  });

  it("resumes reading and writing normally once Redis recovers", async () => {
    const store = new Map<string, string>();
    let available = false;

    const client: CacheClient = {
      get: jest.fn(async (key: string) => {
        if (!available) throw new Error("Redis unavailable");
        return store.get(key) ?? null;
      }),
      set: jest.fn(async (key: string, value: string) => {
        if (!available) throw new Error("Redis unavailable");
        store.set(key, value);
        return "OK";
      }),
      incr: jest.fn(async (key: string) => {
        if (!available) throw new Error("Redis unavailable");
        const next = Number(store.get(key) ?? "0") + 1;
        store.set(key, String(next));
        return next;
      }),
    };

    const cache = CacheService.withClient(client);
    const loader = jest
      .fn()
      .mockResolvedValueOnce({ version: 1 })
      .mockResolvedValueOnce({ version: 2 })
      .mockResolvedValueOnce({ version: 3 });

    // During outage: fails open and does not cache.
    await expect(cache.getOrSet("k:resilience", 60, loader)).resolves.toEqual({
      version: 1,
    });
    expect(store.size).toBe(0);

    // Redis recovers: miss loads and writes to Redis.
    available = true;
    await expect(cache.getOrSet("k:resilience", 60, loader)).resolves.toEqual({
      version: 2,
    });
    expect(store.get("k:resilience")).toBe(JSON.stringify({ version: 2 }));

    // Subsequent call hits Redis without invoking loader.
    await expect(cache.getOrSet("k:resilience", 60, loader)).resolves.toEqual({
      version: 2,
    });
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
