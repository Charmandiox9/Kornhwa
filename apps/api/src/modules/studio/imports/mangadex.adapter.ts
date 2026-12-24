import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  normalizeTitle,
  numericKey,
  parseChapterNumber,
  type WorkTypeValue,
} from "../manhwaweb.mapper";
import {
  cleanInlineText,
  fetchAllowedImage,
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

const MANGADEX_API_BASE = "https://api.mangadex.org";
const MANGADEX_SITE = "https://mangadex.org";
const MANGADEX_UPLOADS = "https://uploads.mangadex.org";
const MANGADEX_DEFAULT_USER_AGENT = "Kornhwa/1.0 (self-hosted manga library)";
const API_TIMEOUT_MS = 20_000;
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 200;
const SEARCH_PAGE_SIZE = 12;
const FEED_PAGE_SIZE = 100;
const MAX_FEED_CHAPTERS = 2000;

const CONTENT_RATINGS = [
  "safe",
  "suggestive",
  "erotica",
  "pornographic",
] as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RawRecord = Record<string, unknown>;

type CacheEntry = { expiresAt: number; value: unknown };

const TAG_TRANSLATIONS: Record<string, string> = {
  action: "Acción",
  adventure: "Aventura",
  comedy: "Comedia",
  drama: "Drama",
  fantasy: "Fantasía",
  romance: "Romance",
  "sci-fi": "Ciencia ficción",
  "slice of life": "Recuentos de la vida",
  supernatural: "Sobrenatural",
  mystery: "Misterio",
  psychological: "Psicológico",
  "school life": "Vida escolar",
  historical: "Histórico",
  horror: "Terror",
  sports: "Deportes",
  "martial arts": "Artes marciales",
  isekai: "Isekai",
  music: "Música",
  mecha: "Mecha",
  military: "Militar",
  magic: "Magia",
  demons: "Demonios",
  vampire: "Vampiros",
  vampires: "Vampiros",
  monsters: "Monstruos",
  reincarnation: "Reencarnación",
  "time travel": "Viaje en el tiempo",
  survival: "Supervivencia",
  tragedy: "Tragedia",
  crime: "Crimen",
  police: "Policía",
  "post-apocalyptic": "Postapocalíptico",
  "boys' love": "Boys Love",
  "girls' love": "Girls Love",
  harem: "Harem",
  "reverse harem": "Harem inverso",
  "gender bender": "Cambio de género",
  "video games": "Videojuegos",
  "virtual reality": "Realidad virtual",
  cyberpunk: "Cyberpunk",
  steampunk: "Steampunk",
  "super power": "Superpoderes",
  thriller: "Thriller",
  "coming of age": "Crecimiento",
  "office workers": "Oficina",
  medieval: "Medieval",
  delinquents: "Delincuentes",
  ghosts: "Fantasmas",
  cooking: "Cocina",
  animals: "Animales",
  mythology: "Mitología",
  philosophical: "Filosófico",
  medical: "Médico",
  zombie: "Zombis",
  zombies: "Zombis",
  gore: "Gore",
  "sexual violence": "Violencia sexual",
  "award winning": "Premiado",
  "4-koma": "Yonkoma",
  oneshot: "One-shot",
  "full color": "A color",
  "long strip": "Tira larga",
  "web comic": "Webcómic",
  "office lady": "Oficinista",
  crossdressing: "Crossdressing",
  gyaru: "Gyaru",
  "age regression": "Regresión de edad",
  schoolgirls: "Colegialas",
  "school boys": "Colegiales",
  "shrine maiden": "Miko",
  ninja: "Ninja",
  samurai: "Samurái",
  "martial artists": "Artistas marciales",
  family: "Familia",
  acting: "Actuación",
  adoption: "Adopción",
  bullying: "Acoso escolar",
};

function asRecord(value: unknown): RawRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RawRecord)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function localizedValue(
  raw: unknown,
  preferredLanguages: string[],
): string | null {
  const record = asRecord(raw);
  if (!record) return null;
  for (const language of preferredLanguages) {
    const value = cleanInlineText(record[language], 200);
    if (value) return value;
  }
  for (const value of Object.values(record)) {
    const cleaned = cleanInlineText(value, 200);
    if (cleaned) return cleaned;
  }
  return null;
}

