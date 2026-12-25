import {
  MANHWAWEB_IMAGE_HEADERS,
  MANHWAWEB_USER_AGENT,
  SourceImportError,
  downloadManhwaWebChapter,
  downloadManhwaWebCover,
  downloadRemoteChapter,
  downloadRemoteCover,
  isAllowedManhwaWebImageUrl,
  isValidChapterSlug,
  type DownloadedRemoteCover,
  type DownloadedRemoteImage,
  type RemoteImageRequestOptions,
} from "./manhwaweb.js";

export const REMOTE_IMPORT_SOURCES = [
  "manhwaweb",
  "mangadex",
  "komiwa",
  "somostmo",
] as const;

export type RemoteImportSource = (typeof REMOTE_IMPORT_SOURCES)[number];

const MANGADEX_API_BASE = "https://api.mangadex.org";
const MANGADEX_UPLOADS = "https://uploads.mangadex.org";
const MANGADEX_DEFAULT_USER_AGENT = "Kornhwa/1.0 (self-hosted manga library)";
const KOMIWA_SITE = "https://www.komiwa.net";
const SOMOSTMO_SITE = "https://www.somostmo.lat";
const API_TIMEOUT_MS = 20_000;
const MAX_PAGES = 450;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOMOSTMO_CHAPTER_REF_PATTERN =
  /^(manhwa|manga|manhua)\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,150}\/capitulo\/[0-9]{1,7}(?:\.[0-9]{1,3})?$/;

export function isRemoteImportSource(
  value: unknown,
): value is RemoteImportSource {
  return (
    typeof value === "string" &&
    (REMOTE_IMPORT_SOURCES as readonly string[]).includes(value)
  );
}

export function isValidRemoteChapterRef(
  source: RemoteImportSource,
  value: unknown,
): value is string {
  if (source === "manhwaweb") return isValidChapterSlug(value);
  if (source === "mangadex" || source === "komiwa") {
    return typeof value === "string" && UUID_PATTERN.test(value);
  }
  return typeof value === "string" && SOMOSTMO_CHAPTER_REF_PATTERN.test(value);
}

function getMangaDexUserAgent(): string {
  return process.env.MANGADEX_USER_AGENT?.trim() || MANGADEX_DEFAULT_USER_AGENT;
}

