import { writeFile } from "node:fs/promises";
import path from "node:path";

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
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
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

export async function downloadManhwaWebCover(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DownloadedRemoteCover> {
  if (!isAllowedManhwaWebImageUrl(url)) {
    throw new SourceImportError(
      "INVALID",
      "La URL de la portada no está permitida.",
    );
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
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new SourceImportError("UPSTREAM", "No se pudo descargar la portada.");
  }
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

export type DownloadedRemoteImage = {
  name: string;
  path: string;
  bytes: number;
};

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

  const downloadAttempt = async (index: number): Promise<void> => {
    const pageLabel = index + 1;
    const url = urls[index]!;
    if (!isAllowedManhwaWebImageUrl(url)) {
      throw new SourceImportError(
        "INVALID",
        `La página ${pageLabel} contiene una URL de imagen no permitida.`,
      );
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
      throw new SourceImportError(
        "UPSTREAM",
        `No se pudo descargar la imagen ${pageLabel} del capítulo.`,
      );
    }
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
      throw new SourceImportError("LIMIT", "El capítulo supera 150 MB.");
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
        const isTransient =
          error instanceof SourceImportError && error.code === "UPSTREAM";
        const delayMs = IMAGE_RETRY_DELAYS_MS[attempt];
        if (!isTransient || delayMs === undefined || aborted) {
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
          aborted = true;
          throw error;
        }
      }
    }),
  );

  return downloaded;
}