function localizedDescription(raw: unknown): string {
  const record = asRecord(raw);
  if (!record) return "";
  for (const language of ["es", "es-la", "en"]) {
    const value = record[language];
    if (typeof value === "string" && value.trim()) {
      return value
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
        .replace(/\r\n/g, "\n")
        .trim()
        .slice(0, 10000);
    }
  }
  for (const value of Object.values(record)) {
    if (typeof value === "string" && value.trim()) {
      return value.trim().slice(0, 10000);
    }
  }
  return "";
}

function pickTitle(attributes: RawRecord): {
  title: string;
  aliases: string[];
  alternativeTitle: string | null;
} {
  const titleRecord = asRecord(attributes.title) ?? {};
  const altRecords = asArray(attributes.altTitles)
    .map((item) => asRecord(item))
    .filter((item): item is RawRecord => item !== null);
  const preferredKeys = [
    "es",
    "es-la",
    "en",
    "ja-ro",
    "ko-ro",
    "zh-ro",
    "ja",
    "ko",
    "zh",
    "zh-hk",
  ];
  const orderedCandidates: string[] = [];
  for (const key of preferredKeys) {
    const value = cleanInlineText(titleRecord[key], 200);
    if (value) orderedCandidates.push(value);
    for (const alt of altRecords) {
      const altValue = cleanInlineText(alt[key], 200);
      if (altValue) orderedCandidates.push(altValue);
    }
  }
  for (const value of Object.values(titleRecord)) {
    const cleaned = cleanInlineText(value, 200);
    if (cleaned) orderedCandidates.push(cleaned);
  }
  for (const alt of altRecords) {
    for (const value of Object.values(alt)) {
      const cleaned = cleanInlineText(value, 200);
      if (cleaned) orderedCandidates.push(cleaned);
    }
  }
  const title = orderedCandidates[0] ?? "Sin título";
  const titleKey = normalizeTitle(title);
  const seen = new Set<string>([titleKey]);
  const aliases: string[] = [];
  for (const candidate of orderedCandidates) {
    if (candidate === title) continue;
    const key = normalizeTitle(candidate);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    aliases.push(candidate);
    if (aliases.length >= 50) break;
  }
  return { title, aliases, alternativeTitle: aliases[0] ?? null };
}

function mapType(attributes: RawRecord): WorkTypeValue {
  const originalLanguage =
    typeof attributes.originalLanguage === "string"
      ? attributes.originalLanguage.toLowerCase()
      : "";
  if (originalLanguage === "ko") return "MANHWA";
  if (originalLanguage === "zh" || originalLanguage === "zh-hk") {
    return "MANHUA";
  }
  if (originalLanguage === "ja") return "MANGA";
  return "MANGA";
}

function mapContentRating(attributes: RawRecord): string | null {
  const rating =
    typeof attributes.contentRating === "string"
      ? attributes.contentRating.toLowerCase()
      : "";
  return rating === "erotica" || rating === "pornographic"
    ? "Adulto +18"
    : null;
}

function mapGenres(attributes: RawRecord): string[] {
  const genres: string[] = [];
  const seen = new Set<string>();
  for (const rawTag of asArray(attributes.tags)) {
    const tag = asRecord(rawTag);
    const tagAttributes = asRecord(tag?.attributes);
    if (!tag || !tagAttributes) continue;
    const group =
      typeof tagAttributes.group === "string"
        ? tagAttributes.group.toLowerCase()
        : "";
    if (group !== "genre" && group !== "theme") continue;
    const original = localizedValue(tagAttributes.name, ["es", "en"]);
    if (!original) continue;
    const translated =
      TAG_TRANSLATIONS[original.toLowerCase()] ?? cleanInlineText(original, 60);
    if (!translated) continue;
    const key = translated.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    genres.push(translated);
    if (genres.length >= 30) break;
  }
  return genres;
}

