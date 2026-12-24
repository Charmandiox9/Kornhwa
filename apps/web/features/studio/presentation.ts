import { Chapter, Work, LiveStatusTone } from "./types";

export const stateLabel: Record<string, string> = {
  DRAFT: "Borrador",
  ONGOING: "En curso",
  COMPLETED: "Terminado",
  HIATUS: "En pausa",
  CANCELLED: "Cancelado",
  PROCESSING: "Procesando",
  READY: "Listo para revisar",
  PUBLISHED: "Publicado",
  WITHDRAWN: "Retirado",
  FAILED: "Fallido",
  QUEUED: "En espera",
  PAUSED: "Pausado",
  RUNNING: "Procesando",
  SUCCEEDED: "Completado",
};

export const IMPORT_SOURCE_LABELS: Record<string, string> = {
  manhwaweb: "ManhwaWeb",
  mangadex: "MangaDex",
  somostmo: "SomosTMO",
  komiwa: "Komiwa",
};

export const workTypeLabel: Record<string, string> = {
  MANHWA: "Manhwa",
  MANGA: "Manga",
  MANHUA: "Manhua",
  COMIC: "Cómic",
};

export const WORK_STATUS_FILTER_OPTIONS = [
  "DRAFT",
  "ONGOING",
  "COMPLETED",
  "HIATUS",
  "CANCELLED",
  "WITHDRAWN",
] as const;

export const EDITABLE_WORK_STATUS_OPTIONS = [
  "DRAFT",
  "ONGOING",
  "COMPLETED",
  "HIATUS",
  "CANCELLED",
] as const;

export const DEMOGRAPHY_OPTIONS = [
  "Shonen",
  "Seinen",
  "Shojo",
  "Josei",
  "Kodomo",
] as const;

export const CATEGORY_OPTIONS = [
  "Webtoon",
  "Serie original",
  "Adaptación",
  "One-shot",
  "Antología",
] as const;

export const CONTENT_RATING_OPTIONS = [
  "Todo público",
  "Adolescente",
  "Maduro +16",
  "Adulto +18",
] as const;

export const COVER_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
export const headers = { "X-Kornhwa": "studio" };
export const terminal = ["SUCCEEDED", "FAILED"];

export function isSupportedCoverFile(file: File): boolean {
  if (file.type) return COVER_MIME_TYPES.has(file.type);
  return /\.(jpe?g|png|webp)$/i.test(file.name);
}

export function appendCacheBust(url: string, version?: number): string {
  if (!version) return url;
  return `${url}${url.includes("?") ? "&" : "?"}v=${version}`;
}

export function normalizeSearch(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function workStatusTone(status: string): string {
  switch (status) {
    case "ONGOING":
      return "is-ongoing";
    case "COMPLETED":
      return "is-completed";
    case "HIATUS":
      return "is-hiatus";
    case "CANCELLED":
    case "WITHDRAWN":
      return "is-withdrawn";
    default:
      return "is-draft";
  }
}

export function getChapterLiveStatus(chapter: Chapter): {
  label: string;
  tone: LiveStatusTone;
  hasPendingCorrection: boolean;
} {
  const hasPendingCorrection = Boolean(
    chapter.currentRevisionId &&
    chapter.revisionId &&
    chapter.currentRevisionId !== chapter.revisionId,
  );
  if (chapter.job?.status === "PAUSED") {
    return { label: "En pausa", tone: "paused", hasPendingCorrection };
  }
  if (chapter.job?.status === "QUEUED") {
    return { label: "En cola", tone: "queued", hasPendingCorrection };
  }
  if (
    chapter.job?.status === "RUNNING" ||
    chapter.revisionStatus === "PROCESSING" ||
    chapter.status === "PROCESSING"
  ) {
    return { label: "Procesando", tone: "processing", hasPendingCorrection };
  }
  if (
    chapter.job?.status === "FAILED" ||
    chapter.revisionStatus === "FAILED" ||
    chapter.status === "FAILED"
  ) {
    return { label: "Error", tone: "failed", hasPendingCorrection };
  }
  if (chapter.status === "WITHDRAWN") {
    return { label: "Retirado", tone: "withdrawn", hasPendingCorrection };
  }
  if (chapter.status === "PUBLISHED") {
    return { label: "Publicado", tone: "published", hasPendingCorrection };
  }
  if (chapter.revisionStatus === "READY" || chapter.status === "READY") {
    return { label: "Listo", tone: "ready", hasPendingCorrection };
  }
  return { label: "Borrador", tone: "draft", hasPendingCorrection };
}

export function getWorkJobSummary(work: Work) {
  let queued = 0;
  let paused = 0;
  let running = 0;
  let failed = 0;
  for (const c of work.chapters) {
    if (c.job?.status === "PAUSED") paused += 1;
    else if (c.job?.status === "QUEUED") queued += 1;
    else if (
      c.job?.status === "RUNNING" ||
      (!c.job && c.revisionStatus === "PROCESSING")
    ) {
      running += 1;
    } else if (
      c.job?.status === "FAILED" ||
      (!c.job && c.revisionStatus === "FAILED")
    ) {
      failed += 1;
    }
  }
  return {
    queued,
    paused,
    running,
    active: queued + running,
    failed,
  };
}

export function formatPagesCount(count: number): string {
  if (count === 0) return "Sin páginas";
  return count === 1 ? "1 página" : `${count} páginas`;
}

export function formatPublishedChaptersSummary(work: Work): string {
  const total = work.chapters.length;
  const published = work.chapters.filter(
    (c) => c.status === "PUBLISHED",
  ).length;
  const pubLabel = published === 1 ? "1 publicado" : `${published} publicados`;
  return `${pubLabel} · ${total} total`;
}

const JOB_ERROR_DESCRIPTIONS: Record<string, string> = {
  UPSTREAM: "No se pudo obtener el contenido desde la fuente externa.",
  INVALID: "El archivo o su formato no es válido.",
  LIMIT: "El capítulo supera el límite de tamaño o cantidad de páginas.",
  UNSUPPORTED: "El formato de archivo o imagen no es compatible.",
  REVOKED: "Se retiró el permiso de publicación.",
  NoSuchKey:
    "No se encontró el archivo almacenado para procesar este capítulo.",
  S3_EMPTY_BODY: "El archivo almacenado está vacío o incompleto.",
  PROCESSING_FAILED: "Ocurrió un fallo inesperado durante el procesamiento.",
  STALE_JOB: "El trabajo de procesamiento quedó obsoleto y se detuvo.",
  STALE_REVISION:
    "La revisión del capítulo cambió antes de finalizar el procesamiento.",
};

export function describeJobError(
  errorCode: string | null | undefined,
  errorMessage?: string | null,
): string {
  const trimmed = errorMessage?.trim();
  if (trimmed) return trimmed;
  if (errorCode && JOB_ERROR_DESCRIPTIONS[errorCode]) {
    return JOB_ERROR_DESCRIPTIONS[errorCode];
  }
  return "No se pudo procesar el capítulo. Revisa el archivo o vuelve a intentarlo.";
}
