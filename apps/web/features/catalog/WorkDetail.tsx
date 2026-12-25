"use client";
import { type KeyboardEvent, useEffect, useState } from "react";
import { WorkDetailSkeleton } from "./WorkDetailSkeleton";
import { useWorkLibrary } from "./useWorkLibrary";
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  ChevronDown,
  LibraryBig,
  RotateCcw,
  Settings,
  Share2,
  Star,
  Upload,
  UsersRound,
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
import { fetchJson } from "@/lib/http";

type WorkTab = "info" | "chapters";

const TAB_ORDER: WorkTab[] = ["info", "chapters"];

const TAB_HASH: Record<WorkTab, string> = {
  info: "#ficha-informacion",
  chapters: "#ficha-capitulos",
};

function tabFromHash(hash: string): WorkTab | null {
  if (hash === "#ficha-capitulos") return "chapters";
  if (hash === "#ficha-informacion") return "info";
  return null;
}

function buildAboutText(
  work: WorkSummary,
  typeLabel: string,
  statusLabel: string,
  totalChapters: number,
  ratingAverage?: number | null,
  ratingCount?: number,
): string {
  const parts: string[] = [];
  const genreSlice = work.genres.slice(0, 3).map((g) => g.toLowerCase());
  const genreText =
    genreSlice.length > 1
      ? `${genreSlice.slice(0, -1).join(", ")} y ${genreSlice[genreSlice.length - 1]}`
      : genreSlice[0];

  const introPieces = [
    `${work.title} es un ${typeLabel.toLowerCase()}`,
    work.demography ? work.demography.toLowerCase() : null,
    genreText ? `de ${genreText}` : null,
  ].filter(Boolean);

  parts.push(
    `${introPieces.join(" ")}${statusLabel ? `, ${statusLabel.toLowerCase()}` : ""}.`,
  );

  if (work.author) {
    parts.push(
      work.artist && work.artist !== work.author
        ? `Escrito por ${work.author} e ilustrado por ${work.artist}.`
        : `Su autoría corresponde a ${work.author}.`,
    );
  } else if (work.artist) {
    parts.push(`Ilustrado por ${work.artist}.`);
  }

  if (work.aliases && work.aliases.length > 0) {
    const shown = work.aliases.slice(0, 2).map((a) => `«${a}»`);
    parts.push(`También se conoce como ${shown.join(" y ")}.`);
  }

  if (totalChapters > 0) {
    parts.push(
      `En Kornhwa puedes leer ${totalChapters === 1 ? "su capítulo" : `sus ${totalChapters} capítulos`} en línea en español.`,
    );
  }

  if (ratingCount && ratingCount > 0 && ratingAverage != null) {
    parts.push(
      `Los lectores le dan una media de ${ratingAverage.toFixed(1)} sobre 5 con ${ratingCount} ${ratingCount === 1 ? "voto" : "votos"}.`,
    );
  }

  return parts.join(" ");
}