function relationshipNames(
  relationships: unknown,
  type: "author" | "artist",
): string | null {
  const names: string[] = [];
  for (const raw of asArray(relationships)) {
    const relationship = asRecord(raw);
    if (
      !relationship ||
      relationship.type !== type ||
      typeof relationship.id !== "string"
    ) {
      continue;
    }
    const name = cleanInlineText(asRecord(relationship.attributes)?.name, 200);
    if (name && !names.includes(name)) names.push(name);
  }
  const joined = names.join(", ").slice(0, 200).trim();
  return joined || null;
}

function coverUrlFromRelationships(
  mangaId: string,
  relationships: unknown,
  variant: "thumb" | "original" = "thumb",
): string | null {
  for (const raw of asArray(relationships)) {
    const relationship = asRecord(raw);
    if (!relationship || relationship.type !== "cover_art") continue;
    const fileName = asString(asRecord(relationship.attributes)?.fileName);
    if (!fileName) continue;
    const suffix = variant === "thumb" ? ".512.jpg" : "";
    return `${MANGADEX_UPLOADS}/covers/${mangaId}/${fileName}${suffix}`;
  }
  return null;
}

function parseChapterCount(attributes: RawRecord): number | null {
  const raw = attributes.lastChapter;
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

export function mapMangaDexSearchCandidate(
  raw: unknown,
): SourceSearchCandidate | null {
  const manga = asRecord(raw);
  if (!manga || typeof manga.id !== "string" || !UUID_PATTERN.test(manga.id)) {
    return null;
  }
  const attributes = asRecord(manga.attributes);
  if (!attributes) return null;
  const { title, aliases, alternativeTitle } = pickTitle(attributes);
  const coverRemote = coverUrlFromRelationships(manga.id, manga.relationships);
  const description = localizedDescription(attributes.description);
  return {
    source: "mangadex",
    sourceLabel: "MangaDex",
    sourceId: manga.id,
    title,
    alternativeTitle,
    alternativeTitles: aliases,
    url: `${MANGADEX_SITE}/title/${manga.id}`,
    coverUrl: coverRemote ? proxyImageUrl("mangadex", coverRemote) : null,
    type: mapType(attributes),
    statusLabel: normalizeStatusLabel(attributes.status),
    chapterCount: parseChapterCount(attributes),
    author: relationshipNames(manga.relationships, "author"),
    year:
      typeof attributes.year === "number" &&
      Number.isInteger(attributes.year) &&
      attributes.year >= 1900 &&
      attributes.year <= 2100
        ? attributes.year
        : null,
    description: description ? description.slice(0, 600) : null,
  };
}

type MappedFeedChapter = {
  number: string;
  numeric: number;
  title: string | null;
  chapterRef: string;
  uploadedAt: string | null;
  coverRemoteUrl: string | null;
};

function mapFeedChapter(raw: unknown): {
  chapter: MappedFeedChapter | null;
  numericKeyValue: string | null;
  unavailable: boolean;
} {
  const chapter = asRecord(raw);
  if (!chapter || typeof chapter.id !== "string") {
    return { chapter: null, numericKeyValue: null, unavailable: false };
  }
  const attributes = asRecord(chapter.attributes);
  if (!attributes) {
    return { chapter: null, numericKeyValue: null, unavailable: false };
  }
  const parsed = parseChapterNumber(attributes.chapter);
  if (!parsed) {
    return { chapter: null, numericKeyValue: null, unavailable: false };
  }
  const key = numericKey(parsed.number);
  const pages = Number(attributes.pages);
  const external = Boolean(
    typeof attributes.externalUrl === "string" && attributes.externalUrl.trim(),
  );
  if (external || !Number.isFinite(pages) || pages <= 0) {
    return { chapter: null, numericKeyValue: key, unavailable: true };
  }
  return {
    chapter: {
      number: parsed.text,
      numeric: parsed.number,
      title: cleanInlineText(attributes.title, 200) || null,
      chapterRef: chapter.id,
      uploadedAt:
        isValidUploadedAt(attributes.publishAt) ??
        isValidUploadedAt(attributes.readableAt) ??
        isValidUploadedAt(attributes.createdAt),
      coverRemoteUrl: null,
    },
    numericKeyValue: key,
    unavailable: false,
  };
}

export function isAllowedMangaDexImageUrl(value: unknown): value is string {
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
      (host === "uploads.mangadex.org" ||
        host === "mangadex.network" ||
        host.endsWith(".mangadex.network"))
    );
  } catch {
    return false;
  }
}

