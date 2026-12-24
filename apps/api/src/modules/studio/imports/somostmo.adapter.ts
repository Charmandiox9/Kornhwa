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
  isValidUploadedAt,
  normalizeDemographyLabel,
  normalizeStatusLabel,
  proxyImageUrl,
  type ImportSourceAdapter,
  type SourceChapterInternal,
  type SourceSearchCandidate,
  type SourceSearchPage,
  type SourceWorkInternal,
} from "./import-source.types";

const SOMOSTMO_BASE = "https://www.somostmo.lat";
const SOURCE_ID_PATTERN =
  /^(manhwa|manga|manhua):([a-zA-Z0-9][a-zA-Z0-9_-]{0,150})$/;
const API_TIMEOUT_MS = 20_000;
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 150;
const MAX_CHAPTER_PAGES = 30;
const CHAPTER_PAGE_CONCURRENCY = 4;
const SEARCH_RESULT_LIMIT = 30;

type CacheEntry = { expiresAt: number; value: unknown };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function htmlAttribute(tag: string, name: string): string | null {
  const regex = new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`, "i");
  const match = regex.exec(tag);
  if (!match) return null;
  return decodeHtmlEntities(match[1] ?? match[2] ?? "");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isAllowedSomosTmoImageUrl(value: unknown): value is string {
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
      (host === "somostmo.lat" ||
        host.endsWith(".somostmo.lat") ||
        host === "zonatmo.org" ||
        host.endsWith(".zonatmo.org"))
    );
  } catch {
    return false;
  }
}

function parseSourceId(sourceId: string): {
  typeSegment: "manhwa" | "manga" | "manhua";
  slug: string;
} {
  const match = SOURCE_ID_PATTERN.exec(sourceId);
  if (!match) {
    throw new BadRequestException("El identificador de la obra no es válido.");
  }
  return {
    typeSegment: match[1] as "manhwa" | "manga" | "manhua",
    slug: match[2]!,
  };
}

function parseContentRating(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.toLowerCase().trim();
  if (!value) return null;
  if (
    value.includes("18") ||
    value.includes("adult") ||
    value.includes("porn") ||
    value.includes("erotic")
  ) {
    return "Adulto +18";
  }
  if (value.includes("16")) return "Maduro +16";
  if (value.includes("14") || value.includes("13")) return "Adolescente";
  return null;
}

function findComicSeriesRecord(html: string): Record<string, unknown> | null {
  for (const match of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const parsed: unknown = JSON.parse(match[1]!.trim());
      const top = asRecord(parsed);
      const candidates = Array.isArray(parsed)
        ? parsed
        : top && Array.isArray(top["@graph"])
          ? top["@graph"]
          : [parsed];
      for (const candidate of candidates) {
        const record = asRecord(candidate);
        if (!record) continue;
        const type = record["@type"];
        const types = Array.isArray(type) ? type : [type];
        if (
          types.some((entry) =>
            ["ComicSeries", "Book", "CreativeWork"].includes(String(entry)),
          ) &&
          typeof record.name === "string"
        ) {
          return record;
        }
      }
    } catch {
      // Ignorar JSON-LD inválido.
    }
  }
  return null;
}

function parseStringList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === "string") result.push(item);
  }
  return result;
}

function parseNames(value: unknown): string | null {
  const items = Array.isArray(value) ? value : [value];
  const names: string[] = [];
  for (const item of items) {
    if (typeof item === "string") {
      const name = cleanInlineText(decodeHtmlEntities(item), 200);
      if (name && !names.includes(name)) names.push(name);
    } else if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      const rawName = typeof record.name === "string" ? record.name : "";
      const name = cleanInlineText(decodeHtmlEntities(rawName), 200);
      if (name && !names.includes(name)) names.push(name);
    }
  }
  return names.join(", ").slice(0, 200).trim() || null;
}

function parseSomosTmoSearch(html: string): SourceSearchCandidate[] {
  const decoded = decodeHtmlEntities(html);
  const byId = new Map<string, SourceSearchCandidate>();
  const anchorRegex =
    /<a\b[^>]*href=["']\/(manga|manhwa|manhua)\/([^"'/]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of decoded.matchAll(anchorRegex)) {
    const typeSegment = match[1] as "manga" | "manhwa" | "manhua";
    const slug = match[2]!;
    const inner = match[3]!;
    if (!inner.includes("card__") && !/class=["'][^"']*\bcv\b/i.test(inner)) {
      continue;
    }
    const titleMatch =
      /class=["'][^"']*card__title[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(
        inner,
      );
    const title = htmlToText(titleMatch?.[1] ?? "");
    if (!title) continue;
    const imgTag = /<img\b[^>]*>/i.exec(inner)?.[0] ?? "";
    const cover = htmlAttribute(imgTag, "src")?.trim() ?? null;
    const typeMatch =
      /class=["'][^"']*card__type[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(
        inner,
      );
    const typeText = htmlToText(typeMatch?.[1] ?? "") || typeSegment;
    const metaMatch =
      /class=["'][^"']*card__meta[^"']*["'][^>]*>([\s\S]*?)<\/span>/i.exec(
        inner,
      );
    const metaText = htmlToText(metaMatch?.[1] ?? "");
    const countMatch = /(\d[\d.,]*)\s*cap/i.exec(metaText);
    const chapterCount = countMatch
      ? Number.parseInt(countMatch[1]!.replace(/[.,]/g, ""), 10)
      : null;
    const statusLabel =
      metaText &&
      /(en emisi|en curso|finaliz|pausa|cancelad|hiatus)/i.test(metaText)
        ? normalizeStatusLabel(metaText)
        : null;
    const descMatch =
      /class=["'][^"']*card__desc[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(inner);
    const description = descMatch ? htmlToText(descMatch[1]!) : "";
    const sourceId = `${typeSegment}:${slug}`;
    if (byId.has(sourceId)) continue;
    byId.set(sourceId, {
      source: "somostmo",
      sourceLabel: "SomosTMO",
      sourceId,
      title: cleanInlineText(title, 200),
      alternativeTitle: null,
      alternativeTitles: [],
      url: `${SOMOSTMO_BASE}/${typeSegment}/${encodeURIComponent(slug)}`,
      coverUrl:
        cover && isAllowedSomosTmoImageUrl(cover)
          ? proxyImageUrl("somostmo", cover)
          : null,
      type: mapWorkType(typeText),
      statusLabel,
      chapterCount:
        chapterCount !== null && Number.isFinite(chapterCount)
          ? chapterCount
          : null,
      author: null,
      year: null,
      description: description ? description.slice(0, 600) : null,
    });
    if (byId.size >= SEARCH_RESULT_LIMIT) break;
  }
  return [...byId.values()];
}

type SomosTmoChapterAnchor = {
  chapterRef: string;
  number: string;
  numeric: number;
  title: string | null;
  uploadedAt: string | null;
};

function parseAnchorDate(text: string): {
  uploadedAt: string | null;
  textWithoutDate: string;
} {
  const match = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (!match) return { uploadedAt: null, textWithoutDate: text };
  const day = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const year = Number.parseInt(match[3]!, 10);
  let uploadedAt: string | null = null;
  if (
    day >= 1 &&
    day <= 31 &&
    month >= 1 &&
    month <= 12 &&
    year >= 1900 &&
    year <= 2100
  ) {
    uploadedAt = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00.000Z`;
  }
  return {
    uploadedAt,
    textWithoutDate: (
      text.slice(0, match.index) + text.slice(match.index + match[0].length)
    )
      .replace(/\s+/g, " ")
      .trim(),
  };
}

