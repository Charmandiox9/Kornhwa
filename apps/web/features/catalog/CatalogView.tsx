import { ArrowRight, Clock3, Compass, Search } from "lucide-react";
import { usePublications } from "./usePublications";
import { LatestRelease } from "./LatestRelease";
import { PublishedCards } from "./PublishedCards";
import { useState } from "react";
export function CatalogView({
  section,
  query,
  clearQuery,
}: {
  section: string;
  query: string;
  clearQuery: () => void;
}) {
  const home = section === "inicio",
    library = section === "biblioteca";
  const [filter, setFilter] = useState(""),
    [statusFilter, setStatusFilter] = useState(""),
    [genreFilter, setGenreFilter] = useState("");
  const catalog = usePublications(section, query, library ? filter : "", {
    genre: library ? genreFilter : undefined,
    status: library ? statusFilter : undefined,
  });
  const featured =
    home && !query && !catalog.failed && !catalog.loading
      ? catalog.rows[0]
      : undefined;
  const filtered = Boolean(
    query.trim() || (library && (filter || genreFilter || statusFilter)),
  );
  return (
    <>
      {featured && <LatestRelease featured={featured} />}{" "}
      <div className="heading">
        <h2>
          {query ? (
            <>
              <Search />
              Resultados
            </>
          ) : section === "biblioteca" ? (
            <>
              <Compass />
              Biblioteca
            </>
          ) : (
            <>
              <Clock3 />
              Últimos capítulos
            </>
          )}
        </h2>
        {home && !query && (
          <a href="#ultimos">
            Ver todos <ArrowRight />
          </a>
        )}
      </div>
      {library && (
        <div className="mb-7 flex flex-wrap items-center gap-[9px] max-[641px]:[&_button]:text-[12px]">
          {["", "Manhwa", "Manhua", "Manga", "Cómic"].map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={filter === f ? "primary" : "secondary"}
            >
              {f || "Todos"}
            </button>
          ))}
          {catalog.genres.length > 0 && (
            <select
              aria-label="Filtrar por género"
              value={genreFilter}
              onChange={(e) => setGenreFilter(e.target.value)}
            >
              <option value="">Todos los géneros</option>
              {catalog.genres.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Filtrar por estado"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Todos los estados</option>
            <option value="ONGOING">En curso</option>
            <option value="COMPLETED">Terminado</option>
            <option value="HIATUS">En pausa</option>
            <option value="CANCELLED">Cancelado</option>
          </select>
        </div>
      )}
      {catalog.loading ? (
        <p role="status">Cargando publicaciones…</p>
      ) : catalog.failed ? (
        <div role="alert">
          No se pudieron cargar las publicaciones.{" "}
          <button className="secondary" onClick={catalog.reload}>
            Reintentar
          </button>
        </div>
      ) : catalog.empty ? (
        <div className="empty" role="status">
          {filtered ? (
            <>
              <p>No encontramos obras con estos filtros.</p>
              <button
                className="secondary"
                onClick={() => {
                  clearQuery();
                  setFilter("");
                  setGenreFilter("");
                  setStatusFilter("");
                }}
              >
                Limpiar filtros
              </button>
            </>
          ) : (
            "Todavía no hay publicaciones."
          )}
        </div>
      ) : (
        <div className="catalog-grid grid grid-cols-6 gap-x-[18px] gap-y-[26px] max-[1121px]:grid-cols-4 max-[911px]:gap-x-3 max-[911px]:gap-y-5 max-[641px]:grid-cols-2">
          <PublishedCards rows={catalog.rows} />
        </div>
      )}
    </>
  );
}
