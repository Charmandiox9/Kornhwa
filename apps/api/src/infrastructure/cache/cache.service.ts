import { Injectable, OnModuleDestroy } from "@nestjs/common";
import Redis from "ioredis";

export interface CacheClient {
  get(key: string): Promise<string | null>;
  set(
    key: string,
    value: string,
    mode: "EX",
    seconds: number,
  ): Promise<unknown>;
  incr?(key: string): Promise<number>;
  disconnect?(): void;
}

@Injectable()
export class CacheService implements OnModuleDestroy {
  private client: CacheClient | null = null;
  private ownsClient = false;

  constructor() {
    const url = process.env.REDIS_URL?.trim();
    const host = process.env.REDIS_HOST?.trim();
    if ((!url && !host) || process.env.NODE_ENV === "test") {
      return;
    }
    try {
      const options = {
        connectTimeout: 800,
        commandTimeout: 500,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      };
      const redis = url
        ? new Redis(url, options)
        : new Redis({
            ...options,
            host,
            port: Number(process.env.REDIS_PORT ?? 6379),
            password: process.env.REDIS_PASSWORD || undefined,
          });
      redis.on("error", () => {
        // Degradar silenciosamente a PostgreSQL cuando Redis no está disponible.
      });
      this.client = redis;
      this.ownsClient = true;
    } catch {
      this.client = null;
      this.ownsClient = false;
    }
  }

  static withClient(client: CacheClient | null): CacheService {
    const instance = new CacheService();
    if (instance.ownsClient && instance.client?.disconnect) {
      instance.client.disconnect();
    }
    instance.client = client;
    instance.ownsClient = false;
    return instance;
  }

  onModuleDestroy() {
    if (this.ownsClient && this.client?.disconnect) {
      this.client.disconnect();
    }
  }

  async getOrSet<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    if (!this.client || ttlSeconds <= 0) {
      return loader();
    }
    try {
      const cached = await this.client.get(key);
      if (cached !== null) {
        return JSON.parse(cached) as T;
      }
    } catch {
      return loader();
    }
    const value = await loader();
    try {
      await this.client.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch {
      // No fallar la respuesta si falla la escritura en caché.
    }
    return value;
  }

  async bumpNamespace(namespace: string): Promise<void> {
    if (!this.client?.incr) return;
    try {
      await this.client.incr(`kornhwa:cache:ver:${namespace}`);
    } catch {
      // Ignorar errores de invalidación si Redis no responde.
    }
  }

  async versionedKey(namespace: string, key: string): Promise<string> {
    if (!this.client) return `kornhwa:cache:${namespace}:0:${key}`;
    try {
      const ver =
        (await this.client.get(`kornhwa:cache:ver:${namespace}`)) ?? "0";
      return `kornhwa:cache:${namespace}:${ver}:${key}`;
    } catch {
      return `kornhwa:cache:${namespace}:0:${key}`;
    }
  }
}
