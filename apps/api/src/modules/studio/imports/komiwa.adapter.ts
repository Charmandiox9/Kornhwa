import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  MANHWAWEB_USER_AGENT,
  mapWorkType,
  normalizeTitle,
  numericKey,
  parseChapterNumber,
} from "../manhwaweb.mapper";
import {
  cleanInlineText,
  decodeHtmlEntities,
  fetchAllowedImage,
  htmlToText,
  normalizeDemographyLabel,
  normalizeStatusLabel,
  proxyImageUrl,
  type ImportSourceAdapter,
  type SourceChapterInternal,
  type SourceSearchCandidate,
  type SourceSearchPage,
  type SourceWorkInternal,
} from "./import-source.types";

const KOMIWA_BASE = "https://www.komiwa.net";
const KOMIWA_SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,150}$/;
const API_TIMEOUT_MS = 20_000;
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 150;
const MAX_CHAPTER_PAGES = 30;
const CHAPTER_PAGE_CONCURRENCY = 4;
const SEARCH_RESULT_LIMIT = 24;

type CacheEntry = { expiresAt: number; value: unknown };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function isAllowedKomiwaImageUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2000) {
    return false;
  }
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (!url.port || url.port === "443") &&
      (host === "komiwa.net" ||
        host.endsWith(".komiwa.net") ||
        host === "manhwashot.lat" ||
        host.endsWith(".manhwashot.lat") ||
        host === "manhwashox.org" ||
        host.endsWith(".manhwashox.org"))
    );
  } catch {
    return false;
  }
}

function firstUrl(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstUrl(item);
      if (found) return found;
    }
  }
  const record = asRecord(value);
  if (record) {
    if (typeof record.url === "string") return record.url;
    if (typeof record.contentUrl === "string") return record.contentUrl;
  }
  return null;
}

function findComicSeries(html: string): Record<string, unknown> | null {
  for (const match of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const parsed: unknown = JSON.parse(match[1]!.trim());
      const entries = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of entries) {
        const record = asRecord(entry);
        if (!record) continue;
        const type = record["@type"];
        if (type === "ComicSeries" || type === "Book") return record;
      }
    } catch {
      // Ignorar bloques JSON-LD dañados.
    }
  }
  return null;
}

function dlValue(html: string, label: string): string | null {
  const regex = new RegExp(
    `<dt[^>]*>\\s*${label}\\s*</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>`,
    "i",
  );
  const match = regex.exec(html);
  if (!match) return null;
  const text = htmlToText(match[1]!);
  return text || null;
}

function parseKomiwaGenres(
  html: string,
  series: Record<string, unknown> | null,
): string[] {
  const raw: string[] = [];
  const fromLd = series?.genre;
  if (Array.isArray(fromLd)) {
    for (const item of fromLd) {
      if (typeof item === "string") raw.push(item);
    }
  } else if (typeof fromLd === "string") {
    raw.push(...fromLd.split(","));
  }
  if (!raw.length) {
    for (const match of html.matchAll(
      /<a\b[^>]*href=["']\/genero\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi,
    )) {
      const text = htmlToText(match[1]!);
      if (text) raw.push(text);
    }
  }
  const genres: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const cleaned = cleanInlineText(decodeHtmlEntities(item), 60);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    genres.push(cleaned);
    if (genres.length >= 30) break;
  }
  return genres;
}

function parseKomiwaNameList(value: unknown): string | null {
  const records = Array.isArray(value) ? value : [value];
  const names: string[] = [];
  for (const item of records) {
    if (typeof item === "string") {
      const name = cleanInlineText(item, 200);
      if (name) names.push(name);
      continue;
    }
    const record = asRecord(item);
    const name = cleanInlineText(record?.name, 200);
    if (name && !names.includes(name)) names.push(name);
  }
  const joined = names.join(", ").slice(0, 200).trim();
  return joined || null;
}

function parseKomiwaAliases(
  series: Record<string, unknown> | null,
  title: string,
): string[] {
  const raw: string[] = [];
  const alt = series?.alternateName;
  if (Array.isArray(alt)) {
    for (const item of alt) {
      if (typeof item === "string") raw.push(item);
    }
  } else if (typeof alt === "string") {
    raw.push(alt);
  }
  const titleKey = normalizeTitle(title);
  const seen = new Set<string>([titleKey]);
  const aliases: string[] = [];
  for (const item of raw) {
    const cleaned = cleanInlineText(decodeHtmlEntities(item), 200);
    if (!cleaned) continue;
    const key = normalizeTitle(cleaned);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    aliases.push(cleaned);
    if (aliases.length >= 50) break;
  }
  return aliases;
}

