"use client";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, RotateCcw } from "lucide-react";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";

type OverviewData = {
  counts: {
    users: number;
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
    audits24h: number;
  };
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

function formatBytes(raw: string): string {
  const bytes = Number(raw);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function OverviewPanel() {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        page: String(page),
      });
      if (statusFilter) params.set("status", statusFilter);
      const [ov, jobRes] = await Promise.all([
        fetchJson<OverviewData>("/api/admin/overview"),
        fetchJson<JobsPageResponse | JobRow[]>(
          `/api/admin/jobs?${params.toString()}`,
        ),
      ]);
      setOverview(ov);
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
                Usuarios
              </span>
              <strong className="mt-1 block text-[22px]">
                {overview.counts.users}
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
                Lecturas (24h / 7d)
              </span>
              <strong className="mt-1 block text-[22px]">
                {overview.activity.reads24h} / {overview.activity.reads7d}
              </strong>
            </div>
          </div>
        )}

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
