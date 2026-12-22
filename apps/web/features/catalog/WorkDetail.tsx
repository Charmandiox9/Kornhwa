"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  UsersRound,
  LibraryBig,
  ArrowUpDown,
  BookOpen,
  Check,
  ChevronRight,
  RotateCcw,
  Search,
  Settings,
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

  const stats = useResource<{ followers: number; publishedChapters: number }>(
    workPath && work ? workPath + "/stats" : null,
  );
  const [library, setLibrary] = useState<LibraryWorkState | null>(null);
  const [libraryError, setLibraryError] = useState("");
  const [savingCollection, setSavingCollection] = useState(false);
  const [collectionMessage, setCollectionMessage] = useState("");
  const [collectionError, setCollectionError] = useState("");
  const [togglingChapterIds, setTogglingChapterIds] = useState<string[]>([]);
  const [chapterQuery, setChapterQuery] = useState("");
  const [chapterOrder, setChapterOrder] = useState<"desc" | "asc">("desc");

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
  }, [id, user?.id, loadLibrary]);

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
          collection: prev?.collection ?? null,
          progress: prev?.progress ?? null,
          readChapterIds: nextRead,
        };
      });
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

  const readSet = useMemo(
    () => new Set(library?.readChapterIds ?? []),
    [library?.readChapterIds],
  );

  const filteredChapters = useMemo(() => {
    if (!work) return [];
    const base =
      chapterOrder === "desc" ? [...work.chapters].reverse() : work.chapters;
    const q = chapterQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (c) =>
        c.number.toLowerCase().includes(q) ||
        (c.title ?? "").toLowerCase().includes(q),
    );
  }, [work, chapterOrder, chapterQuery]);

  const progressChapter = useMemo(() => {
    if (!work || (!library?.progress?.chapterId && !readSet.size)) return null;
    const saved = library?.progress?.chapterId
      ? (work.chapters.find((c) => c.id === library.progress?.chapterId) ??
        null)
      : null;
    if (saved && !readSet.has(saved.id)) return saved;
    const nextUnread = work.chapters.find((c) => !readSet.has(c.id)) ?? null;
    return nextUnread ?? saved;
  }, [work, library?.progress?.chapterId, readSet]);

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
                  (work.chapters.at(-1)?.coverUrl || workCover(work)) +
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
                    {work.chapters.length}{" "}
                    {work.chapters.length === 1 ? "capítulo" : "capítulos"}
                  </span>
                  {stats.result && (
                    <span>
                      <UsersRound size={16} />
                      {stats.result.followers}{" "}
                      {stats.result.followers === 1 ? "seguidor" : "seguidores"}
                    </span>
                  )}
                </div>
                {work.aliases && work.aliases.length > 0 && (
                  <p className="lib-aliases">
                    <span className="lib-meta-label">Nombres asociados:</span>{" "}
                    {work.aliases.join(" · ")}
                  </p>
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
                  <div className="work-summary">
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

          {user && (
            <div className="mb-6">
              <WorkOrganizer workId={work.id} />
            </div>
          )}

          <section className="work-chapters" aria-label="Listado de capítulos">
            <div className="lib-chapters-head">
              <div className="flex flex-wrap items-baseline gap-3">
                <h2>
                  Capítulos{" "}
                  <span className="chapter-count">
                    {filteredChapters.length}
                  </span>
                </h2>
                {user && readSet.size > 0 && (
                  <span>
                    {readSet.size} de {work.chapters.length} leídos ·{" "}
                    {Math.max(0, work.chapters.length - readSet.size)}{" "}
                    pendientes
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-h-11 items-center gap-2 rounded-[10px] border border-white/15 bg-[#1b1a23] px-3 text-[13px]">
                  <Search size={15} className="text-[#9e99b0]" />
                  <input
                    type="search"
                    aria-label="Buscar capítulo"
                    placeholder="Buscar capítulo…"
                    value={chapterQuery}
                    onChange={(e) => setChapterQuery(e.target.value)}
                    className="w-36 border-0 bg-transparent outline-none placeholder:text-[#7f7a92] max-[641px]:w-28"
                  />
                </label>
                <button
                  type="button"
                  className="lib-read-toggle"
                  onClick={() =>
                    setChapterOrder((prev) =>
                      prev === "desc" ? "asc" : "desc",
                    )
                  }
                >
                  <ArrowUpDown size={14} />
                  {chapterOrder === "desc" ? "Más recientes" : "Más antiguos"}
                </button>
              </div>
            </div>
            <div className="lib-chapter-list grid">
              {filteredChapters.length === 0 ? (
                <p className="text-[14px] text-[#9e99b0]">
                  No hay capítulos que coincidan con «{chapterQuery}».
                </p>
              ) : (
                filteredChapters.map((c) => {
                  const isRead = readSet.has(c.id);
                  const isToggling = togglingChapterIds.includes(c.id);
                  const chapterCoverSrc = c.coverUrl || workCover(work);
                  return (
                    <div
                      className={`lib-chapter-row${isRead ? " is-read" : ""}`}
                      key={c.id}
                    >
                      <a className="lib-chapter-link" href={"/leer/" + c.id}>
                        <span className="lib-chapter-main">
                          <span className="lib-chapter-thumb">
                            {chapterCoverSrc ? (
                              <img
                                src={chapterCoverSrc}
                                alt=""
                                loading="lazy"
                              />
                            ) : (
                              <BookOpen size={16} aria-hidden="true" />
                            )}
                          </span>
                          <span className="lib-chapter-title min-w-0 wrap-anywhere">
                            Capítulo {c.number}
                            {c.title ? " · " + c.title : ""}
                            {c.publishedAt && (
                              <time
                                className="mt-1 block text-xs font-normal text-muted"
                                dateTime={c.publishedAt}
                              >
                                {new Date(c.publishedAt).toLocaleDateString(
                                  "es",
                                  {
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric",
                                  },
                                )}
                              </time>
                            )}
                          </span>
                        </span>
                        <span className="lib-chapter-meta inline-flex items-center gap-2 flex-none">
                          {isRead && (
                            <span className="lib-read-pill">
                              <Check size={13} />
                              Leído
                            </span>
                          )}
                          <ChevronRight size={18} />
                        </span>
                      </a>
                      {user && work.downloadsEnabled && (
                        <a
                          className="lib-read-toggle"
                          href={
                            "/api/downloads/chapters/" +
                            encodeURIComponent(c.id)
                          }
                          aria-label={`Descargar capítulo ${c.number} en ZIP`}
                        >
                          ZIP
                        </a>
                      )}
                      {user && (
                        <button
                          type="button"
                          className="lib-read-toggle"
                          aria-pressed={isRead}
                          aria-label={
                            isRead
                              ? `Desmarcar capítulo ${c.number} como leído`
                              : `Marcar capítulo ${c.number} como leído`
                          }
                          disabled={isToggling}
                          onClick={() => void handleToggleRead(c.id, isRead)}
                        >
                          {isRead ? "Leído" : "Marcar leído"}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>
          <RelatedWorks work={work} />
        </>
      )}
    </>
  );
}
