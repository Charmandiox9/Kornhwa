export const MANHWAWEB_SOURCE = "manhwaweb" as const;
export const MANHWAWEB_API_BASE = "https://api.manhwaweb.com";
export const MANHWAWEB_SITE = "https://manhwaweb.com";
export const MANHWAWEB_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const MANHWAWEB_IMAGE_HOSTS = new Set([
  "img1mw.xyz",
  "img2mw.xyz",
  "uploads.manhwaweb.com",
  "imagizer.imageshack.com",
  "ccdn.lezhin.com",
]);

export type WorkTypeValue = "MANGA" | "MANHWA" | "MANHUA" | "COMIC";

export type ManhwaWebRawSearchItem = {
  _id?: unknown;
  name_esp?: unknown;
  the_real_name?: unknown;
  name_raw?: unknown;
  _imagen?: unknown;
  _tipo?: unknown;
  _status?: unknown;
  _numero_cap?: unknown;
  numero_cap_esp?: unknown;
};

export type ManhwaWebRawChapter = {
  chapter?: unknown;
  link?: unknown;
  versions?: unknown;
  img?: unknown;
  create?: unknown;
};

export type ManhwaWebRawWork = {
  _id?: unknown;
  name_esp?: unknown;
  the_real_name?: unknown;
  name_raw?: unknown;
  others_name?: unknown;
  autor?: unknown;
  artista?: unknown;
  _categoris?: unknown;
  _demografi?: unknown;
  _tipo?: unknown;
  _status?: unknown;
  _erotico?: unknown;
  _imagen?: unknown;
  _sinopsis?: unknown;
  chapters?: unknown;
};

export type ManhwaWebSearchItem = {
  sourceId: string;
  title: string;
  alternativeTitle: string | null;
  coverUrl: string | null;
  type: WorkTypeValue;
  statusLabel: string | null;
  chapterCount: number | null;
  alreadyImported: boolean;
  existingWorkId: string | null;
};

export type ManhwaWebChapterRef = {
  number: string;
  numeric: number;
  links: string[];
  coverRemoteUrl: string | null;
  uploadedAt: string | null;
};

export type MappedManhwaWebWork = {
  sourceId: string;
  title: string;
  alternativeTitle: string | null;
  synopsis: string;
  author: string;
  artist: string | null;
  type: WorkTypeValue;
  demography: string | null;
  contentRating: string | null;
  statusLabel: string | null;
  coverRemoteUrl: string | null;
  coverUrl: string | null;
  genres: string[];
  aliases: string[];
  chapters: ManhwaWebChapterRef[];
  unavailableChapterCount: number;
};

export function isAllowedManhwaWebImageUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2000) {
    return false;
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (!url.port || url.port === "443") &&
      MANHWAWEB_IMAGE_HOSTS.has(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function coverProxyUrl(remote: unknown): string | null {
  return isAllowedManhwaWebImageUrl(remote)
    ? `/api/studio/imports/manhwaweb/image?url=${encodeURIComponent(remote)}`
    : null;
}

export function isValidSourceId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 200 &&
    !/[\s/\\?#%\x00-\x1f]/.test(value)
  );
}

export function isValidChapterSlug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 300 &&
    !/[\s/\\?#\x00-\x1f]/.test(value)
  );
}

export function parseChapterNumber(value: unknown): {
  number: number;
  text: string;
} | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim();
  if (!/^\d{1,7}(\.\d{1,3})?$/.test(raw)) return null;
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 9_999_999.999) {
    return null;
  }
  return { number: numeric, text: String(numeric) };
}

export function numericKey(value: number): string {
  return value.toFixed(3);
}

export function normalizeTitle(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function cleanString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength).trim();
}

function namesFrom(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const names: string[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      const name = entry.trim();
      if (name) names.push(name);
    } else if (entry && typeof entry === "object") {
      const name = (entry as { name?: unknown }).name;
      if (typeof name === "string" && name.trim()) names.push(name.trim());
    }
  }
  return names;
}

export function mapWorkType(raw: unknown): WorkTypeValue {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  switch (value) {
    case "manga":
      return "MANGA";
    case "manhua":
      return "MANHUA";
    case "comic":
    case "cómic":
      return "COMIC";
    case "one_shot":
    case "one-shot":
    case "oneshot":
      return "MANGA";
    case "novela":
    case "novel":
      return "MANHWA";
    default:
      return "MANHWA";
  }
}

export function mapStatusLabel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (
    value.includes("public") ||
    value.includes("emisi") ||
    value.includes("curso") ||
    value.includes("ongoing")
  ) {
    return "En emisión";
  }
  if (value.includes("pausa") || value.includes("hiatus")) return "En pausa";
  if (
    value.includes("final") ||
    value.includes("complet") ||
    value.includes("terminad")
  ) {
    return "Finalizado";
  }
  if (value.includes("cancel") || value.includes("abandon")) {
    return "Cancelado";
  }
  return cleanString(raw, 40);
}

