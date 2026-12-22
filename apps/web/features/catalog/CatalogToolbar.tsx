import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { WORK_TYPE_LABELS, WORK_STATUS_LABELS } from "./labels";
import type { useCatalogFilters } from "./useCatalogFilters";
import type { usePublications } from "./usePublications";
export function CatalogToolbar({
  controls,
  catalog,
  filtered,
}: {
  controls: ReturnType<typeof useCatalogFilters>;
  catalog: ReturnType<typeof usePublications>;
  filtered: boolean;
}) {
  const {
    filters: { type, status, genre, sort },
    update,
    reset,
  } = controls;
  const { genres, loading, failed, total } = catalog;
  const [expanded, setExpanded] = useState(false);
  const hasRows = catalog.rows.length > 0;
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
        {genre || sort || status
          ? " · " + [genre, sort, status].filter(Boolean).length
          : ""}
      </button>{" "}
      <div
        id="catalog-options"
        className={`flex flex-wrap items-center gap-2 max-[641px]:order-last max-[641px]:w-full max-[641px]:grid-cols-2 ${expanded ? "max-[641px]:grid" : "max-[641px]:hidden"}`}
      >
        <Select
          className="min-w-0 min-[641px]:w-auto max-[641px]:px-2 max-[641px]:text-xs"
          aria-label="Filtrar por género"
          value={genre}
          onChange={(e) => update({ genre: e.target.value })}
        >
          <option value="">Todos los géneros</option>
          {Array.from(new Set([...genres, ...(genre ? [genre] : [])])).map(
            (g) => (
              <option key={g}>{g}</option>
            ),
          )}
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
          <option value="new">Recién agregadas</option>
          <option value="title">Título A–Z</option>
        </Select>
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
    </section>
  );
}
