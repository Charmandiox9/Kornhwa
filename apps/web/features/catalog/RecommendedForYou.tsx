"use client";

import { useEffect, useState } from "react";
import { EyeOff, RotateCcw, Sparkles } from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";
import { useResource } from "@/hooks/useResource";
import { PublishedCards, type CardLibraryState } from "./PublishedCards";
import type { usePublications } from "./usePublications";

type RecommendationItem = ReturnType<
  typeof usePublications
>["rows"][number]["w"] & {
  latestChapter: ReturnType<typeof usePublications>["rows"][number]["c"] | null;
  matchedGenres?: string[];
  reason?: string;
};

type RecommendationResponse = {
  basedOnGenres: string[];
  basedOnTypes?: string[];
  items: RecommendationItem[];
};

const HIDDEN_STORAGE_KEY = "kornhwa:hidden-recommendations:v1";
const MAX_HIDDEN_IDS = 50;

const typeFilters = [
  ["", "Todos"],
  ["MANHWA", "Manhwa"],
  ["MANGA", "Manga"],
  ["MANHUA", "Manhua"],
  ["COMIC", "Cómic"],
] as const;

function readHiddenIds(): string[] {
  try {
    const raw = window.localStorage.getItem(HIDDEN_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0,
      )
      .slice(0, MAX_HIDDEN_IDS);
  } catch {
    return [];
  }
}

function writeHiddenIds(ids: string[]) {
  try {
    window.localStorage.setItem(
      HIDDEN_STORAGE_KEY,
      JSON.stringify(ids.slice(0, MAX_HIDDEN_IDS)),
    );
  } catch {
    // Ignorar errores de cuota o modos privados sin localStorage.
  }
}

export function RecommendedForYou({
  userId,
  states,
  savingIds,
  onToggleSave,
  onChangeStatus,
}: {
  userId: string;
  states: Record<string, CardLibraryState>;
  savingIds: Set<string>;
  onToggleSave: (workId: string, currentlySaved: boolean) => void;
  onChangeStatus: (workId: string, status: string | null) => void;
}) {
  const [typeFilter, setTypeFilter] = useState("");
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [storageReady, setStorageReady] = useState(false);

  useEffect(() => {
    setHiddenIds(readHiddenIds());
    setStorageReady(true);
  }, []);

  const params = new URLSearchParams({ limit: "6" });
  if (typeFilter) params.set("type", typeFilter);
  if (hiddenIds.length > 0) params.set("excludeIds", hiddenIds.join(","));

  const requestUrl =
    userId && storageReady
      ? `/api/library/recommendations?${params.toString()}`
      : null;

  const { result, loading, failed, reload } =
    useResource<RecommendationResponse>(requestUrl);

  const items = (result?.items ?? []).flatMap(
    ({ latestChapter, reason, matchedGenres, ...w }) =>
      latestChapter && !hiddenIds.includes(w.id)
        ? [{ w, c: latestChapter, reason, matchedGenres }]
        : [],
  );

  const hasActiveFilters = Boolean(typeFilter) || hiddenIds.length > 0;

  if (!userId) return null;
  if (
    storageReady &&
    !loading &&
    !failed &&
    items.length === 0 &&
    !hasActiveFilters
  ) {
    return null;
  }

  function hideWork(workId: string) {
    setHiddenIds((prev) => {
      if (prev.includes(workId)) return prev;
      const next = [workId, ...prev].slice(0, MAX_HIDDEN_IDS);
      writeHiddenIds(next);
      return next;
    });
  }

  function resetHidden() {
    setHiddenIds([]);
    writeHiddenIds([]);
  }

  return (
    <section aria-label="Recomendado para ti">
      <div className="home-section-head">
        <div className="flex min-w-0 items-center gap-3">
          <span className="home-section-bar" aria-hidden="true" />
          <div>
            <h2>
              <Sparkles aria-hidden="true" />
              Recomendado para ti
            </h2>
            {!!result?.basedOnGenres?.length && (
              <p className="m-0 mt-1 text-xs text-neutral-400">
                Basado en tus géneros: {result.basedOnGenres.join(" · ")}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filtrar recomendaciones por formato"
            className="flex flex-wrap rounded-xl border border-white/10 bg-[#121215] p-1"
          >
            {typeFilters.map(([key, label]) => (
              <button
                key={key || "all"}
                type="button"
                aria-pressed={typeFilter === key}
                onClick={() => setTypeFilter(key)}
                className="min-h-11 rounded-lg px-3 text-sm font-semibold text-neutral-400 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-pressed:bg-[#7946e8] aria-pressed:text-white"
              >
                {label}
              </button>
            ))}
          </div>
          {hiddenIds.length > 0 && (
            <button
              type="button"
              onClick={resetHidden}
              className="secondary inline-flex min-h-11 items-center gap-1.5 text-sm"
            >
              <RotateCcw size={14} aria-hidden="true" />
              Restablecer ocultas ({hiddenIds.length})
            </button>
          )}
        </div>
      </div>

      {!storageReady || loading ? (
        <div
          role="status"
          aria-label="Cargando recomendaciones"
          className="grid grid-cols-6 gap-x-[18px] gap-y-[26px] max-[1121px]:grid-cols-4 max-[911px]:gap-x-3 max-[911px]:gap-y-5 max-[641px]:grid-cols-2"
        >
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton
              key={index}
              className="aspect-[0.65] w-full rounded-[13px]"
            />
          ))}
        </div>
      ) : failed ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-4 text-sm text-muted"
        >
          <p className="m-0">No se pudieron cargar tus recomendaciones.</p>
          <button type="button" className="secondary min-h-11" onClick={reload}>
            Reintentar recomendaciones
          </button>
        </div>
      ) : items.length === 0 ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-4 text-sm text-muted"
        >
          <p className="m-0">
            No hay recomendaciones disponibles para los filtros actuales.
          </p>
          {typeFilter && (
            <button
              type="button"
              className="secondary min-h-11"
              onClick={() => setTypeFilter("")}
            >
              Ver todos los formatos
            </button>
          )}
        </div>
      ) : (
        <div className="catalog-grid grid grid-cols-6 gap-x-[18px] gap-y-[26px] max-[1121px]:grid-cols-4 max-[911px]:gap-x-3 max-[911px]:gap-y-5 max-[641px]:grid-cols-2">
          {items.map(({ w, c, reason, matchedGenres }) => {
            const reasonText =
              reason?.trim() ||
              (matchedGenres?.length
                ? `Coincide en ${matchedGenres.slice(0, 2).join(", ")}`
                : "");
            return (
              <div key={w.id} className="flex min-w-0 flex-col">
                <PublishedCards
                  rows={[{ w, c }]}
                  states={states}
                  canSave
                  savingIds={savingIds}
                  onToggleSave={onToggleSave}
                  onChangeStatus={onChangeStatus}
                />
                {reasonText && (
                  <p className="m-0 mt-1.5 line-clamp-2 text-xs text-muted">
                    {reasonText}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => hideWork(w.id)}
                  aria-label={`Ocultar ${w.title}`}
                  className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-surface/60 px-2.5 text-xs font-semibold text-muted transition-colors hover:border-accent hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <EyeOff size={14} aria-hidden="true" />
                  No me interesa
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
