"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCheck,
  Image as ImageIcon,
  LoaderCircle,
  Search,
  Send,
  X,
} from "lucide-react";
import { sileo } from "sileo";
import { request } from "./api";
import { appendCacheBust, formatPagesCount } from "./presentation";
import type { Chapter, Work } from "./types";

const CHUNK_SIZE = 100;

type BulkPublishResponse = {
  publishedCount: number;
  publishedIds: string[];
  skipped: Array<{ chapterId: string; reason: string }>;
};

export function getReadyChaptersForBulkPublish(work: Work): Chapter[] {
  return work.chapters.filter((c) => {
    if (c.status === "WITHDRAWN") return false;
    if (!c.revisionId || c.revisionStatus !== "READY") return false;
    if (typeof c.version !== "number" || (c.pageCount ?? c.pages.length) === 0)
      return false;
    if (c.status === "PUBLISHED" && c.currentRevisionId === c.revisionId) {
      return false;
    }
    return true;
  });
}

function parseChapterNumber(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!normalized) return null;
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function BulkPublishModal({
  work,
  readyChapters,
  workCoverSrc,
  coverBust,
  onClose,
  onPublished,
  onInspectChapter,
}: {
  work: Work;
  readyChapters: Chapter[];
  workCoverSrc: string | null;
  coverBust: Record<string, number>;
  onClose: () => void;
  onPublished: () => Promise<void>;
  onInspectChapter: (chapterId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(readyChapters.map((c) => c.id)),
  );
  const [confirmed, setConfirmed] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [progress, setProgress] = useState<{
    currentBatch: number;
    totalBatches: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [skippedItems, setSkippedItems] = useState<
    Array<{ chapterId: string; reason: string }>
  >([]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !publishing) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, publishing]);

  const chapterMap = useMemo(
    () => new Map(readyChapters.map((c) => [c.id, c])),
    [readyChapters],
  );

  const filteredChapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return readyChapters;
    return readyChapters.filter(
      (c) =>
        c.number.toLowerCase().includes(q) ||
        (c.title ?? "").toLowerCase().includes(q),
    );
  }, [query, readyChapters]);

  const selectedChapters = useMemo(
    () => readyChapters.filter((c) => selectedIds.has(c.id)),
    [readyChapters, selectedIds],
  );

  const selectedCount = selectedChapters.length;
  const totalReady = readyChapters.length;

  function toggleChapter(id: string) {
    setConfirmed(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAll() {
    setConfirmed(false);
    setError("");
    setSelectedIds(new Set(readyChapters.map((c) => c.id)));
  }

  function clearSelection() {
    setConfirmed(false);
    setError("");
    setSelectedIds(new Set());
  }

  function selectRange() {
    const from = parseChapterNumber(rangeFrom);
    const to = parseChapterNumber(rangeTo);
    if (from === null && to === null) {
      setError(
        "Indica un número inicial, final o ambos para seleccionar rango.",
      );
      return;
    }
    const min = from ?? Number.NEGATIVE_INFINITY;
    const max = to ?? Number.POSITIVE_INFINITY;
    if (min > max) {
      setError("El valor «Desde» no puede ser mayor que «Hasta».");
      return;
    }
    const matchingIds = readyChapters
      .filter((c) => {
        const num = parseChapterNumber(c.number);
        return num !== null && num >= min && num <= max;
      })
      .map((c) => c.id);
    setError("");
    setConfirmed(false);
    setSelectedIds(new Set(matchingIds));
  }

  async function handlePublish() {
    if (publishing || !confirmed || selectedChapters.length === 0) return;

    const payloadItems = selectedChapters.flatMap((c) =>
      c.revisionId
        ? [
            {
              chapterId: c.id,
              revisionId: c.revisionId,
              version: c.version,
            },
          ]
        : [],
    );
    if (payloadItems.length === 0) return;

    const totalBatches = Math.ceil(payloadItems.length / CHUNK_SIZE);
    let totalPublished = 0;
    const allSkipped: Array<{ chapterId: string; reason: string }> = [];

    setPublishing(true);
    setError("");
    setSkippedItems([]);

    try {
      for (let i = 0; i < totalBatches; i += 1) {
        const chunk = payloadItems.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        setProgress({ currentBatch: i + 1, totalBatches });
        const result = await request<BulkPublishResponse>(
          `/works/${encodeURIComponent(work.id)}/chapters/publish-batch`,
          {
            method: "POST",
            body: JSON.stringify({
              confirmed: true,
              chapters: chunk,
            }),
          },
        );
        totalPublished += result.publishedCount;
        allSkipped.push(...result.skipped);
      }

      await onPublished();

      if (allSkipped.length > 0) {
        setSkippedItems(allSkipped);
        setSelectedIds(new Set(allSkipped.map((item) => item.chapterId)));
        setConfirmed(false);
        sileo.warning({
          title: `Publicados ${totalPublished} ${totalPublished === 1 ? "capítulo" : "capítulos"} (${allSkipped.length} omitidos)`,
          description:
            "Revisa el detalle de los capítulos omitidos en el modal.",
        });
      } else {
        sileo.success({
          title:
            totalPublished === 1
              ? "Se publicó 1 capítulo"
              : `Se publicaron ${totalPublished} capítulos`,
        });
        onClose();
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "No se pudo completar la publicación en masa.";
      setError(msg);
      sileo.error({ title: msg });
      if (totalPublished > 0) {
        await onPublished();
      }
    } finally {
      setPublishing(false);
      setProgress(null);
    }
  }

  return (
    <div
      className="pub-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !publishing) {
          onClose();
        }
      }}
    >
      <section
        className="pub-modal pub-modal-work"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pub-bulk-publish-title"
      >
        <div className="pub-modal-head">
          <div>
            <span className="pub-kicker">PUBLICACIÓN EN MASA</span>
            <h2 id="pub-bulk-publish-title">
              Revisar y publicar capítulos listos
            </h2>
          </div>
          <button
            type="button"
            className="pub-modal-close"
            aria-label="Cerrar publicación en masa"
            disabled={publishing}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="pub-form-scroll">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#14131d] px-3.5 py-2.5 text-sm text-[#dcd7ea]">
            <span className="min-w-0 wrap-anywhere">
              <strong>{work.title}</strong> · {totalReady}{" "}
              {totalReady === 1 ? "capítulo listo" : "capítulos listos"}
            </span>
            <span className="text-accent font-semibold">
              {selectedCount}{" "}
              {selectedCount === 1 ? "seleccionado" : "seleccionados"}
            </span>
          </div>

          <div className="grid gap-2.5">
            <label className="pub-search-field">
              <Search size={15} className="shrink-0" aria-hidden="true" />
              <input
                type="search"
                aria-label="Buscar capítulo listo"
                placeholder="Buscar por número o título…"
                value={query}
                disabled={publishing}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>

            <div className="flex flex-wrap items-end gap-2">
              <div className="grid grid-cols-2 gap-2 max-[640px]:w-full sm:flex">
                <button
                  type="button"
                  className="pub-secondary min-h-11 justify-center"
                  disabled={publishing}
                  onClick={selectAll}
                >
                  <CheckCheck size={15} aria-hidden="true" />
                  Seleccionar todos
                </button>
                <button
                  type="button"
                  className="pub-secondary min-h-11 justify-center"
                  disabled={publishing || selectedCount === 0}
                  onClick={clearSelection}
                >
                  Deseleccionar
                </button>
              </div>

              <div className="ml-auto grid grid-cols-2 items-end gap-2 max-[640px]:ml-0 max-[640px]:w-full sm:flex sm:flex-wrap">
                <label className="grid min-w-0 gap-1 text-[11px] font-semibold uppercase tracking-wide text-[#a7a1ba]">
                  Desde
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    placeholder="1"
                    value={rangeFrom}
                    disabled={publishing}
                    onChange={(e) => setRangeFrom(e.target.value)}
                    className="min-h-11 w-full rounded-[10px] border border-white/15 bg-[#111018] px-2.5 text-sm font-normal text-[#f4f1fc] outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:w-22"
                  />
                </label>
                <label className="grid min-w-0 gap-1 text-[11px] font-semibold uppercase tracking-wide text-[#a7a1ba]">
                  Hasta
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    placeholder="50"
                    value={rangeTo}
                    disabled={publishing}
                    onChange={(e) => setRangeTo(e.target.value)}
                    className="min-h-11 w-full rounded-[10px] border border-white/15 bg-[#111018] px-2.5 text-sm font-normal text-[#f4f1fc] outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:w-22"
                  />
                </label>
                <button
                  type="button"
                  className="pub-secondary col-span-2 min-h-11 justify-center sm:col-span-1"
                  disabled={publishing}
                  onClick={selectRange}
                >
                  Seleccionar rango
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="pub-alert" role="alert">
              <span>{error}</span>
            </div>
          )}

          {skippedItems.length > 0 && (
            <div
              className="grid gap-2 rounded-xl border border-amber-400/35 bg-amber-950/30 p-3 text-xs text-amber-100"
              role="status"
            >
              <div className="flex items-center gap-2 font-semibold text-amber-200">
                <AlertTriangle size={15} aria-hidden="true" />
                Capítulos omitidos ({skippedItems.length})
              </div>
              <ul className="m-0 grid list-none gap-1 pl-0">
                {skippedItems.map((item) => {
                  const target = chapterMap.get(item.chapterId);
                  return (
                    <li key={item.chapterId}>
                      <strong>
                        {target ? `Cap. ${target.number}` : item.chapterId}
                      </strong>
                      : {item.reason}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="grid min-h-[160px] max-h-[38vh] gap-1.5 overflow-y-auto pr-1">
            {filteredChapters.map((c) => {
              const checked = selectedIds.has(c.id);
              const isCorrection = c.status === "PUBLISHED";
              const chapterCoverSrc = c.coverUrl
                ? appendCacheBust(c.coverUrl, coverBust[c.id])
                : workCoverSrc;
              return (
                <div
                  key={c.id}
                  className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-colors ${
                    checked
                      ? "border-accent/55 bg-[#241c38]"
                      : "border-white/10 bg-[#14131d]"
                  }`}
                >
                  <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={publishing}
                      onChange={() => toggleChapter(c.id)}
                      className="size-4.5 flex-none accent-[#a882ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    />
                    <span className="pub-chapter-thumb flex-none">
                      {chapterCoverSrc ? (
                        <img src={chapterCoverSrc} alt="" loading="lazy" />
                      ) : (
                        <ImageIcon size={14} aria-hidden="true" />
                      )}
                    </span>
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <strong className="truncate text-[13px] font-semibold text-[#f4f1fc]">
                        Cap. {c.number}
                        {c.title ? ` · ${c.title}` : ""}
                      </strong>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <small
                          className={`pub-live-pill ${
                            isCorrection ? "is-published" : "is-ready"
                          }`}
                        >
                          {isCorrection ? "Corrección" : "Listo"}
                        </small>
                        <small className="pub-chapter-pages">
                          {formatPagesCount(c.pageCount ?? c.pages.length)}
                        </small>
                      </span>
                    </span>
                  </label>
                  <button
                    type="button"
                    className="pub-secondary pub-btn-sm min-h-11 flex-none px-3"
                    disabled={publishing}
                    onClick={() => onInspectChapter(c.id)}
                  >
                    Revisar
                  </button>
                </div>
              );
            })}
            {filteredChapters.length === 0 && (
              <p className="pub-muted py-4 text-center">
                No hay capítulos listos que coincidan con «{query}».
              </p>
            )}
          </div>

          <label className="flex h-auto min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-[#14131d] px-3.5 py-3 text-sm leading-relaxed text-[#e6e1f2]">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={publishing || selectedCount === 0}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 size-4.5 flex-none accent-[#a882ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            <span className="min-w-0 flex-1">
              Confirmo que revisé{" "}
              {selectedCount === 1
                ? "el capítulo seleccionado"
                : `los ${selectedCount} capítulos seleccionados`}{" "}
              y autorizo su publicación.
            </span>
          </label>
        </div>

        <div className="pub-modal-actions">
          <button
            type="button"
            className="pub-secondary min-h-11"
            disabled={publishing}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="pub-primary min-h-11"
            disabled={publishing || !confirmed || selectedCount === 0}
            onClick={() => void handlePublish()}
          >
            {publishing ? (
              <>
                <LoaderCircle
                  size={16}
                  className="pub-spin"
                  aria-hidden="true"
                />
                {progress
                  ? `Publicando lote ${progress.currentBatch} de ${progress.totalBatches}…`
                  : "Publicando…"}
              </>
            ) : (
              <>
                <Send size={15} aria-hidden="true" />
                {selectedCount === 1
                  ? "Publicar 1 capítulo"
                  : `Publicar ${selectedCount} capítulos`}
              </>
            )}
          </button>
        </div>
      </section>
    </div>
  );
}
