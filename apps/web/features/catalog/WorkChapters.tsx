"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpDown,
  BookOpen,
  Check,
  CheckCheck,
  ChevronRight,
  Download,
  LoaderCircle,
  Lock,
  RotateCcw,
  Search,
} from "lucide-react";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";
import { workCover } from "./covers";
import { type WorkSummary } from "./types";

export type ChapterListItem = {
  id: string;
  number: string;
  title?: string | null;
  publishedAt?: string | null;
  coverUrl?: string | null;
};

type ChaptersPageResponse = {
  items: ChapterListItem[];
  nextCursor: string | null;
  hasMore: boolean;
};

const CHAPTERS_PAGE_SIZE = 50;

export function WorkChapters({
  work,
  totalChapters,
  readSet,
  lastReadChapterId = null,
  togglingChapterIds,
  canReadActions,
  onToggleRead,
  onMarkReadUpTo,
}: {
  work: WorkSummary;
  totalChapters: number;
  readSet: Set<string>;
  lastReadChapterId?: string | null;
  togglingChapterIds: string[];
  canReadActions: boolean;
  onToggleRead: (chapterId: string, currentlyRead: boolean) => void;
  onMarkReadUpTo?: (chapterId: string) => void;
}) {
  const [chapterQuery, setChapterQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [chapterOrder, setChapterOrder] = useState<"desc" | "asc">("desc");
  const [items, setItems] = useState<ChapterListItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [downloadingBatch, setDownloadingBatch] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(chapterQuery.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [chapterQuery]);

  const fetchPage = useCallback(
    async (cursor: string | null, signal?: AbortSignal) => {
      const params = new URLSearchParams({
        order: chapterOrder,
        limit: String(CHAPTERS_PAGE_SIZE),
      });
      if (debouncedQuery) params.set("q", debouncedQuery);
      if (cursor) params.set("cursor", cursor);
      return fetchJson<ChaptersPageResponse>(
        `/api/catalog/works/${encodeURIComponent(work.id)}/chapters?${params.toString()}`,
        {},
        signal,
      );
    },
    [work.id, chapterOrder, debouncedQuery],
  );

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      try {
        const data = await fetchPage(null, signal);
        if (signal?.aborted) return;
        setItems(data.items);
        setNextCursor(data.nextCursor);
        setHasMore(data.hasMore);
      } catch (err: unknown) {
        if (signal?.aborted) return;
        setError(
          err instanceof Error
            ? err.message
            : "No se pudieron cargar los capítulos.",
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [fetchPage],
  );

  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, [reload]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const data = await fetchPage(nextCursor);
      setItems((prev) => {
        const seen = new Set(prev.map((c) => c.id));
        const merged = [...prev];
        for (const item of data.items) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setNextCursor(data.nextCursor);
      setHasMore(data.hasMore);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudieron cargar más capítulos.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  async function downloadSelected() {
    if (!selectedIds.length || downloadingBatch) return;
    setDownloadingBatch(true);
    try {
      for (const chapterId of selectedIds) {
        const link = document.createElement("a");
        link.href = `/api/downloads/chapters/${encodeURIComponent(chapterId)}`;
        link.rel = "noopener";
        document.body.appendChild(link);
        link.click();
        link.remove();
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }
      sileo.success({
        title: `Descarga iniciada (${selectedIds.length} ${selectedIds.length === 1 ? "capítulo" : "capítulos"})`,
      });
      setSelectedIds([]);
    } finally {
      setDownloadingBatch(false);
    }
  }

  return (
    <section
      id="ficha-capitulos"
      className="work-chapters"
      aria-label="Listado de capítulos"
    >
      <div className="lib-chapters-head">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2>
            Capítulos{" "}
            <span className="chapter-count">
              {debouncedQuery ? items.length : totalChapters}
            </span>
          </h2>
          {canReadActions && readSet.size > 0 && (
            <span>
              {readSet.size} de {totalChapters} leídos ·{" "}
              {Math.max(0, totalChapters - readSet.size)} pendientes
            </span>
          )}
        </div>
        <div className="lib-chapters-controls flex flex-wrap items-center gap-2">
          <label className="flex min-h-11 items-center gap-2 rounded-[10px] border border-white/15 bg-[#1b1a23] px-3 text-[13px]">
            <Search size={15} className="shrink-0 text-[#9e99b0]" />
            <input
              type="search"
              aria-label="Buscar capítulo"
              placeholder="Buscar capítulo…"
              value={chapterQuery}
              onChange={(e) => setChapterQuery(e.target.value)}
              className="w-36 border-0 bg-transparent outline-none placeholder:text-[#7f7a92] max-[700px]:w-full"
            />
          </label>
          <button
            type="button"
            className="lib-read-toggle"
            onClick={() =>
              setChapterOrder((prev) => (prev === "desc" ? "asc" : "desc"))
            }
          >
            <ArrowUpDown size={14} />
            {chapterOrder === "desc" ? "Más recientes" : "Más antiguos"}
          </button>
        </div>
      </div>

      {error && (
        <div className="lib-alert mb-3" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="lib-inline-btn"
            onClick={() => void reload()}
          >
            <RotateCcw size={14} />
            Reintentar
          </button>
        </div>
      )}

      {work.downloadsEnabled &&
        items.length > 0 &&
        (canReadActions ? (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#171620] px-3 py-2 text-xs">
            <a
              className="lib-read-toggle"
              href={`/api/downloads/works/${encodeURIComponent(work.id)}`}
              aria-label="Descargar obra completa en ZIP"
            >
              <Download size={14} aria-hidden="true" />
              Descargar obra completa (ZIP)
            </a>
            <button
              type="button"
              className="lib-read-toggle"
              onClick={() =>
                setSelectedIds(
                  selectedIds.length === items.length
                    ? []
                    : items.map((c) => c.id),
                )
              }
            >
              {selectedIds.length === items.length
                ? "Limpiar selección"
                : "Seleccionar visibles"}
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                className="primary min-h-9 px-3 text-xs"
                disabled={downloadingBatch}
                onClick={() => void downloadSelected()}
              >
                <Download size={14} aria-hidden="true" />
                Descargar {selectedIds.length} ZIP
              </button>
            )}
          </div>
        ) : (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-[#171620] px-3.5 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-[#d6d2e4]">
              <Lock
                size={14}
                className="shrink-0 text-accent"
                aria-hidden="true"
              />
              <span>
                Inicia sesión para descargar capítulos individuales o la obra
                completa.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                className="primary min-h-9 px-3 text-xs"
                href={`/ingresar?next=${encodeURIComponent(`/obra/${work.id}`)}`}
              >
                Iniciar sesión
              </a>
              <a className="lib-read-toggle" href="/registro">
                Crear cuenta
              </a>
            </div>
          </div>
        ))}

      {loading ? (
        <p
          className="flex items-center gap-2 py-6 text-[14px] text-[#9e99b0]"
          role="status"
        >
          <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
          Cargando capítulos…
        </p>
      ) : items.length === 0 && !error ? (
        <p className="text-[14px] text-[#9e99b0]">
          {debouncedQuery
            ? `No hay capítulos que coincidan con «${debouncedQuery}».`
            : "Todavía no hay capítulos publicados."}
        </p>
      ) : (
        <>
          <div className="lib-chapter-list grid">
            {items.map((c) => {
              const isRead = readSet.has(c.id);
              const isLastRead = lastReadChapterId === c.id;
              const isSelected = selectedIds.includes(c.id);
              const isToggling = togglingChapterIds.includes(c.id);
              const chapterCoverSrc = c.coverUrl || workCover(work);
              return (
                <div
                  className={`lib-chapter-row${isRead ? " is-read" : ""}`}
                  key={c.id}
                >
                  <div className="lib-chapter-primary">
                    {canReadActions && work.downloadsEnabled && (
                      <input
                        type="checkbox"
                        aria-label={`Seleccionar capítulo ${c.number} para descargar`}
                        checked={isSelected}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(c.id)
                              ? prev.filter((id) => id !== c.id)
                              : [...prev, c.id],
                          )
                        }
                        className="ml-2 size-4 shrink-0 accent-violet-400 max-[700px]:ml-0"
                      />
                    )}
                    <a className="lib-chapter-link" href={"/leer/" + c.id}>
                      <span className="lib-chapter-main">
                        <span className="lib-chapter-thumb">
                          {chapterCoverSrc ? (
                            <img src={chapterCoverSrc} alt="" loading="lazy" />
                          ) : (
                            <BookOpen size={16} aria-hidden="true" />
                          )}
                        </span>
                        <span className="lib-chapter-title min-w-0 wrap-anywhere">
                          Capítulo {c.number}
                          {c.title ? " · " + c.title : ""}
                          {c.publishedAt && (
                            <time
                              className="mt-1 block text-xs font-normal text-muted"
                              dateTime={c.publishedAt}
                            >
                              {new Date(c.publishedAt).toLocaleDateString(
                                "es",
                                {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                },
                              )}
                            </time>
                          )}
                        </span>
                      </span>
                      <span className="lib-chapter-meta inline-flex items-center gap-2 flex-none">
                        {isLastRead && (
                          <span className="rounded-full border border-violet-400/50 bg-violet-500/20 px-2 py-0.5 text-[11px] font-semibold text-violet-100">
                            Última lectura
                          </span>
                        )}
                        {isRead && (
                          <span className="lib-read-pill">
                            <Check size={13} />
                            Leído
                          </span>
                        )}
                        <ChevronRight size={18} />
                      </span>
                    </a>
                  </div>
                  {canReadActions && (
                    <div className="lib-chapter-actions">
                      {work.downloadsEnabled && (
                        <a
                          className="lib-read-toggle"
                          href={
                            "/api/downloads/chapters/" +
                            encodeURIComponent(c.id)
                          }
                          aria-label={`Descargar capítulo ${c.number} en ZIP`}
                        >
                          ZIP
                        </a>
                      )}
                      <button
                        type="button"
                        className="lib-read-toggle"
                        aria-pressed={isRead}
                        aria-label={
                          isRead
                            ? `Desmarcar capítulo ${c.number} como leído`
                            : `Marcar capítulo ${c.number} como leído`
                        }
                        disabled={isToggling}
                        onClick={() => onToggleRead(c.id, isRead)}
                      >
                        {isRead ? "Leído" : "Marcar leído"}
                      </button>
                      {onMarkReadUpTo && (
                        <button
                          type="button"
                          className="lib-read-toggle"
                          aria-label={`Marcar hasta el capítulo ${c.number} como leído`}
                          title="Marcar este capítulo y todos los anteriores como leídos"
                          disabled={isToggling}
                          onClick={() => onMarkReadUpTo(c.id)}
                        >
                          <CheckCheck size={14} aria-hidden="true" />
                          Hasta aquí
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {hasMore && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                className="secondary min-h-11"
                disabled={loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? (
                  <>
                    <LoaderCircle
                      size={16}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                    Cargando…
                  </>
                ) : (
                  "Cargar más capítulos"
                )}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
