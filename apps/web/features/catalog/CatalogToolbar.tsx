"use client";
import { BookmarkPlus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { WORK_TYPE_LABELS, WORK_STATUS_LABELS } from "./labels";
import type { CatalogFilters, useCatalogFilters } from "./useCatalogFilters";
import type { usePublications } from "./usePublications";

type SavedFilterPreset = {
  id: string;
  name: string;
  filters: Partial<CatalogFilters>;
};

const SAVED_FILTERS_KEY = "kornhwa:saved-filters:v1";
const DEMOGRAPHIES = ["Shonen", "Seinen", "Shojo", "Josei", "Kodomo", "Otro"];

function splitCsv(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function readSavedPresets(): SavedFilterPreset[] {
  try {
    const raw = window.localStorage.getItem(SAVED_FILTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function CatalogToolbar({
  controls,
  catalog,
  filtered,
  canFilterReadState = false,
}: {
  controls: ReturnType<typeof useCatalogFilters>;
  catalog: ReturnType<typeof usePublications>;
  filtered: boolean;
  canFilterReadState?: boolean;
}) {
  const { filters, update, reset } = controls;
  const {
    type,
    status,
    genre,
    excludeGenre,
    demography,
    year,
    author,
    minChapters,
    readState,
    sort,
  } = filters;
  const { genres, loading, failed, total } = catalog;
  const [expanded, setExpanded] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [presets, setPresets] = useState<SavedFilterPreset[]>([]);
  const hasRows = catalog.rows.length > 0;

  useEffect(() => {
    setPresets(readSavedPresets());
  }, []);

  const includedGenres = splitCsv(genre);
  const excludedGenres = splitCsv(excludeGenre);
  const allGenres = Array.from(
    new Set([...genres, ...includedGenres, ...excludedGenres]),
  );

  const advancedCount = [
    includedGenres.length > 1 ? "multi" : "",
    excludeGenre,
    demography,
    year,
    author,
    minChapters,
    readState,
  ].filter(Boolean).length;

  function toggleIncludeGenre(name: string) {
    const nextIncluded = includedGenres.includes(name)
      ? includedGenres.filter((g) => g !== name)
      : [...includedGenres, name];
    const nextExcluded = excludedGenres.filter((g) => g !== name);
    update({
      genre: nextIncluded.join(","),
      excludeGenre: nextExcluded.join(","),
    });
  }

  function toggleExcludeGenre(name: string) {
    const nextExcluded = excludedGenres.includes(name)
      ? excludedGenres.filter((g) => g !== name)
      : [...excludedGenres, name];
    const nextIncluded = includedGenres.filter((g) => g !== name);
    update({
      genre: nextIncluded.join(","),
      excludeGenre: nextExcluded.join(","),
    });
  }

  function savePreset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = presetName.trim();
    if (!clean) return;
    const { page: _page, ...rest } = filters;
    const next: SavedFilterPreset[] = [
      ...presets.filter((p) => p.name.toLowerCase() !== clean.toLowerCase()),
      { id: String(Date.now()), name: clean, filters: rest },
    ].slice(-10);
    setPresets(next);
    setPresetName("");
    try {
      window.localStorage.setItem(SAVED_FILTERS_KEY, JSON.stringify(next));
    } catch {
      // Ignorar si el almacenamiento local está bloqueado.
    }
  }

  function deletePreset(id: string) {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    try {
      window.localStorage.setItem(SAVED_FILTERS_KEY, JSON.stringify(next));
    } catch {
      // Ignorar si el almacenamiento local está bloqueado.
    }
  }

  return (
    <section
      aria-label="Filtros de biblioteca"
      className="mb-6 flex flex-wrap items-center gap-3"
    >
      <div className="min-w-0 max-[641px]:w-full">
        <div
          className="flex max-w-full max-[641px]:w-full gap-1 overflow-x-auto rounded-xl bg-surface p-1"
          role="group"
          aria-label="Tipo de obra"
        >
          {Object.entries({ "": "Todos", ...WORK_TYPE_LABELS }).map(
            ([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={type === value}
                onClick={() => update({ type: value })}
                className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-muted hover:text-white aria-pressed:bg-primary aria-pressed:text-white max-[641px]:flex-1 max-[641px]:px-1 max-[641px]:text-xs"
              >
                {label}
              </button>
            ),
          )}
        </div>
      </div>
      <button
        type="button"
        className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm min-[641px]:hidden"
        aria-expanded={expanded}
        aria-controls="catalog-options"
        onClick={() => setExpanded(!expanded)}
      >
        <SlidersHorizontal size={16} />
        Filtros
        {genre || sort || status || advancedCount > 0
          ? " · " +
            ([genre, sort, status].filter(Boolean).length + advancedCount)
          : ""}
      </button>{" "}
      <div
        id="catalog-options"
        className={`flex flex-wrap items-center gap-2 max-[641px]:order-last max-[641px]:w-full max-[641px]:grid-cols-2 ${expanded ? "max-[641px]:grid" : "max-[641px]:hidden"}`}
      >
        <Select
          className="min-w-0 min-[641px]:w-auto max-[641px]:px-2 max-[641px]:text-xs"
          aria-label="Filtrar por género"
          value={includedGenres.length === 1 ? includedGenres[0] : ""}
          onChange={(e) => update({ genre: e.target.value })}
        >
          <option value="">
            {includedGenres.length > 1
              ? `${includedGenres.length} géneros`
              : "Todos los géneros"}
          </option>
          {allGenres.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </Select>
        <Select
          className="min-w-0 min-[641px]:w-auto max-[641px]:px-2 max-[641px]:text-xs"
          aria-label="Filtrar por estado"
          value={status}
          onChange={(e) => update({ status: e.target.value })}
        >
          <option value="">Todos los estados</option>
          {Object.entries(WORK_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Select
          className="min-w-0 min-[641px]:w-auto max-[641px]:px-2 max-[641px]:text-xs"
          aria-label="Ordenar obras"
          value={sort}
          onChange={(e) => update({ sort: e.target.value })}
        >
          <option value="">Actualizadas</option>
          <option value="popular">Populares</option>
          <option value="rating">Mejor valoradas</option>
          <option value="new">Recién agregadas</option>
          <option value="title">Título A–Z</option>
        </Select>
        <button
          type="button"
          className="min-h-11 rounded-xl border border-line bg-surface px-3 text-sm text-[#e6e0f5] hover:border-accent"
          aria-expanded={advancedOpen}
          aria-controls="catalog-advanced-filters"
          onClick={() => setAdvancedOpen((prev) => !prev)}
        >
          Más filtros{advancedCount > 0 ? ` (${advancedCount})` : ""}
        </button>
      </div>
      {!loading && !failed && (
        <div
          className="ml-auto flex items-center gap-2 text-sm text-muted"
          role="status"
        >
          <Badge>
            {total} {total === 1 ? "obra" : "obras"}
          </Badge>
          {filtered && hasRows && (
            <button
              type="button"
              className="min-h-11 text-accent"
              aria-label="Limpiar filtros"
              onClick={reset}
            >
              Limpiar
            </button>
          )}
        </div>
      )}
      {advancedOpen && (
        <div
          id="catalog-advanced-filters"
          className="w-full rounded-2xl border border-white/10 bg-[#171620] p-4 text-sm"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="grid gap-1 text-xs text-muted">
              Demografía
              <Select
                aria-label="Filtrar por demografía"
                value={demography}
                onChange={(e) => update({ demography: e.target.value })}
              >
                <option value="">Todas</option>
                {DEMOGRAPHIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Año de publicación
              <input
                type="number"
                min={1900}
                max={2100}
                placeholder="Ej. 2024"
                aria-label="Año de publicación"
                value={year}
                onChange={(e) => update({ year: e.target.value })}
                className="min-h-11 rounded-xl border border-line bg-[#111018] px-3 text-sm text-white"
              />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Autor o artista
              <input
                type="search"
                placeholder="Nombre…"
                aria-label="Filtrar por autor o artista"
                value={author}
                onChange={(e) => update({ author: e.target.value }, true)}
                className="min-h-11 rounded-xl border border-line bg-[#111018] px-3 text-sm text-white"
              />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              Mínimo de capítulos
              <Select
                aria-label="Cantidad mínima de capítulos"
                value={minChapters}
                onChange={(e) => update({ minChapters: e.target.value })}
              >
                <option value="">Cualquiera</option>
                <option value="10">10+ capítulos</option>
                <option value="30">30+ capítulos</option>
                <option value="50">50+ capítulos</option>
                <option value="100">100+ capítulos</option>
              </Select>
            </label>
            {canFilterReadState && (
              <label className="grid gap-1 text-xs text-muted">
                Lectura
                <Select
                  aria-label="Filtrar por lectura"
                  value={readState}
                  onChange={(e) => update({ readState: e.target.value })}
                >
                  <option value="">Todas</option>
                  <option value="read">Leídas</option>
                  <option value="unread">Sin leer</option>
                </Select>
              </label>
            )}
          </div>

          {allGenres.length > 0 && (
            <div className="mt-4 border-t border-white/10 pt-3">
              <p className="mb-2 text-xs text-muted">
                Géneros múltiples: pulsa incluir (+) o excluir (−).
              </p>
              <div className="flex flex-wrap gap-1.5">
                {allGenres.map((g) => {
                  const inc = includedGenres.includes(g);
                  const exc = excludedGenres.includes(g);
                  return (
                    <span
                      key={g}
                      className={`inline-flex items-center overflow-hidden rounded-lg border text-xs ${
                        inc
                          ? "border-violet-400 bg-violet-500/20 text-violet-100"
                          : exc
                            ? "border-rose-400 bg-rose-500/20 text-rose-100"
                            : "border-white/10 bg-[#12111a] text-[#d9d4e8]"
                      }`}
                    >
                      <button
                        type="button"
                        aria-pressed={inc}
                        onClick={() => toggleIncludeGenre(g)}
                        className="min-h-9 px-2.5 hover:bg-white/10"
                      >
                        {inc ? `✓ ${g}` : g}
                      </button>
                      <button
                        type="button"
                        aria-pressed={exc}
                        aria-label={`Excluir género ${g}`}
                        onClick={() => toggleExcludeGenre(g)}
                        className="min-h-9 border-l border-white/10 px-2 text-rose-300 hover:bg-rose-500/20"
                      >
                        −
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-4 border-t border-white/10 pt-3">
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={savePreset}
            >
              <label htmlFor="saved-filter-name" className="sr-only">
                Nombre del filtro guardado
              </label>
              <input
                id="saved-filter-name"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                maxLength={40}
                placeholder="Guardar filtros como…"
                className="min-h-10 min-w-[180px] flex-1 rounded-lg border border-white/15 bg-[#111018] px-3 text-xs text-white"
              />
              <button
                type="submit"
                disabled={!presetName.trim()}
                className="secondary min-h-10 text-xs disabled:opacity-50"
              >
                <BookmarkPlus size={14} aria-hidden="true" />
                Guardar filtro
              </button>
            </form>
            {presets.length > 0 && (
              <div
                className="mt-2 flex flex-wrap gap-2"
                aria-label="Filtros guardados"
              >
                {presets.map((preset) => (
                  <span
                    key={preset.id}
                    className="inline-flex items-center rounded-lg border border-white/10 bg-[#12111a] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => update(preset.filters)}
                      className="min-h-9 px-2.5 text-[#e6e0f5] hover:text-accent"
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar filtro ${preset.name}`}
                      onClick={() => deletePreset(preset.id)}
                      className="min-h-9 border-l border-white/10 px-2 text-rose-300 hover:bg-rose-500/15"
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
