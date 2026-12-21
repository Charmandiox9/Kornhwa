"use client";
import { useMemo } from "react";
import { WorkSummary } from "@/features/catalog/types";
import {
  TYPE_PARAM_BY_FILTER,
  WORK_STATUS_PARAM_BY_FILTER,
} from "@/features/catalog/labels";
import { useResource } from "@/hooks/useResource";

export function useGenres() {
  const resource = useResource<string[]>("/api/catalog/genres");
  return {
    genres: resource.result ?? [],
    loading: resource.loading,
    failed: resource.failed,
    reload: resource.reload,
  };
}

export function usePublications(
  section: string,
  query: string,
  filter: string,
  extra?: { genre?: string; status?: string },
) {
  const trimmedQuery = query.trim();
  const mappedType = TYPE_PARAM_BY_FILTER[filter];
  const mappedGenre = extra?.genre?.trim();
  const mappedStatus = extra?.status
    ? WORK_STATUS_PARAM_BY_FILTER[extra.status.trim()]
    : undefined;

  const catalogPath = useMemo(() => {
    const params = new URLSearchParams();
    if (trimmedQuery) params.set("q", trimmedQuery);
    if (mappedType) params.set("type", mappedType);
    if (mappedGenre) params.set("genre", mappedGenre);
    if (mappedStatus) params.set("status", mappedStatus);
    const qs = params.toString();
    return qs ? `/api/catalog?${qs}` : "/api/catalog";
  }, [trimmedQuery, mappedType, mappedGenre, mappedStatus]);

  const resource = useResource<WorkSummary[]>(
    trimmedQuery || ["inicio", "biblioteca", "ultimos"].includes(section)
      ? catalogPath
      : null,
  );
  const genresResource = useGenres();
  const { result = [], loading, failed } = resource;
  const rows = useMemo(
    () =>
      result
        .flatMap((w) => {
          const latest = [...w.chapters].sort((a, b) =>
            b.publishedAt.localeCompare(a.publishedAt),
          );
          return (
            section === "ultimos" && !trimmedQuery ? latest : latest.slice(0, 1)
          ).map((c) => ({ w, c }));
        })
        .sort((a, b) => b.c.publishedAt.localeCompare(a.c.publishedAt)),
    [result, trimmedQuery, section],
  );

  const empty = !loading && !failed && rows.length === 0;

  return {
    rows,
    genres: genresResource.genres,
    empty,
    ...resource,
  };
}
