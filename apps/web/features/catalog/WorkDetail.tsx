"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  UsersRound,
  LibraryBig,
  BookOpen,
  RotateCcw,
  Settings,
  Share2,
  Star,
  Upload,
} from "lucide-react";
import {
  LibraryUser,
  CollectionStatus,
  WorkSummary,
  LibraryWorkState,
} from "@/features/catalog/types";
import {
  WORK_TYPE_LABELS,
  WORK_STATUS_LABELS,
  COLLECTION_STATUS_LABELS,
  COLLECTION_STATUS_OPTIONS,
} from "@/features/catalog/labels";
import { RelatedWorks } from "./Discovery";
import { WorkChapters } from "./WorkChapters";
import { workCover } from "@/features/catalog/covers";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";
import { useResource } from "@/hooks/useResource";
import { WorkOrganizer } from "@/features/library/WorkOrganizer";

export function WorkDetail({
  id,
  user = null,
}: {
  id: string;
  user?: LibraryUser | null;
}) {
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
  const [library, setLibrary] = useState<LibraryWorkState | null>(null);
  const [readVersion, setReadVersion] = useState(0);
  const [libraryError, setLibraryError] = useState("");
  const [savingCollection, setSavingCollection] = useState(false);
  const [collectionMessage, setCollectionMessage] = useState("");
  const [collectionError, setCollectionError] = useState("");
  const [togglingChapterIds, setTogglingChapterIds] = useState<string[]>([]);

  const loadLibrary = useCallback(
    async (workId: string, signal?: AbortSignal) => {
      setLibraryError("");
      try {
        const data = await fetchJson<LibraryWorkState>(
          `/api/library/works/${encodeURIComponent(workId)}`,
          {},
          signal,
        );
        if (!signal?.aborted) setLibrary(data);
      } catch (error: unknown) {
        if (signal?.aborted) return;
        setLibraryError(
          error instanceof Error
            ? error.message
            : "No se pudo cargar tu estado de seguimiento.",
        );
      }
    },
    [],
  );

  useEffect(() => {
    if (!user?.id || !id) {
      setLibrary(null);
      setLibraryError("");
      setCollectionError("");
      setCollectionMessage("");
      return;
    }
    const controller = new AbortController();
    void loadLibrary(id, controller.signal);
    return () => controller.abort();
  }, [id, user?.id, loadLibrary, readVersion]);

  async function handleCollectionChange(nextValue: string) {
    if (!work || !user) return;
    setCollectionError("");
    setCollectionMessage("");
    setSavingCollection(true);
    try {
      if (!nextValue) {
        await fetchJson<{ removed: boolean }>(
          `/api/library/collection/${encodeURIComponent(work.id)}`,
          { method: "DELETE" },
        );
        setLibrary((prev) => ({
          ...prev,
          collection: null,
          progress: prev?.progress ?? null,
          readChapterIds: prev?.readChapterIds ?? [],
        }));
        setCollectionMessage(
          "Quitado de Mis manhwas. Tu progreso de lectura se conserva.",
        );
        sileo.info({ title: "Quitado de Mis manhwas" });
      } else {
        const status = nextValue as CollectionStatus;
        const saved = await fetchJson<{
          workId: string;
          status: CollectionStatus;
          updatedAt: string;
        }>(`/api/library/collection/${encodeURIComponent(work.id)}`, {
          method: "PUT",
          body: JSON.stringify({ status }),
        });
        setLibrary((prev) => ({
          ...prev,
          collection: { status: saved.status, updatedAt: saved.updatedAt },
          progress: prev?.progress ?? null,
          readChapterIds: prev?.readChapterIds ?? [],
        }));
        const msg = `Guardado en Mis manhwas como «${COLLECTION_STATUS_LABELS[saved.status]}».`;
        setCollectionMessage(msg);
        sileo.success({ title: msg });
      }
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudo guardar el estado en tu lista.";
      setCollectionError(msg);
      sileo.error({ title: msg });
    } finally {
      setSavingCollection(false);
    }
  }

  async function handleToggleRead(chapterId: string, currentlyRead: boolean) {
    if (!user) return;
    setCollectionError("");
    setTogglingChapterIds((prev) =>
      prev.includes(chapterId) ? prev : [...prev, chapterId],
    );
    try {
      const response = await fetchJson<{ chapterId: string; read: boolean }>(
        `/api/library/read/${encodeURIComponent(chapterId)}`,
        { method: currentlyRead ? "DELETE" : "POST" },
      );
      setLibrary((prev) => {
        const existing = prev?.readChapterIds ?? [];
        const nextRead = response.read
          ? Array.from(new Set([...existing, chapterId]))
          : existing.filter((entry) => entry !== chapterId);
        return {
          ...prev,
          collection: prev?.collection ?? null,
          progress: prev?.progress ?? null,
          readChapterIds: nextRead,
        };
      });
      setReadVersion((version) => version + 1);
      sileo.success({
        title: response.read
          ? "Capítulo marcado como leído"
          : "Capítulo desmarcado",
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el estado del capítulo.";
      setCollectionError(msg);
      sileo.error({ title: msg });
    } finally {
      setTogglingChapterIds((prev) =>
        prev.filter((item) => item !== chapterId),
      );
    }
  }

  async function handleMarkReadUpTo(chapterId: string) {
    if (!user) return;
    setCollectionError("");
    setTogglingChapterIds((prev) =>
      prev.includes(chapterId) ? prev : [...prev, chapterId],
    );
    try {
      const response = await fetchJson<{
        workId: string;
        chapterIds: string[];
        markedCount: number;
      }>(`/api/library/read-up-to/${encodeURIComponent(chapterId)}`, {
        method: "POST",
      });
      setLibrary((prev) => ({
        ...prev,
        collection: prev?.collection ?? null,
        progress: prev?.progress ?? null,
        readChapterIds: Array.from(
          new Set([...(prev?.readChapterIds ?? []), ...response.chapterIds]),
        ),
      }));
      setReadVersion((version) => version + 1);
      sileo.success({
        title: `Marcados ${response.markedCount} capítulos como leídos`,
      });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudieron marcar los capítulos.";
      setCollectionError(msg);
      sileo.error({ title: msg });
    } finally {
      setTogglingChapterIds((prev) =>
        prev.filter((item) => item !== chapterId),
      );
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

  const readSet = useMemo(
    () => new Set(library?.readChapterIds ?? []),
    [library?.readChapterIds],
  );

  const progressChapter = useMemo(() => {
    if (!work || (!library?.progress?.chapterId && !readSet.size)) return null;
    const saved =
      library?.savedChapter === undefined
        ? work.chapters.find((c) => c.id === library?.progress?.chapterId)
        : library.savedChapter;
    if (saved && !readSet.has(saved.id)) return saved;
    const nextUnread =
      library?.nextUnreadChapter === undefined
        ? work.chapters.find((c) => !readSet.has(c.id))
        : library.nextUnreadChapter;
    return nextUnread ?? saved;
  }, [work, library, readSet]);

  const chapterCount = work?.chapterCount ?? work?.chapters.length ?? 0;
  const firstChapter = work?.chapters[0] ?? null;
  const currentCollectionStatus = library?.collection?.status ?? "";
  const typeLabel = work ? (WORK_TYPE_LABELS[work.type] ?? work.type) : "";
  const statusLabel = work?.status
    ? (WORK_STATUS_LABELS[work.status] ?? work.status)
    : "";

  return (
    <>
      <a href="/biblioteca" className="back">
        <ArrowLeft />
        Biblioteca
      </a>
      {loading ? (
        <p>Cargando…</p>
      ) : failed ? (
        <div className="lib-state-box">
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
              <div className="lib-detail-body">
                <div className="lib-badges flex flex-wrap gap-2 mb-1.5">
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
                <div className="work-metrics">
                  <span>
                    <LibraryBig size={16} />
                    {chapterCount}{" "}
                    {chapterCount === 1 ? "capítulo" : "capítulos"}
                  </span>
                  {stats.result && (
                    <span>
                      <UsersRound size={16} />
                      {stats.result.followers}{" "}
                      {stats.result.followers === 1 ? "seguidor" : "seguidores"}
                    </span>
                  )}
                  {stats.result &&
                    (stats.result.ratingCount ?? 0) > 0 &&
                    stats.result.ratingAverage != null && (
                      <span>
                        <Star
                          size={16}
                          className="fill-amber-300 text-amber-300"
                          aria-hidden="true"
                        />
                        {stats.result.ratingAverage.toFixed(1)} (
                        {stats.result.ratingCount})
                      </span>
                    )}
                </div>
                {work.aliases && work.aliases.length > 0 && (
                  <details className="lib-aliases group mt-1">
                    <summary className="cursor-pointer select-none text-xs font-medium text-[#b8b2cc] hover:text-white">
                      Títulos alternativos ({work.aliases.length})
                    </summary>
                    <p className="mt-1.5 text-xs text-[#cfc9e0]">
                      {work.aliases.join(" · ")}
                    </p>
                  </details>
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
                {work.synopsis && (
                  <div id="ficha-sinopsis" className="work-summary">
                    <p>{work.synopsis}</p>
                  </div>
                )}
                <div className="actions">
                  {progressChapter ? (
                    <a className="primary" href={"/leer/" + progressChapter.id}>
                      <BookOpen />
                      Continuar Cap. {progressChapter.number}
                    </a>
                  ) : (
                    firstChapter && (
                      <a className="primary" href={"/leer/" + firstChapter.id}>
                        <BookOpen />
                        Empezar a leer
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
                            : "Guardar en mi lista"}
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
                      Inicia sesión para seguir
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
                  {user?.roles?.some(
                    (role) => role === "ADMIN" || role === "PUBLISHER",
                  ) && (
                    <>
                      <a
                        className="secondary"
                        href={"/estudio#estudio/" + work.id + "/nuevo-capitulo"}
                      >
                        <Upload size={16} />
                        Subir capítulo
                      </a>
                      <a
                        className="secondary"
                        href={"/estudio#estudio/" + work.id}
                      >
                        <Settings size={16} />
                        Editar obra
                      </a>
                    </>
                  )}
                </div>
                {(work.author ||
                  work.artist ||
                  work.demography ||
                  work.category ||
                  work.contentRating ||
                  work.releaseYear != null) && (
                  <dl id="ficha-informacion" className="lib-meta-grid">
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

          <nav
            aria-label="Secciones de la ficha"
            className="mb-5 flex flex-wrap gap-2 border-b border-white/10 pb-3 text-sm"
          >
            {work.synopsis && (
              <a
                href="#ficha-sinopsis"
                className="rounded-lg px-3 py-2 text-[#cbc5dc] hover:bg-white/5 hover:text-white"
              >
                Sinopsis
              </a>
            )}
            <a
              href="#ficha-capitulos"
              className="rounded-lg px-3 py-2 text-[#cbc5dc] hover:bg-white/5 hover:text-white"
            >
              Capítulos
            </a>
            {(work.author ||
              work.artist ||
              work.demography ||
              work.category ||
              work.contentRating ||
              work.releaseYear != null) && (
              <a
                href="#ficha-informacion"
                className="rounded-lg px-3 py-2 text-[#cbc5dc] hover:bg-white/5 hover:text-white"
              >
                Información
              </a>
            )}
            {work.genres.length > 0 && (
              <a
                href="#ficha-similares"
                className="rounded-lg px-3 py-2 text-[#cbc5dc] hover:bg-white/5 hover:text-white"
              >
                Similares
              </a>
            )}
          </nav>

          {user && (
            <div className="mb-6">
              <WorkOrganizer
                workId={work.id}
                onRatingChange={() => stats.reload()}
              />
            </div>
          )}

          <WorkChapters
            work={work}
            totalChapters={stats.result?.publishedChapters ?? chapterCount}
            readSet={readSet}
            lastReadChapterId={library?.progress?.chapterId ?? null}
            togglingChapterIds={togglingChapterIds}
            canReadActions={Boolean(user)}
            onToggleRead={(chapterId, currentlyRead) =>
              void handleToggleRead(chapterId, currentlyRead)
            }
            onMarkReadUpTo={(chapterId) => void handleMarkReadUpTo(chapterId)}
          />
          <div id="ficha-similares">
            <RelatedWorks work={work} />
          </div>
        </>
      )}
    </>
  );
}
