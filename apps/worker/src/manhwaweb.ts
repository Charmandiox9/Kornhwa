import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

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

const MAX_PAGES = 450;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
const API_TIMEOUT_MS = 20_000;
const IMAGE_TIMEOUT_MS = 30_000;

export type SourceImportErrorCode = "INVALID" | "LIMIT" | "UPSTREAM";

export class SourceImportError extends Error {
  constructor(
    public readonly code: SourceImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SourceImportError";
  }
}

export function isValidChapterSlug(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 300 &&
    !/[\s/\\?#\x00-\x1f]/.test(value)
  );
}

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

function isTerminalHttpStatus(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

export async function fetchManhwaWebChapterImages(
  slug: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  if (!isValidChapterSlug(slug)) {
    throw new SourceImportError(
      "INVALID",
      "El identificador del capítulo no es válido.",
    );
  }
  let response: Response;
  try {
    response = await fetchImpl(
      `${MANHWAWEB_API_BASE}/chapters/see_new/${encodeURIComponent(slug)}`,
      {
        headers: {
          "User-Agent": MANHWAWEB_USER_AGENT,
          Accept: "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      },
    );
  } catch {
    throw new SourceImportError("UPSTREAM", "No se pudo consultar ManhwaWeb.");
  }
  if (!response.ok) {
    if (isTerminalHttpStatus(response.status)) {
      throw new SourceImportError(
        "INVALID",
        `ManhwaWeb respondió ${response.status}.`,
      );
    }
    throw new SourceImportError(
      "UPSTREAM",
      `ManhwaWeb respondió ${response.status}.`,
    );
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new SourceImportError(
      "UPSTREAM",
      "ManhwaWeb devolvió una respuesta no válida.",
    );
  }
  const img =
    body && typeof body === "object"
      ? (body as { img?: unknown }).img
      : undefined;
  if (!Array.isArray(img)) {
    throw new SourceImportError("INVALID", "El capítulo no tiene imágenes.");
  }
  const urls = img
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);
  if (!urls.length) {
    throw new SourceImportError("INVALID", "El capítulo no tiene imágenes.");
  }
  if (urls.length > MAX_PAGES) {
    throw new SourceImportError(
      "LIMIT",
      "El capítulo supera el límite de 450 páginas.",
    );
  }
  if (urls.some((url) => !isAllowedManhwaWebImageUrl(url))) {
    throw new SourceImportError(
      "INVALID",
      "El capítulo contiene una URL de imagen no permitida.",
    );
  }
  return urls;
}

function extensionFor(url: string, contentType: string): string {
  try {
    const ext = path.extname(new URL(url).pathname).toLowerCase();
    if (/^\.[a-z0-9]{2,5}$/.test(ext)) return ext;
  } catch {
    // Se usa el tipo MIME como alternativa.
  }
  switch (contentType) {
    case "image/jpeg":
    case "image/jpg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    case "image/avif":
      return ".avif";
    case "image/gif":
      return ".gif";
    default:
      return ".jpg";
  }
}

const MAX_COVER_BYTES = 10 * 1024 * 1024;

export type DownloadedRemoteCover = {
  bytes: Buffer;
  ext: ".jpg" | ".png" | ".webp";
  contentType: "image/jpeg" | "image/png" | "image/webp";
};

export type RemoteImageRequestOptions = {
  label: string;
  isAllowed: (value: unknown) => value is string;
  headers: Record<string, string>;
};

export const MANHWAWEB_IMAGE_HEADERS: Record<string, string> = {
  "User-Agent": MANHWAWEB_USER_AGENT,
  Referer: `${MANHWAWEB_SITE}/`,
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
};

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_IMAGE_REDIRECTS = 3;

async function fetchRemoteImageResponse(
  url: string,
  options: RemoteImageRequestOptions,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= MAX_IMAGE_REDIRECTS; hop += 1) {
    let response: Response;
    try {
      response = await fetchImpl(current, {
        headers: options.headers,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new SourceImportError(
        "UPSTREAM",
        `No se pudo descargar la imagen desde ${options.label}.`,
      );
    }
    if (!REDIRECT_STATUSES.has(response.status)) {
      return response;
    }
    const location = response.headers.get("location");
    if (!location) {
      throw new SourceImportError(
        "INVALID",
        "La redirección de la imagen no tiene destino.",
      );
    }
    let next: string;
    try {
      next = new URL(location, current).toString();
    } catch {
      throw new SourceImportError(
        "INVALID",
        "La redirección de la imagen no es válida.",
      );
    }
    if (!options.isAllowed(next)) {
      throw new SourceImportError(
        "INVALID",
        "La redirección apunta a un host de imagen no permitido.",
      );
    }
    current = next;
  }
  throw new SourceImportError(
    "INVALID",
    "La imagen supera el máximo de redirecciones permitido.",
  );
}

export async function downloadRemoteCover(
  url: string,
  options: RemoteImageRequestOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<DownloadedRemoteCover> {
  if (!options.isAllowed(url)) {
    throw new SourceImportError(
      "INVALID",
      "La URL de la portada no está permitida.",
    );
  }
  const response = await fetchRemoteImageResponse(
    url,
    options,
    fetchImpl,
    20_000,
  );
  if (!response.ok) {
    throw new SourceImportError(
      isTerminalHttpStatus(response.status) ? "INVALID" : "UPSTREAM",
      `La portada respondió ${response.status}.`,
    );
  }
  const contentType = (response.headers.get("content-type") ?? "")
    .split(";")[0]!
    .trim()
    .toLowerCase();
  const format =
    contentType === "image/webp"
      ? ({ ext: ".webp", contentType: "image/webp" } as const)
      : contentType === "image/png"
        ? ({ ext: ".png", contentType: "image/png" } as const)
        : contentType === "image/jpeg" || contentType === "image/jpg"
          ? ({ ext: ".jpg", contentType: "image/jpeg" } as const)
          : null;
  if (!format) {
    throw new SourceImportError(
      "INVALID",
      "La portada no tiene un formato admitido.",
    );
  }
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_COVER_BYTES) {
    throw new SourceImportError("LIMIT", "La portada supera 10 MB.");
  }
  let bytes: Buffer;
  try {
    bytes = Buffer.from(await response.arrayBuffer());
  } catch {
    throw new SourceImportError(
      "UPSTREAM",
      "La descarga de la portada se interrumpió.",
    );
  }
  if (!bytes.length) {
    throw new SourceImportError("INVALID", "La portada está vacía.");
  }
  if (bytes.length > MAX_COVER_BYTES) {
    throw new SourceImportError("LIMIT", "La portada supera 10 MB.");
  }
  return { bytes, ...format };
}

export async function downloadManhwaWebCover(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DownloadedRemoteCover> {
  return downloadRemoteCover(
    url,
    {
      label: "ManhwaWeb",
      isAllowed: isAllowedManhwaWebImageUrl,
      headers: MANHWAWEB_IMAGE_HEADERS,
    },
    fetchImpl,
  );
}

export type DownloadedRemoteImage = {
  name: string;
  path: string;
  bytes: number;
  missingWarning?: string;
};

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function truncateText(value: string, maxLength = 90): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

export async function createMissingPagePlaceholder(
  pageNumber: number,
  reason: string,
): Promise<Buffer> {
  const safeReason = escapeXml(
    truncateText(reason || "Error al obtener la imagen.", 90),
  );
  const safePage = escapeXml(String(pageNumber));
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="900" height="1300" viewBox="0 0 900 1300" xmlns="http://www.w3.org/2000/svg">
  <rect width="900" height="1300" fill="#141319"/>
  <rect x="64" y="64" width="772" height="1172" rx="28" fill="#1b1824" stroke="#352d4d" stroke-width="3"/>
  <rect x="112" y="112" width="676" height="1" fill="#2c263f"/>
  <text x="450" y="168" text-anchor="middle" fill="#a89ec2" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif" font-size="18" font-weight="600" letter-spacing="4">KORNHWA · BORRADOR</text>
  <rect x="358" y="420" width="184" height="44" rx="22" fill="#2a243a" stroke="#453b63" stroke-width="2"/>
  <text x="450" y="449" text-anchor="middle" fill="#f59e0b" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif" font-size="18" font-weight="700" letter-spacing="2">PÁGINA ${safePage}</text>
  <g transform="translate(386, 514)">
    <rect x="0" y="0" width="128" height="110" rx="18" fill="#261f33" stroke="#f59e0b" stroke-width="4"/>
    <path d="M22 86 L49 54 L69 76 L85 58 L106 86 Z" fill="#f59e0b" fill-opacity="0.22" stroke="#f59e0b" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="44" cy="34" r="9" fill="#f59e0b"/>
    <line x1="18" y1="16" x2="110" y2="94" stroke="#f59e0b" stroke-width="5" stroke-linecap="round"/>
  </g>
  <text x="450" y="704" text-anchor="middle" fill="#f4f1fb" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif" font-size="44" font-weight="700">Falta imagen original</text>
  <text x="450" y="764" text-anchor="middle" fill="#b7aecf" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif" font-size="22">${safeReason}</text>
  <rect x="112" y="1096" width="676" height="1" fill="#2c263f"/>
  <text x="450" y="1156" text-anchor="middle" fill="#8f86a8" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif" font-size="20">Reemplaza esta página desde el Estudio antes de publicar.</text>
</svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 82 }).toBuffer();
}

const IMAGE_RETRY_DELAYS_MS = [600, 1500];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function downloadManhwaWebChapter(
  slug: string,
  tempDir: string,
  fetchImpl: typeof fetch = fetch,
  concurrency = 4,
): Promise<DownloadedRemoteImage[]> {
  const urls = await fetchManhwaWebChapterImages(slug, fetchImpl);
  return downloadRemoteChapter(
    urls,
    tempDir,
    {
      label: "ManhwaWeb",
      isAllowed: isAllowedManhwaWebImageUrl,
      headers: MANHWAWEB_IMAGE_HEADERS,
    },
    fetchImpl,
    concurrency,
  );
}

export async function downloadRemoteChapter(
  urls: string[],
  tempDir: string,
  options: RemoteImageRequestOptions,
  fetchImpl: typeof fetch = fetch,
  concurrency = 4,
): Promise<DownloadedRemoteImage[]> {
  if (!urls.length) {
    throw new SourceImportError("INVALID", "El capítulo no tiene imágenes.");
  }
  const downloaded = new Array<DownloadedRemoteImage>(urls.length);
  const workerCount = Math.max(
    1,
    Math.min(
      Number.isFinite(concurrency) && concurrency > 0
        ? Math.floor(concurrency)
        : 4,
      urls.length,
    ),
  );
  let nextIndex = 0;
  let totalBytes = 0;
  let aborted = false;
  let fatalError: SourceImportError | null = null;
  let validCount = 0;
  const failures = new Map<number, unknown>();

  const downloadAttempt = async (index: number): Promise<void> => {
    const pageLabel = index + 1;
    const url = urls[index]!;
    if (!options.isAllowed(url)) {
      throw new SourceImportError(
        "INVALID",
        `La página ${pageLabel} contiene una URL de imagen no permitida.`,
      );
    }
    const response = await fetchRemoteImageResponse(
      url,
      options,
      fetchImpl,
      IMAGE_TIMEOUT_MS,
    );
    if (!response.ok) {
      if (isTerminalHttpStatus(response.status)) {
        throw new SourceImportError(
          "INVALID",
          `La imagen ${pageLabel} respondió ${response.status}.`,
        );
      }
      throw new SourceImportError(
        "UPSTREAM",
        `La imagen ${pageLabel} respondió ${response.status}.`,
      );
    }
    const contentType = (response.headers.get("content-type") ?? "")
      .split(";")[0]!
      .trim()
      .toLowerCase();
    if (!contentType.startsWith("image/")) {
      throw new SourceImportError(
        "INVALID",
        `La respuesta de la imagen ${pageLabel} no es válida.`,
      );
    }
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
      throw new SourceImportError(
        "LIMIT",
        `La imagen ${pageLabel} supera 15 MB.`,
      );
    }
    let bytes: Buffer;
    try {
      bytes = Buffer.from(await response.arrayBuffer());
    } catch {
      throw new SourceImportError(
        "UPSTREAM",
        `La descarga de la imagen ${pageLabel} se interrumpió.`,
      );
    }
    if (!bytes.length) {
      throw new SourceImportError(
        "INVALID",
        `La imagen ${pageLabel} está vacía.`,
      );
    }
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw new SourceImportError(
        "LIMIT",
        `La imagen ${pageLabel} supera 15 MB.`,
      );
    }
    if (aborted) return;
    if (totalBytes + bytes.length > MAX_TOTAL_BYTES) {
      const limitError = new SourceImportError(
        "LIMIT",
        "El capítulo supera 150 MB.",
      );
      fatalError = limitError;
      aborted = true;
      throw limitError;
    }
    totalBytes += bytes.length;
    const ext = extensionFor(url, contentType);
    const name = `${String(pageLabel).padStart(4, "0")}${ext}`;
    const target = path.join(
      tempDir,
      `${String(index).padStart(4, "0")}.input`,
    );
    await writeFile(target, bytes, { flag: "wx" });
    downloaded[index] = { name, path: target, bytes: bytes.length };
    validCount += 1;
  };

  const downloadOne = async (index: number): Promise<void> => {
    for (
      let attempt = 0;
      attempt <= IMAGE_RETRY_DELAYS_MS.length;
      attempt += 1
    ) {
      if (aborted) return;
      try {
        await downloadAttempt(index);
        return;
      } catch (error) {
        if (fatalError || aborted) {
          throw error;
        }
        const isTransient =
          error instanceof SourceImportError && error.code === "UPSTREAM";
        const delayMs = IMAGE_RETRY_DELAYS_MS[attempt];
        if (!isTransient || delayMs === undefined) {
          throw error;
        }
        await sleep(delayMs);
      }
    }
  };

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (!aborted) {
        const current = nextIndex;
        nextIndex += 1;
        if (current >= urls.length) break;
        try {
          await downloadOne(current);
        } catch (error) {
          if (fatalError || aborted) {
            return;
          }
          failures.set(current, error);
        }
      }
    }),
  );

  if (fatalError) {
    throw fatalError;
  }

  if (validCount === 0) {
    for (let i = 0; i < urls.length; i += 1) {
      if (failures.has(i)) {
        throw failures.get(i);
      }
    }
  }

  for (let index = 0; index < urls.length; index += 1) {
    if (!failures.has(index)) continue;
    const error = failures.get(index);
    const reason =
      error instanceof Error && error.message.trim()
        ? error.message.trim()
        : `Error al descargar la imagen ${index + 1}.`;
    const placeholder = await createMissingPagePlaceholder(index + 1, reason);
    const target = path.join(
      tempDir,
      `${String(index).padStart(4, "0")}.input`,
    );
    await writeFile(target, placeholder, { flag: "wx" });
    downloaded[index] = {
      name: `${String(index + 1).padStart(4, "0")}-faltante.webp`,
      path: target,
      bytes: placeholder.length,
      missingWarning: `Falta imagen original (${reason}). Reemplázala desde el Estudio antes de publicar.`,
    };
  }

  return downloaded;
}