export function mapDemography(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  const labels: Record<string, string> = {
    shonen: "Shonen",
    seinen: "Seinen",
    shojo: "Shojo",
    josei: "Josei",
    kodomo: "Kodomo",
  };
  return labels[value] ?? cleanString(raw, 60);
}

export function mapContentRating(raw: unknown): string | null {
  return typeof raw === "string" && raw.trim().toLowerCase() === "si"
    ? "Adulto +18"
    : null;
}

export function isInternalChapterLink(link: unknown): link is string {
  if (typeof link !== "string" || !link) return false;
  try {
    const url = new URL(link);
    const host = url.hostname.toLowerCase();
    const path = url.pathname.toLowerCase();
    return (
      (host === "manhwaweb.com" || host.endsWith(".manhwaweb.com")) &&
      (path.startsWith("/leer/") || path.startsWith("/leer_18/"))
    );
  } catch {
    return false;
  }
}

export function slugFromLink(link: string): string | null {
  try {
    const url = new URL(link);
    const segments = url.pathname.split("/").filter(Boolean);
    const slug = decodeURIComponent(segments[segments.length - 1] ?? "");
    return isValidChapterSlug(slug) ? slug : null;
  } catch {
    return null;
  }
}

export function internalChapterLinks(chapter: unknown): string[] {
  if (!chapter || typeof chapter !== "object") return [];
  const raw = chapter as ManhwaWebRawChapter;
  const links: string[] = [];
  const add = (link: unknown) => {
    if (isInternalChapterLink(link) && !links.includes(link)) links.push(link);
  };
  if (Array.isArray(raw.versions)) {
    for (const version of raw.versions) {
      if (version && typeof version === "object") {
        add((version as { link?: unknown }).link);
      }
    }
  }
  if (!links.length) add(raw.link);
  return links;
}

function parseGenres(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const genres: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const values =
      entry && typeof entry === "object"
        ? Object.values(entry as Record<string, unknown>)
        : [entry];
    for (const value of values) {
      const genre = cleanString(value, 60);
      if (!genre) continue;
      const key = genre.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      genres.push(genre);
      if (genres.length >= 30) return genres;
    }
  }
  return genres;
}

function chapterPreviewUrl(chapter: unknown): string | null {
  if (!chapter || typeof chapter !== "object") return null;
  const img = (chapter as ManhwaWebRawChapter).img;
  if (!Array.isArray(img)) return null;
  for (const candidate of img) {
    if (isAllowedManhwaWebImageUrl(candidate)) return candidate;
  }
  return null;
}

const MIN_VALID_UPLOAD_MS = Date.UTC(2000, 0, 1);

function parseUploadTimestamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    if (ms >= MIN_VALID_UPLOAD_MS && ms <= Date.now() + 86_400_000) return ms;
    return null;
  }
  if (typeof value === "string" && value.trim()) {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      return parseUploadTimestamp(Number(trimmed));
    }
    const parsed = Date.parse(trimmed);
    if (
      Number.isFinite(parsed) &&
      parsed >= MIN_VALID_UPLOAD_MS &&
      parsed <= Date.now() + 86_400_000
    ) {
      return parsed;
    }
  }
  return null;
}

function chapterUploadedAt(chapter: object): string | null {
  const raw = chapter as ManhwaWebRawChapter;
  const direct = parseUploadTimestamp(raw.create);
  if (direct !== null) return new Date(direct).toISOString();
  if (Array.isArray(raw.versions)) {
    let earliest: number | null = null;
    for (const version of raw.versions) {
      if (!version || typeof version !== "object") continue;
      const ts = parseUploadTimestamp((version as { create?: unknown }).create);
      if (ts !== null && (earliest === null || ts < earliest)) {
        earliest = ts;
      }
    }
    if (earliest !== null) return new Date(earliest).toISOString();
  }
  return null;
}

function parseChapters(raw: unknown): {
  chapters: ManhwaWebChapterRef[];
  unavailableChapterCount: number;
} {
  if (!Array.isArray(raw)) return { chapters: [], unavailableChapterCount: 0 };
  const byNumber = new Map<string, ManhwaWebChapterRef>();
  let unavailableChapterCount = 0;
  for (const chapter of raw) {
    if (!chapter || typeof chapter !== "object") continue;
    const parsed = parseChapterNumber((chapter as ManhwaWebRawChapter).chapter);
    if (!parsed) continue;
    const links = internalChapterLinks(chapter);
    const coverRemoteUrl = chapterPreviewUrl(chapter);
    const uploadedAt = chapterUploadedAt(chapter);
    const key = numericKey(parsed.number);
    const existing = byNumber.get(key);
    if (existing) {
      for (const link of links) {
        if (!existing.links.includes(link)) existing.links.push(link);
      }
      if (!existing.coverRemoteUrl && coverRemoteUrl) {
        existing.coverRemoteUrl = coverRemoteUrl;
      }
      if (!existing.uploadedAt && uploadedAt) {
        existing.uploadedAt = uploadedAt;
      }
      continue;
    }
    if (!links.length) unavailableChapterCount += 1;
    byNumber.set(key, {
      number: parsed.text,
      numeric: parsed.number,
      links,
      coverRemoteUrl,
      uploadedAt,
    });
  }
  const chapters = [...byNumber.values()].sort((a, b) => a.numeric - b.numeric);
  return { chapters, unavailableChapterCount };
}

