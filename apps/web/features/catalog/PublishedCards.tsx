"use client";
import { useState } from "react";
import { Bookmark, BookmarkCheck, ChevronRight, Info } from "lucide-react";
import {
  WORK_TYPE_LABELS,
  WORK_STATUS_LABELS,
} from "@/features/catalog/labels";
import { workCover } from "@/features/catalog/covers";
import { usePublications } from "@/features/catalog/usePublications";

export type CardLibraryState = {
  collection: { status: string; updatedAt: string } | null;
  progress: { chapterId: string | null } | null;
  readCount: number;
};

export function PublishedCards({
  rows,
  states,
  canSave = false,
  savingIds,
  onToggleSave,
}: {
  rows: ReturnType<typeof usePublications>["rows"];
  states?: Record<string, CardLibraryState>;
  canSave?: boolean;
  savingIds?: Set<string>;
  onToggleSave?: (workId: string, currentlySaved: boolean) => void;
}) {
  const [openSynopsisId, setOpenSynopsisId] = useState<string | null>(null);

  return rows.map(({ w, c }) => {
    const typeLabel = WORK_TYPE_LABELS[w.type] ?? w.type;
    const statusLabel = w.status ? WORK_STATUS_LABELS[w.status] : undefined;
    const state = states?.[w.id];
    const isSaved = Boolean(state?.collection);
    const totalChapters = w.chapterCount;
    const readCount = Math.min(state?.readCount ?? 0, totalChapters);
    const pendingCount = Math.max(0, totalChapters - readCount);
    const progressPct =
      totalChapters > 0 && readCount > 0
        ? Math.min(100, Math.round((readCount / totalChapters) * 100))
        : 0;
    const showSynopsis = openSynopsisId === c.id;
    const isSaving = savingIds?.has(w.id) ?? false;

    return (
      <article key={c.id} className="group/card relative min-w-0">
        <div className="cover group relative block aspect-[0.72] w-full overflow-hidden rounded-[13px]">
          <a className="block size-full" href={"/obra/" + w.id}>
            <img
              className="size-full object-cover transition-transform duration-250 group-hover:scale-[1.045] motion-reduce:transition-none"
              loading="lazy"
              src={workCover(w)}
              alt={w.title}
            />
          </a>
          <span className="lib-card-type">{typeLabel}</span>
          {w.demography && (
            <span className="lib-card-demography">{w.demography}</span>
          )}
          {statusLabel && (
            <span className="lib-card-status">{statusLabel}</span>
          )}
          {progressPct > 0 && (
            <div
              className="absolute inset-x-0 bottom-0 h-1 bg-black/60"
              aria-label={`Progreso: ${progressPct}%`}
            >
              <div
                className="h-full bg-accent transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
          {showSynopsis && w.synopsis && (
            <div className="absolute inset-0 z-10 flex flex-col justify-end bg-[#0e0c16eb] p-3 text-[12px] leading-[1.45] text-[#ebe7f5]">
              <p className="m-0 line-clamp-6 text-[12px] leading-[1.45] text-[#ebe7f5]">
                {w.synopsis}
              </p>
            </div>
          )}
          <div className="absolute right-2 bottom-2 z-20 flex items-center gap-1.5 opacity-95">
            {w.synopsis && (
              <button
                type="button"
                className="flex size-8 pointer-coarse:size-11 items-center justify-center rounded-full border border-white/20 bg-[#100e18e6] text-[#ebe7f5] hover:border-accent hover:text-accent"
                aria-label={
                  showSynopsis
                    ? `Ocultar sinopsis de ${w.title}`
                    : `Ver sinopsis de ${w.title}`
                }
                aria-pressed={showSynopsis}
                onClick={(e) => {
                  e.preventDefault();
                  setOpenSynopsisId((prev) => (prev === c.id ? null : c.id));
                }}
              >
                <Info size={14} />
              </button>
            )}
            {canSave && onToggleSave && (
              <button
                type="button"
                className={`flex size-8 pointer-coarse:size-11 items-center justify-center rounded-full border bg-[#100e18e6] transition-colors ${
                  isSaved
                    ? "border-accent text-accent"
                    : "border-white/20 text-[#ebe7f5] hover:border-accent hover:text-accent"
                }`}
                aria-label={
                  isSaved
                    ? `Quitar ${w.title} de Mis manhwas`
                    : `Guardar ${w.title} en Mis manhwas`
                }
                aria-pressed={isSaved}
                disabled={isSaving}
                onClick={(e) => {
                  e.preventDefault();
                  onToggleSave(w.id, isSaved);
                }}
              >
                {isSaved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
              </button>
            )}
          </div>
        </div>
        <a
          className="title mt-3 mb-[3px] font-display text-[16px] font-extrabold tracking-[-0.25px] max-[641px]:text-[15px]"
          href={"/obra/" + w.id}
        >
          {w.title}
        </a>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a
            className="chapter gap-[3px] text-[13px] text-[#b9afca] [&_svg]:w-[14px]"
            href={"/leer/" + c.id}
          >
            Capítulo {c.number}
            <ChevronRight />
          </a>
          {state && readCount > 0 && (
            <span className="text-[11px] font-semibold text-[#c5a6ff]">
              {pendingCount > 0 ? `${pendingCount} pend.` : "Al día"}
            </span>
          )}
        </div>
      </article>
    );
  });
}
