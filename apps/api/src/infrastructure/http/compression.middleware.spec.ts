import { brotliDecompressSync, gunzipSync } from "node:zlib";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createJsonCompressionMiddleware } from "./compression.middleware";

function runMiddleware(options: {
  method?: string;
  path?: string;
  acceptEncoding?: string;
  contentType?: string;
  cacheControl?: string;
  contentEncoding?: string;
  statusCode?: number;
  body: string | Buffer;
}) {
  const middleware = createJsonCompressionMiddleware();
  const headers = new Map<string, string>();
  if (options.contentType !== undefined) {
    headers.set("content-type", options.contentType);
  }
  if (options.cacheControl !== undefined) {
    headers.set("cache-control", options.cacheControl);
  }
  if (options.contentEncoding !== undefined) {
    headers.set("content-encoding", options.contentEncoding);
  }

  const req = {
    method: options.method ?? "GET",
    path: options.path ?? "/api/studio/works",
    originalUrl: options.path ?? "/api/studio/works",
    headers:
      options.acceptEncoding !== undefined
        ? { "accept-encoding": options.acceptEncoding }
        : {},
  } as unknown as IncomingMessage & { path: string; originalUrl: string };

  return new Promise<{
    headers: Map<string, string>;
    body: Buffer;
  }>((resolve) => {
    const res = {
      statusCode: options.statusCode ?? 200,
      headersSent: false,
      getHeader: (name: string) => headers.get(name.toLowerCase()),
      setHeader: (name: string, value: string | string[]) => {
        headers.set(
          name.toLowerCase(),
          Array.isArray(value) ? value.join(", ") : String(value),
        );
      },
      write: jest.fn(),
      end: (chunk?: unknown, _enc?: unknown, cb?: () => void) => {
        const buffer = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(String(chunk ?? ""), "utf8");
        if (typeof _enc === "function") _enc();
        else if (typeof cb === "function") cb();
        resolve({ headers, body: buffer });
        return res;
      },
    } as unknown as ServerResponse;

    middleware(req, res, () => {
      res.end(options.body);
    });
  });
}

describe("createJsonCompressionMiddleware", () => {
  const largePayload = JSON.stringify({
    items: Array.from({ length: 40 }, (_, i) => ({
      id: `work-${i}`,
      title: `Obra de prueba número ${i}`,
      synopsis: "Una sinopsis suficientemente larga para comprimir bien.",
    })),
  });

  it("compresses JSON responses >= 1 KB with Brotli when br is accepted", async () => {
    const result = await runMiddleware({
      acceptEncoding: "gzip, deflate, br",
      contentType: "application/json; charset=utf-8",
      body: largePayload,
    });

    expect(result.headers.get("content-encoding")).toBe("br");
    expect(result.headers.get("vary")).toBe("Accept-Encoding");
    expect(result.headers.get("content-length")).toBe(
      String(result.body.byteLength),
    );
    expect(result.body.byteLength).toBeLessThan(
      Buffer.byteLength(largePayload),
    );
    expect(brotliDecompressSync(result.body).toString("utf8")).toBe(
      largePayload,
    );
  });

  it("compresses JSON responses >= 1 KB with gzip when only gzip is accepted", async () => {
    const result = await runMiddleware({
      acceptEncoding: "gzip, deflate",
      contentType: "application/json; charset=utf-8",
      body: largePayload,
    });

    expect(result.headers.get("content-encoding")).toBe("gzip");
    expect(result.headers.get("vary")).toBe("Accept-Encoding");
    expect(gunzipSync(result.body).toString("utf8")).toBe(largePayload);
  });

  it("skips compression for JSON payloads smaller than 1 KB", async () => {
    const smallPayload = JSON.stringify({ ok: true, count: 3 });
    const result = await runMiddleware({
      acceptEncoding: "br, gzip",
      contentType: "application/json",
      body: smallPayload,
    });

    expect(result.headers.get("content-encoding")).toBeUndefined();
    expect(result.body.toString("utf8")).toBe(smallPayload);
  });

  it("skips compression for /api/media/ and /api/downloads/ routes", async () => {
    for (const path of ["/api/media/covers/work-1", "/api/downloads/job-1"]) {
      const result = await runMiddleware({
        path,
        acceptEncoding: "br, gzip",
        contentType: "application/json",
        body: largePayload,
      });

      expect(result.headers.get("content-encoding")).toBeUndefined();
      expect(result.body.toString("utf8")).toBe(largePayload);
    }
  });

  it("skips compression when Accept-Encoding is missing", async () => {
    const result = await runMiddleware({
      contentType: "application/json",
      body: largePayload,
    });

    expect(result.headers.get("content-encoding")).toBeUndefined();
    expect(result.body.toString("utf8")).toBe(largePayload);
  });

  it("skips compression when Content-Encoding or Cache-Control: no-transform is set", async () => {
    const alreadyEncoded = await runMiddleware({
      acceptEncoding: "br",
      contentType: "application/json",
      contentEncoding: "gzip",
      body: largePayload,
    });
    expect(alreadyEncoded.headers.get("content-encoding")).toBe("gzip");

    const noTransform = await runMiddleware({
      acceptEncoding: "br",
      contentType: "application/json",
      cacheControl: "private, no-transform",
      body: largePayload,
    });
    expect(noTransform.headers.get("content-encoding")).toBeUndefined();
  });
});