@Injectable()
export class MangaDexSourceAdapter implements ImportSourceAdapter {
  readonly source = "mangadex" as const;
  readonly label = "MangaDex";
  private readonly cache = new Map<string, CacheEntry>();

  private get userAgent(): string {
    const configured = process.env.MANGADEX_USER_AGENT?.trim();
    return configured || MANGADEX_DEFAULT_USER_AGENT;
  }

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

  private async requestJson(path: string): Promise<RawRecord> {
    const url = `${MANGADEX_API_BASE}${path}`;
    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          "User-Agent": this.userAgent,
          Accept: "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(
        "MangaDex no respondió. Inténtalo de nuevo en unos segundos.",
      );
    }
    if (response.status === 404) {
      throw new NotFoundException("No se encontró la obra en MangaDex.");
    }
    if (response.status === 429) {
      throw new ServiceUnavailableException(
        "MangaDex alcanzó su límite de peticiones. Inténtalo de nuevo en unos segundos.",
      );
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        "MangaDex no está disponible en este momento. Inténtalo de nuevo.",
      );
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new ServiceUnavailableException(
        "MangaDex devolvió una respuesta no válida.",
      );
    }
    const record = asRecord(body);
    if (!record) {
      throw new ServiceUnavailableException(
        "MangaDex devolvió una respuesta no válida.",
      );
    }
    return record;
  }

  isAllowedImageUrl(url: unknown): url is string {
    return isAllowedMangaDexImageUrl(url);
  }

  fetchImage(url: string, maxBytes?: number) {
    return fetchAllowedImage(url, {
      label: this.label,
      isAllowed: isAllowedMangaDexImageUrl,
      headers: {
        "User-Agent": this.userAgent,
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8",
      },
      ...(maxBytes ? { maxBytes } : {}),
    });
  }

  async search(query: string, page: number): Promise<SourceSearchPage> {
    const cacheKey = `search:${page}:${query.toLowerCase()}`;
    const cached = this.getCached<SourceSearchPage>(cacheKey);
    if (cached) return cached;
    const offset = page * SEARCH_PAGE_SIZE;
    const params = new URLSearchParams();
    params.set("title", query);
    params.set("limit", String(SEARCH_PAGE_SIZE));
    params.set("offset", String(offset));
    for (const include of ["cover_art", "author", "artist"]) {
      params.append("includes[]", include);
    }
    for (const language of ["es", "es-la"]) {
      params.append("availableTranslatedLanguage[]", language);
    }
    for (const rating of CONTENT_RATINGS) {
      params.append("contentRating[]", rating);
    }
    params.set("order[relevance]", "desc");
    const body = await this.requestJson(`/manga?${params.toString()}`);
    const data = asArray(body.data);
    const items = data
      .map((raw) => mapMangaDexSearchCandidate(raw))
      .filter((item): item is SourceSearchCandidate => item !== null);
    const total = typeof body.total === "number" ? body.total : items.length;
    const result: SourceSearchPage = {
      items,
      hasMore: offset + data.length < total,
    };
    this.setCached(cacheKey, result);
    return result;
  }

  private async fetchFeedLanguage(
    mangaId: string,
    language: string,
  ): Promise<unknown[]> {
    const entries: unknown[] = [];
    let offset = 0;
    for (;;) {
      const params = new URLSearchParams();
      params.set("limit", String(FEED_PAGE_SIZE));
      params.set("offset", String(offset));
      params.append("translatedLanguage[]", language);
      params.set("order[chapter]", "asc");
      params.append("includes[]", "scanlation_group");
      for (const rating of CONTENT_RATINGS) {
        params.append("contentRating[]", rating);
      }
      const body = await this.requestJson(
        `/manga/${encodeURIComponent(mangaId)}/feed?${params.toString()}`,
      );
      const data = asArray(body.data);
      entries.push(...data);
      offset += data.length;
      const total = typeof body.total === "number" ? body.total : offset;
      if (data.length === 0 || offset >= total || offset >= MAX_FEED_CHAPTERS) {
        break;
      }
    }
    return entries;
  }

  async getWork(sourceId: string): Promise<SourceWorkInternal> {
    if (!UUID_PATTERN.test(sourceId)) {
      throw new BadRequestException(
        "El identificador de la obra no es válido.",
      );
    }
    const workCacheKey = `work:${sourceId}`;
    let work = this.getCached<SourceWorkInternal>(workCacheKey);
    if (!work) {
      const detailParams = new URLSearchParams();
      for (const include of ["cover_art", "author", "artist"]) {
        detailParams.append("includes[]", include);
      }
      const manga = await this.requestJson(
        `/manga/${encodeURIComponent(sourceId)}?${detailParams.toString()}`,
      );
      const data = asRecord(manga.data);
      if (!data || typeof data.id !== "string") {
        throw new NotFoundException("No se encontró la obra en MangaDex.");
      }
      const attributes = asRecord(data.attributes) ?? {};
      const { title, aliases, alternativeTitle } = pickTitle(attributes);
      const [spanishEntries, latamEntries] = await Promise.all([
        this.fetchFeedLanguage(sourceId, "es"),
        this.fetchFeedLanguage(sourceId, "es-la"),
      ]);
      const chaptersByKey = new Map<string, MappedFeedChapter>();
      const unavailableKeys = new Set<string>();
      for (const entries of [spanishEntries, latamEntries]) {
        for (const raw of entries) {
          const mapped = mapFeedChapter(raw);
          if (mapped.numericKeyValue && mapped.unavailable) {
            unavailableKeys.add(mapped.numericKeyValue);
          }
          if (!mapped.chapter) continue;
          const key = numericKey(mapped.chapter.numeric);
          if (!chaptersByKey.has(key)) chaptersByKey.set(key, mapped.chapter);
        }
      }
      const chapters: SourceChapterInternal[] = [
        ...chaptersByKey.values(),
      ].sort((a, b) => a.numeric - b.numeric);
      let unavailableChapterCount = 0;
      for (const key of unavailableKeys) {
        if (!chaptersByKey.has(key)) unavailableChapterCount += 1;
      }
      const author = relationshipNames(data.relationships, "author");
      const artist = relationshipNames(data.relationships, "artist");
      const coverRemote = coverUrlFromRelationships(
        sourceId,
        data.relationships,
        "original",
      );
      const description = localizedDescription(attributes.description);
      const yearRaw = attributes.year;
      work = {
        source: this.source,
        sourceId,
        url: `${MANGADEX_SITE}/title/${sourceId}`,
        title,
        alternativeTitle,
        aliases,
        synopsis: description,
        author: author || "Sin autoría",
        artist,
        type: mapType(attributes),
        demography: normalizeDemographyLabel(attributes.publicationDemographic),
        contentRating: mapContentRating(attributes),
        statusLabel: normalizeStatusLabel(attributes.status),
        releaseYear:
          typeof yearRaw === "number" &&
          Number.isInteger(yearRaw) &&
          yearRaw >= 1900 &&
          yearRaw <= 2100
            ? yearRaw
            : null,
        language: "es",
        genres: mapGenres(attributes),
        coverRemoteUrl: coverRemote,
        coverUrl: coverRemote ? proxyImageUrl(this.source, coverRemote) : null,
        chapters,
        unavailableChapterCount,
      };
      this.setCached(workCacheKey, work);
    }
    return work;
  }
}