function pickTitle(raw: {
  name_esp?: unknown;
  the_real_name?: unknown;
  name_raw?: unknown;
}): { title: string; alternativeTitle: string | null } {
  const title =
    cleanString(raw.name_esp, 200) ??
    cleanString(raw.the_real_name, 200) ??
    cleanString(raw.name_raw, 200) ??
    "Sin título";
  const titleKey = normalizeTitle(title);
  const alternatives = [
    cleanString(raw.name_raw, 200),
    cleanString(raw.the_real_name, 200),
    cleanString(raw.name_esp, 200),
  ].filter((value): value is string =>
    Boolean(value && value !== title && normalizeTitle(value) !== titleKey),
  );
  return {
    title,
    alternativeTitle: alternatives[0] ?? null,
  };
}

export function mapManhwaWebSearchItem(
  raw: ManhwaWebRawSearchItem,
  linkedWorkId: string | null = null,
): ManhwaWebSearchItem | null {
  if (!isValidSourceId(raw?._id)) return null;
  const { title, alternativeTitle } = pickTitle(raw);
  const rawCount = raw._numero_cap ?? raw.numero_cap_esp;
  const countNumber =
    typeof rawCount === "number" ? rawCount : Number(rawCount);
  const chapterCount =
    rawCount !== null &&
    rawCount !== undefined &&
    Number.isFinite(countNumber) &&
    countNumber >= 0
      ? Math.max(0, Math.trunc(countNumber))
      : null;
  return {
    sourceId: raw._id,
    title,
    alternativeTitle,
    coverUrl: coverProxyUrl(raw._imagen),
    type: mapWorkType(raw._tipo),
    statusLabel: mapStatusLabel(raw._status),
    chapterCount,
    alreadyImported: Boolean(linkedWorkId),
    existingWorkId: linkedWorkId,
  };
}

export function mapManhwaWebWork(
  raw: ManhwaWebRawWork,
  fallbackSourceId: string,
): MappedManhwaWebWork {
  const sourceId = isValidSourceId(raw?._id) ? raw._id : fallbackSourceId;
  const { title, alternativeTitle } = pickTitle(raw ?? {});

  const aliasMap = new Map<string, string>();
  aliasMap.set(normalizeTitle(title), title);
  const aliasCandidates: unknown[] = [];
  if (Array.isArray(raw?.others_name)) aliasCandidates.push(...raw.others_name);
  aliasCandidates.push(raw?.the_real_name, raw?.name_raw);
  const aliases: string[] = [];
  for (const candidate of aliasCandidates) {
    const alias = cleanString(candidate, 200);
    if (!alias) continue;
    const key = normalizeTitle(alias);
    if (!key || aliasMap.has(key)) continue;
    aliasMap.set(key, alias);
    aliases.push(alias);
    if (aliases.length >= 50) break;
  }

  const authorNames = namesFrom(raw?.autor);
  const artistNames = namesFrom(raw?.artista);
  const author = authorNames.join(", ").slice(0, 200).trim() || "Sin autoría";
  const artistRaw = artistNames.join(", ").slice(0, 200).trim();
  const artist = artistRaw || null;
  const synopsis =
    typeof raw?._sinopsis === "string"
      ? raw._sinopsis.trim().slice(0, 10000)
      : "";
  const { chapters, unavailableChapterCount } = parseChapters(raw?.chapters);
  const coverRemoteUrl = isAllowedManhwaWebImageUrl(raw?._imagen)
    ? raw._imagen
    : null;

  return {
    sourceId,
    title,
    alternativeTitle,
    synopsis,
    author,
    artist,
    type: mapWorkType(raw?._tipo),
    demography: mapDemography(raw?._demografi),
    contentRating: mapContentRating(raw?._erotico),
    statusLabel: mapStatusLabel(raw?._status),
    coverRemoteUrl,
    coverUrl: coverRemoteUrl ? coverProxyUrl(coverRemoteUrl) : null,
    genres: parseGenres(raw?._categoris),
    aliases,
    chapters,
    unavailableChapterCount,
  };
}
