import {
  BadRequestException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  isAllowedManhwaWebImageUrl,
  MANHWAWEB_API_BASE,
  MANHWAWEB_SITE,
  MANHWAWEB_USER_AGENT,
  type ManhwaWebRawSearchItem,
  type ManhwaWebRawWork,
} from "./manhwaweb.mapper";

const API_TIMEOUT_MS = 15_000;
const IMAGE_TIMEOUT_MS = 15_000;
const MAX_PROXY_IMAGE_BYTES = 5 * 1024 * 1024;
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 200;

type CacheEntry = { expiresAt: number; value: unknown };

export type ManhwaWebSearchResult = {
  items: ManhwaWebRawSearchItem[];
  hasMore: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

@Injectable()
export class ManhwaWebClient {
  private readonly cache = new Map<string, CacheEntry>();

  private getCached<T>(key: string): T | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  private setCached(key: string, value: unknown): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
  }

  private async requestJson(
    url: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: {
          "User-Agent": MANHWAWEB_USER_AGENT,
          Accept: "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(
        "ManhwaWeb no respondió. Inténtalo de nuevo en unos segundos.",
      );
    }
    if (response.status === 404) {
      throw new NotFoundException("No se encontró la obra en ManhwaWeb.");
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        "ManhwaWeb no está disponible en este momento. Inténtalo de nuevo.",
      );
    }
    try {
      return await response.json();
    } catch {
      throw new ServiceUnavailableException(
        "ManhwaWeb devolvió una respuesta no válida.",
      );
    }
  }

  async search(
    query: string,
    page: number,
    fetchImpl: typeof fetch = fetch,
  ): Promise<ManhwaWebSearchResult> {
    const cacheKey = `search:${page}:${query.toLowerCase()}`;
    const cached = this.getCached<ManhwaWebSearchResult>(cacheKey);
    if (cached) return cached;
    const params = new URLSearchParams({
      buscar: query,
      estado: "",
      tipo: "",
      erotico: "",
      demografia: "",
      order_item: "popularidad",
      order_dir: "desc",
      page: String(page),
      generes: "",
    });
    const body = await this.requestJson(
      `${MANHWAWEB_API_BASE}/manhwa/library?${params.toString()}`,
      fetchImpl,
    );
    if (!isRecord(body) || !Array.isArray(body.data)) {
      throw new ServiceUnavailableException(
        "ManhwaWeb devolvió una respuesta no válida.",
      );
    }
    const result: ManhwaWebSearchResult = {
      items: body.data.filter(isRecord) as ManhwaWebRawSearchItem[],
      hasMore: Boolean(body.next),
    };
    this.setCached(cacheKey, result);
    return result;
  }

  async getWork(
    sourceId: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<ManhwaWebRawWork> {
    const cacheKey = `work:${sourceId}`;
    const cached = this.getCached<ManhwaWebRawWork>(cacheKey);
    if (cached) return cached;
    const body = await this.requestJson(
      `${MANHWAWEB_API_BASE}/manhwa/see/${encodeURIComponent(sourceId)}`,
      fetchImpl,
    );
    if (!isRecord(body) || typeof body._id !== "string") {
      throw new NotFoundException("No se encontró la obra en ManhwaWeb.");
    }
    const work = body as ManhwaWebRawWork;
    this.setCached(cacheKey, work);
    return work;
  }

  async getChapterImages(
    chapterSlug: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<string[]> {
    if (
      !chapterSlug ||
      chapterSlug.length > 300 ||
      /[\s/\\?#\x00-\x1f]/.test(chapterSlug)
    ) {
      throw new BadRequestException("El identificador del capítulo no es válido.");
    }
    const cacheKey = `chapter-images:${chapterSlug}`;
    const cached = this.getCached<string[]>(cacheKey);
    if (cached) return cached;
    const body = await this.requestJson(
      `${MANHWAWEB_API_BASE}/chapters/see_new/${encodeURIComponent(chapterSlug)}`,
      fetchImpl,
    );
    const img = isRecord(body) ? body.img : undefined;
    if (!Array.isArray(img)) {
      throw new ServiceUnavailableException(
        "ManhwaWeb no devolvió imágenes para este capítulo.",
      );
    }
    const urls = img
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.trim())
      .filter((url) => isAllowedManhwaWebImageUrl(url));
    if (!urls.length) {
      throw new NotFoundException(
        "No se encontraron imágenes válidas en ManhwaWeb para este capítulo.",
      );
    }
    this.setCached(cacheKey, urls);
    return urls;
  }

  async fetchImage(
    url: string,
    fetchImpl: typeof fetch = fetch,
    maxBytes: number = MAX_PROXY_IMAGE_BYTES,
  ): Promise<{ bytes: Buffer; mimeType: string }> {
    if (!isAllowedManhwaWebImageUrl(url)) {
      throw new BadRequestException("URL de imagen no permitida.");
    }
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: {
          "User-Agent": MANHWAWEB_USER_AGENT,
          Referer: `${MANHWAWEB_SITE}/`,
          Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        },
        redirect: "error",
        signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(
        "No se pudo cargar la imagen desde ManhwaWeb.",
      );
    }
    if (response.status === 404) {
      throw new NotFoundException("La imagen no está disponible.");
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        "No se pudo cargar la imagen desde ManhwaWeb.",
      );
    }
    const mimeType = (response.headers.get("content-type") ?? "")
      .split(";")[0]!
      .trim()
      .toLowerCase();
    if (!mimeType.startsWith("image/")) {
      throw new ServiceUnavailableException(
        "ManhwaWeb devolvió un archivo que no es una imagen.",
      );
    }
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new PayloadTooLargeException(
        "La imagen supera el tamaño permitido.",
      );
    }
    let bytes: Buffer;
    try {
      bytes = Buffer.from(await response.arrayBuffer());
    } catch {
      throw new ServiceUnavailableException(
        "No se pudo cargar la imagen desde ManhwaWeb.",
      );
    }
    if (!bytes.length) {
      throw new ServiceUnavailableException("La imagen está vacía.");
    }
    if (bytes.length > maxBytes) {
      throw new PayloadTooLargeException(
        "La imagen supera el tamaño permitido.",
      );
    }
    return { bytes, mimeType };
  }
}
