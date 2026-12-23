"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
} from "lucide-react";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";

type OverviewData = {
  counts: {
    users: number;
    activeUsers24h?: number;
    works: number;
    publishedWorks: number;
    chapters: number;
    publishedChapters: number;
  };
  storage: {
    pageCount: number;
    totalBytes: string;
  };
  jobs: Record<string, number | string | null>;
  activity: {
    reads24h: number;
    reads7d: number;
    reads30d?: number;
    downloads24h?: number;
    downloads7d?: number;
    downloads30d?: number;
    audits24h: number;
  };
  reading?: {
    topWorks: Array<{
      id: string;
      title: string;
      coverUrl: string | null;
      reads30d: number;
    }>;
    topChapters: Array<{
      id: string;
      number: string;
      title: string | null;
      workId: string;
      workTitle: string;
      reads30d: number;
    }>;
  };
};

type DependenciesData = {
  queue: "ok" | "degraded";
  storage: "ok" | "degraded";
};

type StorageOrphansReport = {
  bucket: string;
  graceHours: number;
  graceCutoff: string;
  prefix: string;
  totalObjects: number;
  totalBytes: number;
  referencedCount: number;
  orphanCount: number;
  orphanBytes: number;
  sample: Array<{ key: string; size: number; lastModified: string }>;
  deletedCount?: number;
  failedCount?: number;
  nextCursor?: string | null;
  hasMore?: boolean;
  scannedPages?: number;
};

type JobRow = {
  id: string;
  type: string;
  status: string;
  attempts: number;
  errorCode: string | null;
  workId: string | null;
  chapterId: string | null;
  createdAt: string;
  updatedAt: string;
};