function isMangaDexImageUrl(value: unknown): value is string {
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

function isKomiwaImageUrl(value: unknown): value is string {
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

function isSomosTmoImageUrl(value: unknown): value is string {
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

function imageHeaders(options: {
  userAgent: string;
  referer?: string;
}): Record<string, string> {
  return {
    "User-Agent": options.userAgent,
    ...(options.referer ? { Referer: options.referer } : {}),
    Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  };
}

function optionsForSource(
  source: RemoteImportSource,
): RemoteImageRequestOptions {
  if (source === "mangadex") {
    return {
      label: "MangaDex",
      isAllowed: isMangaDexImageUrl,
      headers: imageHeaders({ userAgent: getMangaDexUserAgent() }),
    };
  }
  if (source === "komiwa") {
    // Komiwa (y sus CDN externos) devuelven 403 si se envía Referer.
    return {
      label: "Komiwa",
      isAllowed: isKomiwaImageUrl,
      headers: imageHeaders({ userAgent: MANHWAWEB_USER_AGENT }),
    };
  }
  if (source === "somostmo") {
    // storage.zonatmo.org bloquea hotlink con 403 cuando recibe Referer.
    return {
      label: "SomosTMO",
      isAllowed: isSomosTmoImageUrl,
      headers: imageHeaders({ userAgent: MANHWAWEB_USER_AGENT }),
    };
  }
  return {
    label: "ManhwaWeb",
    isAllowed: isAllowedManhwaWebImageUrl,
    headers: MANHWAWEB_IMAGE_HEADERS,
  };
}

function isTerminalHttpStatus(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

async function fetchText(
  url: string,
  headers: Record<string, string>,
  label: string,
  fetchImpl: typeof fetch,
): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch {
    throw new SourceImportError("UPSTREAM", `No se pudo consultar ${label}.`);
  }
  if (!response.ok) {
    throw new SourceImportError(
      isTerminalHttpStatus(response.status) ? "INVALID" : "UPSTREAM",
      `${label} respondió ${response.status}.`,
    );
  }
  try {
    return await response.text();
  } catch {
    throw new SourceImportError(
      "UPSTREAM",
      `${label} devolvió una respuesta no válida.`,
    );
  }
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function htmlAttribute(tag: string, name: string): string | null {
  const regex = new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`, "i");
  const match = regex.exec(tag);
  if (!match) return null;
  return decodeHtmlEntities(match[1] ?? match[2] ?? "").trim();
}

function extractImageUrls(
  html: string,
  isAllowed: (value: unknown) => value is string,
  urlFilter?: (url: URL) => boolean,
): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const candidates = [
      htmlAttribute(tag, "src"),
      htmlAttribute(tag, "data-src"),
    ];
    let resolved: string | null = null;
    for (const raw of candidates) {
      if (!raw) continue;
      let candidateUrl: string;
      try {
        candidateUrl = new URL(raw, `${SOMOSTMO_SITE}/`).toString();
      } catch {
        continue;
      }
      if (!isAllowed(candidateUrl)) continue;
      if (urlFilter) {
        try {
          if (!urlFilter(new URL(candidateUrl))) continue;
        } catch {
          continue;
        }
      }
      resolved = candidateUrl;
      break;
    }
    if (!resolved) continue;
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    urls.push(resolved);
  }
  return urls;
}

async function fetchMangaDexChapterUrls(
  chapterId: string,
  fetchImpl: typeof fetch,
): Promise<string[]> {
  const headers = {
    "User-Agent": getMangaDexUserAgent(),
    Accept: "application/json",
  };
  const body = await fetchText(
    `${MANGADEX_API_BASE}/at-home/server/${encodeURIComponent(chapterId)}`,
    headers,
    "MangaDex",
    fetchImpl,
  );
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new SourceImportError(
      "UPSTREAM",
      "MangaDex devolvió una respuesta no válida.",
    );
  }
  const record =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  const baseUrl = typeof record?.baseUrl === "string" ? record.baseUrl : "";
  const chapter =
    record?.chapter &&
    typeof record.chapter === "object" &&
    !Array.isArray(record.chapter)
      ? (record.chapter as Record<string, unknown>)
      : null;
  const hash = typeof chapter?.hash === "string" ? chapter.hash : "";
  const files = Array.isArray(chapter?.data)
    ? chapter.data.filter(
        (file): file is string => typeof file === "string" && file.length > 0,
      )
    : [];
  if (!baseUrl || !hash || !files.length) {
    throw new SourceImportError("INVALID", "El capítulo no tiene imágenes.");
  }
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new SourceImportError(
      "INVALID",
      "MangaDex devolvió una URL no válida.",
    );
  }
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    !isMangaDexImageUrl(`${base.origin}/`)
  ) {
    throw new SourceImportError(
      "INVALID",
      "MangaDex devolvió un servidor de imágenes no permitido.",
    );
  }
  if (!/^[a-zA-Z0-9._-]{1,200}$/.test(hash)) {
    throw new SourceImportError("INVALID", "El capítulo no tiene imágenes.");
  }
  const urls: string[] = [];
  for (const file of files) {
    if (!/^[a-zA-Z0-9._-]{1,200}$/.test(file) || file.includes("..")) {
      throw new SourceImportError(
        "INVALID",
        "El capítulo contiene un nombre de imagen no válido.",
      );
    }
    const url = `${base.origin}/data/${hash}/${encodeURIComponent(file)}`;
    if (!isMangaDexImageUrl(url)) {
      throw new SourceImportError(
        "INVALID",
        "El capítulo contiene una URL de imagen no permitida.",
      );
    }
    urls.push(url);
  }
  if (urls.length > MAX_PAGES) {
    throw new SourceImportError(
      "LIMIT",
      "El capítulo supera el límite de 450 páginas.",
    );
  }
  return urls;
}

async function fetchKomiwaChapterUrls(
  chapterId: string,
  fetchImpl: typeof fetch,
): Promise<string[]> {
  const html = await fetchText(
    `${KOMIWA_SITE}/chapter/${encodeURIComponent(chapterId)}`,
    {
      "User-Agent": MANHWAWEB_USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
      Referer: `${KOMIWA_SITE}/`,
    },
    "Komiwa",
    fetchImpl,
  );
  const urls = extractImageUrls(html, isKomiwaImageUrl, (url) => {
    const host = url.hostname.toLowerCase();
    if (host === "komiwa.net" || host.endsWith(".komiwa.net")) {
      return url.pathname.startsWith("/v/");
    }
    return url.pathname.startsWith("/img/");
  });
  if (!urls.length) {
    throw new SourceImportError("INVALID", "El capítulo no tiene imágenes.");
  }
  if (urls.length > MAX_PAGES) {
    throw new SourceImportError(
      "LIMIT",
      "El capítulo supera el límite de 450 páginas.",
    );
  }
  return urls;
}

async function fetchSomosTmoChapterUrls(
  chapterRef: string,
  fetchImpl: typeof fetch,
): Promise<string[]> {
  const html = await fetchText(
    `${SOMOSTMO_SITE}/${chapterRef}`,
    {
      "User-Agent": MANHWAWEB_USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
      Referer: `${SOMOSTMO_SITE}/`,
    },
    "SomosTMO",
    fetchImpl,
  );
  const urls = extractImageUrls(
    html,
    isSomosTmoImageUrl,
    (url) =>
      !["somostmo.lat", "www.somostmo.lat"].includes(
        url.hostname.toLowerCase(),
      ),
  );
  if (!urls.length) {
    throw new SourceImportError("INVALID", "El capítulo no tiene imágenes.");
  }
  if (urls.length > MAX_PAGES) {
    throw new SourceImportError(
      "LIMIT",
      "El capítulo supera el límite de 450 páginas.",
    );
  }
  return urls;
}

export type RemoteChapterRequest = {
  source: RemoteImportSource;
  chapterRef?: string;
  chapterSlug?: string;
};

export async function downloadRemoteSourceChapter(
  payload: RemoteChapterRequest,
  tempDir: string,
  fetchImpl: typeof fetch = fetch,
  concurrency = 4,
): Promise<DownloadedRemoteImage[]> {
  if (payload.source === "manhwaweb") {
    const slug = payload.chapterRef ?? payload.chapterSlug;
    if (!isValidChapterSlug(slug)) {
      throw new SourceImportError(
        "INVALID",
        "El identificador del capítulo no es válido.",
      );
    }
    return downloadManhwaWebChapter(slug, tempDir, fetchImpl, concurrency);
  }
  const chapterRef = payload.chapterRef;
  if (!isValidRemoteChapterRef(payload.source, chapterRef)) {
    throw new SourceImportError(
      "INVALID",
      "El identificador del capítulo no es válido.",
    );
  }
  const urls =
    payload.source === "mangadex"
      ? await fetchMangaDexChapterUrls(chapterRef, fetchImpl)
      : payload.source === "komiwa"
        ? await fetchKomiwaChapterUrls(chapterRef, fetchImpl)
        : await fetchSomosTmoChapterUrls(chapterRef, fetchImpl);
  return downloadRemoteChapter(
    urls,
    tempDir,
    optionsForSource(payload.source),
    fetchImpl,
    concurrency,
  );
}

export async function downloadRemoteSourceCover(
  source: RemoteImportSource,
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DownloadedRemoteCover> {
  if (source === "manhwaweb") {
    return downloadManhwaWebCover(url, fetchImpl);
  }
  return downloadRemoteCover(url, optionsForSource(source), fetchImpl);
}
