"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Settings,
  Trash2,
  Upload,
} from "lucide-react";
import "./library.css";

export type LibraryUser = {
  id: string;
  name?: string | null;
  roles?: string[];
};

export type CollectionStatus =
  | "FOLLOWING"
  | "PENDING"
  | "COMPLETED"
  | "ON_HOLD"
  | "DROPPED";

export type WorkType = "MANGA" | "MANHWA" | "MANHUA" | "COMIC";
export type WorkStatus = "ONGOING" | "COMPLETED" | "HIATUS" | "CANCELLED";

export type ChapterSummary = {
  id: string;
  title: string | null;
  number: string;
  publishedAt: string;
  editorialOrder?: number;
};

export type WorkSummary = {
  id: string;
  title: string;
  author: string | null;
  artist?: string | null;
  demography?: string | null;
  category?: string | null;
  contentRating?: string | null;
  releaseYear?: number | null;
  aliases?: string[];
  coverUrl?: string | null;
  synopsis: string;
  type: string;
  status?: string;
  genres: string[];
  downloadsEnabled?: boolean;
  cover: string;
  chapters: ChapterSummary[];
};

export type ReaderPage = {
  id: string;
  stableId?: string;
  width: number;
  height: number;
};

export type ChapterDetail = ChapterSummary & {
  work: { id: string; title: string; type?: string };
  prevChapterId?: string | null;
  nextChapterId?: string | null;
  pages: ReaderPage[];
};

export type ReadingProgress = {
  chapterId: string;
  pageId: string;
  position: string;
  version: number;
  updatedAt: string;
};

export type LibraryWorkState = {
  collection: { status: CollectionStatus; updatedAt: string } | null;
  progress: ReadingProgress | null;
  readChapterIds: string[];
};

export type CollectionEntry = {
  workId: string;
  status: CollectionStatus;
  updatedAt: string;
  work: {
    id: string;
    title: string;
    type: string;
    status: string;
    cover: string | null;
    coverUrl?: string | null;
    latestChapter: {
      id: string;
      number: string;
      title: string | null;
      publishedAt: string;
    } | null;
  };
  chapterCount?: number;
  readCount?: number;
  nextUnreadChapter?: {
    id: string;
    number: string;
    title: string | null;
  } | null;
  progress: ReadingProgress | null;
};

const WORK_TYPE_LABELS: Record<string, string> = {
  MANHWA: "Manhwa",
  MANHUA: "Manhua",
  MANGA: "Manga",
  COMIC: "Cómic",
};

const WORK_STATUS_LABELS: Record<string, string> = {
  ONGOING: "En curso",
  COMPLETED: "Terminado",
  HIATUS: "En pausa",
  CANCELLED: "Cancelado",
};

const COLLECTION_STATUS_LABELS: Record<CollectionStatus, string> = {
  FOLLOWING: "Siguiendo",
  PENDING: "Pendiente",
  COMPLETED: "Terminado",
  ON_HOLD: "En pausa",
  DROPPED: "Abandonado",
};

const COLLECTION_STATUS_OPTIONS: { value: CollectionStatus; label: string }[] = [
  { value: "FOLLOWING", label: "Siguiendo" },
  { value: "PENDING", label: "Pendiente" },
  { value: "COMPLETED", label: "Terminado" },
  { value: "ON_HOLD", label: "En pausa" },
  { value: "DROPPED", label: "Abandonado" },
];

const TYPE_PARAM_BY_FILTER: Record<string, WorkType> = {
  MANHWA: "MANHWA",
  Manhwa: "MANHWA",
  MANHUA: "MANHUA",
  Manhua: "MANHUA",
  MANGA: "MANGA",
  Manga: "MANGA",
  COMIC: "COMIC",
  Cómic: "COMIC",
};

const WORK_STATUS_PARAM_BY_FILTER: Record<string, WorkStatus> = {
  ONGOING: "ONGOING",
  "En curso": "ONGOING",
  COMPLETED: "COMPLETED",
  Terminado: "COMPLETED",
  HIATUS: "HIATUS",
  "En pausa": "HIATUS",
  CANCELLED: "CANCELLED",
  Cancelado: "CANCELLED",
};

const COLLECTION_STATUS_BY_FILTER: Record<string, CollectionStatus> = {
  FOLLOWING: "FOLLOWING",
  Siguiendo: "FOLLOWING",
  PENDING: "PENDING",
  Pendiente: "PENDING",
  COMPLETED: "COMPLETED",
  Terminado: "COMPLETED",
  ON_HOLD: "ON_HOLD",
  "En pausa": "ON_HOLD",
  DROPPED: "DROPPED",
  Abandonado: "DROPPED",
};

function media(id: string) {
  return "/media/pages/" + id;
}

function workCover(w: { coverUrl?: string | null; cover?: string | null }) {
  return w.coverUrl || (w.cover ? media(w.cover) : "");
}

class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    body: Record<string, unknown> = {},
  ) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function fetchJson<T>(
  path: string,
  init: RequestInit = {},
  signal?: AbortSignal,
): Promise<T> {
  const isMutation =
    init.method !== undefined && init.method.toUpperCase() !== "GET";
  const headers = new Headers(init.headers);
  if (isMutation && path.startsWith("/api/library")) {
    headers.set("X-Kornhwa", "library");
  }
  if (
    init.body !== undefined &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });

  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok) {
    const message =
      typeof data.message === "string" && data.message
        ? data.message
        : "No se pudo completar la solicitud.";
    throw new ApiError(response.status, message, data);
  }
  return data as T;
}

