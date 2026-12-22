"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  CalendarClock,
  Download,
  LoaderCircle,
  Trash2,
} from "lucide-react";
import { getChapterLiveStatus, formatPagesCount } from "./presentation";
import type { Work } from "./types";

export type StudioSectionId =
  "obras" | "programacion" | "subidas" | "importaciones" | "estadisticas";

export type StudioImportHistoryEntry = {
  id: string;
  at: string;
  kind: "import" | "refresh";
  title: string;
  chaptersQueued: number;
  warnings: number;
  errors: number;
};

const IMPORT_HISTORY_KEY = "kornhwa:studio-imports:v1";

export function readStudioImports(): StudioImportHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(IMPORT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordStudioImport(
  entry: Omit<StudioImportHistoryEntry, "id" | "at">,
) {
  if (typeof window === "undefined") return;
  try {
    const current = readStudioImports();
    const next: StudioImportHistoryEntry[] = [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        at: new Date().toISOString(),
      },
      ...current,
    ].slice(0, 30);
    window.localStorage.setItem(IMPORT_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignorar si localStorage no está disponible.
  }
}

export function StudioScheduleView({
  works,
  onOpenChapter,
}: {
  works: Work[];
  onOpenChapter: (workId: string, chapterId: string) => void;
}) {
  const scheduled = useMemo(() => {
    return works
      .flatMap((w) =>
        w.chapters
          .filter((c) => Boolean(c.scheduledAt))
          .map((c) => ({ work: w, chapter: c })),
      )
      .sort(
        (a, b) =>
          Date.parse(a.chapter.scheduledAt!) -
          Date.parse(b.chapter.scheduledAt!),
      );
  }, [works]);

  if (scheduled.length === 0) {
    return (
      <section
        className="rounded-2xl border border-white/10 bg-[#171620] p-6 text-center"
        aria-label="Calendario de programación"
      >
        <CalendarClock
          size={28}
          className="mx-auto mb-2 text-accent"
          aria-hidden="true"
        />
        <h2 className="text-base font-bold text-white">
          No hay capítulos programados
        </h2>
        <p className="mt-1 text-sm text-[#a7a1b8]">
          Abre cualquier capítulo en estado listo y define su fecha en el panel
          de programación.
        </p>
      </section>
    );
  }

  return (
    <section
      className="rounded-2xl border border-white/10 bg-[#171620] p-4 sm:p-5"
      aria-label="Calendario de programación"
    >
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-white">
        <CalendarClock size={18} className="text-accent" aria-hidden="true" />
        Programación editorial ({scheduled.length})
      </h2>
      <ul className="m-0 grid list-none gap-2.5 p-0">
        {scheduled.map(({ work, chapter }) => (
          <li
            key={chapter.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#12111a] p-3"
          >
            <div className="min-w-0">
              <strong className="block text-sm text-white">
                {work.title} · Cap. {chapter.number}
                {chapter.title ? ` · ${chapter.title}` : ""}
              </strong>
              <span className="text-xs text-[#b4aec4]">
                {new Date(chapter.scheduledAt!).toLocaleString("es", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}{" "}
                ({chapter.scheduledTimezone || "UTC"}) ·{" "}
                {formatPagesCount(chapter.pages.length)}
              </span>
            </div>
            <button
              type="button"
              className="pub-secondary min-h-10 text-xs"
              onClick={() => onOpenChapter(work.id, chapter.id)}
            >
              Gestionar
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StudioQueueView({
  works,
  onOpenChapter,
}: {
  works: Work[];
  onOpenChapter: (workId: string, chapterId: string) => void;
}) {
  const activeJobs = useMemo(() => {
    return works.flatMap((w) =>
      w.chapters
        .filter(
          (c) =>
            c.job && ["QUEUED", "RUNNING", "FAILED"].includes(c.job.status),
        )
        .map((c) => ({ work: w, chapter: c, live: getChapterLiveStatus(c) })),
    );
  }, [works]);

  if (activeJobs.length === 0) {
    return (
      <section
        className="rounded-2xl border border-white/10 bg-[#171620] p-6 text-center"
        aria-label="Cola de subidas y procesamiento"
      >
        <Activity
          size={28}
          className="mx-auto mb-2 text-accent"
          aria-hidden="true"
        />
        <h2 className="text-base font-bold text-white">
          Cola de procesamiento sin pendientes
        </h2>
        <p className="mt-1 text-sm text-[#a7a1b8]">
          Aquí aparecerán en tiempo real las subidas en cola, en proceso o con
          error.
        </p>
      </section>
    );
  }

  return (
    <section
      className="rounded-2xl border border-white/10 bg-[#171620] p-4 sm:p-5"
      aria-label="Cola de subidas y procesamiento"
    >
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-white">
        <Activity size={18} className="text-accent" aria-hidden="true" />
        Cola de subidas ({activeJobs.length})
      </h2>
      <ul className="m-0 grid list-none gap-2.5 p-0">
        {activeJobs.map(({ work, chapter, live }) => {
          const pct =
            chapter.job?.progress && chapter.job.progress.total > 0
              ? Math.round(
                  (chapter.job.progress.done / chapter.job.progress.total) *
                    100,
                )
              : null;
          return (
            <li
              key={chapter.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#12111a] p-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm text-white">
                    {work.title} · Cap. {chapter.number}
                  </strong>
                  <span className={`pub-live-pill is-${live.tone}`}>
                    {(live.tone === "queued" || live.tone === "processing") && (
                      <LoaderCircle
                        size={12}
                        className="pub-spin"
                        aria-hidden="true"
                      />
                    )}
                    {live.label}
                  </span>
                </div>
                {pct !== null && (
                  <div className="mt-2 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-violet-400"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
                {chapter.job?.errorCode && (
                  <p className="mt-1 text-xs text-rose-300">
                    Error: {chapter.job.errorCode}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="pub-secondary min-h-10 text-xs"
                onClick={() => onOpenChapter(work.id, chapter.id)}
              >
                Abrir capítulo
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function StudioImportsView() {
  const [entries, setEntries] = useState<StudioImportHistoryEntry[]>([]);

  useEffect(() => {
    setEntries(readStudioImports());
  }, []);

  function clearHistory() {
    setEntries([]);
    try {
      window.localStorage.removeItem(IMPORT_HISTORY_KEY);
    } catch {
      // Ignorar.
    }
  }

  return (
    <section
      className="rounded-2xl border border-white/10 bg-[#171620] p-4 sm:p-5"
      aria-label="Historial de importaciones"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-white">
          <Download size={18} className="text-accent" aria-hidden="true" />
          Historial de importaciones ({entries.length})
        </h2>
        {entries.length > 0 && (
          <button
            type="button"
            className="pub-secondary min-h-9 text-xs text-rose-300"
            onClick={clearHistory}
          >
            <Trash2 size={14} aria-hidden="true" />
            Limpiar historial
          </button>
        )}
      </div>
      {entries.length === 0 ? (
        <p className="py-4 text-center text-sm text-[#a7a1b8]">
          Aún no se han registrado importaciones ni actualizaciones en este
          navegador.
        </p>
      ) : (
        <ul className="m-0 grid list-none gap-2 p-0">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#12111a] p-3 text-xs"
            >
              <div>
                <strong className="block text-sm text-white">
                  {entry.title}
                </strong>
                <span className="text-[#a7a1b8]">
                  {entry.kind === "import" ? "Importación" : "Actualización"} ·{" "}
                  {new Date(entry.at).toLocaleString("es")}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full bg-violet-500/20 px-2.5 py-1 text-violet-200">
                  {entry.chaptersQueued} cap. en cola
                </span>
                {entry.warnings > 0 && (
                  <span className="rounded-full bg-amber-500/20 px-2.5 py-1 text-amber-200">
                    {entry.warnings} avisos
                  </span>
                )}
                {entry.errors > 0 && (
                  <span className="rounded-full bg-rose-500/20 px-2.5 py-1 text-rose-200">
                    {entry.errors} errores
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function StudioStatsView({
  works,
  onOpenWork,
}: {
  works: Work[];
  onOpenWork: (workId: string) => void;
}) {
  return (
    <section
      className="rounded-2xl border border-white/10 bg-[#171620] p-4 sm:p-5"
      aria-label="Estadísticas editoriales"
    >
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-white">
        <BarChart3 size={18} className="text-accent" aria-hidden="true" />
        Estadísticas editoriales por obra
      </h2>
      {works.length === 0 ? (
        <p className="py-4 text-center text-sm text-[#a7a1b8]">
          No hay obras registradas todavía.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[#a7a1b8]">
                <th className="py-2 pr-3">Obra</th>
                <th className="py-2 pr-3">Publicados</th>
                <th className="py-2 pr-3">Borradores</th>
                <th className="py-2 pr-3">Programados</th>
                <th className="py-2 pr-3">Páginas</th>
                <th className="py-2">Acción</th>
              </tr>
            </thead>
            <tbody>
              {works.map((w) => {
                const publishedCount = w.chapters.filter(
                  (c) => c.status === "PUBLISHED",
                ).length;
                const draftCount = w.chapters.filter(
                  (c) => c.status !== "PUBLISHED" && c.status !== "WITHDRAWN",
                ).length;
                const scheduledCount = w.chapters.filter((c) =>
                  Boolean(c.scheduledAt),
                ).length;
                const totalPages = w.chapters.reduce(
                  (sum, c) => sum + c.pages.length,
                  0,
                );
                return (
                  <tr
                    key={w.id}
                    className="border-b border-white/5 text-[#e6e0f5]"
                  >
                    <td className="py-2.5 pr-3 font-semibold">{w.title}</td>
                    <td className="py-2.5 pr-3">{publishedCount}</td>
                    <td className="py-2.5 pr-3">{draftCount}</td>
                    <td className="py-2.5 pr-3">{scheduledCount}</td>
                    <td className="py-2.5 pr-3">{totalPages}</td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        className="pub-secondary min-h-9 px-2.5 text-xs"
                        onClick={() => onOpenWork(w.id)}
                      >
                        Abrir
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
