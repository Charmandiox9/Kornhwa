"use client";
import { useEffect, useState } from "react";
import { WORK_TYPE_LABELS, WORK_STATUS_LABELS } from "./labels";

export const PAGE_SIZE = 24;
const VALID_SORTS = new Set(["title", "new", "popular", "rating"]);
const VALID_READ_STATES = new Set(["read", "unread"]);
const defaults = {
  type: "",
  status: "",
  genre: "",
  excludeGenre: "",
  demography: "",
  year: "",
  author: "",
  minChapters: "",
  readState: "",
  page: 1,
  q: "",
  sort: "",
};
export type CatalogFilters = typeof defaults;
function fromLocation(): CatalogFilters {
  const p = new URLSearchParams(location.search);
  const type = p.get("type") ?? "",
    status = p.get("status") ?? "",
    sort = p.get("sort") ?? "",
    readState = p.get("readState") ?? "",
    year = p.get("year") ?? "",
    minChapters = p.get("minChapters") ?? "",
    page = Number(p.get("page"));
  return {
    q: p.get("q") ?? "",
    type: Object.hasOwn(WORK_TYPE_LABELS, type) ? type : "",
    status: Object.hasOwn(WORK_STATUS_LABELS, status) ? status : "",
    genre: p.get("genre") ?? "",
    excludeGenre: p.get("excludeGenre") ?? "",
    demography: p.get("demography") ?? "",
    year: /^\d{4}$/.test(year) ? year : "",
    author: p.get("author") ?? "",
    minChapters: /^[1-9]\d*$/.test(minChapters) ? minChapters : "",
    readState: VALID_READ_STATES.has(readState) ? readState : "",
    sort: VALID_SORTS.has(sort) ? sort : "",
    page:
      Number.isInteger(page) &&
      page > 0 &&
      page <= Math.floor(2147483647 / PAGE_SIZE)
        ? page
        : 1,
  };
}
function sync(next: CatalogFilters, replace: boolean) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(next)) {
    if (!value || (key === "page" && value === 1)) url.searchParams.delete(key);
    else url.searchParams.set(key, String(value));
  }
  if (url.href !== location.href)
    history[replace ? "replaceState" : "pushState"](null, "", url);
}
export function useCatalogFilters(
  library: boolean,
  query: string,
  setQuery: (value: string) => void,
) {
  const [filters, setFilters] = useState({ ...defaults, q: query });
  const [ready, setReady] = useState(!library);
  useEffect(() => {
    if (!library) return;
    function restore() {
      const current = fromLocation();
      setFilters(current);
      setQuery(current.q);
      setReady(true);
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [library, setQuery]);
  useEffect(() => {
    if (!ready || query === filters.q) return;
    const next = { ...filters, q: query, page: 1 };
    setFilters(next);
    if (library) sync(next, true);
  }, [ready, query, filters, library]);
  function update(change: Partial<CatalogFilters>, replace = false) {
    const next = { ...filters, q: query, page: 1, ...change };
    setFilters(next);
    if (next.q !== query) setQuery(next.q);
    if (library) sync(next, replace);
  }
  return { filters, ready, update, reset: () => update(defaults) };
}