export function WorkDetail({
  id,
  user = null,
}: {
  id: string;
  user?: LibraryUser | null;
}) {
  const [activeTab, setActiveTab] = useState<WorkTab>("info");
  const [genresExpanded, setGenresExpanded] = useState(false);
  const [heroFavorite, setHeroFavorite] = useState(false);
  const [heroRating, setHeroRating] = useState<number | null>(null);
  const [heroBusy, setHeroBusy] = useState(false);
  const [organizerKey, setOrganizerKey] = useState(0);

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

  const organizerSummary = useResource<{
    favorite: boolean;
    rating?: number | null;
  }>(
    user && work
      ? `/api/library/organizer?workId=${encodeURIComponent(id)}`
      : null,
  );

  useEffect(() => {
    if (organizerSummary.result) {
      setHeroFavorite(organizerSummary.result.favorite);
      setHeroRating(organizerSummary.result.rating ?? null);
    }
  }, [organizerSummary.result]);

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
    setGenresExpanded(false);
    const initialTab = tabFromHash(window.location.hash);
    setActiveTab(initialTab ?? "info");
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

  async function handleToggleFavorite() {
    if (!user || !work) return;
    const prev = heroFavorite;
    setHeroBusy(true);
    setHeroFavorite(!prev);
    try {
      await fetchJson(`/api/library/favorites/${encodeURIComponent(work.id)}`, {
        method: prev ? "DELETE" : "PUT",
      });
      setOrganizerKey((k) => k + 1);
      sileo.success({
        title: !prev ? "Añadido a favoritos" : "Quitado de favoritos",
      });
    } catch {
      setHeroFavorite(prev);
      sileo.error({ title: "No se pudo actualizar favoritos." });
    } finally {
      setHeroBusy(false);
    }
  }

  async function handleHeroRate(score: number) {
    if (!user || !work) return;
    const nextScore = heroRating === score ? null : score;
    const prev = heroRating;
    setHeroBusy(true);
    setHeroRating(nextScore);
    try {
      if (nextScore === null) {
        await fetchJson(`/api/library/ratings/${encodeURIComponent(work.id)}`, {
          method: "DELETE",
        });
      } else {
        await fetchJson(`/api/library/ratings/${encodeURIComponent(work.id)}`, {
          method: "PUT",
          body: JSON.stringify({ score: nextScore }),
        });
      }
      stats.reload();
      setOrganizerKey((k) => k + 1);
    } catch {
      setHeroRating(prev);
      sileo.error({ title: "No se pudo guardar tu valoración." });
    } finally {
      setHeroBusy(false);
    }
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
  const visibleGenres = work
    ? genresExpanded
      ? work.genres
      : work.genres.slice(0, 5)
    : [];
  const hiddenGenresCount = work ? Math.max(0, work.genres.length - 5) : 0;
  const avgRating = stats.result?.ratingAverage ?? null;
  const ratingCount = stats.result?.ratingCount ?? 0;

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
              <div className="work-cover-col">
                <img
                  src={workCover(work)}
                  className="work-portrait"
                  alt={"Portada de " + work.title}
                />

                <div className="work-cover-controls">
                  {user ? (
                    <>
                      <div className="work-status-select-wrap">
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
                              ? "Quitar de lista"
                              : "Guardar"}
                          </option>
                          {COLLECTION_STATUS_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown
                          size={14}
                          className="work-status-chevron"
                          aria-hidden="true"
                        />
                      </div>
                      <button
                        type="button"
                        className={`work-bookmark-btn ${heroFavorite ? "work-bookmark-btn-active" : ""}`}
                        aria-label={
                          heroFavorite
                            ? "Quitar de favoritos"
                            : "Añadir a favoritos"
                        }
                        aria-pressed={heroFavorite}
                        disabled={heroBusy}
                        onClick={() => void handleToggleFavorite()}
                      >
                        <Bookmark
                          size={17}
                          className={heroFavorite ? "fill-current" : undefined}
                          aria-hidden="true"
                        />
                      </button>
                    </>
                  ) : (
                    <a className="work-signin-pill" href="/ingresar">
                      <Bookmark size={15} aria-hidden="true" />
                      Seguir obra
                    </a>
                  )}
                </div>

                <div className="work-hero-stars-row">
                  <div
                    className="work-hero-stars"
                    role="group"
                    aria-label={
                      user
                        ? "Valorar esta obra de 1 a 5 estrellas"
                        : "Valoración media"
                    }
                  >
                    {[1, 2, 3, 4, 5].map((score) => {
                      const active = user
                        ? heroRating !== null && score <= heroRating
                        : avgRating !== null && score <= Math.round(avgRating);
                      return user ? (
                        <button
                          key={score}
                          type="button"
                          disabled={heroBusy}
                          aria-label={`Valorar con ${score} ${score === 1 ? "estrella" : "estrellas"}`}
                          aria-pressed={heroRating === score}
                          onClick={() => void handleHeroRate(score)}
                          className="work-star-btn"
                        >
                          <Star
                            size={15}
                            className={
                              active
                                ? "fill-amber-300 text-amber-300"
                                : "text-white/30"
                            }
                            aria-hidden="true"
                          />
                        </button>
                      ) : (
                        <Star
                          key={score}
                          size={15}
                          className={
                            active
                              ? "fill-amber-300 text-amber-300"
                              : "text-white/25"
                          }
                          aria-hidden="true"
                        />
                      );
                    })}
                  </div>
                  <span className="work-hero-stars-score">
                    <strong>{avgRating != null ? avgRating.toFixed(1) : "—"}</strong>
                    {ratingCount > 0 ? ` (${ratingCount})` : ""}
                  </span>
                </div>
              </div>

              <div className="work-hero-content">
                <h1>{work.title}</h1>

                <div className="work-tag-row">
                  {statusLabel && (
                    <span className="work-pill work-pill-neutral">
                      {statusLabel}
                    </span>
                  )}
                  <span className="work-pill work-pill-accent">
                    {typeLabel}
                  </span>
                  {work.demography && (
                    <span className="work-pill work-pill-neutral">
                      {work.demography}
                    </span>
                  )}
                  {work.releaseYear != null && (
                    <span className="work-pill work-pill-neutral">
                      {work.releaseYear}
                    </span>
                  )}
                  {work.contentRating && (
                    <span className="work-pill work-pill-rating">
                      {work.contentRating}
                    </span>
                  )}
                </div>

                <div className="work-metrics">
                  <span className="work-metric-rating">
                    <Star
                      size={15}
                      className="fill-amber-300 text-amber-300"
                      aria-hidden="true"
                    />
                    <strong>{avgRating != null ? avgRating.toFixed(1) : "0.0"}</strong>
                    {ratingCount > 0 && (
                      <span className="work-metric-muted">({ratingCount})</span>
                    )}
                  </span>
                  {stats.result && (
                    <span>
                      <UsersRound size={15} aria-hidden="true" />
                      {stats.result.followers}
                    </span>
                  )}
                  <span>
                    <LibraryBig size={15} aria-hidden="true" />
                    {totalChapters} cap.
                  </span>
                </div>

                {work.genres.length > 0 && (
                  <div className="work-hero-genres" aria-label="Géneros">
                    {visibleGenres.map((genre) => (
                      <a
                        href={"/biblioteca?genre=" + encodeURIComponent(genre)}
                        className="work-genre-pill"
                        key={genre}
                      >
                        {genre}
                      </a>
                    ))}
                    {hiddenGenresCount > 0 && !genresExpanded && (
                      <button
                        type="button"
                        className="work-genre-pill work-genre-more"
                        onClick={() => setGenresExpanded(true)}
                      >
                        +{hiddenGenresCount}
                      </button>
                    )}
                  </div>
                )}

                {work.synopsis && (
                  <p className="work-hero-synopsis line-clamp-3">
                    {work.synopsis}
                  </p>
                )}

                <div className="work-skew-actions">
                  {progressChapter ? (
                    <a
                      className="work-skew-btn work-skew-primary"
                      href={"/leer/" + progressChapter.id}
                    >
                      <span>
                        <BookOpen size={16} aria-hidden="true" />
                        Continuar Cap. {progressChapter.number}
                      </span>
                    </a>
                  ) : (
                    firstChapter && (
                      <a
                        className="work-skew-btn work-skew-primary"
                        href={"/leer/" + firstChapter.id}
                      >
                        <span>
                          <BookOpen size={16} aria-hidden="true" />
                          Continuar Cap. {firstChapter.number}
                        </span>
                      </a>
                    )
                  )}
                  <button
                    type="button"
                    className="work-skew-btn work-skew-ghost"
                    aria-label="Compartir obra"
                    onClick={() => void handleShare()}
                  >
                    <span>
                      <Share2 size={15} aria-hidden="true" />
                      Compartir
                    </span>
                  </button>
                  {isStaff && (
                    <>
                      <a
                        className="work-skew-btn work-skew-outline"
                        href={"/estudio#estudio/" + work.id + "/nuevo-capitulo"}
                      >
                        <span>
                          <Upload size={15} aria-hidden="true" />
                          Subir cap.
                        </span>
                      </a>
                      <a
                        className="work-skew-btn work-skew-outline"
                        href={"/estudio#estudio/" + work.id}
                      >
                        <span>
                          <Settings size={15} aria-hidden="true" />
                          Editar
                        </span>
                      </a>
                    </>
                  )}
                </div>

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
              <span>Información</span>
            </button>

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
              <span>Capítulos</span>
              <span className="work-tab-badge">{totalChapters}</span>
            </a>
          </div>

          <div className="work-body-grid">
            <div className="work-body-main">
              <div
                id="panel-info"
                role="tabpanel"
                aria-labelledby="tab-info"
                hidden={activeTab !== "info"}
              >
                <div id="ficha-informacion" className="work-info-panel">
                  {work.synopsis && (
                    <section className="work-section-block">
                      <h2 className="work-section-title">Sinopsis</h2>
                      <p className="work-section-text">{work.synopsis}</p>
                    </section>
                  )}

                  <section className="work-section-block">
                    <h2 className="work-section-title">Sobre {work.title}</h2>
                    <p className="work-section-text">
                      {buildAboutText(
                        work,
                        typeLabel,
                        statusLabel,
                        totalChapters,
                        avgRating,
                        ratingCount,
                      )}
                    </p>
                  </section>

                  {work.genres.length > 0 && (
                    <section className="work-section-block">
                      <h2 className="work-section-title">Géneros</h2>
                      <div className="work-info-genres">
                        {work.genres.map((genre) => (
                          <a
                            key={genre}
                            href={
                              "/biblioteca?genre=" + encodeURIComponent(genre)
                            }
                            className="work-info-genre-pill"
                          >
                            {genre}
                          </a>
                        ))}
                      </div>
                    </section>
                  )}

                  {hasMetadata && (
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
                            <dd className="lib-meta-value">
                              {work.demography}
                            </dd>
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
                            <dd className="lib-meta-value">
                              {work.contentRating}
                            </dd>
                          </div>
                        )}
                        {work.releaseYear != null && (
                          <div className="lib-meta-item">
                            <dt className="lib-meta-label">Año</dt>
                            <dd className="lib-meta-value">
                              {work.releaseYear}
                            </dd>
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
                  )}

                  {user && (
                    <WorkOrganizer
                      key={organizerKey}
                      workId={work.id}
                      onRatingChange={() => {
                        stats.reload();
                        organizerSummary.reload();
                      }}
                    />
                  )}
                </div>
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
                  onMarkReadUpTo={(chapterId) =>
                    void handleMarkReadUpTo(chapterId)
                  }
                />
              </div>
            </div>

            <aside className="work-body-aside" aria-label="Obras relacionadas">
              <RelatedWorks work={work} variant="sidebar" />
            </aside>
          </div>
        </>
      )}
    </>
  );
}
