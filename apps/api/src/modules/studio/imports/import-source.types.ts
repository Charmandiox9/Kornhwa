import {
  BadRequestException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { WorkTypeValue } from "../manhwaweb.mapper";

export const IMPORT_SOURCE_KEYS = [
  "manhwaweb",
  "mangadex",
  "somostmo",
  "komiwa",
] as const;

export type ImportSourceKey = (typeof IMPORT_SOURCE_KEYS)[number];

export const IMPORT_SOURCE_LABELS: Record<ImportSourceKey, string> = {
  manhwaweb: "ManhwaWeb",
  mangadex: "MangaDex",
  somostmo: "SomosTMO",
  komiwa: "Komiwa",
};

export const IMPORT_SOURCE_PRIORITY: Record<ImportSourceKey, number> = {
  manhwaweb: 0,
  mangadex: 1,
  somostmo: 2,
  komiwa: 3,
};

export function isImportSourceKey(value: unknown): value is ImportSourceKey {
  return (
    typeof value === "string" &&
    (IMPORT_SOURCE_KEYS as readonly string[]).includes(value)
  );
}

export function sourceLabel(source: ImportSourceKey): string {
  return IMPORT_SOURCE_LABELS[source];
}

export function isGenericSourceId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 200 &&
    !/\s/.test(value) &&
    !/[\\/?#%\x00-\x1f]/.test(value) &&
    !value.includes("..") &&
    value !== "."
  );
}

export function proxyImageUrl(
  source: ImportSourceKey,
  remoteUrl: string,
): string {
  return `/api/studio/imports/${source}/image?url=${encodeURIComponent(remoteUrl)}`;
}

export type SourceSearchCandidate = {
  source: ImportSourceKey;
  sourceLabel: string;
  sourceId: string;
  title: string;
  alternativeTitle: string | null;
  alternativeTitles: string[];
  url: string;
  coverUrl: string | null;
  type: WorkTypeValue;
  statusLabel: string | null;
  chapterCount: number | null;
  author: string | null;
  year: number | null;
  description: string | null;
};

export type SourceSearchItem = SourceSearchCandidate & {
  alreadyImported: boolean;
  existingWorkId: string | null;
};

export type SourceSearchPage = {
  items: SourceSearchCandidate[];
  hasMore: boolean;
};

export type SourceChapterOption = {
  number: string;
  title: string | null;
  chapterRef: string;
  uploadedAt: string | null;
  versions: number;
};

export type SourceWorkPreview = {
  source: ImportSourceKey;
  sourceLabel: string;
  sourceId: string;
  url: string;
  title: string;
  alternativeTitle: string | null;
  synopsis: string;
  author: string;
  artist: string | null;
  type: WorkTypeValue;
  demography: string | null;
  contentRating: string | null;
  statusLabel: string | null;
  releaseYear: number | null;
  language: string;
  genres: string[];
  aliases: string[];
  coverUrl: string | null;
  chapters: SourceChapterOption[];
  unavailableChapterCount: number;
  alreadyImported: boolean;
  existingWorkId: string | null;
};

export type SourceChapterInternal = {
  number: string;
  numeric: number;
  title: string | null;
  chapterRef: string;
  uploadedAt: string | null;
  coverRemoteUrl: string | null;
};

export type SourceWorkInternal = {
  source: ImportSourceKey;
  sourceId: string;
  url: string;
  title: string;
  alternativeTitle: string | null;
  aliases: string[];
  synopsis: string;
  author: string;
  artist: string | null;
  type: WorkTypeValue;
  demography: string | null;
  contentRating: string | null;
  statusLabel: string | null;
  releaseYear: number | null;
  language: string;
  genres: string[];
  coverRemoteUrl: string | null;
  coverUrl: string | null;
  chapters: SourceChapterInternal[];
  unavailableChapterCount: number;
};

export interface ImportSourceAdapter {
  readonly source: ImportSourceKey;
  readonly label: string;
  search(query: string, page: number): Promise<SourceSearchPage>;
  getWork(sourceId: string): Promise<SourceWorkInternal>;
  fetchImage(
    url: string,
    maxBytes?: number,
  ): Promise<{ bytes: Buffer; mimeType: string }>;
  isAllowedImageUrl(url: unknown): url is string;
}

export function normalizeStatusLabel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  const value = trimmed.toLowerCase();
  if (
    value.includes("curso") ||
    value.includes("emisi") ||
    value.includes("public") ||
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
  return trimmed.slice(0, 40);
}

export function normalizeDemographyLabel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  const value = trimmed.toLowerCase();
  const labels: Record<string, string> = {
    shonen: "Shonen",
    shounen: "Shonen",
    seinen: "Seinen",
    shojo: "Shojo",
    shoujo: "Shojo",
    josei: "Josei",
    kodomo: "Kodomo",
  };
  if (labels[value]) return labels[value];
  if (["none", "ninguna", "sin demografia", "sin demografía"].includes(value)) {
    return null;
  }
  return trimmed.slice(0, 60);
}

export function cleanInlineText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength).trim();
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  ndash: "–",
  mdash: "—",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&([a-z]+);/gi, (match, name: string) => {
      return NAMED_ENTITIES[name.toLowerCase()] ?? match;
    });
}

export function stripHtmlTags(value: string): string {
  return value
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ");
}

export function htmlToText(value: string): string {
  return decodeHtmlEntities(stripHtmlTags(value)).replace(/\s+/g, " ").trim();
}

export function isValidUploadedAt(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString();
}

export async function fetchAllowedImage(
  url: string,
  options: {
    label: string;
    isAllowed: (value: unknown) => value is string;
    headers: Record<string, string>;
    maxBytes?: number;
    fetchImpl?: typeof fetch;
  },
): Promise<{ bytes: Buffer; mimeType: string }> {
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  if (!options.isAllowed(url)) {
    throw new BadRequestException("URL de imagen no permitida.");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: options.headers,
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ServiceUnavailableException(
      `No se pudo cargar la imagen desde ${options.label}.`,
    );
  }
  if (response.status === 404) {
    throw new NotFoundException("La imagen no está disponible.");
  }
  if (!response.ok) {
    throw new ServiceUnavailableException(
      `No se pudo cargar la imagen desde ${options.label}.`,
    );
  }
  const mimeType = (response.headers.get("content-type") ?? "")
    .split(";")[0]!
    .trim()
    .toLowerCase();
  if (!mimeType.startsWith("image/")) {
    throw new ServiceUnavailableException(
      `${options.label} devolvió un archivo que no es una imagen.`,
    );
  }
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new PayloadTooLargeException("La imagen supera el tamaño permitido.");
  }
  let bytes: Buffer;
  try {
    bytes = Buffer.from(await response.arrayBuffer());
  } catch {
    throw new ServiceUnavailableException(
      `No se pudo cargar la imagen desde ${options.label}.`,
    );
  }
  if (!bytes.length) {
    throw new ServiceUnavailableException("La imagen está vacía.");
  }
  if (bytes.length > maxBytes) {
    throw new PayloadTooLargeException("La imagen supera el tamaño permitido.");
  }
  return { bytes, mimeType };
}
