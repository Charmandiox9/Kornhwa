import { brotliCompress, constants, gzip } from "node:zlib";
import type { IncomingMessage, ServerResponse } from "node:http";

const MIN_COMPRESS_BYTES = 1024;
const EXCLUDED_PREFIXES = ["/api/media/", "/api/downloads/"];
const COMPRESSIBLE_CONTENT_TYPE =
  /^(application\/json|text\/plain|application\/xml)(\s*;|$)/i;

type CompressionEncoding = "br" | "gzip";

interface ExpressLikeRequest extends IncomingMessage {
  path?: string;
  originalUrl?: string;
}

function selectEncoding(
  header: string | string[] | undefined,
): CompressionEncoding | null {
  if (!header) return null;
  const raw = Array.isArray(header) ? header.join(",") : header;
  if (!raw.trim()) return null;

  const scores = new Map<string, number>();
  for (const part of raw.split(",")) {
    const [nameRaw, ...params] = part.trim().toLowerCase().split(";");
    const name = nameRaw.trim();
    if (name !== "br" && name !== "gzip") continue;
    let q = 1;
    for (const param of params) {
      const [key, value] = param.split("=").map((s) => s.trim());
      if (key === "q") {
        const parsed = Number.parseFloat(value ?? "");
        q = Number.isFinite(parsed) ? parsed : 0;
      }
    }
    const prev = scores.get(name);
    if (prev === undefined || q > prev) {
      scores.set(name, q);
    }
  }

  const brQ = scores.get("br") ?? 0;
  const gzipQ = scores.get("gzip") ?? 0;
  if (brQ <= 0 && gzipQ <= 0) return null;
  return brQ >= gzipQ && brQ > 0 ? "br" : "gzip";
}

function appendVaryAcceptEncoding(res: ServerResponse): void {
  const existing = res.getHeader("Vary");
  if (!existing) {
    res.setHeader("Vary", "Accept-Encoding");
    return;
  }
  const value = Array.isArray(existing)
    ? existing.join(", ")
    : String(existing);
  const parts = value.split(",").map((p) => p.trim().toLowerCase());
  if (!parts.includes("accept-encoding")) {
    res.setHeader("Vary", `${value}, Accept-Encoding`);
  }
}

function isExcludedPath(req: ExpressLikeRequest): boolean {
  const rawPath = req.path ?? req.originalUrl ?? req.url ?? "";
  const pathname = rawPath.split("?")[0] ?? "";
  return EXCLUDED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function shouldSkipByHeaders(res: ServerResponse): boolean {
  if (res.headersSent) return true;
  if (
    res.statusCode < 200 ||
    res.statusCode === 204 ||
    res.statusCode === 304
  ) {
    return true;
  }
  if (res.getHeader("Content-Encoding")) return true;
  const cacheControl = res.getHeader("Cache-Control");
  if (cacheControl) {
    const cc = Array.isArray(cacheControl)
      ? cacheControl.join(",")
      : String(cacheControl);
    if (/(?:^|,)\s*no-transform\s*(?:,|$)/i.test(cc)) {
      return true;
    }
  }
  const contentType = res.getHeader("Content-Type");
  if (!contentType) return true;
  const ct = Array.isArray(contentType) ? contentType[0] : String(contentType);
  return !COMPRESSIBLE_CONTENT_TYPE.test(ct.trim());
}

function compressBuffer(
  buffer: Buffer,
  encoding: CompressionEncoding,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const done = (error: Error | null, result: Buffer) => {
      if (error) reject(error);
      else resolve(result);
    };
    if (encoding === "br") {
      brotliCompress(
        buffer,
        {
          params: {
            [constants.BROTLI_PARAM_QUALITY]: 4,
          },
        },
        done,
      );
      return;
    }
    gzip(buffer, { level: 6 }, done);
  });
}

export function createJsonCompressionMiddleware() {
  return (
    req: ExpressLikeRequest,
    res: ServerResponse,
    next: () => void,
  ): void => {
    if (req.method !== "GET" || isExcludedPath(req)) {
      next();
      return;
    }

    const encoding = selectEncoding(req.headers["accept-encoding"]);
    if (!encoding) {
      next();
      return;
    }

    let streamed = false;
    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);

    res.write = ((...args: Parameters<ServerResponse["write"]>) => {
      streamed = true;
      return originalWrite(...args);
    }) as ServerResponse["write"];

    res.end = ((
      chunk?: unknown,
      encOrCb?: BufferEncoding | (() => void),
      cb?: () => void,
    ) => {
      res.write = originalWrite;
      res.end = originalEnd;

      const callback = typeof encOrCb === "function" ? encOrCb : cb;
      const chunkEncoding = typeof encOrCb === "string" ? encOrCb : undefined;

      if (
        streamed ||
        chunk === undefined ||
        chunk === null ||
        shouldSkipByHeaders(res)
      ) {
        return originalEnd(
          chunk as never,
          chunkEncoding as never,
          callback as never,
        );
      }

      const buffer = Buffer.isBuffer(chunk)
        ? chunk
        : chunk instanceof Uint8Array
          ? Buffer.from(chunk)
          : Buffer.from(String(chunk), chunkEncoding ?? "utf8");

      if (buffer.byteLength < MIN_COMPRESS_BYTES) {
        return originalEnd(buffer, callback);
      }

      void compressBuffer(buffer, encoding)
        .then((compressed) => {
          if (res.headersSent || compressed.byteLength >= buffer.byteLength) {
            originalEnd(buffer, callback);
            return;
          }
          appendVaryAcceptEncoding(res);
          res.setHeader("Content-Encoding", encoding);
          res.setHeader("Content-Length", String(compressed.byteLength));
          originalEnd(compressed, callback);
        })
        .catch(() => {
          originalEnd(buffer, callback);
        });

      return res;
    }) as ServerResponse["end"];

    next();
  };
}
