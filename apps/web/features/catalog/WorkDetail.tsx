"use client";
import { type KeyboardEvent, useEffect, useState } from "react";
import { WorkDetailSkeleton } from "./WorkDetailSkeleton";
import { useWorkLibrary } from "./useWorkLibrary";
import {
  ArrowLeft,
  UsersRound,
  LibraryBig,
  BookOpen,
  Info,
  RotateCcw,
  Settings,
  Share2,
  Sparkles,
  Star,
  Upload,
} from "lucide-react";
import { LibraryUser, WorkSummary } from "@/features/catalog/types";
import {
  WORK_TYPE_LABELS,
  WORK_STATUS_LABELS,
  COLLECTION_STATUS_OPTIONS,
} from "@/features/catalog/labels";
import { RelatedWorks } from "./Discovery";
import { WorkChapters } from "./WorkChapters";
import { workCover } from "@/features/catalog/covers";
import { sileo } from "sileo";
import { useResource } from "@/hooks/useResource";
import { WorkOrganizer } from "@/features/library/WorkOrganizer";

type WorkTab = "chapters" | "info" | "related";

const TAB_ORDER: WorkTab[] = ["chapters", "info", "related"];

const TAB_HASH: Record<WorkTab, string> = {
  chapters: "#ficha-capitulos",
  info: "#ficha-informacion",
  related: "#ficha-similares",
};

function tabFromHash(hash: string): WorkTab | null {
  if (hash === "#ficha-informacion") return "info";
  if (hash === "#ficha-similares") return "related";
  if (hash === "#ficha-capitulos") return "chapters";
  return null;
}