type JobsPageResponse = {
  items: JobRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

const JOB_TYPE_LABELS: Record<string, string> = {
  IMPORT_PROCESSING: "Importación",
  DOWNLOAD_BUILD: "Descarga ZIP",
};

const JOB_STATUS_LABELS: Record<string, string> = {
  QUEUED: "En cola",
  RUNNING: "En proceso",
  SUCCEEDED: "Completado",
  FAILED: "Fallido",
  CANCELLED: "Cancelado",
};

const PAGE_SIZE = 10;

function formatBytes(raw: string | number): string {
  const bytes = Number(raw);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatDuration(ms: unknown): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "Sin datos";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
}

export function OverviewPanel() {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [deps, setDeps] = useState<DependenciesData | null>(null);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [graceHours, setGraceHours] = useState<number>(24);
  const [orphanPrefix, setOrphanPrefix] = useState<string>("");
  const [orphansReport, setOrphansReport] =
    useState<StorageOrphansReport | null>(null);
  const [orphansLoading, setOrphansLoading] = useState(false);
  const [orphansCleaning, setOrphansCleaning] = useState(false);
  const [orphansError, setOrphansError] = useState("");
  const [orphansProgress, setOrphansProgress] = useState("");
  const [resumeCursor, setResumeCursor] = useState<string | null>(null);
  const [confirmCleanup, setConfirmCleanup] = useState(false);
  const orphansAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      orphansAbortRef.current?.abort();
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        page: String(page),
      });
      if (statusFilter) params.set("status", statusFilter);
      const [ov, jobRes, depRes] = await Promise.all([
        fetchJson<OverviewData>("/api/admin/overview"),
        fetchJson<JobsPageResponse | JobRow[]>(
          `/api/admin/jobs?${params.toString()}`,
        ),
        fetchJson<DependenciesData>("/api/admin/dependencies").catch(
          () => null,
        ),
      ]);
      setOverview(ov);
      setDeps(depRes);
      if (Array.isArray(jobRes)) {
        setJobs(jobRes);
        setTotal(jobRes.length);
        setTotalPages(1);
      } else {
        setJobs(jobRes.items);
        setTotal(jobRes.total);
        setTotalPages(jobRes.totalPages);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudieron cargar las métricas operativas.",
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function retryJob(id: string) {
    setRetryingId(id);
    setError("");
    setNotice("");
    try {
      await fetchJson<{ id: string; status: string }>(
        `/api/admin/jobs/${encodeURIComponent(id)}/retry`,
        {
          method: "POST",
          headers: { "x-kornhwa": "admin" },
        },
      );
      setNotice("Trabajo reencolado correctamente.");
      sileo.success({ title: "Trabajo reencolado" });
      await load();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudo reintentar el trabajo.";
      setError(msg);
      sileo.error({ title: msg });
    } finally {
      setRetryingId(null);
    }
  }

  function stopOrphansOperation() {
    orphansAbortRef.current?.abort();
  }

  function mergeOrphanSamples(
    existing: StorageOrphansReport["sample"],
    incoming: StorageOrphansReport["sample"],
  ): StorageOrphansReport["sample"] {
    const byKey = new Map<string, StorageOrphansReport["sample"][number]>();
    for (const item of existing) {
      byKey.set(item.key, item);
    }
    for (const item of incoming) {
      byKey.set(item.key, item);
    }
    return Array.from(byKey.values())
      .sort((a, b) => b.size - a.size)
      .slice(0, 30);
  }

  async function fetchWithRetry<T>(
    run: () => Promise<T>,
    signal: AbortSignal,
    retries = 1,
    delayMs = 800,
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await run();
      } catch (err: unknown) {
        if (
          signal.aborted ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          throw err;
        }
        lastError = err;
        if (attempt < retries) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => {
              signal.removeEventListener("abort", onAbort);
              resolve();
            }, delayMs);
            const onAbort = () => {
              clearTimeout(timer);
              reject(new DOMException("Aborted", "AbortError"));
            };
            signal.addEventListener("abort", onAbort, { once: true });
          });
        }
      }
    }
    throw lastError;
  }

  async function auditOrphans(startCursor?: string | null) {
    orphansAbortRef.current?.abort();
    const controller = new AbortController();
    orphansAbortRef.current = controller;

    const isResuming = Boolean(startCursor && orphansReport);
    setOrphansLoading(true);
    setOrphansError("");
    setOrphansProgress(
      isResuming ? "Continuando auditoría…" : "Iniciando auditoría…",
    );
    setConfirmCleanup(false);
    setResumeCursor(null);

    let cursor: string | null = isResuming ? (startCursor ?? null) : null;
    let accumulated: StorageOrphansReport | null = isResuming
      ? orphansReport
      : null;

    try {
      do {
        const currentCursor = cursor;
        const params = new URLSearchParams({
          graceHours: String(graceHours),
          prefix: orphanPrefix,
          maxPages: "4",
        });
        if (currentCursor) {
          params.set("cursor", currentCursor);
        }
        const chunk = await fetchWithRetry(
          () =>
            fetchJson<StorageOrphansReport>(
              `/api/admin/storage/orphans?${params.toString()}`,
              {},
              controller.signal,
            ),
          controller.signal,
        );
        if (!accumulated) {
          accumulated = {
            ...chunk,
            sample: mergeOrphanSamples([], chunk.sample),
          };
        } else {
          accumulated = {
            ...chunk,
            totalObjects: accumulated.totalObjects + chunk.totalObjects,
            totalBytes: accumulated.totalBytes + chunk.totalBytes,
            referencedCount: chunk.referencedCount,
            orphanCount: accumulated.orphanCount + chunk.orphanCount,
            orphanBytes: accumulated.orphanBytes + chunk.orphanBytes,
            scannedPages:
              (accumulated.scannedPages ?? 0) + (chunk.scannedPages ?? 0),
            sample: mergeOrphanSamples(accumulated.sample, chunk.sample),
          };
        }
        setOrphansReport(accumulated);
        setOrphansProgress(
          `Auditando… ${accumulated.totalObjects.toLocaleString("es")} objetos revisados`,
        );
        cursor = chunk.hasMore ? (chunk.nextCursor ?? null) : null;
      } while (cursor);

      setResumeCursor(null);
      setOrphansProgress("");
    } catch (err: unknown) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        const checked = accumulated?.totalObjects ?? 0;
        if (accumulated && cursor) {
          setResumeCursor(cursor);
        }
        setOrphansProgress(
          `Auditoría detenida en ${checked.toLocaleString("es")} objetos.`,
        );
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : "No se pudo auditar el almacenamiento S3.";
        if (accumulated && cursor) {
          setResumeCursor(cursor);
        }
        setOrphansProgress("");
        setOrphansError(msg);
        sileo.error({ title: msg });
      }
    } finally {
      if (orphansAbortRef.current === controller) {
        orphansAbortRef.current = null;
      }
      setOrphansLoading(false);
    }
  }

  async function cleanupOrphans() {
    if (!orphansReport) return;
    orphansAbortRef.current?.abort();
    const controller = new AbortController();
    orphansAbortRef.current = controller;

    setOrphansCleaning(true);
    setOrphansError("");
    setOrphansProgress("Eliminando huérfanos…");

    const targetGraceHours = orphansReport.graceHours;
    const targetPrefix = orphansReport.prefix;
    let cursor: string | null = null;
    let totalDeleted = 0;
    let totalFailed = 0;
    let totalFreedBytes = 0;
    let scannedBytes = 0;
    let lastChunk: StorageOrphansReport | null = null;

    try {
      do {
        const currentCursor = cursor;
        const body: Record<string, unknown> = {
          confirm: "DELETE_ORPHANS",
          graceHours: targetGraceHours,
          prefix: targetPrefix,
          maxPages: 4,
          ...(currentCursor ? { cursor: currentCursor } : {}),
        };
        const chunk: StorageOrphansReport = await fetchWithRetry(
          () =>
            fetchJson<StorageOrphansReport>(
              "/api/admin/storage/orphans/cleanup",
              {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-kornhwa": "admin",
                },
                body: JSON.stringify(body),
              },
              controller.signal,
            ),
          controller.signal,
        );
        lastChunk = chunk;
        const chunkDeleted = chunk.deletedCount ?? 0;
        const chunkFailed = chunk.failedCount ?? 0;
        totalDeleted += chunkDeleted;
        totalFailed += chunkFailed;
        scannedBytes += chunk.totalBytes ?? 0;
        if (chunkDeleted > 0) {
          if (chunkFailed === 0) {
            totalFreedBytes += chunk.orphanBytes;
          } else {
            const totalAttempted = chunkDeleted + chunkFailed;
            totalFreedBytes += Math.round(
              chunk.orphanBytes * (chunkDeleted / totalAttempted),
            );
          }
        }
        setOrphansProgress(
          `Eliminando huérfanos… ${totalDeleted.toLocaleString("es")} eliminados (${formatBytes(scannedBytes)} revisados)…`,
        );
        cursor = chunk.hasMore ? (chunk.nextCursor ?? null) : null;
      } while (cursor);

      setOrphansReport({
        ...(lastChunk ?? orphansReport),
        orphanCount: totalFailed,
        orphanBytes: totalFailed === 0 ? 0 : (lastChunk?.orphanBytes ?? 0),
        deletedCount: totalDeleted,
        failedCount: totalFailed,
        sample: totalFailed === 0 ? [] : (lastChunk?.sample ?? []),
        nextCursor: null,
        hasMore: false,
      });
      setConfirmCleanup(false);
      setOrphansProgress("");
      const recovered = formatBytes(totalFreedBytes);
      sileo.success({
        title: `Limpieza completada: ${totalDeleted} eliminados (${recovered} recuperados)${
          totalFailed > 0 ? ` · ${totalFailed} con fallo` : ""
        }`,
      });
    } catch (err: unknown) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        if (totalDeleted > 0 || totalFailed > 0) {
          setOrphansReport((prev) =>
            prev
              ? {
                  ...prev,
                  deletedCount: totalDeleted,
                  failedCount: totalFailed,
                }
              : prev,
          );
        }
        setOrphansProgress(
          `Limpieza detenida: ${totalDeleted.toLocaleString("es")} eliminados (${formatBytes(totalFreedBytes)} recuperados).`,
        );
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : "No se pudieron eliminar los objetos huérfanos.";
        setOrphansProgress("");
        setOrphansError(msg);
        sileo.error({ title: msg });
      }
    } finally {
      if (orphansAbortRef.current === controller) {
        orphansAbortRef.current = null;
      }
      setOrphansCleaning(false);
    }
  }

  return (
    <section
      id="admin-panel-overview"
      role="tabpanel"
      aria-labelledby="admin-tab-overview"
      className="admin-panel"
    >
      <div className="admin-panel-head">
        <div>
          <h2>Métricas y cola</h2>
          <p>
            Resumen operativo de catálogo, almacenamiento, lectura y trabajos de
            importación.
          </p>
        </div>
        <button
          type="button"
          className="admin-btn-secondary"
          disabled={loading}
          onClick={() => void load()}
        >
          <RefreshCw size={14} />
          Actualizar
        </button>
      </div>

      <div className="grid gap-4">
        {notice && (
          <p className="admin-success m-0" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="admin-alert m-0" role="alert">
            {error}
          </p>
        )}
        {overview && (
          <div className="grid grid-cols-4 gap-3 max-[911px]:grid-cols-2 max-[641px]:grid-cols-1">
            <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3.5">
              <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                Usuarios (activos 24h)
              </span>
              <strong className="mt-1 block text-[22px]">
                {overview.counts.users}
                {overview.counts.activeUsers24h !== undefined && (
                  <span className="ml-1.5 text-[14px] font-medium text-[#b4aec4]">
                    ({overview.counts.activeUsers24h})
                  </span>
                )}
              </strong>
            </div>
            <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3.5">
              <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                Obras / Cap. publicados
              </span>
              <strong className="mt-1 block text-[22px]">
                {overview.counts.publishedWorks} /{" "}
                {overview.counts.publishedChapters}
              </strong>
            </div>
            <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3.5">
              <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                Almacenamiento ({overview.storage.pageCount} págs.)
              </span>
              <strong className="mt-1 block text-[22px]">
                {formatBytes(overview.storage.totalBytes)}
              </strong>
            </div>
            <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3.5">
              <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                Lecturas (24h / 7d / 30d)
              </span>
              <strong className="mt-1 block text-[22px]">
                {overview.activity.reads24h} / {overview.activity.reads7d} /{" "}
                {overview.activity.reads30d ?? 0}
              </strong>
            </div>
            <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3.5">
              <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                Descargas (24h / 7d / 30d)
              </span>
              <strong className="mt-1 block text-[22px]">
                {overview.activity.downloads24h ?? 0} /{" "}
                {overview.activity.downloads7d ?? 0} /{" "}
                {overview.activity.downloads30d ?? 0}
              </strong>
            </div>
            <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3.5">
              <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                Tiempo medio de proceso
              </span>
              <strong className="mt-1 block text-[22px]">
                {formatDuration(overview.jobs.avgProcessingMs)}
              </strong>
            </div>
            <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3.5">
              <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                Pendientes / Fallidos
              </span>
              <strong className="mt-1 block text-[22px]">
                {Number(overview.jobs.QUEUED ?? 0) +
                  Number(overview.jobs.RUNNING ?? 0)}{" "}
                / {Number(overview.jobs.FAILED ?? 0)}
              </strong>
            </div>
            <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3.5">
              <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                Auditoría (24h)
              </span>
              <strong className="mt-1 block text-[22px]">
                {overview.activity.audits24h}
              </strong>
            </div>
          </div>
        )}

        {overview && (
          <div className="min-w-0 overflow-hidden rounded-[12px] border border-white/10 bg-[#12111a] p-4">
            <strong className="mb-3 block text-[14px] text-[#f4f1fc]">
              Métricas de lectura (últimos 30 días)
            </strong>
            <div className="grid grid-cols-2 max-[820px]:grid-cols-1 gap-4">
              <div className="min-w-0 overflow-hidden">
                <h3 className="m-0 mb-2.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9e99b0]">
                  Obras más leídas
                </h3>
                {(overview.reading?.topWorks ?? []).length === 0 ? (
                  <p className="m-0 text-[13px] text-[#9e99b0]">
                    Sin lecturas registradas en los últimos 30 días.
                  </p>
                ) : (
                  <ol className="m-0 grid min-w-0 list-none gap-2 overflow-hidden p-0">
                    {(overview.reading?.topWorks ?? [])
                      .slice(0, 5)
                      .map((w, idx) => (
                        <li
                          key={w.id}
                          className="flex min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-[10px] border border-white/10 bg-[#171622] px-2.5 py-2 text-[13px]"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
                            <span className="w-6 shrink-0 text-[12px] font-semibold text-[#9e99b0]">
                              #{idx + 1}
                            </span>
                            {w.coverUrl ? (
                              <img
                                src={w.coverUrl}
                                alt=""
                                loading="lazy"
                                className="h-10 w-7 shrink-0 rounded-[4px] object-cover"
                              />
                            ) : (
                              <span
                                aria-hidden="true"
                                className="flex h-10 w-7 shrink-0 items-center justify-center rounded-[4px] border border-white/10 bg-[#12111a] text-[#7c768f]"
                              >
                                <BookOpen size={13} />
                              </span>
                            )}
                            <Link
                              href={`/obra/${encodeURIComponent(w.id)}`}
                              className="min-w-0 flex-1 truncate font-medium text-[#f4f1fc] hover:text-[#d9c7ff] hover:underline"
                            >
                              {w.title}
                            </Link>
                          </div>
                          <span className="shrink-0 whitespace-nowrap rounded-full border border-white/10 bg-[#12111a] px-2.5 py-0.5 text-[11px] font-medium text-[#d4cfe3]">
                            {w.reads30d}{" "}
                            {w.reads30d === 1 ? "lectura" : "lecturas"}
                          </span>
                        </li>
                      ))}
                  </ol>
                )}
              </div>

              <div className="min-w-0 overflow-hidden">
                <h3 className="m-0 mb-2.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9e99b0]">
                  Capítulos más vistos
                </h3>
                {(overview.reading?.topChapters ?? []).length === 0 ? (
                  <p className="m-0 text-[13px] text-[#9e99b0]">
                    Sin capítulos leídos en los últimos 30 días.
                  </p>
                ) : (
                  <ol className="m-0 grid min-w-0 list-none gap-2 overflow-hidden p-0">
                    {(overview.reading?.topChapters ?? [])
                      .slice(0, 5)
                      .map((c, idx) => (
                        <li
                          key={c.id}
                          className="flex min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-[10px] border border-white/10 bg-[#171622] px-2.5 py-2 text-[13px]"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
                            <span className="w-6 shrink-0 text-[12px] font-semibold text-[#9e99b0]">
                              #{idx + 1}
                            </span>
                            <Link
                              href={`/leer/${encodeURIComponent(c.id)}`}
                              className="min-w-0 flex-1 truncate font-medium text-[#f4f1fc] hover:text-[#d9c7ff] hover:underline"
                            >
                              {c.workTitle} · Cap. {c.number}
                              {c.title ? ` · ${c.title}` : ""}
                            </Link>
                          </div>
                          <span className="shrink-0 whitespace-nowrap rounded-full border border-white/10 bg-[#12111a] px-2.5 py-0.5 text-[11px] font-medium text-[#d4cfe3]">
                            {c.reads30d} {c.reads30d === 1 ? "vista" : "vistas"}
                          </span>
                        </li>
                      ))}
                  </ol>
                )}
              </div>
            </div>
          </div>
        )}

        <section
          aria-label="Estado de dependencias"
          className="rounded-[12px] border border-white/10 bg-[#12111a] p-3.5"
        >
          <strong className="mb-2 block text-[13px] text-[#f4f1fc]">
            Estado de dependencias
          </strong>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-emerald-200">
              PostgreSQL · Operativo
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${
                deps?.queue === "ok"
                  ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                  : "border-rose-400/30 bg-rose-500/15 text-rose-200"
              }`}
            >
              Redis (cola) ·{" "}
              {deps === null
                ? "Sin datos"
                : deps.queue === "ok"
                  ? "Operativo"
                  : "Degradado"}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${
                deps?.storage === "ok"
                  ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                  : "border-rose-400/30 bg-rose-500/15 text-rose-200"
              }`}
            >
              SeaweedFS / S3 ·{" "}
              {deps === null
                ? "Sin datos"
                : deps.storage === "ok"
                  ? "Operativo"
                  : "Degradado"}
            </span>
          </div>
        </section>

        <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-4 grid gap-3.5 min-w-0">
          <div className="grid gap-1">
            <div className="flex items-center gap-2">
              <HardDrive size={16} className="shrink-0 text-[#b497ff]" />
              <strong className="text-[14px] text-[#f4f1fc]">
                Almacenamiento S3 y huérfanos
              </strong>
            </div>
            <p className="m-0 text-[13px] leading-[1.5] text-[#a7a1b8]">
              Detecta archivos en S3 que ya no están referenciados (subidas
              antiguas en <code className="text-[#d9c7ff]">originals/</code>,
              miniaturas obsoletas o revisiones descartadas). Nunca toca obras,
              capítulos ni trabajos en curso.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3 min-w-0">
            <label className="admin-field">
              Margen de seguridad
              <select
                value={graceHours}
                disabled={orphansLoading || orphansCleaning}
                onChange={(e) => {
                  setGraceHours(Number(e.target.value));
                  setResumeCursor(null);
                  setConfirmCleanup(false);
                }}
              >
                <option value={24}>24 h (recomendado)</option>
                <option value={72}>72 h</option>
                <option value={1}>1 h</option>
                <option value={0}>Sin espera (0 h)</option>
              </select>
            </label>

            <label className="admin-field">
              Alcance
              <select
                value={orphanPrefix}
                disabled={orphansLoading || orphansCleaning}
                onChange={(e) => {
                  setOrphanPrefix(e.target.value);
                  setResumeCursor(null);
                  setConfirmCleanup(false);
                }}
              >
                <option value="">Todo el bucket</option>
                <option value="originals/">Solo originals/</option>
                <option value="revisions/">Solo revisions/</option>
                <option value="covers/">Solo covers/</option>
              </select>
            </label>

            <button
              type="button"
              className="admin-btn-secondary inline-flex items-center justify-center gap-1.5 max-[641px]:w-full"
              disabled={orphansLoading || orphansCleaning}
              onClick={() => void auditOrphans()}
            >
              <RefreshCw
                size={14}
                className={orphansLoading ? "animate-spin" : undefined}
              />
              {orphansLoading ? "Auditando…" : "Auditar huérfanos"}
            </button>

            {resumeCursor && !orphansLoading && !orphansCleaning && (
              <button
                type="button"
                className="admin-btn-secondary inline-flex items-center justify-center gap-1.5 max-[641px]:w-full"
                onClick={() => void auditOrphans(resumeCursor)}
              >
                <RefreshCw size={14} />
                Continuar escaneo
              </button>
            )}

            {(orphansLoading || orphansCleaning) && (
              <button
                type="button"
                className="admin-btn-secondary inline-flex items-center justify-center gap-1.5 max-[641px]:w-full"
                onClick={stopOrphansOperation}
              >
                <Square size={12} />
                Detener
              </button>
            )}
          </div>

          {orphansProgress && (
            <p
              className="m-0 rounded-[10px] border border-white/10 bg-[#171622] px-3 py-2 text-[13px] text-[#d4cfe3]"
              role="status"
            >
              {orphansProgress}
            </p>
          )}

          {orphansError && (
            <p className="admin-alert m-0" role="alert">
              {orphansError}
            </p>
          )}

          {orphansReport && (
            <div className="grid gap-3 pt-1">
              {orphansReport.deletedCount !== undefined && (
                <p className="admin-success m-0" role="status">
                  Limpieza finalizada: {orphansReport.deletedCount} objetos
                  eliminados
                  {(orphansReport.failedCount ?? 0) > 0
                    ? `, ${orphansReport.failedCount} con error`
                    : "."}
                </p>
              )}

              <div className="grid grid-cols-3 gap-2.5 max-[641px]:grid-cols-1">
                <div className="rounded-[10px] border border-white/10 bg-[#171622] p-3">
                  <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                    Total en S3
                  </span>
                  <strong className="mt-1 block text-[18px] text-[#f4f1fc]">
                    {orphansReport.totalObjects}
                  </strong>
                  <span className="text-[12px] text-[#a7a1b8]">
                    {formatBytes(orphansReport.totalBytes)}
                  </span>
                </div>
                <div className="rounded-[10px] border border-white/10 bg-[#171622] p-3">
                  <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                    Referenciados
                  </span>
                  <strong className="mt-1 block text-[18px] text-[#f4f1fc]">
                    {orphansReport.referencedCount}
                  </strong>
                  <span className="text-[12px] text-[#a7a1b8]">
                    En uso por el catálogo
                  </span>
                </div>
                <div
                  className={`rounded-[10px] border p-3 ${
                    orphansReport.orphanCount > 0
                      ? "border-amber-400/30 bg-amber-500/10"
                      : "border-emerald-400/30 bg-emerald-500/10"
                  }`}
                >
                  <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                    Huérfanos recuperables
                  </span>
                  <strong
                    className={`mt-1 block text-[18px] ${
                      orphansReport.orphanCount > 0
                        ? "text-amber-200"
                        : "text-emerald-200"
                    }`}
                  >
                    {orphansReport.orphanCount}
                  </strong>
                  <span className="text-[12px] text-[#d4cfe3]">
                    {formatBytes(orphansReport.orphanBytes)}
                  </span>
                </div>
              </div>

              {orphansReport.orphanCount === 0 ? (
                <p className="admin-success m-0" role="status">
                  No se encontraron objetos huérfanos con este filtro.
                </p>
              ) : (
                <div className="grid gap-3">
                  {orphansReport.sample.length > 0 && (
                    <details className="rounded-[10px] border border-white/10 bg-[#171622] px-3 py-2.5">
                      <summary className="cursor-pointer text-[13px] font-semibold text-[#e9e6f0]">
                        Ver ejemplos más pesados ({orphansReport.sample.length})
                      </summary>
                      <ul className="m-0 mt-2.5 grid list-none gap-2 p-0">
                        {orphansReport.sample.map((item) => (
                          <li
                            key={item.key}
                            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-white/10 pt-2 text-[12px]"
                          >
                            <code className="min-w-0 flex-1 break-all text-[#d9c7ff]">
                              {item.key}
                            </code>
                            <span className="shrink-0 text-[#b4aec4]">
                              {formatBytes(item.size)} ·{" "}
                              {new Date(item.lastModified).toLocaleString("es")}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {!confirmCleanup ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="admin-btn-danger inline-flex items-center justify-center gap-1.5 max-[641px]:w-full"
                        disabled={orphansLoading || orphansCleaning}
                        onClick={() => setConfirmCleanup(true)}
                      >
                        <Trash2 size={14} />
                        Eliminar {orphansReport.orphanCount} huérfanos (
                        {formatBytes(orphansReport.orphanBytes)})
                      </button>
                    </div>
                  ) : (
                    <div
                      className="rounded-[10px] border border-rose-400/35 bg-[#2a1720] p-3.5 grid gap-3"
                      role="region"
                      aria-label="Confirmar limpieza de objetos huérfanos"
                    >
                      <p className="m-0 text-[13px] leading-[1.5] text-[#ffdce4]">
                        Se eliminarán permanentemente{" "}
                        <strong>{orphansReport.orphanCount} objetos</strong> de
                        S3 (
                        <strong>
                          {formatBytes(orphansReport.orphanBytes)}
                        </strong>
                        ). Los trabajos en cola y el catálogo publicado no se
                        ven afectados.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className="admin-btn-danger inline-flex items-center justify-center gap-1.5 max-[641px]:w-full"
                          disabled={orphansCleaning}
                          onClick={() => void cleanupOrphans()}
                        >
                          <Trash2 size={14} />
                          {orphansCleaning
                            ? "Eliminando…"
                            : "Confirmar eliminación"}
                        </button>
                        <button
                          type="button"
                          className="admin-btn-secondary max-[641px]:w-full"
                          disabled={orphansCleaning}
                          onClick={() => setConfirmCleanup(false)}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <strong className="text-[14px]">Cola de trabajos</strong>
            {total > 0 && (
              <span className="rounded-full border border-white/10 bg-[#12111a] px-2.5 py-0.5 text-[12px] text-[#b4aec4]">
                {total} total
              </span>
            )}
          </div>
          <select
            aria-label="Filtrar trabajos por estado"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Todos los estados</option>
            <option value="QUEUED">En cola</option>
            <option value="RUNNING">En proceso</option>
            <option value="FAILED">Fallidos</option>
            <option value="SUCCEEDED">Completados</option>
          </select>
        </div>

        {loading ? (
          <p className="m-0 text-[13px] text-[#b4aec4]">Cargando cola…</p>
        ) : jobs.length === 0 ? (
          <p className="m-0 text-[13px] text-[#b4aec4]">
            No hay trabajos para este filtro.
          </p>
        ) : (
          <ul className="m-0 grid list-none gap-2 p-0">
            {jobs.map((job) => (
              <li
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-white/10 bg-[#12111a] px-3 py-2.5 text-[13px]"
              >
                <div className="min-w-0 grid gap-0.5">
                  <strong>
                    {JOB_TYPE_LABELS[job.type] ?? job.type} ·{" "}
                    {JOB_STATUS_LABELS[job.status] ?? job.status}
                  </strong>
                  <span className="text-[12px] text-[#a7a1b8]">
                    Intentos: {job.attempts}
                    {job.errorCode ? ` · Error: ${job.errorCode}` : ""} ·{" "}
                    {new Date(job.updatedAt).toLocaleString("es")}
                  </span>
                </div>
                {job.status === "FAILED" &&
                  job.type === "IMPORT_PROCESSING" && (
                    <button
                      type="button"
                      className="admin-btn-secondary"
                      disabled={retryingId !== null}
                      onClick={() => void retryJob(job.id)}
                    >
                      <RotateCcw size={14} />
                      {retryingId === job.id ? "Reencolando…" : "Reintentar"}
                    </button>
                  )}
              </li>
            ))}
          </ul>
        )}

        {totalPages > 1 && (
          <nav
            className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[13px] text-[#c5c0d4]"
            aria-label="Paginación de la cola de trabajos"
          >
            <span>
              Página {page} de {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="admin-btn-secondary min-h-9"
                disabled={loading || page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={15} />
                Anterior
              </button>
              <button
                type="button"
                className="admin-btn-secondary min-h-9"
                disabled={loading || page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Siguiente
                <ChevronRight size={15} />
              </button>
            </div>
          </nav>
        )}
      </div>
    </section>
  );
}
