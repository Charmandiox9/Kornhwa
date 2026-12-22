"use client";
import { useEffect, useState } from "react";
import {
  Bookmark,
  BookmarkCheck,
  ChevronRight,
  Heart,
  Info,
  MoreVertical,
  Star,
  UsersRound,
} from "lucide-react";
import {
  COLLECTION_STATUS_OPTIONS,
  WORK_TYPE_LABELS,
  WORK_STATUS_LABELS,
} from "@/features/catalog/labels";
import { workCover } from "@/features/catalog/covers";
import { usePublications } from "@/features/catalog/usePublications";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";

export type CardLibraryState = {
  collection: { status: string; updatedAt: string } | null;
  progress: { chapterId: string | null } | null;
  readCount: number;
};

const relativeTime = new Intl.RelativeTimeFormat("es", {
  numeric: "auto",
  style: "short",
});
function publicationTime(iso: string) {
  const elapsed = Date.now() - Date.parse(iso);
  if (!Number.isFinite(elapsed)) return null;
  if (elapsed < 60000) return "Ahora";
  if (elapsed < 3600000)
    return relativeTime.format(-Math.floor(elapsed / 60000), "minute");
  if (elapsed < 86400000)
    return relativeTime.format(-Math.floor(elapsed / 3600000), "hour");
  if (elapsed < 604800000)
    return relativeTime.format(-Math.floor(elapsed / 86400000), "day");
  return new Date(iso).toLocaleDateString("es", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
function formatCompactCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}

export function PublishedCards({
  rows,
  list = false,
  states,
  canSave = false,
  savingIds,
  onToggleSave,
  onChangeStatus,
}: {
  list?: boolean;
  rows: ReturnType<typeof usePublications>["rows"];
  states?: Record<string, CardLibraryState>;
  canSave?: boolean;
  savingIds?: Set<string>;
  onToggleSave?: (workId: string, currentlySaved: boolean) => void;
  onChangeStatus?: (workId: string, status: string | null) => void;
}) {
  const [openSynopsisId, setOpenSynopsisId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest("[data-card-menu]")) setOpenMenuId(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuId]);

  async function addFavorite(workId: string, title: string) {
    setOpenMenuId(null);
    try {
      await fetchJson(`/api/library/favorites/${encodeURIComponent(workId)}`, {
        method: "PUT",
      });
      sileo.success({ title: `Añadido a favoritos: ${title}` });
    } catch {
      sileo.error({ title: "No se pudo añadir a favoritos" });
    }
  }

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
    const menuOpen = openMenuId === c.id;
    const isSaving = savingIds?.has(w.id) ?? false;
    const relativeDate = publicationTime(c.publishedAt);
    const hasRating =
      typeof w.ratingAverage === "number" && (w.ratingCount ?? 0) > 0;
    const hasFollowers = typeof w.followers === "number" && w.followers > 0;
    return (
      <article
        key={c.id}
        className="catalog-card group/card relative min-w-0"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpenSynopsisId(null);
            setOpenMenuId(null);
          }
        }}
      >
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
          {!list && showSynopsis && w.synopsis && (
            <div className="catalog-card-synopsis absolute inset-x-0 bottom-0 z-10 pb-15 flex flex-col justify-end bg-[#0e0c16eb] p-3 text-[12px] leading-[1.45] text-[#ebe7f5]">
              <p className="m-0 max-[641px]:line-clamp-4 line-clamp-6 text-[12px] leading-[1.45] text-[#ebe7f5]">
                {w.synopsis}
              </p>
            </div>
          )}
          <div className="absolute right-2 bottom-2 z-20 flex items-center gap-1.5 opacity-95">
            {!list && w.synopsis && (
              <button
                type="button"
                className="flex size-9 max-[641px]:size-11 pointer-coarse:size-11 items-center justify-center rounded-full border border-white/20 bg-[#100e18e6] text-[#ebe7f5] hover:border-accent hover:text-accent"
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
                className={`flex size-9 max-[641px]:size-11 pointer-coarse:size-11 items-center justify-center rounded-full border bg-[#100e18e6] transition-colors ${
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
            <button
              type="button"
              data-card-menu
              className="flex size-9 max-[641px]:size-11 pointer-coarse:size-11 items-center justify-center rounded-full border border-white/20 bg-[#100e18e6] text-[#ebe7f5] hover:border-accent hover:text-accent"
              aria-label={`Más acciones para ${w.title}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={(e) => {
                e.preventDefault();
                setOpenMenuId((prev) => (prev === c.id ? null : c.id));
              }}
            >
              <MoreVertical size={14} />
            </button>
          </div>
        </div>
        {menuOpen && (
          <div
            role="menu"
            data-card-menu
            aria-label={`Acciones de ${w.title}`}
            className="absolute right-2 top-2 z-30 w-48 max-w-[calc(100%-1rem)] rounded-xl border border-white/15 bg-[#171522] p-1.5 text-xs text-[#f2eefc] shadow-2xl"
          >
            <a
              role="menuitem"
              href={"/obra/" + w.id}
              className="flex min-h-9 items-center rounded-lg px-2.5 hover:bg-white/10"
            >
              Ver ficha
            </a>
            <a
              role="menuitem"
              href={"/leer/" + c.id}
              className="flex min-h-9 items-center rounded-lg px-2.5 hover:bg-white/10"
            >
              Leer Cap. {c.number}
            </a>
            {canSave && (
              <>
                <div className="my-1 border-t border-white/10" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void addFavorite(w.id, w.title)}
                  className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left hover:bg-white/10"
                >
                  <Heart size={13} aria-hidden="true" />
                  Añadir a favoritos
                </button>
                {onChangeStatus &&
                  COLLECTION_STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      role="menuitem"
                      disabled={isSaving}
                      onClick={() => {
                        setOpenMenuId(null);
                        onChangeStatus(w.id, opt.value);
                      }}
                      className={`flex min-h-9 w-full items-center justify-between rounded-lg px-2.5 text-left hover:bg-white/10 ${
                        state?.collection?.status === opt.value
                          ? "font-semibold text-violet-300"
                          : ""
                      }`}
                    >
                      <span>{opt.label}</span>
                      {state?.collection?.status === opt.value && (
                        <span aria-hidden="true">✓</span>
                      )}
                    </button>
                  ))}
                {isSaved && onChangeStatus && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isSaving}
                    onClick={() => {
                      setOpenMenuId(null);
                      onChangeStatus(w.id, null);
                    }}
                    className="mt-1 flex min-h-9 w-full items-center rounded-lg border-t border-white/10 px-2.5 pt-1 text-left text-rose-300 hover:bg-rose-500/15"
                  >
                    Quitar de Mis manhwas
                  </button>
                )}
              </>
            )}
          </div>
        )}
        <a
          className="title wrap-anywhere mt-3 mb-[3px] font-display text-[16px] font-extrabold tracking-[-0.25px] max-[641px]:text-[15px]"
          href={"/obra/" + w.id}
        >
          {w.title}
        </a>
        <div className="catalog-card-meta">
          {list && <span>{typeLabel}</span>}
          {statusLabel && <span>{statusLabel}</span>}
          {relativeDate && <time dateTime={c.publishedAt}>{relativeDate}</time>}
        </div>
        {list && w.synopsis && (
          <p className="my-1 line-clamp-2 max-w-none wrap-anywhere text-sm text-muted max-[641px]:text-xs">
            {w.synopsis}
          </p>
        )}
        {totalChapters > 0 && (isSaved || readCount > 0) && (
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuenow={readCount}
            aria-valuemax={totalChapters}
            className="catalog-card-progress"
            aria-label={`Progreso: ${readCount} de ${totalChapters} capítulos`}
          >
            <span style={{ width: `${progressPct}%` }} />
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a
            className="chapter min-h-11 gap-[3px] text-[13px] text-[#b9afca] [&_svg]:w-[14px]"
            href={"/leer/" + c.id}
          >
            Capítulo {c.number}
            <ChevronRight />
          </a>
          {state && (isSaved || readCount > 0) && (
            <span className="text-[11px] font-semibold text-[#c5a6ff]">
              {pendingCount > 0 ? `${pendingCount} pend.` : "Al día"}
            </span>
          )}
        </div>
        {(hasRating || hasFollowers) && (
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#a7a1b8]">
            {hasRating ? (
              <span
                className="inline-flex items-center gap-1 font-semibold text-amber-200"
                aria-label={`Valoración ${w.ratingAverage!.toFixed(1)} de 5`}
              >
                <Star
                  size={11}
                  className="fill-amber-300 text-amber-300"
                  aria-hidden="true"
                />
                {w.ratingAverage!.toFixed(1)}
              </span>
            ) : (
              <span />
            )}
            {hasFollowers && (
              <span
                className="inline-flex items-center gap-1"
                aria-label={`${w.followers} seguidores`}
              >
                <UsersRound size={11} aria-hidden="true" />
                {formatCompactCount(w.followers!)}
              </span>
            )}
          </div>
        )}
      </article>
    );
  });
}