function parseSomosTmoChapterAnchors(
  html: string,
  typeSegment: string,
  slug: string,
): SomosTmoChapterAnchor[] {
  const decoded = decodeHtmlEntities(html);
  const byKey = new Map<string, SomosTmoChapterAnchor>();
  const hrefPrefix = `/${typeSegment}/${slug}/capitulo/`;
  const anchorRegex =
    /<a\b[^>]*href=["'](\/(?:manga|manhwa|manhua)\/[^"'/]+\/capitulo\/[^"'/?#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of decoded.matchAll(anchorRegex)) {
    const href = match[1]!;
    if (!href.startsWith(hrefPrefix)) continue;
    const urlNumber = href.slice(hrefPrefix.length);
    const parsedUrlNumber = parseChapterNumber(urlNumber);
    if (!parsedUrlNumber) continue;
    const rawText = htmlToText(match[2]!);
    const { uploadedAt, textWithoutDate } = parseAnchorDate(rawText);
    const numberMatch =
      /Cap[ií]tulo\s*([0-9]+(?:\.[0-9]+)?)\s*(.*)$/i.exec(textWithoutDate) ??
      /Cap[ií]tulo\s*([0-9]+(?:\.[0-9]+)?)\s*(.*)$/i.exec(rawText);
    const parsedTextNumber = numberMatch
      ? parseChapterNumber(numberMatch[1])
      : null;
    const parsed = parsedTextNumber ?? parsedUrlNumber;
    let rest = numberMatch?.[2]?.trim() ?? "";
    rest = rest
      .replace(/^[:\-–—]\s*/, "")
      .replace(/\s+/g, " ")
      .trim();
    const title = rest ? cleanInlineText(rest, 200) || null : null;
    const key = numericKey(parsed.number);
    const chapterRef = `${typeSegment}/${slug}/capitulo/${encodeURIComponent(urlNumber)}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        chapterRef,
        number: parsed.text,
        numeric: parsed.number,
        title,
        uploadedAt,
      });
    } else {
      if (!existing.uploadedAt && uploadedAt) existing.uploadedAt = uploadedAt;
      if (!existing.title && title) existing.title = title;
    }
  }
  return [...byKey.values()];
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
export class SomosTmoSourceAdapter implements ImportSourceAdapter {
  readonly source = "somostmo" as const;
  readonly label = "SomosTMO";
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
          Referer: `${SOMOSTMO_BASE}/`,
        },
        redirect: "follow",
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(
        "SomosTMO no respondió. Inténtalo de nuevo en unos segundos.",
      );
    }
    if (response.status === 404) {
      throw new NotFoundException("No se encontró la obra en SomosTMO.");
    }
    if (response.status === 403) {
      throw new ServiceUnavailableException(
        "SomosTMO bloqueó la solicitud. Inténtalo de nuevo más tarde.",
      );
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        "SomosTMO no está disponible en este momento. Inténtalo de nuevo.",
      );
    }
    try {
      return await response.text();
    } catch {
      throw new ServiceUnavailableException(
        "SomosTMO devolvió una respuesta no válida.",
      );
    }
  }

  isAllowedImageUrl(url: unknown): url is string {
    return isAllowedSomosTmoImageUrl(url);
  }

  fetchImage(url: string, maxBytes?: number) {
    return fetchAllowedImage(url, {
      label: this.label,
      isAllowed: isAllowedSomosTmoImageUrl,
      headers: {
        "User-Agent": MANHWAWEB_USER_AGENT,
        Referer: `${SOMOSTMO_BASE}/`,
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
      `${SOMOSTMO_BASE}/buscar?q=${encodeURIComponent(query)}`,
    );
    const result: SourceSearchPage = {
      items: parseSomosTmoSearch(html),
      hasMore: false,
    };
    this.setCached(cacheKey, result);
    return result;
  }

  private async fetchChapters(
    typeSegment: string,
    slug: string,
    workHtml: string,
  ): Promise<SourceChapterInternal[]> {
    const pageRegex = new RegExp(
      `href=["']/${typeSegment}/${escapeRegExp(slug)}/capitulos/(\\d+)["']`,
      "gi",
    );
    const pageNumbers = new Set<number>();
    const decodedWork = decodeHtmlEntities(workHtml);
    for (const match of decodedWork.matchAll(pageRegex)) {
      const pageNumber = Number.parseInt(match[1]!, 10);
      if (
        Number.isInteger(pageNumber) &&
        pageNumber >= 1 &&
        pageNumber <= MAX_CHAPTER_PAGES
      ) {
        pageNumbers.add(pageNumber);
      }
    }
    const byKey = new Map<string, SomosTmoChapterAnchor>();
    const addAnchors = (html: string) => {
      for (const anchor of parseSomosTmoChapterAnchors(
        html,
        typeSegment,
        slug,
      )) {
        const key = numericKey(anchor.numeric);
        const existing = byKey.get(key);
        if (!existing) {
          byKey.set(key, anchor);
        } else {
          if (!existing.uploadedAt && anchor.uploadedAt) {
            existing.uploadedAt = anchor.uploadedAt;
          }
          if (!existing.title && anchor.title) existing.title = anchor.title;
        }
      }
    };
    addAnchors(workHtml);
    if (pageNumbers.size > 0) {
      const pages = [...pageNumbers].sort((a, b) => a - b);
      const htmlPages = await mapWithConcurrency(
        pages,
        CHAPTER_PAGE_CONCURRENCY,
        (pageNumber) =>
          this.fetchPage(
            `${SOMOSTMO_BASE}/${typeSegment}/${encodeURIComponent(slug)}/capitulos/${pageNumber}`,
          ),
      );
      for (const html of htmlPages) addAnchors(html);
    }
    return [...byKey.values()]
      .map((item) => ({
        number: item.number,
        numeric: item.numeric,
        title: item.title,
        chapterRef: item.chapterRef,
        uploadedAt: item.uploadedAt,
        coverRemoteUrl: null,
      }))
      .sort((a, b) => a.numeric - b.numeric);
  }

  async getWork(sourceId: string): Promise<SourceWorkInternal> {
    const { typeSegment, slug } = parseSourceId(sourceId);
    const cacheKey = `work:${sourceId}`;
    const cached = this.getCached<SourceWorkInternal>(cacheKey);
    if (cached) return cached;
    const workUrl = `${SOMOSTMO_BASE}/${typeSegment}/${encodeURIComponent(slug)}`;
    const html = await this.fetchPage(workUrl);
    const decoded = decodeHtmlEntities(html);
    const record = findComicSeriesRecord(html);
    let title = cleanInlineText(
      typeof record?.name === "string" ? decodeHtmlEntities(record.name) : "",
      200,
    );
    if (!title) {
      const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(decoded)?.[1];
      title =
        cleanInlineText(
          htmlToText(titleTag ?? "")
            .replace(/^Leer\s+/i, "")
            .replace(/\s+en Espa[^|]+Online\s*\|.*$/i, ""),
          200,
        ) || `Obra de SomosTMO (${slug})`;
    }
    const rawGenres = parseStringList(record?.genre).map((genre) =>
      cleanInlineText(decodeHtmlEntities(genre), 60),
    );
    const demographyKeys = new Set([
      "shonen",
      "shounen",
      "seinen",
      "shojo",
      "shoujo",
      "josei",
      "kodomo",
    ]);
    const demographyEntry =
      rawGenres.find((genre) => demographyKeys.has(genre.toLowerCase())) ??
      null;
    const demography = normalizeDemographyLabel(demographyEntry);
    const typeLabelSet = new Set([
      "manhwa",
      "manga",
      "manhua",
      "comic",
      "cómic",
      "novela",
      "novel",
    ]);
    const genres: string[] = [];
    const seenGenres = new Set<string>();
    for (const genre of rawGenres) {
      if (!genre) continue;
      const key = genre.toLowerCase();
      if (
        typeLabelSet.has(key) ||
        (demography && key === demography.toLowerCase()) ||
        seenGenres.has(key)
      ) {
        continue;
      }
      seenGenres.add(key);
      genres.push(genre);
      if (genres.length >= 30) break;
    }
    const rawAliases = [
      ...parseStringList(record?.alternateName),
      ...parseStringList(record?.alternativeName),
    ];
    const titleKey = normalizeTitle(title);
    const seenAliases = new Set<string>([titleKey]);
    const aliases: string[] = [];
    for (const aliasRaw of rawAliases) {
      const alias = cleanInlineText(decodeHtmlEntities(aliasRaw), 200);
      if (!alias) continue;
      const key = normalizeTitle(alias);
      if (!key || seenAliases.has(key)) continue;
      seenAliases.add(key);
      aliases.push(alias);
      if (aliases.length >= 50) break;
    }
    const coverLd =
      typeof record?.image === "string" ? decodeHtmlEntities(record.image) : "";
    let coverRemote: string | null = isAllowedSomosTmoImageUrl(coverLd)
      ? coverLd
      : null;
    if (!coverRemote) {
      const candidates = [
        ...decoded.matchAll(
          /https:\/\/images\.somostmo\.lat\/cover\/[^"'\s<>\\]+?\.(?:webp|jpg|jpeg|png)/gi,
        ),
      ].map((match) => match[0]);
      coverRemote =
        candidates.find((url) => /-lg\./i.test(url)) ?? candidates[0] ?? null;
      if (coverRemote && !isAllowedSomosTmoImageUrl(coverRemote)) {
        coverRemote = null;
      }
    }
    const startDate =
      typeof record?.startDate === "string" ? record.startDate : "";
    const yearMatch = /^(\d{4})/.exec(startDate);
    const releaseYearRaw = yearMatch ? Number.parseInt(yearMatch[1]!, 10) : NaN;
    const releaseYear =
      Number.isInteger(releaseYearRaw) &&
      releaseYearRaw >= 1900 &&
      releaseYearRaw <= 2100
        ? releaseYearRaw
        : null;
    const description =
      typeof record?.description === "string"
        ? decodeHtmlEntities(record.description).trim().slice(0, 10000)
        : "";
    const chapters = await this.fetchChapters(typeSegment, slug, html);
    const work: SourceWorkInternal = {
      source: this.source,
      sourceId,
      url: workUrl,
      title,
      alternativeTitle: aliases[0] ?? null,
      aliases,
      synopsis: description,
      author: parseNames(record?.author) || "Sin autoría",
      artist: null,
      type: mapWorkType(typeSegment),
      demography,
      contentRating: parseContentRating(record?.contentRating),
      statusLabel: normalizeStatusLabel(record?.creativeWorkStatus),
      releaseYear,
      language: "es",
      genres,
      coverRemoteUrl: coverRemote,
      coverUrl: coverRemote ? proxyImageUrl(this.source, coverRemote) : null,
      chapters,
      unavailableChapterCount: 0,
    };
    this.setCached(cacheKey, work);
    return work;
  }
}
