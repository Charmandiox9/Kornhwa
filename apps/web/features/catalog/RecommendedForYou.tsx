"use client";

import { Sparkles } from "lucide-react";
import { useResource } from "@/hooks/useResource";
import { PublishedCards, type CardLibraryState } from "./PublishedCards";
import type { usePublications } from "./usePublications";

type RecommendationResponse = {
  basedOnGenres: string[];
  items: (ReturnType<typeof usePublications>["rows"][number]["w"] & {
    latestChapter:
      ReturnType<typeof usePublications>["rows"][number]["c"] | null;
  })[];
};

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
  const { result } = useResource<RecommendationResponse>(
    userId ? "/api/library/recommendations?limit=6" : null,
  );
  const rows = (result?.items ?? []).flatMap(({ latestChapter, ...w }) =>
    latestChapter ? [{ w, c: latestChapter }] : [],
  );
  if (rows.length === 0) return null;

  return (
    <section aria-label="Recomendado para ti">
      <div className="heading flex-wrap">
        <div>
          <h2>
            <Sparkles />
            Recomendado para ti
          </h2>
          {result && result.basedOnGenres.length > 0 && (
            <p className="m-0 mt-1 text-xs text-muted">
              Basado en tus géneros: {result.basedOnGenres.join(" · ")}
            </p>
          )}
        </div>
      </div>
      <div className="catalog-grid grid grid-cols-6 gap-x-[18px] gap-y-[26px] max-[1121px]:grid-cols-4 max-[911px]:gap-x-3 max-[911px]:gap-y-5 max-[641px]:grid-cols-2">
        <PublishedCards
          rows={rows}
          states={states}
          canSave
          savingIds={savingIds}
          onToggleSave={onToggleSave}
          onChangeStatus={onChangeStatus}
        />
      </div>
    </section>
  );
}