function useResource<T>(path: string | null) {
  const [result, setResult] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState(Boolean(path));
  const [failed, setFailed] = useState(false);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [retry, setRetry] = useState(0);

  const reload = useCallback(() => {
    setRetry((i) => i + 1);
  }, []);

  useEffect(() => {
    if (!path) {
      setResult(undefined);
      setLoading(false);
      setFailed(false);
      setErrorStatus(null);
      setErrorMessage("");
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setFailed(false);
    setErrorStatus(null);
    setErrorMessage("");

    fetchJson<T>(path, {}, controller.signal)
      .then((data) => {
        if (!active) return;
        setResult(data);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted) return;
        setFailed(true);
        setLoading(false);
        if (error instanceof ApiError) {
          setErrorStatus(error.status);
          setErrorMessage(error.message);
        } else {
          setErrorStatus(null);
          setErrorMessage("No se pudo cargar la información.");
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [path, retry]);

  return { result, loading, failed, errorStatus, errorMessage, reload };
}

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
  const mappedType = !trimmedQuery ? TYPE_PARAM_BY_FILTER[filter] : undefined;
  const mappedGenre = !trimmedQuery ? extra?.genre?.trim() : undefined;
  const mappedStatus = !trimmedQuery && extra?.status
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

  const resource = useResource<WorkSummary[]>(catalogPath);
  const genresResource = useGenres();
  const { result = [], reload, loading, failed } = resource;

  useEffect(() => {
    if (
      section === "inicio" ||
      section === "biblioteca" ||
      section === "ultimos"
    ) {
      reload();
    }
  }, [section, reload]);

  const rows = useMemo(() => {
    const lowerQuery = trimmedQuery.toLowerCase();
    return result
      .filter((w) => {
        if (lowerQuery) {
          return (
            w.title.toLowerCase().includes(lowerQuery) ||
            (w.author ? w.author.toLowerCase().includes(lowerQuery) : false) ||
            (w.artist ? w.artist.toLowerCase().includes(lowerQuery) : false) ||
            (w.aliases?.some((a) => a.toLowerCase().includes(lowerQuery)) ??
              false)
          );
        }
        if (mappedType && w.type !== mappedType) return false;
        if (mappedGenre && !w.genres.includes(mappedGenre)) return false;
        if (mappedStatus && w.status && w.status !== mappedStatus) return false;
        return true;
      })
      .flatMap((w) => {
        const latest = [...w.chapters].sort((a, b) =>
          b.publishedAt.localeCompare(a.publishedAt),
        );
        return (
          section === "ultimos" && !trimmedQuery ? latest : latest.slice(0, 1)
        ).map((c) => ({ w, c }));
      })
      .sort((a, b) => b.c.publishedAt.localeCompare(a.c.publishedAt));
  }, [result, trimmedQuery, mappedType, mappedGenre, mappedStatus, section]);

  const empty = !loading && !failed && rows.length === 0;

  return {
    rows,
    genres: genresResource.genres,
    empty,
    ...resource,
  };
}

export function PublishedCards({
  rows,
}: {
  rows: ReturnType<typeof usePublications>["rows"];
}) {
  return rows.map(({ w, c }) => {
    const typeLabel = WORK_TYPE_LABELS[w.type] ?? w.type;
    const statusLabel = w.status ? WORK_STATUS_LABELS[w.status] : undefined;
    return (
      <article key={c.id}>
        <a className="cover" href={"#serie/" + w.id}>
          <img loading="lazy" src={workCover(w)} alt={w.title} />
          <span className="lib-card-type">{typeLabel}</span>
          {w.demography && (
            <span className="lib-card-demography">{w.demography}</span>
          )}
          {statusLabel && (
            <span className="lib-card-status">{statusLabel}</span>
          )}
        </a>
        <a className="title" href={"#serie/" + w.id}>
          {w.title}
        </a>
        <a className="chapter" href={"#publicado/" + c.id}>
          Capítulo {c.number}
          <ChevronRight />
        </a>
      </article>
    );
  });
}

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

  const [library, setLibrary] = useState<LibraryWorkState | null>(null);
  const [libraryError, setLibraryError] = useState("");
  const [savingCollection, setSavingCollection] = useState(false);
  const [collectionMessage, setCollectionMessage] = useState("");
  const [collectionError, setCollectionError] = useState("");
  const [togglingChapterIds, setTogglingChapterIds] = useState<string[]>([]);

  const loadLibrary = useCallback(async (workId: string, signal?: AbortSignal) => {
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
  }, []);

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
        setCollectionMessage(
          `Guardado en Mis manhwas como «${COLLECTION_STATUS_LABELS[saved.status]}».`,
        );
      }
    } catch (error: unknown) {
      setCollectionError(
        error instanceof Error
          ? error.message
          : "No se pudo guardar el estado en tu lista.",
      );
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
    } catch (error: unknown) {
      setCollectionError(
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el estado del capítulo.",
      );
    } finally {
      setTogglingChapterIds((prev) => prev.filter((item) => item !== chapterId));
    }
  }

  const readSet = useMemo(
    () => new Set(library?.readChapterIds ?? []),
    [library?.readChapterIds],
  );

  const progressChapter = useMemo(() => {
    if (!work) return null;
    const saved = library?.progress?.chapterId
      ? work.chapters.find((c) => c.id === library.progress?.chapterId) ?? null
      : null;
    if (saved && !readSet.has(saved.id)) return saved;
    const nextUnread = work.chapters.find((c) => !readSet.has(c.id)) ?? null;
    return nextUnread ?? saved;
  }, [work, library?.progress?.chapterId, readSet]);

  const firstChapter = work?.chapters[0] ?? null;
  const currentCollectionStatus = library?.collection?.status ?? "";
  const typeLabel = work ? WORK_TYPE_LABELS[work.type] ?? work.type : "";
  const statusLabel = work?.status
    ? WORK_STATUS_LABELS[work.status] ?? work.status
    : "";

  return (
    <>
      <a href="#biblioteca" className="back">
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
          <section className="detail lib-detail">
            <img src={workCover(work)} alt={`Portada de ${work.title}`} />
            <div className="lib-detail-body">
              <div className="lib-badges">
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
              {work.aliases && work.aliases.length > 0 && (
                <p className="lib-aliases">
                  <span className="lib-meta-label">Nombres asociados:</span>{" "}
                  {work.aliases.join(" · ")}
                </p>
              )}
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
              {work.genres.length > 0 && (
                <div className="lib-genres" aria-label="Géneros">
                  {work.genres.map((genre) => (
                    <span className="lib-genre-chip" key={genre}>
                      {genre}
                    </span>
                  ))}
                </div>
              )}
              <p>{work.synopsis}</p>
              <div className="actions">
                {progressChapter ? (
                  <a
                    className="primary"
                    href={"#publicado/" + progressChapter.id}
                  >
                    <BookOpen />
                    Continuar Cap. {progressChapter.number}
                  </a>
                ) : (
                  firstChapter && (
                    <a
                      className="primary"
                      href={"#publicado/" + firstChapter.id}
                    >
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
                      onChange={(e) => void handleCollectionChange(e.target.value)}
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
                      href={"#estudio/" + work.id + "/nuevo-capitulo"}
                    >
                      <Upload size={16} />
                      Subir capítulo
                    </a>
                    <a className="secondary" href={"#estudio/" + work.id}>
                      <Settings size={16} />
                      Editar obra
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
          </section>

          <div className="lib-chapters-head">
            <h2>Capítulos</h2>
            {user && readSet.size > 0 && (
              <span>
                {readSet.size} de {work.chapters.length} leídos
              </span>
            )}
          </div>
          <div className="lib-chapter-list">
            {[...work.chapters].reverse().map((c) => {
              const isRead = readSet.has(c.id);
              const isToggling = togglingChapterIds.includes(c.id);
              return (
                <div
                  className={`lib-chapter-row${isRead ? " is-read" : ""}`}
                  key={c.id}
                >
                  <a className="lib-chapter-link" href={"#publicado/" + c.id}>
                    <span className="lib-chapter-title">
                      Capítulo {c.number}
                      {c.title ? " · " + c.title : ""}
                    </span>
                    <span className="lib-chapter-meta">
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
                      href={"/api/downloads/chapters/" + encodeURIComponent(c.id)}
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
            })}
          </div>
        </>
      )}
    </>
  );
}

function Panel({
  page,
  index,
}: {
  page: ReaderPage;
  index: number;
}) {
  const [error, setError] = useState(false);
  return error ? (
    <button
      type="button"
      className="secondary lib-reader-page-retry"
      onClick={() => setError(false)}
    >
      Reintentar página {index + 1}
    </button>
  ) : (
    <img
      loading={index ? "lazy" : "eager"}
      src={media(page.id)}
      alt={"Página " + (index + 1)}
      width={page.width}
      height={page.height}
      style={{ height: "auto" }}
      onError={() => setError(true)}
    />
  );
}

export function PublishedReader({
  id,
  user = null,
}: {
  id: string;
  user?: LibraryUser | null;
}) {
  const chapterPath = id
    ? "/api/catalog/chapters/" + encodeURIComponent(id)
    : null;
  const {
    result,
    loading,
    failed,
    errorMessage,
    reload,
  } = useResource<ChapterDetail>(chapterPath);

  const [index, setIndex] = useState(0);
  const [single, setSingle] = useState(false);
  const [library, setLibrary] = useState<LibraryWorkState | null>(null);
  const [libraryReady, setLibraryReady] = useState(false);
  const [resumeNotice, setResumeNotice] = useState("");
  const [conflictState, setConflictState] = useState<{
    message: string;
    pageIndex: number | null;
  } | null>(null);
  const [progressError, setProgressError] = useState("");
  const [markingRead, setMarkingRead] = useState(false);

  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const singleRef = useRef(single);
  const activeContinuousIndexRef = useRef(0);
  const versionRef = useRef(0);
  const lastSavedStableIdRef = useRef<string | null>(null);
  const savingProgressRef = useRef(false);
  const queuedPageIndexRef = useRef<number | null>(null);
  const scrollDebounceRef = useRef<number | null>(null);
  const resumedChapterRef = useRef<string | null>(null);
  const autoMarkedReadRef = useRef<string | null>(null);
  const isReadRef = useRef(false);

  singleRef.current = single;

  const isRead = Boolean(
    result && library?.readChapterIds.includes(result.id),
  );
  isReadRef.current = isRead;

  useEffect(() => {
    setIndex(0);
    setResumeNotice("");
    setConflictState(null);
    setProgressError("");
    activeContinuousIndexRef.current = 0;
    lastSavedStableIdRef.current = null;
    queuedPageIndexRef.current = null;
    resumedChapterRef.current = null;
    autoMarkedReadRef.current = null;
    if (scrollDebounceRef.current !== null) {
      window.clearTimeout(scrollDebounceRef.current);
      scrollDebounceRef.current = null;
    }
  }, [id]);

  const workId = result?.work.id ?? "";

  useEffect(() => {
    if (!user?.id || !workId) {
      setLibrary(null);
      setLibraryReady(false);
      versionRef.current = 0;
      return;
    }
    const controller = new AbortController();
    setLibraryReady(false);
    fetchJson<LibraryWorkState>(
      `/api/library/works/${encodeURIComponent(workId)}`,
      {},
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setLibrary(data);
        versionRef.current = data.progress?.version ?? 0;
        setLibraryReady(true);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLibraryReady(true);
      });
    return () => controller.abort();
  }, [user?.id, workId]);

  const scrollToContinuousPage = useCallback((targetIndex: number) => {
    window.requestAnimationFrame(() => {
      const target = pageRefs.current[targetIndex];
      if (!target) return;
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      target.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "start",
      });
    });
  }, []);

  // Apply resume once chapter and library state are both loaded
  useEffect(() => {
    if (!result || !user?.id || !libraryReady) return;
    if (resumedChapterRef.current === result.id) return;
    resumedChapterRef.current = result.id;

    const saved = library?.progress;
    if (!saved || saved.chapterId !== result.id) return;
    const matchIndex = result.pages.findIndex(
      (page) => page.stableId && page.stableId === saved.pageId,
    );
    if (matchIndex < 0) return;

    lastSavedStableIdRef.current = result.pages[matchIndex]?.stableId ?? null;
    if (matchIndex > 0) {
      setIndex(matchIndex);
      activeContinuousIndexRef.current = matchIndex;
      setResumeNotice(`Retomaste en página ${matchIndex + 1}`);
      if (!singleRef.current) {
        scrollToContinuousPage(matchIndex);
      }
    }
  }, [result, user?.id, libraryReady, library?.progress, scrollToContinuousPage]);

  const markChapterRead = useCallback(
    async (forceToggle = false) => {
      if (!result || !user?.id) return;
      const currentlyRead = isReadRef.current;
      if (!forceToggle && currentlyRead) return;
      const method = forceToggle && currentlyRead ? "DELETE" : "POST";
      setMarkingRead(true);
      try {
        const response = await fetchJson<{ chapterId: string; read: boolean }>(
          `/api/library/read/${encodeURIComponent(result.id)}`,
          { method },
        );
        setLibrary((prev) => {
          const existing = prev?.readChapterIds ?? [];
          const nextRead = response.read
            ? Array.from(new Set([...existing, result.id]))
            : existing.filter((entry) => entry !== result.id);
          return {
            collection: prev?.collection ?? null,
            progress: prev?.progress ?? null,
            readChapterIds: nextRead,
          };
        });
      } catch (error: unknown) {
        setProgressError(
          error instanceof Error
            ? error.message
            : "No se pudo marcar el capítulo como leído.",
        );
      } finally {
        setMarkingRead(false);
      }
    },
    [result, user?.id],
  );

  const enqueueProgressSave = useCallback(
    async (targetPageIndex: number) => {
      if (!result || !user?.id || !libraryReady) return;
      if (savingProgressRef.current) {
        queuedPageIndexRef.current = targetPageIndex;
        return;
      }

      savingProgressRef.current = true;
      let nextIndex: number | null = targetPageIndex;

      try {
        while (nextIndex !== null) {
          const page = result.pages[nextIndex];
          queuedPageIndexRef.current = null;
          if (!page?.stableId || page.stableId === lastSavedStableIdRef.current) {
            nextIndex = queuedPageIndexRef.current;
            continue;
          }

          const total = result.pages.length;
          const position =
            total <= 1 ? 1 : Number((nextIndex / (total - 1)).toFixed(4));

          try {
            const saved = await fetchJson<
              ReadingProgress & { workId: string }
            >(`/api/library/progress/${encodeURIComponent(result.work.id)}`, {
              method: "PUT",
              body: JSON.stringify({
                chapterId: result.id,
                pageId: page.stableId,
                position,
                version: versionRef.current,
              }),
            });
            versionRef.current = saved.version;
            lastSavedStableIdRef.current = saved.pageId;
            setProgressError("");
            setLibrary((prev) => ({
              collection: prev?.collection ?? null,
              progress: {
                chapterId: saved.chapterId,
                pageId: saved.pageId,
                position: saved.position,
                version: saved.version,
                updatedAt: saved.updatedAt,
              },
              readChapterIds: prev?.readChapterIds ?? [],
            }));
          } catch (error: unknown) {
            if (error instanceof ApiError && error.status === 409) {
              queuedPageIndexRef.current = null;
              const currentBody = error.body.current as
                | ReadingProgress
                | undefined;
              let freshState: LibraryWorkState | null = null;
              try {
                freshState = await fetchJson<LibraryWorkState>(
                  `/api/library/works/${encodeURIComponent(result.work.id)}`,
                );
              } catch {
                // Fall back to `current` included in 409 payload if refetch fails.
              }
              const resolvedProgress = freshState?.progress ?? currentBody ?? null;
              if (resolvedProgress) {
                versionRef.current = resolvedProgress.version;
                lastSavedStableIdRef.current = resolvedProgress.pageId;
              }
              if (freshState) {
                setLibrary(freshState);
              } else if (currentBody) {
                setLibrary((prev) => ({
                  collection: prev?.collection ?? null,
                  progress: currentBody,
                  readChapterIds: prev?.readChapterIds ?? [],
                }));
              }
              const matchedIndex =
                resolvedProgress?.chapterId === result.id
                  ? result.pages.findIndex(
                      (item) =>
                        item.stableId &&
                        item.stableId === resolvedProgress.pageId,
                    )
                  : -1;
              setConflictState({
                message: "Tu progreso cambió en otro dispositivo.",
                pageIndex: matchedIndex >= 0 ? matchedIndex : null,
              });
              break;
            } else {
              setProgressError(
                error instanceof Error
                  ? error.message
                  : "No se pudo guardar tu progreso.",
              );
            }
          }

          nextIndex = queuedPageIndexRef.current;
        }
      } finally {
        savingProgressRef.current = false;
      }
    },
    [result, user?.id, libraryReady],
  );

  // Auto-mark chapter as read when reaching last page in single-page mode
  useEffect(() => {
    if (!result || !user?.id || !libraryReady || !single) return;
    if (result.pages.length === 0) return;
    if (index === result.pages.length - 1 && !isRead) {
      if (autoMarkedReadRef.current === result.id) return;
      autoMarkedReadRef.current = result.id;
      void markChapterRead(false);
    }
  }, [result, user?.id, libraryReady, single, index, isRead, markChapterRead]);

  // Observe visible pages in continuous mode for debounced progress saving & auto-read
  useEffect(() => {
    if (!result || single) return;
    const total = result.pages.length;
    if (total === 0) return;

    function detectVisiblePage(): number {
      const anchorY = window.innerHeight * 0.35;
      let bestIndex = activeContinuousIndexRef.current;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (let i = 0; i < total; i += 1) {
        const el = pageRefs.current[i];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY && rect.bottom >= anchorY) {
          return i;
        }
        const distance = Math.min(
          Math.abs(rect.top - anchorY),
          Math.abs(rect.bottom - anchorY),
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = i;
        }
      }
      return bestIndex;
    }

    function scheduleVisibleSave() {
      const currentVisible = detectVisiblePage();
      activeContinuousIndexRef.current = currentVisible;

      if (
        user?.id &&
        libraryReady &&
        currentVisible === total - 1 &&
        !isReadRef.current &&
        autoMarkedReadRef.current !== result?.id
      ) {
        autoMarkedReadRef.current = result?.id ?? null;
        void markChapterRead(false);
      }

      if (!user?.id || !libraryReady) return;
      if (scrollDebounceRef.current !== null) {
        window.clearTimeout(scrollDebounceRef.current);
      }
      scrollDebounceRef.current = window.setTimeout(() => {
        scrollDebounceRef.current = null;
        void enqueueProgressSave(activeContinuousIndexRef.current);
      }, 800);
    }

    const observer =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              let changed = false;
              for (const entry of entries) {
                if (entry.isIntersecting) {
                  changed = true;
                  const idx = Number(
                    (entry.target as HTMLElement).dataset.pageIndex,
                  );
                  if (
                    user?.id &&
                    libraryReady &&
                    idx === total - 1 &&
                    !isReadRef.current &&
                    autoMarkedReadRef.current !== result.id
                  ) {
                    autoMarkedReadRef.current = result.id;
                    void markChapterRead(false);
                  }
                }
              }
              if (changed) {
                const visible = detectVisiblePage();
                if (visible !== activeContinuousIndexRef.current) {
                  scheduleVisibleSave();
                }
              }
            },
            { threshold: [0.15, 0.5] },
          )
        : null;

    if (observer) {
      pageRefs.current.forEach((el) => {
        if (el) observer.observe(el);
      });
    }

    window.addEventListener("scroll", scheduleVisibleSave, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", scheduleVisibleSave);
      if (scrollDebounceRef.current !== null) {
        window.clearTimeout(scrollDebounceRef.current);
        scrollDebounceRef.current = null;
      }
    };
  }, [result, single, user?.id, libraryReady, enqueueProgressSave, markChapterRead]);

  const goToSinglePage = useCallback(
    (nextIndex: number) => {
      if (!result) return;
      const bounded = Math.max(0, Math.min(result.pages.length - 1, nextIndex));
      setIndex(bounded);
      window.scrollTo(0, 0);
      if (user?.id && libraryReady) {
        void enqueueProgressSave(bounded);
      }
    },
    [result, user?.id, libraryReady, enqueueProgressSave],
  );

  // Keyboard navigation: Escape -> work detail, ArrowLeft / ArrowRight in single-page mode
  useEffect(() => {
    if (!result) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        window.location.hash = "#serie/" + result!.work.id;
        return;
      }

      if (!single) return;
      if (event.key === "ArrowRight") {
        if (index + 1 < result!.pages.length) {
          event.preventDefault();
          goToSinglePage(index + 1);
        }
      } else if (event.key === "ArrowLeft") {
        if (index > 0) {
          event.preventDefault();
          goToSinglePage(index - 1);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [result, single, index, goToSinglePage]);

  if (loading) {
    return (
      <main className="wrap">
        <a className="back" href="#biblioteca">
          <ArrowLeft />
          Biblioteca
        </a>
        <p>Cargando capítulo…</p>
      </main>
    );
  }

  if (failed || !result) {
    return (
      <main className="wrap">
        <a className="back" href="#biblioteca">
          <ArrowLeft />
          Biblioteca
        </a>
        <div className="lib-state-box">
          <p>{errorMessage || "Capítulo no disponible."}</p>
          <button type="button" className="secondary" onClick={reload}>
            <RotateCcw size={16} />
            Capítulo no disponible. Reintentar
          </button>
        </div>
      </main>
    );
  }

  const link = "#serie/" + result.work.id;
  const currentSinglePage = result.pages[index] ?? result.pages[0];

  function toggleMode() {
    if (single) {
      const targetIndex = index;
      setSingle(false);
      activeContinuousIndexRef.current = targetIndex;
      scrollToContinuousPage(targetIndex);
    } else {
      const targetIndex = activeContinuousIndexRef.current;
      setSingle(true);
      setIndex(targetIndex);
      window.scrollTo(0, 0);
    }
  }

  return (
    <div className="reader">
      <div className="lib-reader-tools">
        <div className="lib-reader-tools-left">
          <a href={link} aria-label="Volver a la obra">
            <ArrowLeft />
          </a>
          <strong className="lib-reader-title">
            {result.work.title} · Cap. {result.number}
          </strong>
        </div>
        <div className="lib-reader-tools-right">
          {user && (
            <button
              type="button"
              className="lib-reader-read-btn"
              aria-pressed={isRead}
              disabled={markingRead}
              onClick={() => void markChapterRead(true)}
            >
              {isRead ? (
                <>
                  <Check size={15} />
                  Leído
                </>
              ) : (
                "Marcar como leído"
              )}
            </button>
          )}
          <button type="button" onClick={toggleMode}>
            {single ? "Continuo" : "Por páginas"}
          </button>
        </div>
      </div>

      {(resumeNotice || conflictState || progressError) && (
        <div className="lib-reader-banner-wrap">
          {resumeNotice && (
            <div className="lib-notice" role="status">
              <span>{resumeNotice}</span>
              <button
                type="button"
                className="lib-inline-btn"
                onClick={() => setResumeNotice("")}
              >
                Cerrar
              </button>
            </div>
          )}
          {conflictState && (
            <div className="lib-notice" role="status">
              <span>{conflictState.message}</span>
              <div className="lib-notice-actions">
                {conflictState.pageIndex !== null && (
                  <button
                    type="button"
                    className="lib-inline-btn"
                    onClick={() => {
                      const target = conflictState.pageIndex!;
                      if (single) {
                        setIndex(target);
                        window.scrollTo(0, 0);
                      } else {
                        activeContinuousIndexRef.current = target;
                        scrollToContinuousPage(target);
                      }
                      setConflictState(null);
                    }}
                  >
                    Ir a página {conflictState.pageIndex + 1}
                  </button>
                )}
                <button
                  type="button"
                  className="lib-inline-btn"
                  onClick={() => setConflictState(null)}
                >
                  Entendido
                </button>
              </div>
            </div>
          )}
          {progressError && (
            <div className="lib-alert" role="alert">
              <span>{progressError}</span>
              <button
                type="button"
                className="lib-inline-btn"
                onClick={() => setProgressError("")}
              >
                Cerrar
              </button>
            </div>
          )}
        </div>
      )}

      {single ? (
        currentSinglePage && (
          <div className="lib-reader-pages">
            <Panel
              page={currentSinglePage}
              index={index}
              key={currentSinglePage.id}
            />
          </div>
        )
      ) : (
        <div className="lib-reader-pages">
          {result.pages.map((page, i) => (
            <div
              key={page.id}
              className="lib-reader-page"
              data-page-index={i}
              ref={(el) => {
                pageRefs.current[i] = el;
              }}
            >
              <Panel page={page} index={i} />
            </div>
          ))}
        </div>
      )}

      {single && result.pages.length > 0 && (
        <div className="lib-reader-pager">
          <button
            type="button"
            className="secondary"
            disabled={!index}
            onClick={() => goToSinglePage(index - 1)}
          >
            <ChevronLeft size={16} />
            Anterior
          </button>
          <span className="lib-reader-counter">
            {index + 1} / {result.pages.length}
          </span>
          <button
            type="button"
            className="secondary"
            disabled={index + 1 >= result.pages.length}
            onClick={() => goToSinglePage(index + 1)}
          >
            Siguiente
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      <nav className="lib-reader-nav" aria-label="Navegación de capítulos">
        {result.prevChapterId && (
          <a
            href={"#publicado/" + result.prevChapterId}
            className="secondary"
          >
            <ChevronLeft size={16} />
            Capítulo anterior
          </a>
        )}
        <a
          href={link}
          className={result.nextChapterId ? "secondary" : "primary"}
        >
          Volver a la obra
        </a>
        {result.nextChapterId && (
          <a href={"#publicado/" + result.nextChapterId} className="primary">
            Capítulo siguiente
            <ChevronRight size={16} />
          </a>
        )}
      </nav>
    </div>
  );
}

export function MyLibrary({
  user,
  filter,
  onFilterChange,
}: {
  user: LibraryUser | null;
  filter?: string;
  onFilterChange?: (nextFilter: string) => void;
}) {
  const [internalFilter, setInternalFilter] = useState("");
  const activeFilter = filter !== undefined ? filter : internalFilter;
  const setFilter = useCallback(
    (next: string) => {
      if (onFilterChange) {
        onFilterChange(next);
      } else {
        setInternalFilter(next);
      }
    },
    [onFilterChange],
  );

  const collectionPath = user?.id ? "/api/library/collection" : null;
  const {
    result,
    loading,
    failed,
    errorMessage,
    reload,
  } = useResource<CollectionEntry[]>(collectionPath);

  const [items, setItems] = useState<CollectionEntry[]>([]);
  const [busyWorkIds, setBusyWorkIds] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    setItems(result ?? []);
  }, [result]);

  const normalizedFilter = COLLECTION_STATUS_BY_FILTER[activeFilter] ?? "";

  const filteredItems = useMemo(() => {
    if (!normalizedFilter) return items;
    return items.filter((entry) => entry.status === normalizedFilter);
  }, [items, normalizedFilter]);

  async function handleStatusChange(workId: string, status: CollectionStatus) {
    setActionError("");
    setNotice("");
    setBusyWorkIds((prev) => (prev.includes(workId) ? prev : [...prev, workId]));
    try {
      const saved = await fetchJson<{
        workId: string;
        status: CollectionStatus;
        updatedAt: string;
      }>(`/api/library/collection/${encodeURIComponent(workId)}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      });
      setItems((prev) =>
        prev.map((entry) =>
          entry.workId === workId
            ? { ...entry, status: saved.status, updatedAt: saved.updatedAt }
            : entry,
        ),
      );
    } catch (error: unknown) {
      setActionError(
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el estado.",
      );
    } finally {
      setBusyWorkIds((prev) => prev.filter((item) => item !== workId));
    }
  }

  async function handleRemove(entry: CollectionEntry) {
    setActionError("");
    setNotice("");
    setBusyWorkIds((prev) =>
      prev.includes(entry.workId) ? prev : [...prev, entry.workId],
    );
    try {
      await fetchJson<{ removed: boolean }>(
        `/api/library/collection/${encodeURIComponent(entry.workId)}`,
        { method: "DELETE" },
      );
      setItems((prev) => prev.filter((item) => item.workId !== entry.workId));
      setNotice(
        `Se quitó «${entry.work.title}» de tu lista. Tu progreso de lectura se conserva.`,
      );
    } catch (error: unknown) {
      setActionError(
        error instanceof Error
          ? error.message
          : "No se pudo quitar la obra de tu lista.",
      );
    } finally {
      setBusyWorkIds((prev) => prev.filter((item) => item !== entry.workId));
    }
  }

  if (!user) {
    return (
      <section className="lib-collection" aria-label="Mi colección">
        <div className="lib-collection-head">
          <div>
            <h1>Mis manhwas</h1>
            <p className="lib-library-intro">
              Guarda tus series y sincroniza tu progreso en todos tus dispositivos.
            </p>
          </div>
        </div>
        <div className="lib-empty-card">
          <div className="lib-empty-icon" aria-hidden="true">
            <BookOpen size={28} />
          </div>
          <h2>Inicia sesión para ver tu lista</h2>
          <p>
            Organiza tus lecturas por estado (Siguiendo, Pendiente, Terminado y
            más) y retoma siempre desde la última página.
          </p>
          <a className="primary lib-empty-cta" href="/ingresar">
            Iniciar sesión
          </a>
        </div>
      </section>
    );
  }

  const filterChoices: {
    value: string;
    label: string;
    count: number;
  }[] = [
    { value: "", label: "Todos", count: items.length },
    ...COLLECTION_STATUS_OPTIONS.map((option) => ({
      value: option.label,
      label: option.label,
      count: items.filter((entry) => entry.status === option.value).length,
    })),
  ];

  return (
    <section className="lib-collection" aria-label="Mi colección">
      <div className="lib-collection-head">
        <div>
          <div className="lib-collection-title-row">
            <h1>Mis manhwas</h1>
            <span className="lib-count-pill">{items.length}</span>
          </div>
          <p className="lib-library-intro">
            Organiza tus series por estado. Si quitas una obra de tu lista, tu
            progreso de lectura se conserva.
          </p>
        </div>
        <a className="secondary lib-explore-btn" href="#biblioteca">
          Explorar biblioteca
        </a>
      </div>

      <div className="lib-tabs" role="tablist" aria-label="Filtrar por estado">
        {filterChoices.map((choice) => {
          const isSelected =
            choice.value === ""
              ? !normalizedFilter
              : COLLECTION_STATUS_BY_FILTER[choice.value] === normalizedFilter;
          return (
            <button
              type="button"
              role="tab"
              aria-selected={isSelected}
              key={choice.label}
              onClick={() => setFilter(choice.value)}
              className={`lib-tab${isSelected ? " is-active" : ""}`}
            >
              <span>{choice.label}</span>
              <span className="lib-tab-count">{choice.count}</span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="lib-notice" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="lib-inline-btn"
            onClick={() => setNotice("")}
          >
            Cerrar
          </button>
        </div>
      )}

      {actionError && (
        <div className="lib-alert" role="alert">
          <span>{actionError}</span>
          <button
            type="button"
            className="lib-inline-btn"
            onClick={() => setActionError("")}
          >
            Cerrar
          </button>
        </div>
      )}

      {loading ? (
        <p className="lib-loading">Cargando tus manhwas…</p>
      ) : failed ? (
        <div className="lib-empty-card">
          <div className="lib-empty-icon" aria-hidden="true">
            <RotateCcw size={26} />
          </div>
          <h2>No pudimos cargar tu colección</h2>
          <p>{errorMessage || "No se pudo cargar Mis manhwas."}</p>
          <button type="button" className="secondary lib-empty-cta" onClick={reload}>
            <RotateCcw size={16} />
            Reintentar
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="lib-empty-card">
          <div className="lib-empty-icon" aria-hidden="true">
            <BookOpen size={28} />
          </div>
          <h2>Tu biblioteca personal está vacía</h2>
          <p>
            Explora el catálogo y guarda tus mangas, manhwas o cómics favoritos
            para seguir su avance y no perder ningún capítulo.
          </p>
          <a className="primary lib-empty-cta" href="#biblioteca">
            Explorar biblioteca
          </a>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="lib-empty-card">
          <div className="lib-empty-icon" aria-hidden="true">
            <BookOpen size={26} />
          </div>
          <h2>Sin obras en este estado</h2>
          <p>
            Aún no tienes series marcadas con este filtro. Prueba ver todas tus
            obras guardadas.
          </p>
          <button
            type="button"
            className="secondary lib-empty-cta"
            onClick={() => setFilter("")}
          >
            Ver todas
          </button>
        </div>
      ) : (
        <div className="lib-collection-grid">
          {filteredItems.map((entry) => {
            const isBusy = busyWorkIds.includes(entry.workId);
            const typeLabel =
              WORK_TYPE_LABELS[entry.work.type] ?? entry.work.type;
            const workStatusLabel =
              WORK_STATUS_LABELS[entry.work.status] ?? entry.work.status;
            const totalChapters = entry.chapterCount ?? 0;
            const readChaptersCount = entry.readCount ?? 0;
            const progressPct =
              totalChapters > 0
                ? Math.min(
                    100,
                    Math.round((readChaptersCount / totalChapters) * 100),
                  )
                : 0;
            const targetChapter = entry.nextUnreadChapter
              ? entry.nextUnreadChapter
              : entry.progress?.chapterId
                ? { id: entry.progress.chapterId, number: "" }
                : entry.work.latestChapter
                  ? {
                      id: entry.work.latestChapter.id,
                      number: entry.work.latestChapter.number,
                    }
                  : null;
            const readHref = targetChapter
              ? "#publicado/" + targetChapter.id
              : "#serie/" + entry.workId;
            const readLabel = entry.nextUnreadChapter
              ? readChaptersCount > 0 || entry.progress?.chapterId
                ? `Continuar Cap. ${entry.nextUnreadChapter.number}`
                : `Leer Cap. ${entry.nextUnreadChapter.number}`
              : entry.progress?.chapterId
                ? "Continuar"
                : entry.work.latestChapter?.id
                  ? "Leer"
                  : "Ver obra";

            return (
              <article className="lib-collection-card" key={entry.workId}>
                <a
                  className="lib-collection-cover"
                  href={"#serie/" + entry.workId}
                >
                  {(entry.work.coverUrl || entry.work.cover) && (
                    <img
                      loading="lazy"
                      src={workCover(entry.work)}
                      alt={entry.work.title}
                    />
                  )}
                </a>
                <div className="lib-collection-body">
                  <a
                    className="lib-collection-title"
                    href={"#serie/" + entry.workId}
                  >
                    {entry.work.title}
                  </a>
                  <div className="lib-collection-meta">
                    <span>{typeLabel}</span>
                    {workStatusLabel && <span>· {workStatusLabel}</span>}
                    {entry.work.latestChapter && (
                      <span>· Cap. {entry.work.latestChapter.number}</span>
                    )}
                  </div>
                  {totalChapters > 0 && (
                    <div className="lib-progress-wrap">
                      <div className="lib-progress-text">
                        <span>
                          {readChaptersCount} / {totalChapters} leídos
                        </span>
                        <span>{progressPct}%</span>
                      </div>
                      <div
                        className="lib-progress-bar"
                        role="progressbar"
                        aria-valuenow={progressPct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`Progreso de ${entry.work.title}`}
                      >
                        <div
                          className="lib-progress-fill"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                  <div className="lib-collection-controls">
                    <select
                      aria-label={`Estado de ${entry.work.title}`}
                      value={entry.status}
                      disabled={isBusy}
                      onChange={(e) =>
                        void handleStatusChange(
                          entry.workId,
                          e.target.value as CollectionStatus,
                        )
                      }
                    >
                      {COLLECTION_STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <div className="lib-collection-actions">
                      <a className="primary" href={readHref}>
                        <BookOpen size={15} />
                        {readLabel}
                      </a>
                      <button
                        type="button"
                        className="secondary"
                        disabled={isBusy}
                        aria-label={`Quitar ${entry.work.title} de mi lista`}
                        title="Quitar de la lista (tu progreso se conserva)"
                        onClick={() => void handleRemove(entry)}
                      >
                        <Trash2 size={15} />
                        Quitar
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
