"use client";
import { useCallback, useEffect, useState } from "react";
import { Activity, RefreshCw, RotateCcw } from "lucide-react";
import { fetchJson } from "@/lib/http";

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
  const [open, setOpen] = useState(false);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = statusFilter
        ? `?status=${encodeURIComponent(statusFilter)}&limit=30`
        : "?limit=30";
      const [ov, jobList] = await Promise.all([
        fetchJson<OverviewData>("/api/admin/overview"),
        fetchJson<JobRow[]>(`/api/admin/jobs${qs}`),
      ]);
      setOverview(ov);
      setJobs(jobList);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudieron cargar las métricas operativas.",
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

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
      await load();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo reintentar el trabajo.",
      );
    } finally {
      setRetryingId(null);
    }
  }

  return (
    <section
      className="mt-6 rounded-[14px] border border-white/10 bg-[#171620] p-4"
      aria-label="Resumen operativo y cola de trabajos"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="admin-btn-secondary"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <Activity size={16} />
          {open ? "Ocultar métricas y cola" : "Ver métricas y cola"}
        </button>
        {open && (
          <button
            type="button"
            className="admin-btn-secondary"
            disabled={loading}
            onClick={() => void load()}
          >
            <RefreshCw size={14} />
            Actualizar
          </button>
        )}
      </div>

      {open && (
        <div className="mt-4 grid gap-4">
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
              <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3">
                <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                  Usuarios
                </span>
                <strong className="mt-1 block text-[20px]">
                  {overview.counts.users}
                </strong>
              </div>
              <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3">
                <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                  Obras / Cap. publicados
                </span>
                <strong className="mt-1 block text-[20px]">
                  {overview.counts.publishedWorks} /{" "}
                  {overview.counts.publishedChapters}
                </strong>
              </div>
              <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3">
                <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                  Almacenamiento ({overview.storage.pageCount} págs.)
                </span>
                <strong className="mt-1 block text-[20px]">
                  {formatBytes(overview.storage.totalBytes)}
                </strong>
              </div>
              <div className="rounded-[12px] border border-white/10 bg-[#12111a] p-3">
                <span className="block text-[11px] uppercase tracking-[0.06em] text-[#9e99b0]">
                  Lecturas (24h / 7d)
                </span>
                <strong className="mt-1 block text-[20px]">
                  {overview.activity.reads24h} / {overview.activity.reads7d}
                </strong>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-[14px]">Cola de trabajos</strong>
            <select
              aria-label="Filtrar trabajos por estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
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
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-white/10 bg-[#12111a] px-3 py-2 text-[13px]"
                >
                  <div className="min-w-0 grid gap-0.5">
                    <strong>
                      {job.type} · {job.status}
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
        </div>
      )}
    </section>
  );
}
