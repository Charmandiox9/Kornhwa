"use client";
import { useEffect, useMemo, useRef } from "react";
import type { ChapterSummary, WorkSummary } from "./types";
import { useResource } from "@/hooks/useResource";
import { PAGE_SIZE, type CatalogFilters } from "./useCatalogFilters";

export { PAGE_SIZE };
type Card = Pick<
  WorkSummary,
  | "id"
  | "title"
  | "type"
  | "status"
  | "synopsis"
  | "demography"
  | "featured"
  | "coverUrl"
> & {
  cover: string | null;
  chapterCount: number;
  followers?: number;
  ratingAverage?: number | null;
  ratingCount?: number;
};
type Summary = {
  items: (Card & { latestChapter: ChapterSummary | null })[];
  total?: number;
};
type Feed = { items: (ChapterSummary & { work: Card })[] };
function cards(result?: Summary) {
  return (result?.items ?? []).flatMap(({ latestChapter, ...w }) =>
    latestChapter ? [{ w, c: latestChapter }] : [],
  );
}

export function usePublications(
  section: string,
  filters: CatalogFilters,
  ready: boolean,
  following: boolean,
  sessionKey = "anon:0",
) {
  const library = section === "biblioteca",
    search = !!filters.q.trim(),
    home = section === "inicio" && !search;
  const params = new URLSearchParams({
    page: String(filters.page),
    limit: String(PAGE_SIZE),
  });
  for (const [key, value] of Object.entries(filters))
    if (key !== "page" && typeof value === "string" && value.trim())
      params.set(key, value.trim());
  const summary = useResource<Summary>(
    ready && (library || search) ? "/api/catalog/summary?" + params : null,
  );
  const feed = useResource<Feed>(
    ready && !library && !search
      ? "/api/catalog/latest?limit=24" + (following ? "&scope=following" : "")
      : null,
  );
  const genres = useResource<string[]>(library ? "/api/catalog/genres" : null);
  const featured = useResource<Summary>(
    home ? "/api/catalog/summary?featured=true&limit=6" : null,
  );
  const completed = useResource<Summary>(
    home ? "/api/catalog/summary?status=COMPLETED&limit=12" : null,
  );
  const additions = useResource<Summary>(
    home ? "/api/catalog/summary?sort=new&limit=12" : null,
  );
  const prevSessionKey = useRef(sessionKey);
  useEffect(() => {
    if (prevSessionKey.current === sessionKey) return;
    prevSessionKey.current = sessionKey;
    summary.reload();
    feed.reload();
    genres.reload();
    featured.reload();
    completed.reload();
    additions.reload();
  }, [
    sessionKey,
    summary.reload,
    feed.reload,
    genres.reload,
    featured.reload,
    completed.reload,
    additions.reload,
  ]);
  const newRows = useMemo(
    () => (home ? cards(additions.result) : []),
    [home, additions.result],
  );
  const resource = library || search ? summary : feed;
  const rows = useMemo(
    () =>
      library || search
        ? cards(summary.result)
        : (feed.result?.items ?? []).map(({ work, ...c }) => ({ w: work, c })),
    [library, search, summary.result, feed.result],
  );
  const completedRows = useMemo(
    () => (home ? cards(completed.result) : []),
    [home, completed.result],
  );
  const curated = home ? cards(featured.result) : [];
  const featuredItems =
    !home || resource.loading || resource.failed
      ? []
      : curated.length
        ? curated
        : rows
            .filter((r, i) => rows.findIndex((x) => x.w.id === r.w.id) === i)
            .slice(0, 5);
  return {
    rows,
    featuredItems,
    completedRows,
    newRows,
    genres: genres.result ?? [],
    total: summary.result?.total ?? 0,
    loading: !ready || resource.loading,
    failed: resource.failed,
    reload: resource.reload,
  };
}