export function WorkDetail({
  id,
  user = null,
}: {
  id: string;
  user?: LibraryUser | null;
}) {
  const [activeTab, setActiveTab] = useState<WorkTab>("chapters");
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);

  const workPath = id ? `/api/catalog/works/${encodeURIComponent(id)}` : null;
  const {
    result: work,
    loading,
    failed,
    errorStatus,
    errorMessage,
    reload,
  } = useResource<WorkSummary>(workPath);

  const stats = useResource<{
    followers: number;
    publishedChapters: number;
    ratingAverage?: number | null;
    ratingCount?: number;
  }>(workPath && work ? workPath + "/stats" : null);
  const {
    library,
    libraryError,
    savingCollection,
    collectionMessage,
    collectionError,
    togglingChapterIds,
    readSet,
    progressChapter,
    loadLibrary,
    handleCollectionChange,
    handleToggleRead,
    handleMarkReadUpTo,
  } = useWorkLibrary(id, user, work);

  useEffect(() => {
    setSynopsisExpanded(false);
    const initialTab = tabFromHash(window.location.hash);
    setActiveTab(initialTab ?? "chapters");
  }, [id]);

  useEffect(() => {
    function handleHashChange() {
      const next = tabFromHash(window.location.hash);
      if (next) setActiveTab(next);
    }
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  function selectTab(tab: WorkTab, updateHash = true) {
    setActiveTab(tab);
    if (updateHash && typeof window !== "undefined") {
      const targetHash = TAB_HASH[tab];
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, "", targetHash);
      }
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLElement>, tab: WorkTab) {
    const idx = TAB_ORDER.indexOf(tab);
    let nextTab: WorkTab | null = null;
    if (event.key === "ArrowRight") {
      nextTab = TAB_ORDER[(idx + 1) % TAB_ORDER.length];
    } else if (event.key === "ArrowLeft") {
      nextTab = TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length];
    } else if (event.key === "Home") {
      nextTab = TAB_ORDER[0];
    } else if (event.key === "End") {
      nextTab = TAB_ORDER[TAB_ORDER.length - 1];
    }
    if (!nextTab) return;
    event.preventDefault();
    selectTab(nextTab);
    document.getElementById(`tab-${nextTab}`)?.focus();
  }

  async function handleShare() {
    if (!work) return;
    const shareUrl = window.location.href;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: work.title, url: shareUrl });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        sileo.success({ title: "Enlace copiado al portapapeles" });
        return;
      }
      sileo.info({ title: shareUrl });
    } catch (error: unknown) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      sileo.error({ title: "No se pudo compartir el enlace." });
    }
  }

  const chapterCount = work?.chapterCount ?? work?.chapters.length ?? 0;
  const totalChapters = stats.result?.publishedChapters ?? chapterCount;
  const firstChapter = work?.chapters[0] ?? null;
  const currentCollectionStatus = library?.collection?.status ?? "";
  const typeLabel = work ? (WORK_TYPE_LABELS[work.type] ?? work.type) : "";
  const statusLabel = work?.status
    ? (WORK_STATUS_LABELS[work.status] ?? work.status)
    : "";
  const hasLongSynopsis = Boolean(work?.synopsis && work.synopsis.length > 180);
  const hasMetadata = Boolean(
    work &&
    (work.author ||
      work.artist ||
      work.demography ||
      work.category ||
      work.contentRating ||
      work.releaseYear != null ||
      (work.aliases && work.aliases.length > 0)),
  );
  const isStaff = Boolean(
    user?.roles?.some((role) => role === "ADMIN" || role === "PUBLISHER"),
  );

  return (
    <>
      <a href="/biblioteca" className="back">
        <ArrowLeft />
        Biblioteca
      </a>
      {loading ? (
        <WorkDetailSkeleton />
      ) : failed ? (
        <div role="alert" className="lib-state-box">
          <p>
            {errorStatus === 404
              ? errorMessage || "Esta obra no está disponible."
              : errorMessage || "No se pudo cargar la obra."}
          </p>
          {errorStatus !== 404 && (
            <button type="button" className="secondary" onClick={reload}>
              <RotateCcw size={16} />
              Reintentar
            </button>
          )}
        </div>
      ) : !work ? (
        <p>Esta obra no está disponible.</p>
      ) : (
        <>
          <section className="work-intro">
            <div
              className="work-panorama"
              aria-hidden="true"
              style={{
                backgroundImage:
                  "url(" +
                  (work.latestChapterCoverUrl || workCover(work)) +
                  ")",
              }}
            />
            <div className="work-layout">
              <img
                src={workCover(work)}
                className="work-portrait"
                alt={"Portada de " + work.title}
              />
              <div className="work-hero-meta">
                <div className="lib-badges flex flex-wrap gap-1.5">
                  <span className="lib-badge">{typeLabel}</span>
                  {work.demography && (
                    <span className="lib-badge lib-badge-demography">
                      {work.demography}
                    </span>
                  )}
                  {statusLabel && (
                    <span className="lib-badge lib-badge-status">
                      {statusLabel}
                    </span>
                  )}
                  {work.contentRating && (
                    <span className="lib-badge lib-badge-rating">
                      {work.contentRating}
                    </span>
                  )}
                </div>
                <h1>{work.title}</h1>
                {work.author && (
                  <p className="work-hero-author">{work.author}</p>
                )}
                <div className="work-metrics">
                  <span>
                    <LibraryBig size={15} aria-hidden="true" />
                    {totalChapters}{" "}
                    {totalChapters === 1 ? "capítulo" : "capítulos"}
                  </span>
                  {stats.result && (
                    <span>
                      <UsersRound size={15} aria-hidden="true" />
                      {stats.result.followers}{" "}
                      {stats.result.followers === 1 ? "seguidor" : "seguidores"}
                    </span>
                  )}
                  {stats.result &&
                    (stats.result.ratingCount ?? 0) > 0 &&
                    stats.result.ratingAverage != null && (
                      <span>
                        <Star
                          size={15}
                          className="fill-amber-300 text-amber-300"
                          aria-hidden="true"
                        />
                        {stats.result.ratingAverage.toFixed(1)} (
                        {stats.result.ratingCount})
                      </span>
                    )}
                </div>
              </div>

              <div className="work-hero-details">
                <div className="actions">
                  {progressChapter ? (
                    <a className="primary" href={"/leer/" + progressChapter.id}>
                      <BookOpen size={17} aria-hidden="true" />
                      Continuar Cap. {progressChapter.number}
                    </a>
                  ) : (
                    firstChapter && (
                      <a className="primary" href={"/leer/" + firstChapter.id}>
                        <BookOpen size={17} aria-hidden="true" />
                        Empezar Cap. {firstChapter.number}
                      </a>
                    )
                  )}
                  {user ? (
                    <div className="lib-collection-control">
                      <select
                        aria-label="Estado en Mis manhwas"
                        value={currentCollectionStatus}
                        disabled={savingCollection}
                        onChange={(e) =>
                          void handleCollectionChange(e.target.value)
                        }
                      >
                        <option value="">
                          {currentCollectionStatus
                            ? "Quitar de mi lista"
                            : "Seguir / Guardar"}
                        </option>
                        {COLLECTION_STATUS_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <a className="secondary" href="/ingresar">
                      Seguir obra
                    </a>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    aria-label="Compartir obra"
                    onClick={() => void handleShare()}
                  >
                    <Share2 size={16} aria-hidden="true" />
                    Compartir
                  </button>
                  {isStaff && (
                    <>
                      <a
                        className="secondary"
                        href={"/estudio#estudio/" + work.id + "/nuevo-capitulo"}
                      >
                        <Upload size={16} aria-hidden="true" />
                        Subir capítulo
                      </a>
                      <a
                        className="secondary"
                        href={"/estudio#estudio/" + work.id}
                      >
                        <Settings size={16} aria-hidden="true" />
                        Editar obra
                      </a>
                    </>
                  )}
                </div>

                {work.synopsis && (
                  <div id="ficha-sinopsis" className="work-summary">
                    <p
                      className={
                        hasLongSynopsis && !synopsisExpanded
                          ? "line-clamp-3"
                          : undefined
                      }
                    >
                      {work.synopsis}
                    </p>
                    {hasLongSynopsis && (
                      <button
                        type="button"
                        className="work-summary-toggle"
                        aria-expanded={synopsisExpanded}
                        onClick={() => setSynopsisExpanded((prev) => !prev)}
                      >
                        {synopsisExpanded ? "Ver menos" : "Ver más"}
                      </button>
                    )}
                  </div>
                )}

                {work.genres.length > 0 && (
                  <div className="lib-genres" aria-label="Géneros">
                    {work.genres.map((genre) => (
                      <a
                        href={"/biblioteca?genre=" + encodeURIComponent(genre)}
                        className="lib-genre-chip"
                        key={genre}
                      >
                        {genre}
                      </a>
                    ))}
                  </div>
                )}

                {collectionMessage && (
                  <p className="lib-hint" role="status">
                    {collectionMessage}
                  </p>
                )}
                {libraryError && (
                  <div className="lib-alert" role="alert">
                    <span>{libraryError}</span>
                    <button
                      type="button"
                      className="lib-inline-btn"
                      onClick={() => void loadLibrary(work.id)}
                    >
                      Reintentar
                    </button>
                  </div>
                )}
                {collectionError && (
                  <div className="lib-alert" role="alert">
                    <span>{collectionError}</span>
                  </div>
                )}
              </div>
            </div>
          </section>

          <div
            role="tablist"
            aria-label="Secciones de la ficha"
            className="work-tabs"
          >
            <a
              id="tab-chapters"
              href="#ficha-capitulos"
              role="tab"
              aria-selected={activeTab === "chapters"}
              aria-controls="panel-chapters"
              tabIndex={activeTab === "chapters" ? 0 : -1}
              className={`work-tab ${activeTab === "chapters" ? "work-tab-active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                selectTab("chapters", true);
              }}
              onKeyDown={(e) => handleTabKeyDown(e, "chapters")}
            >
              <LibraryBig size={16} aria-hidden="true" />
              <span>Capítulos</span>
              <span className="work-tab-badge">{totalChapters}</span>
            </a>

            <button
              id="tab-info"
              type="button"
              role="tab"
              aria-selected={activeTab === "info"}
              aria-controls="panel-info"
              tabIndex={activeTab === "info" ? 0 : -1}
              className={`work-tab ${activeTab === "info" ? "work-tab-active" : ""}`}
              onClick={() => selectTab("info", true)}
              onKeyDown={(e) => handleTabKeyDown(e, "info")}
            >
              <Info size={16} aria-hidden="true" />
              <span>{user ? "Información y listas" : "Información"}</span>
            </button>

            <button
              id="tab-related"
              type="button"
              role="tab"
              aria-selected={activeTab === "related"}
              aria-controls="panel-related"
              tabIndex={activeTab === "related" ? 0 : -1}
              className={`work-tab ${activeTab === "related" ? "work-tab-active" : ""}`}
              onClick={() => selectTab("related", true)}
              onKeyDown={(e) => handleTabKeyDown(e, "related")}
            >
              <Sparkles size={16} aria-hidden="true" />
              <span>Similares</span>
            </button>
          </div>

          <div
            id="panel-chapters"
            role="tabpanel"
            aria-labelledby="tab-chapters"
            hidden={activeTab !== "chapters"}
          >
            <WorkChapters
              work={work}
              totalChapters={totalChapters}
              readSet={readSet}
              lastReadChapterId={library?.progress?.chapterId ?? null}
              togglingChapterIds={togglingChapterIds}
              canReadActions={Boolean(user)}
              onToggleRead={(chapterId, currentlyRead) =>
                void handleToggleRead(chapterId, currentlyRead)
              }
              onMarkReadUpTo={(chapterId) => void handleMarkReadUpTo(chapterId)}
            />
          </div>

          <div
            id="panel-info"
            role="tabpanel"
            aria-labelledby="tab-info"
            hidden={activeTab !== "info"}
          >
            <div id="ficha-informacion" className="work-info-panel">
              {hasMetadata ? (
                <section className="work-info-card">
                  <h2>Ficha técnica</h2>
                  <dl className="lib-meta-grid">
                    {work.author && (
                      <div className="lib-meta-item">
                        <dt className="lib-meta-label">Autoría</dt>
                        <dd className="lib-meta-value">{work.author}</dd>
                      </div>
                    )}
                    {work.artist && (
                      <div className="lib-meta-item">
                        <dt className="lib-meta-label">Ilustrador</dt>
                        <dd className="lib-meta-value">{work.artist}</dd>
                      </div>
                    )}
                    {work.demography && (
                      <div className="lib-meta-item">
                        <dt className="lib-meta-label">Demografía</dt>
                        <dd className="lib-meta-value">{work.demography}</dd>
                      </div>
                    )}
                    {work.category && (
                      <div className="lib-meta-item">
                        <dt className="lib-meta-label">Categoría</dt>
                        <dd className="lib-meta-value">{work.category}</dd>
                      </div>
                    )}
                    {work.contentRating && (
                      <div className="lib-meta-item">
                        <dt className="lib-meta-label">Clasificación</dt>
                        <dd className="lib-meta-value">{work.contentRating}</dd>
                      </div>
                    )}
                    {work.releaseYear != null && (
                      <div className="lib-meta-item">
                        <dt className="lib-meta-label">Año</dt>
                        <dd className="lib-meta-value">{work.releaseYear}</dd>
                      </div>
                    )}
                  </dl>
                  {work.aliases && work.aliases.length > 0 && (
                    <div className="work-info-aliases">
                      <span className="lib-meta-label">
                        Títulos alternativos ({work.aliases.length})
                      </span>
                      <p>{work.aliases.join(" · ")}</p>
                    </div>
                  )}
                </section>
              ) : (
                !user && (
                  <p className="lib-hint">
                    No hay metadatos adicionales registrados para esta obra.
                  </p>
                )
              )}

              {user && (
                <WorkOrganizer
                  workId={work.id}
                  onRatingChange={() => stats.reload()}
                />
              )}
            </div>
          </div>

          <div
            id="panel-related"
            role="tabpanel"
            aria-labelledby="tab-related"
            hidden={activeTab !== "related"}
          >
            <div id="ficha-similares">
              <RelatedWorks work={work} />
            </div>
          </div>
        </>
      )}
    </>
  );
}