function htmlAttribute(tag: string, name: string): string | null {
  const regex = new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`, "i");
  const match = regex.exec(tag);
  if (!match) return null;
  return decodeHtmlEntities(match[1] ?? match[2] ?? "");
}

function parseKomiwaSearch(html: string): SourceSearchCandidate[] {
  const decoded = decodeHtmlEntities(html);
  const bySlug = new Map<string, SourceSearchCandidate>();
  const anchorRegex =
    /<a\b[^>]*href=["']\/manga\/([^"'/]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of decoded.matchAll(anchorRegex)) {
    const slug = match[1]!;
    if (!KOMIWA_SLUG_PATTERN.test(slug)) continue;
    const inner = match[2]!;
    const img = /<img\b[^>]*>/i.exec(inner);
    if (!img) continue;
    const alt = htmlAttribute(img[0], "alt");
    const altMatch = alt
      ? /^Portada del\s+(\S+)\s+(.+)$/i.exec(alt.trim())
      : null;
    if (!altMatch) continue;
    const cover = htmlAttribute(img[0], "src")?.trim() ?? null;
    const typeWord = altMatch[1]!;
    const title = cleanInlineText(altMatch[2], 200);
    if (!title) continue;
    let statusLabel: string | null = null;
    const statusMatch =
      /top-2 right-2[\s\S]{0,500}?<span[^>]*>([\s\S]*?)<\/span>/i.exec(inner);
    if (statusMatch) {
      const statusText = htmlToText(statusMatch[1]!);
      if (statusText) {
        const normalized = normalizeStatusLabel(statusText);
        if (
          normalized &&
          ["En emisión", "En pausa", "Finalizado", "Cancelado"].includes(
            normalized,
          )
        ) {
          statusLabel = normalized;
        }
      }
    }
    if (bySlug.has(slug)) continue;
    bySlug.set(slug, {
      source: "komiwa",
      sourceLabel: "Komiwa",
      sourceId: slug,
      title,
      alternativeTitle: null,
      alternativeTitles: [],
      url: `${KOMIWA_BASE}/manga/${encodeURIComponent(slug)}`,
      coverUrl:
        cover && isAllowedKomiwaImageUrl(cover)
          ? proxyImageUrl("komiwa", cover)
          : null,
      type: mapWorkType(typeWord),
      statusLabel,
      chapterCount: null,
      author: null,
      year: null,
      description: null,
    });
    if (bySlug.size >= SEARCH_RESULT_LIMIT) break;
  }
  return [...bySlug.values()];
}

type KomiwaChapterAnchor = {
  chapterRef: string;
  number: string;
  numeric: number;
  title: string | null;
};

function parseKomiwaChapterAnchors(html: string): KomiwaChapterAnchor[] {
  const decoded = decodeHtmlEntities(html);
  const byRef = new Map<string, KomiwaChapterAnchor>();
  const regex =
    /<a\b[^>]*href=["']\/chapter\/([0-9a-fA-F-]{36})["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of decoded.matchAll(regex)) {
    const chapterRef = match[1]!;
    const text = htmlToText(match[2]!);
    const numberMatch = /Cap[ií]tulo\s+([0-9]+(?:\.[0-9]+)?)\s*(.*)$/i.exec(
      text,
    );
    if (!numberMatch) continue;
    const parsed = parseChapterNumber(numberMatch[1]);
    if (!parsed) continue;
    let rest = numberMatch[2]?.trim() ?? "";
    rest = rest.replace(/^[:\-–—]\s*/, "").trim();
    const title = rest ? cleanInlineText(rest, 200) || null : null;
    const key = parsed.text;
    const existing = byRef.get(chapterRef);
    if (!existing) {
      byRef.set(chapterRef, {
        chapterRef,
        number: key,
        numeric: parsed.number,
        title,
      });
    }
  }
  return [...byRef.values()];
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(concurrency, items.length)) },
    async () => {
      for (;;) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) return;
        results[index] = await fn(items[index]!, index);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

@Injectable()
export class KomiwaSourceAdapter implements ImportSourceAdapter {
  readonly source = "komiwa" as const;
  readonly label = "Komiwa";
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

  private async fetchPage(url: string): Promise<string> {
    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          "User-Agent": MANHWAWEB_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
          Referer: `${KOMIWA_BASE}/`,
        },
        redirect: "follow",
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(
        "Komiwa no respondió. Inténtalo de nuevo en unos segundos.",
      );
    }
    if (response.status === 404) {
      throw new NotFoundException("No se encontró la obra en Komiwa.");
    }
    if (response.status === 403) {
      throw new ServiceUnavailableException(
        "Komiwa bloqueó la solicitud. Inténtalo de nuevo más tarde.",
      );
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        "Komiwa no está disponible en este momento. Inténtalo de nuevo.",
      );
    }
    try {
      return await response.text();
    } catch {
      throw new ServiceUnavailableException(
        "Komiwa devolvió una respuesta no válida.",
      );
    }
  }

  isAllowedImageUrl(url: unknown): url is string {
    return isAllowedKomiwaImageUrl(url);
  }

  fetchImage(url: string, maxBytes?: number) {
    return fetchAllowedImage(url, {
      label: this.label,
      isAllowed: isAllowedKomiwaImageUrl,
      headers: {
        "User-Agent": MANHWAWEB_USER_AGENT,
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
      },
      ...(maxBytes ? { maxBytes } : {}),
    });
  }

  async search(query: string, page: number): Promise<SourceSearchPage> {
    if (page > 0) return { items: [], hasMore: false };
    const cacheKey = `search:${query.toLowerCase()}`;
    const cached = this.getCached<SourceSearchPage>(cacheKey);
    if (cached) return cached;
    const html = await this.fetchPage(
      `${KOMIWA_BASE}/catalog?q=${encodeURIComponent(query)}`,
    );
    const result: SourceSearchPage = {
      items: parseKomiwaSearch(html),
      hasMore: false,
    };
    this.setCached(cacheKey, result);
    return result;
  }

  private async fetchChapters(
    slug: string,
    workHtml: string,
  ): Promise<{
    chapters: SourceChapterInternal[];
    totalReported: number | null;
  }> {
    let firstHtml: string | null = null;
    try {
      firstHtml = await this.fetchPage(
        `${KOMIWA_BASE}/manga/${encodeURIComponent(slug)}/capitulos/1`,
      );
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }
    if (!firstHtml) {
      const anchors = parseKomiwaChapterAnchors(workHtml);
      return {
        chapters: anchors
          .map((item) => ({
            number: item.number,
            numeric: item.numeric,
            title: item.title,
            chapterRef: item.chapterRef,
            uploadedAt: null,
            coverRemoteUrl: null,
          }))
          .sort((a, b) => a.numeric - b.numeric),
        totalReported: null,
      };
    }
    const pageNumbers = new Set<number>([1]);
    const pageRegex = new RegExp(
      `href=["']/manga/${slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/capitulos/(\\d+)["']`,
      "gi",
    );
    for (const match of firstHtml.matchAll(pageRegex)) {
      const pageNumber = Number.parseInt(match[1]!, 10);
      if (
        Number.isInteger(pageNumber) &&
        pageNumber >= 1 &&
        pageNumber <= MAX_CHAPTER_PAGES
      ) {
        pageNumbers.add(pageNumber);
      }
    }
    const pages = [...pageNumbers].sort((a, b) => a - b);
    const htmlPages = await mapWithConcurrency(
      pages,
      CHAPTER_PAGE_CONCURRENCY,
      async (pageNumber) =>
        pageNumber === 1
          ? firstHtml!
          : this.fetchPage(
              `${KOMIWA_BASE}/manga/${encodeURIComponent(slug)}/capitulos/${pageNumber}`,
            ),
    );
    const byRef = new Map<string, KomiwaChapterAnchor>();
    for (const html of htmlPages) {
      for (const anchor of parseKomiwaChapterAnchors(html)) {
        const existing = byRef.get(anchor.chapterRef);
        if (!existing) {
          byRef.set(anchor.chapterRef, anchor);
        } else if (!existing.title && anchor.title) {
          existing.title = anchor.title;
        }
      }
    }
    const byNumber = new Map<string, KomiwaChapterAnchor>();
    for (const item of [...byRef.values()].sort(
      (a, b) => a.numeric - b.numeric,
    )) {
      const key = numericKey(item.numeric);
      const existing = byNumber.get(key);
      if (!existing) {
        byNumber.set(key, item);
      } else if (!existing.title && item.title) {
        existing.title = item.title;
      }
    }
    const chapters = [...byNumber.values()]
      .map((item) => ({
        number: item.number,
        numeric: item.numeric,
        title: item.title,
        chapterRef: item.chapterRef,
        uploadedAt: null,
        coverRemoteUrl: null,
      }))
      .sort((a, b) => a.numeric - b.numeric);
    return { chapters, totalReported: null };
  }

  async getWork(sourceId: string): Promise<SourceWorkInternal> {
    if (!KOMIWA_SLUG_PATTERN.test(sourceId)) {
      throw new BadRequestException(
        "El identificador de la obra no es válido.",
      );
    }
    const cacheKey = `work:${sourceId}`;
    const cached = this.getCached<SourceWorkInternal>(cacheKey);
    if (cached) return cached;
    const html = await this.fetchPage(
      `${KOMIWA_BASE}/manga/${encodeURIComponent(sourceId)}`,
    );
    const decoded = decodeHtmlEntities(html);
    const series = findComicSeries(html);
    const ldName = cleanInlineText(
      typeof series?.name === "string"
        ? decodeHtmlEntities(series.name)
        : series?.name,
      200,
    );
    let title = ldName;
    if (!title) {
      const ogTitle =
        /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(
          decoded,
        )?.[1] ?? "";
      title =
        cleanInlineText(
          decodeHtmlEntities(ogTitle)
            .replace(/^Leer\s+(?:manhua|manga|manhwa|novela)\s+/i, "")
            .replace(/\s*\|\s*Komiwa\s*$/i, ""),
          200,
        ) || "Sin título";
    }
    const typeText = dlValue(decoded, "Tipo") ?? "";
    const statusText = dlValue(decoded, "Estado");
    const demographyText = dlValue(decoded, "Demografía");
    const yearText = dlValue(decoded, "Año");
    const demography = normalizeDemographyLabel(demographyText);
    const type = mapWorkType(typeText);
    const releaseYearRaw = yearText ? Number.parseInt(yearText, 10) : NaN;
    const releaseYear =
      Number.isInteger(releaseYearRaw) &&
      releaseYearRaw >= 1900 &&
      releaseYearRaw <= 2100
        ? releaseYearRaw
        : null;
    const numberOfIssues =
      typeof series?.numberOfIssues === "number" &&
      Number.isFinite(series.numberOfIssues)
        ? Math.max(0, Math.trunc(series.numberOfIssues))
        : typeof series?.numberOfIssues === "string"
          ? Number.parseInt(series.numberOfIssues, 10)
          : NaN;
    const aliases = parseKomiwaAliases(series, title);
    const author = parseKomiwaNameList(series?.author) || "Sin autoría";
    const synopsisRaw =
      typeof series?.description === "string"
        ? decodeHtmlEntities(series.description).trim()
        : "";
    const ldImage = firstUrl(series?.image);
    let coverRemote: string | null = null;
    if (ldImage && isAllowedKomiwaImageUrl(ldImage)) {
      coverRemote = ldImage;
    } else {
      const coverMatch =
        /<img\b[^>]*src=["'](https:\/\/images\.komiwa\.net\/[^"']+)["'][^>]*>/i.exec(
          decoded,
        ) ??
        /<img\b[^>]*src=["'](https:\/\/images\.komiwa\.net\/[^"']+)["']/i.exec(
          decoded,
        );
      if (coverMatch && isAllowedKomiwaImageUrl(coverMatch[1])) {
        coverRemote = coverMatch[1];
      }
    }
    let contentRating: string | null = null;
    const ageMatch = /\\?"ageRating\\?"\s*:\s*\\?"([A-Z_a-z]+)\\?"/.exec(
      decoded,
    );
    if (ageMatch) {
      const age = ageMatch[1]!.toUpperCase();
      if (["ADULT", "MATURE", "EROTICA", "PORNOGRAPHIC"].includes(age)) {
        contentRating = "Adulto +18";
      }
    }
    const genres = parseKomiwaGenres(decoded, series).filter((genre) => {
      const normalizedGenre = genre.toLowerCase();
      return (
        normalizedGenre !== typeText.toLowerCase() &&
        normalizedGenre !== (demographyText ?? "").toLowerCase()
      );
    });
    const { chapters } = await this.fetchChapters(sourceId, decoded);
    const unavailableChapterCount = Number.isFinite(numberOfIssues)
      ? Math.max(0, numberOfIssues - chapters.length)
      : 0;
    const work: SourceWorkInternal = {
      source: this.source,
      sourceId,
      url: `${KOMIWA_BASE}/manga/${encodeURIComponent(sourceId)}`,
      title,
      alternativeTitle: aliases[0] ?? null,
      aliases,
      synopsis: synopsisRaw.slice(0, 10000),
      author,
      artist: null,
      type,
      demography,
      contentRating,
      statusLabel: normalizeStatusLabel(statusText),
      releaseYear,
      language: "es",
      genres,
      coverRemoteUrl: coverRemote,
      coverUrl: coverRemote ? proxyImageUrl(this.source, coverRemote) : null,
      chapters,
      unavailableChapterCount,
    };
    this.setCached(cacheKey, work);
    return work;
  }
}
