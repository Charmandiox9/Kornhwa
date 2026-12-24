import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Download,
  Image as ImageIcon,
  LayoutGrid,
  LoaderCircle,
  Pause,
  Pencil,
  Plus,
  Search,
  Table2,
} from "lucide-react";
import {
  stateLabel,
  workTypeLabel,
  WORK_STATUS_FILTER_OPTIONS,
  appendCacheBust,
  workStatusTone,
  getWorkJobSummary,
  formatPublishedChaptersSummary,
} from "./presentation";
import { type PublisherModel, type StudioWorkSort } from "./useStudio";

const PAGE_STEP = 24;

export function Dashboard({ model }: { model: PublisherModel }) {
  const {
    works,
    setWithdrawTarget,
    coverBust,
    searchQuery,
    setSearchQuery,
    filterFormat,
    setFilterFormat,
    filterDemography,
    setFilterDemography,
    filterStatus,
    setFilterStatus,
    workSort,
    setWorkSort,
    viewMode,
    setViewMode,
    demographyFilterOptions,
    filteredWorks,
    hasActiveFilters,
    clearFilters,
    openWorkWorkspace,
    openCreateWorkModal,
    openEditWorkModal,
    openImportModal,
  } = model;

  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [searchQuery, filterFormat, filterDemography, filterStatus, workSort]);

  const visibleWorks = filteredWorks.slice(0, visibleCount);
  const hasMore = visibleWorks.length < filteredWorks.length;
  const remainingCount = filteredWorks.length - visibleWorks.length;

  useEffect(() => {
    if (!hasMore) return;
    const el = loadMoreRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) =>
            Math.min(prev + PAGE_STEP, filteredWorks.length),
          );
        }
      },
      { rootMargin: "320px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, filteredWorks.length, viewMode]);
  return (
    <div className="pub-dashboard grid gap-4 min-w-0">
      {works.length === 0 ? (
        <div className="pub-empty-panel">
          <div className="pub-empty-icon">
            <BookOpen size={30} aria-hidden="true" />
          </div>
          <h2>Aún no hay obras en tu estudio</h2>
          <p>
            Crea tu primera obra con su ficha completa y portada, o importa una
            obra y sus capítulos desde ManhwaWeb, MangaDex, Komiwa o SomosTMO.
            También puedes subir capítulos desde PDF, imágenes o archivos .cbz /
            .zip.
          </p>
          <div className="pub-empty-actions flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              className="pub-primary"
              onClick={openCreateWorkModal}
            >
              <Plus size={18} /> Nueva obra
            </button>
            <button
              type="button"
              className="pub-secondary"
              onClick={openImportModal}
            >
              <Download size={16} aria-hidden="true" />
              Importar desde fuentes
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="pub-toolbar" role="search">
            <label className="pub-search-field">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por título, autoría o alias…"
                aria-label="Buscar obras por título, autoría o alias"
              />
            </label>

            <div className="pub-filter-group">
              <select
                aria-label="Filtrar por formato"
                value={filterFormat}
                onChange={(e) => setFilterFormat(e.target.value)}
              >
                <option value="">Todos los formatos</option>
                <option value="MANHWA">Manhwa</option>
                <option value="MANGA">Manga</option>
                <option value="MANHUA">Manhua</option>
                <option value="COMIC">Cómic</option>
              </select>

              <select
                aria-label="Filtrar por demografía"
                value={filterDemography}
                onChange={(e) => setFilterDemography(e.target.value)}
              >
                <option value="">Todas las demografías</option>
                {demographyFilterOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por estado"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="">Todos los estados</option>
                {WORK_STATUS_FILTER_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {stateLabel[st] ?? st}
                  </option>
                ))}
              </select>

              <select
                aria-label="Ordenar obras"
                value={workSort}
                onChange={(e) => setWorkSort(e.target.value as StudioWorkSort)}
              >
                <option value="recent">Actividad reciente</option>
                <option value="title-asc">Nombre (A–Z)</option>
                <option value="title-desc">Nombre (Z–A)</option>
                <option value="year-desc">Año (más reciente)</option>
                <option value="year-asc">Año (más antiguo)</option>
                <option value="chapters-desc">Más capítulos</option>
                <option value="chapters-asc">Menos capítulos</option>
              </select>
            </div>

            <div
              className="pub-view-toggle"
              role="group"
              aria-label="Modo de visualización"
            >
              <button
                type="button"
                className={viewMode === "grid" ? "is-active" : ""}
                aria-pressed={viewMode === "grid"}
                onClick={() => setViewMode("grid")}
              >
                <LayoutGrid size={16} aria-hidden="true" />
                <span>Cuadrícula</span>
              </button>
              <button
                type="button"
                className={viewMode === "table" ? "is-active" : ""}
                aria-pressed={viewMode === "table"}
                onClick={() => setViewMode("table")}
              >
                <Table2 size={16} aria-hidden="true" />
                <span>Tabla</span>
              </button>
            </div>
          </div>

          <div className="pub-results-bar">
            <span>
              {hasMore
                ? `Mostrando ${visibleWorks.length} de ${filteredWorks.length} ${
                    filteredWorks.length === 1 ? "obra" : "obras"
                  }${hasActiveFilters ? ` (${works.length} en total)` : ""}`
                : `Mostrando ${filteredWorks.length} de ${works.length} ${
                    works.length === 1 ? "obra" : "obras"
                  }`}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                className="pub-inline-link"
                onClick={clearFilters}
              >
                Limpiar filtros
              </button>
            )}
          </div>

          {filteredWorks.length === 0 ? (
            <div className="pub-empty-panel">
              <Search size={26} aria-hidden="true" />
              <h2>Sin coincidencias</h2>
              <p>Ninguna obra coincide con tu búsqueda o filtros actuales.</p>
              <button
                type="button"
                className="pub-secondary"
                onClick={clearFilters}
              >
                Restablecer filtros
              </button>
            </div>
          ) : viewMode === "grid" ? (
            <div className="pub-works-grid">
              {visibleWorks.map((w) => {
                const coverSrc = w.coverUrl
                  ? appendCacheBust(w.coverUrl, coverBust[w.id])
                  : null;
                const jobSummary = getWorkJobSummary(w);
                return (
                  <article className="pub-work-card" key={w.id}>
                    <div className="pub-work-card-body flex gap-3.5 min-w-0">
                      <div className="pub-work-card-cover">
                        {coverSrc ? (
                          <img src={coverSrc} alt={`Portada de ${w.title}`} />
                        ) : (
                          <div className="pub-cover-placeholder">
                            <ImageIcon size={22} aria-hidden="true" />
                            <span>Sin portada</span>
                          </div>
                        )}
                      </div>

                      <div className="pub-work-card-info">
                        <div className="pub-work-badges">
                          <span className="pub-status">
                            {workTypeLabel[w.type] ?? w.type}
                          </span>
                          {w.demography && (
                            <span className="pub-status pub-status-accent">
                              {w.demography}
                            </span>
                          )}
                          <span
                            className={`pub-status ${workStatusTone(w.status)}`}
                          >
                            {stateLabel[w.status] ?? w.status}
                          </span>
                        </div>

                        <h2>{w.title}</h2>
                        <p className="pub-work-card-author">
                          {w.author || "Autoría sin especificar"}
                          {w.artist && w.artist !== w.author
                            ? ` · Ilust. ${w.artist}`
                            : ""}
                        </p>

                        {w.aliases && w.aliases.length > 0 && (
                          <p className="pub-work-card-aliases">
                            {w.aliases.join(" · ")}
                          </p>
                        )}

                        <div className="pub-work-card-stats flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="pub-chapters-count text-[12px] font-semibold text-[#ded7ee]">
                            {formatPublishedChaptersSummary(w)}
                          </span>
                          {jobSummary.active > 0 && (
                            <span className="pub-job-pill is-active">
                              <LoaderCircle
                                size={13}
                                className="pub-spin"
                                aria-hidden="true"
                              />
                              {jobSummary.active} en proceso
                            </span>
                          )}
                          {jobSummary.paused > 0 && (
                            <span className="pub-job-pill is-paused">
                              <Pause size={13} aria-hidden="true" />
                              {jobSummary.paused} pausado
                              {jobSummary.paused === 1 ? "" : "s"}
                            </span>
                          )}
                          {jobSummary.failed > 0 && (
                            <span className="pub-job-pill is-failed">
                              <AlertTriangle size={13} aria-hidden="true" />
                              {jobSummary.failed} con error
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="pub-work-card-actions">
                      <button
                        type="button"
                        className="pub-primary"
                        onClick={() => openWorkWorkspace(w.id)}
                      >
                        Gestionar capítulos
                      </button>
                      <button
                        type="button"
                        className="pub-secondary"
                        onClick={() => openEditWorkModal(w)}
                      >
                        <Pencil size={15} aria-hidden="true" />
                        Editar obra
                      </button>
                      {w.status === "WITHDRAWN" ? (
                        <span className="pub-withdrawn-tag">Retirado</span>
                      ) : (
                        !["DRAFT", "WITHDRAWN"].includes(w.status) && (
                          <button
                            type="button"
                            className="pub-secondary danger"
                            onClick={() =>
                              setWithdrawTarget({ kind: "work", work: w })
                            }
                          >
                            Retirar
                          </button>
                        )
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="pub-table-wrap">
              <table className="pub-works-table">
                <thead>
                  <tr>
                    <th scope="col">Obra</th>
                    <th scope="col">Formato / Demografía</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Capítulos</th>
                    <th scope="col">Cola</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleWorks.map((w) => {
                    const coverSrc = w.coverUrl
                      ? appendCacheBust(w.coverUrl, coverBust[w.id])
                      : null;
                    const jobSummary = getWorkJobSummary(w);
                    return (
                      <tr key={w.id}>
                        <td>
                          <div className="pub-table-work">
                            <div className="pub-table-thumb">
                              {coverSrc ? (
                                <img
                                  src={coverSrc}
                                  alt={`Portada de ${w.title}`}
                                />
                              ) : (
                                <ImageIcon size={16} aria-hidden="true" />
                              )}
                            </div>
                            <div className="pub-table-work-text">
                              <strong>{w.title}</strong>
                              <span>
                                {w.author || "Autoría sin especificar"}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="pub-table-badges">
                            <span className="pub-status">
                              {workTypeLabel[w.type] ?? w.type}
                            </span>
                            {w.demography && (
                              <span className="pub-status pub-status-accent">
                                {w.demography}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span
                            className={`pub-status ${workStatusTone(w.status)}`}
                          >
                            {stateLabel[w.status] ?? w.status}
                          </span>
                        </td>
                        <td>
                          <span className="pub-table-chapters whitespace-nowrap text-[#e4ddf4] font-semibold">
                            {formatPublishedChaptersSummary(w)}
                          </span>
                        </td>
                        <td>
                          <div className="pub-table-jobs">
                            {jobSummary.active > 0 && (
                              <span className="pub-job-pill is-active">
                                <LoaderCircle
                                  size={13}
                                  className="pub-spin"
                                  aria-hidden="true"
                                />
                                {jobSummary.active} activo
                                {jobSummary.active === 1 ? "" : "s"}
                              </span>
                            )}
                            {jobSummary.paused > 0 && (
                              <span className="pub-job-pill is-paused">
                                <Pause size={13} aria-hidden="true" />
                                {jobSummary.paused} pausado
                                {jobSummary.paused === 1 ? "" : "s"}
                              </span>
                            )}
                            {jobSummary.failed > 0 && (
                              <span className="pub-job-pill is-failed">
                                <AlertTriangle size={13} aria-hidden="true" />
                                {jobSummary.failed} error
                                {jobSummary.failed === 1 ? "" : "es"}
                              </span>
                            )}
                            {jobSummary.active === 0 &&
                              jobSummary.paused === 0 &&
                              jobSummary.failed === 0 && (
                                <span className="pub-muted-sm">Al día</span>
                              )}
                          </div>
                        </td>
                        <td>
                          <div className="pub-table-actions">
                            <button
                              type="button"
                              className="pub-primary pub-btn-sm"
                              onClick={() => openWorkWorkspace(w.id)}
                            >
                              Gestionar capítulos
                            </button>
                            <button
                              type="button"
                              className="pub-secondary pub-btn-sm"
                              onClick={() => openEditWorkModal(w)}
                            >
                              Editar obra
                            </button>
                            {w.status === "WITHDRAWN" ? (
                              <span className="pub-withdrawn-tag">
                                Retirado
                              </span>
                            ) : (
                              !["DRAFT", "WITHDRAWN"].includes(w.status) && (
                                <button
                                  type="button"
                                  className="pub-secondary danger pub-btn-sm"
                                  onClick={() =>
                                    setWithdrawTarget({
                                      kind: "work",
                                      work: w,
                                    })
                                  }
                                >
                                  Retirar
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {filteredWorks.length > 0 && hasMore && (
            <div ref={loadMoreRef} className="flex justify-center py-4">
              <button
                type="button"
                className="pub-secondary"
                onClick={() =>
                  setVisibleCount((prev) =>
                    Math.min(prev + PAGE_STEP, filteredWorks.length),
                  )
                }
              >
                Mostrar más obras ({remainingCount}{" "}
                {remainingCount === 1 ? "restante" : "restantes"})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
