"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Image as ImageIcon,
  Info,
  Link2,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import { request } from "./api";
import { workTypeLabel } from "./presentation";
import type {
  ManhwaWebImportResult,
  ManhwaWebSearchItem,
  ManhwaWebSearchResponse,
  ManhwaWebWorkPreview,
  StudioToastInput,
} from "./types";

function ImportCover({
  src,
  title,
  large = false,
  decorative = false,
}: {
  src: string | null;
  title: string;
  large?: boolean;
  decorative?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const base = `pub-import-cover${large ? " is-large" : ""}`;
  if (!src || failed) {
    return (
      <div className={`${base} is-placeholder`}>
        <ImageIcon size={large ? 26 : 20} aria-hidden="true" />
      </div>
    );
  }
  return (
    <div className={base}>
      <img
        src={src}
        alt={decorative ? "" : `Portada de ${title}`}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

const DIRECT_SLUG_PATTERN = /^[a-zA-Z0-9._-]{2,200}$/;

function isValidSourceId(candidate: string): boolean {
  return (
    candidate.length >= 2 &&
    candidate.length <= 200 &&
    !/\s/.test(candidate) &&
    !candidate.includes("/") &&
    !candidate.includes("..")
  );
}

export function extractManhwaWebSourceId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== "manhwaweb.com" && !host.endsWith(".manhwaweb.com")) {
      return null;
    }
    const segments = parsed.pathname.split("/").filter(Boolean);
    const last = segments.at(-1);
    if (!last) return null;
    let decoded: string;
    try {
      decoded = decodeURIComponent(last).trim();
    } catch {
      return null;
    }
    return isValidSourceId(decoded) ? decoded : null;
  }

  if (!DIRECT_SLUG_PATTERN.test(trimmed)) return null;
  return isValidSourceId(trimmed) ? trimmed : null;
}

type Props = {
  onClose: () => void;
  onImported: (result: ManhwaWebImportResult) => Promise<void> | void;
  onOpenExisting: (workId: string) => void;
  onNotify: (toast: StudioToastInput) => void;
};

export function ImportWorkModal({
  onClose,
  onImported,
  onOpenExisting,
  onNotify,
}: Props) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [directInput, setDirectInput] = useState("");
  const [loadingDirect, setLoadingDirect] = useState(false);
  const [directError, setDirectError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [searched, setSearched] = useState(false);
  const [results, setResults] = useState<ManhwaWebSearchItem[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [failedQuery, setFailedQuery] = useState<string | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [failedPreviewItem, setFailedPreviewItem] =
    useState<ManhwaWebSearchItem | null>(null);
  const [preview, setPreview] = useState<ManhwaWebWorkPreview | null>(null);
  const [selectedChapters, setSelectedChapters] = useState<Set<string>>(
    new Set(),
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, submitting]);

  const chapterNumbers = useMemo(
    () => preview?.chapters.map((chapter) => chapter.number) ?? [],
    [preview],
  );

  async function loadResults(
    rawQuery: string,
    pageToLoad: number,
    append: boolean,
  ) {
    const q = rawQuery.trim();
    if (!q) {
      setSearchError("Escribe un título para buscar en ManhwaWeb.");
      setFailedQuery(null);
      return;
    }
    setSearchError("");
    setFailedQuery(null);
    if (append) {
      setLoadingMore(true);
    } else {
      setSearching(true);
      setSearched(false);
      setResults([]);
      setPreview(null);
      setPreviewError("");
      setDirectError("");
      setFailedPreviewItem(null);
      setSubmitError("");
    }
    try {
      const response = await request<ManhwaWebSearchResponse>(
        `/imports/manhwaweb/search?q=${encodeURIComponent(q)}&page=${pageToLoad}`,
      );
      setSearched(true);
      setPage(response.page);
      setHasMore(response.hasMore);
      setResults((current) => {
        if (!append) return response.items;
        const seen = new Set(current.map((item) => item.sourceId));
        return [
          ...current,
          ...response.items.filter((item) => !seen.has(item.sourceId)),
        ];
      });
    } catch (error) {
      const message = (error as Error).message;
      setSearchError(message);
      setFailedQuery(q);
      if (!append) setSearched(false);
      onNotify({
        kind: "error",
        title: "No se pudo buscar en ManhwaWeb",
        message,
      });
    } finally {
      setSearching(false);
      setLoadingMore(false);
    }
  }

  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (searching) return;
    void loadResults(query, 0, false);
  }

  async function submitDirectLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loadingDirect || loadingPreviewId || submitting) return;
    const sourceId = extractManhwaWebSourceId(directInput);
    if (!sourceId) {
      setDirectError(
        "Pega un enlace válido de manhwaweb.com (por ejemplo, https://manhwaweb.com/manhwa/...) o su identificador.",
      );
      return;
    }
    setDirectError("");
    setPreviewError("");
    setFailedPreviewItem(null);
    setSubmitError("");
    setLoadingDirect(true);
    try {
      const data = await request<ManhwaWebWorkPreview>(
        `/imports/manhwaweb/works/${encodeURIComponent(sourceId)}`,
      );
      setPreview(data);
      setSelectedChapters(
        new Set(data.chapters.map((chapter) => chapter.number)),
      );
    } catch (error) {
      const message = (error as Error).message;
      setDirectError(message);
      onNotify({
        kind: "error",
        title: "No se pudo cargar la obra",
        message,
      });
    } finally {
      setLoadingDirect(false);
    }
  }

  async function selectWork(item: ManhwaWebSearchItem) {
    if (loadingPreviewId || loadingDirect) return;
    setPreviewError("");
    setDirectError("");
    setFailedPreviewItem(null);
    setSubmitError("");
    setLoadingPreviewId(item.sourceId);
    try {
      const data = await request<ManhwaWebWorkPreview>(
        `/imports/manhwaweb/works/${encodeURIComponent(item.sourceId)}`,
      );
      setPreview(data);
      setSelectedChapters(
        new Set(data.chapters.map((chapter) => chapter.number)),
      );
    } catch (error) {
      const message = (error as Error).message;
      setPreviewError(message);
      setFailedPreviewItem(item);
      onNotify({
        kind: "error",
        title: "No se pudo cargar la obra",
        message,
      });
    } finally {
      setLoadingPreviewId(null);
    }
  }

  function backToResults() {
    if (submitting) return;
    setPreview(null);
    setSubmitError("");
    setPreviewError("");
  }

  function toggleChapter(number: string) {
    setSelectedChapters((current) => {
      const next = new Set(current);
      if (next.has(number)) next.delete(number);
      else next.add(number);
      return next;
    });
  }

  function selectAllChapters() {
    setSelectedChapters(new Set(chapterNumbers));
  }

  function clearChapters() {
    setSelectedChapters(new Set());
  }

  function selectLatestChapters() {
    setSelectedChapters(new Set(chapterNumbers.slice(-10)));
  }

  async function importSelected() {
    if (!preview || submitting || selectedChapters.size === 0) return;
    setSubmitting(true);
    setSubmitError("");
    const chapterNumbersToSend = preview.chapters
      .filter((chapter) => selectedChapters.has(chapter.number))
      .map((chapter) => chapter.number);
    try {
      const result = await request<ManhwaWebImportResult>(
        "/imports/manhwaweb",
        {
          method: "POST",
          body: JSON.stringify({
            sourceId: preview.sourceId,
            chapterNumbers: chapterNumbersToSend,
          }),
        },
      );
      await onImported(result);
    } catch (error) {
      const message = (error as Error).message;
      setSubmitError(message);
      setSubmitting(false);
      onNotify({
        kind: "error",
        title: "No se pudo importar la obra",
        message,
      });
    }
  }

  const importingLabel = submitting
    ? "Importando…"
    : `Importar ${selectedChapters.size} ${
        selectedChapters.size === 1 ? "capítulo" : "capítulos"
      }`;

  return (
    <div className="pub-modal-backdrop">
      <section
        className="pub-modal pub-modal-work pub-import-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pub-import-title"
      >
        <div className="pub-modal-head">
          <div>
            <span className="pub-kicker">FUENTE EXTERNA · MANHWAWEB</span>
            <h2 id="pub-import-title">
              {preview ? "Configurar importación" : "Importar desde ManhwaWeb"}
            </h2>
          </div>
          <button
            type="button"
            className="pub-modal-close"
            aria-label="Cerrar ventana de importación"
            disabled={submitting}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="pub-form-scroll pub-import-scroll">
          {!preview ? (
            <>
              <form className="pub-import-search" onSubmit={submitSearch}>
                <div className="pub-search-field">
                  <Search size={16} className="shrink-0" aria-hidden="true" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={query}
                    maxLength={100}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Título de la obra en ManhwaWeb…"
                    aria-label="Buscar obra en ManhwaWeb"
                    disabled={submitting}
                  />
                  {query.length > 0 && (
                    <button
                      type="button"
                      className="pub-search-clear"
                      aria-label="Limpiar búsqueda"
                      disabled={submitting}
                      onClick={() => {
                        setQuery("");
                        searchInputRef.current?.focus();
                      }}
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="pub-primary"
                  disabled={searching}
                >
                  {searching ? (
                    <LoaderCircle
                      size={16}
                      className="pub-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Search size={16} aria-hidden="true" />
                  )}
                  {searching ? "Buscando…" : "Buscar"}
                </button>
              </form>

              <form
                className="pub-import-direct"
                onSubmit={(event) => void submitDirectLink(event)}
              >
                <label
                  htmlFor="pub-import-direct-input"
                  className="pub-import-direct-label"
                >
                  O pega un enlace directo de ManhwaWeb
                </label>
                <div className="pub-import-direct-row">
                  <div className="pub-search-field">
                    <Link2 size={16} className="shrink-0" aria-hidden="true" />
                    <input
                      id="pub-import-direct-input"
                      type="text"
                      value={directInput}
                      maxLength={300}
                      onChange={(event) => {
                        setDirectInput(event.target.value);
                        if (directError) setDirectError("");
                      }}
                      placeholder="https://manhwaweb.com/manhwa/... o slug"
                      aria-label="Enlace directo de obra en ManhwaWeb"
                      disabled={submitting || loadingDirect}
                    />
                    {directInput.length > 0 && (
                      <button
                        type="button"
                        className="pub-search-clear"
                        aria-label="Limpiar enlace directo"
                        disabled={submitting || loadingDirect}
                        onClick={() => {
                          setDirectInput("");
                          setDirectError("");
                        }}
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <button
                    type="submit"
                    className="pub-secondary"
                    disabled={
                      loadingDirect ||
                      loadingPreviewId !== null ||
                      directInput.trim().length === 0
                    }
                  >
                    {loadingDirect ? (
                      <LoaderCircle
                        size={16}
                        className="pub-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Link2 size={16} aria-hidden="true" />
                    )}
                    {loadingDirect ? "Abriendo…" : "Abrir enlace"}
                  </button>
                </div>
                {directError && (
                  <p className="pub-form-error" role="alert">
                    {directError}
                  </p>
                )}
              </form>

              {searchError && (
                <div className="pub-import-error-row" role="alert">
                  <p className="pub-form-error">{searchError}</p>
                  {failedQuery && (
                    <button
                      type="button"
                      className="pub-secondary pub-btn-sm"
                      disabled={searching}
                      onClick={() => void loadResults(failedQuery, 0, false)}
                    >
                      Reintentar
                    </button>
                  )}
                </div>
              )}

              {!searching && !searchError && !searched && (
                <p className="pub-import-hint">
                  <Info size={16} aria-hidden="true" />
                  <span>
                    Busca por título en ManhwaWeb, elige una obra y selecciona
                    los capítulos que quieres traer al Estudio. Se crearán como
                    borradores para que los revises y publiques.
                  </span>
                </p>
              )}

              {searching && (
                <div className="pub-import-state" role="status">
                  <LoaderCircle
                    size={20}
                    className="pub-spin"
                    aria-hidden="true"
                  />
                  <span>Buscando en ManhwaWeb…</span>
                </div>
              )}

              {loadingPreviewId && !searching && (
                <div className="pub-import-state" role="status">
                  <LoaderCircle
                    size={20}
                    className="pub-spin"
                    aria-hidden="true"
                  />
                  <span>Cargando capítulos…</span>
                </div>
              )}

              {previewError && (
                <div className="pub-import-error-row" role="alert">
                  <p className="pub-form-error">{previewError}</p>
                  {failedPreviewItem && (
                    <button
                      type="button"
                      className="pub-secondary pub-btn-sm"
                      disabled={loadingPreviewId !== null}
                      onClick={() => void selectWork(failedPreviewItem)}
                    >
                      Reintentar
                    </button>
                  )}
                </div>
              )}

              {!searching && searched && results.length === 0 && (
                <div className="pub-import-state is-empty">
                  <Search size={24} aria-hidden="true" />
                  <strong>Sin resultados en ManhwaWeb</strong>
                  <span>
                    No encontramos obras con ese título. Prueba con otras
                    palabras o revisa la ortografía.
                  </span>
                </div>
              )}

              {results.length > 0 && (
                <ul className="pub-import-results" aria-label="Resultados">
                  {results.map((item) => (
                    <li className="pub-import-result" key={item.sourceId}>
                      <ImportCover
                        src={item.coverUrl}
                        title={item.title}
                        decorative
                      />
                      <div className="pub-import-result-info">
                        <strong>{item.title}</strong>
                        {item.alternativeTitle && (
                          <span className="pub-import-alt">
                            {item.alternativeTitle}
                          </span>
                        )}
                        <div className="pub-import-badges">
                          <span className="pub-status">
                            {workTypeLabel[item.type] ?? item.type}
                          </span>
                          {item.statusLabel && (
                            <span className="pub-status">
                              {item.statusLabel}
                            </span>
                          )}
                          {item.chapterCount !== null && (
                            <span className="pub-muted-sm">
                              {item.chapterCount === 1
                                ? "1 capítulo"
                                : `${item.chapterCount} capítulos`}
                            </span>
                          )}
                          {item.alreadyImported && (
                            <span className="pub-status pub-status-accent">
                              Ya importada
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="pub-import-result-actions">
                        {item.alreadyImported && item.existingWorkId ? (
                          <button
                            type="button"
                            className="pub-secondary pub-btn-sm"
                            onClick={() =>
                              onOpenExisting(item.existingWorkId as string)
                            }
                          >
                            Abrir en el estudio
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="pub-primary pub-btn-sm"
                            disabled={
                              loadingPreviewId !== null || loadingDirect
                            }
                            onClick={() => void selectWork(item)}
                          >
                            {loadingPreviewId === item.sourceId
                              ? "Cargando…"
                              : "Seleccionar"}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {hasMore && results.length > 0 && (
                <div className="pub-import-more">
                  <button
                    type="button"
                    className="pub-secondary"
                    disabled={loadingMore || searching}
                    onClick={() => void loadResults(query, page + 1, true)}
                  >
                    {loadingMore && (
                      <LoaderCircle
                        size={15}
                        className="pub-spin"
                        aria-hidden="true"
                      />
                    )}
                    {loadingMore ? "Cargando…" : "Cargar más resultados"}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              {previewError && (
                <p className="pub-form-error" role="alert">
                  {previewError}
                </p>
              )}
              <div className="pub-import-work">
                <ImportCover
                  src={preview.coverUrl}
                  title={preview.title}
                  large
                />
                <div className="pub-import-work-info">
                  <h3>{preview.title}</h3>
                  {preview.alternativeTitle && (
                    <p className="pub-import-alt">{preview.alternativeTitle}</p>
                  )}
                  <div className="pub-import-badges">
                    <span className="pub-status">
                      {workTypeLabel[preview.type] ?? preview.type}
                    </span>
                    {preview.demography && (
                      <span className="pub-status pub-status-accent">
                        {preview.demography}
                      </span>
                    )}
                    {preview.statusLabel && (
                      <span className="pub-status">{preview.statusLabel}</span>
                    )}
                    {preview.contentRating && (
                      <span className="pub-status">
                        {preview.contentRating}
                      </span>
                    )}
                  </div>
                  <p className="pub-import-meta">
                    {preview.author}
                    {preview.artist && preview.artist !== preview.author
                      ? ` · Ilust. ${preview.artist}`
                      : ""}
                  </p>
                  {preview.aliases.length > 0 && (
                    <p className="pub-import-meta">
                      También conocida como: {preview.aliases.join(" · ")}
                    </p>
                  )}
                </div>
              </div>

              {preview.genres.length > 0 && (
                <div
                  className="pub-import-chips"
                  aria-label="Géneros de la obra"
                >
                  {preview.genres.map((genre) => (
                    <span className="pub-import-chip" key={genre}>
                      {genre}
                    </span>
                  ))}
                </div>
              )}

              {preview.synopsis && (
                <p className="pub-import-synopsis">{preview.synopsis}</p>
              )}

              {preview.alreadyImported ? (
                <div className="pub-import-callout">
                  <div>
                    <strong>Esta obra ya fue importada en el estudio.</strong>
                    <span>
                      Puedes abrirla para gestionar sus capítulos o usar
                      «Actualizar obras» para traer los nuevos.
                    </span>
                  </div>
                  {preview.existingWorkId && (
                    <button
                      type="button"
                      className="pub-primary"
                      onClick={() =>
                        onOpenExisting(preview.existingWorkId as string)
                      }
                    >
                      Abrir en el estudio
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <p className="pub-import-note">
                    Se creará como borrador privado con la ficha y la portada de
                    ManhwaWeb. Los capítulos se procesan en segundo plano, en
                    cola, y quedarán listos para revisar y publicar.
                  </p>

                  {preview.unavailableChapterCount > 0 && (
                    <p className="pub-import-warning">
                      {preview.unavailableChapterCount === 1
                        ? "1 capítulo solo tiene enlaces externos y no se puede importar."
                        : `${preview.unavailableChapterCount} capítulos solo tienen enlaces externos y no se pueden importar.`}
                    </p>
                  )}

                  {preview.chapters.length === 0 ? (
                    <div className="pub-import-state is-empty">
                      <strong>Sin capítulos importables</strong>
                      <span>
                        Esta obra no tiene capítulos alojados en ManhwaWeb que
                        se puedan importar.
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="pub-import-selectbar">
                        <strong>
                          {selectedChapters.size} de {preview.chapters.length}{" "}
                          {preview.chapters.length === 1
                            ? "capítulo seleccionado"
                            : "capítulos seleccionados"}
                        </strong>
                        <div className="pub-import-quick">
                          <button
                            type="button"
                            className="pub-inline-link"
                            disabled={submitting}
                            onClick={selectAllChapters}
                          >
                            Seleccionar todos
                          </button>
                          <button
                            type="button"
                            className="pub-inline-link"
                            disabled={submitting}
                            onClick={selectLatestChapters}
                          >
                            Últimos 10
                          </button>
                          <button
                            type="button"
                            className="pub-inline-link"
                            disabled={submitting}
                            onClick={clearChapters}
                          >
                            Quitar todos
                          </button>
                        </div>
                      </div>

                      <div
                        className="pub-import-chapters"
                        role="group"
                        aria-label="Capítulos a importar"
                      >
                        {preview.chapters.map((chapter) => {
                          const checked = selectedChapters.has(chapter.number);
                          return (
                            <label
                              key={chapter.number}
                              className={`pub-import-chapter${
                                checked ? " is-selected" : ""
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={submitting}
                                onChange={() => toggleChapter(chapter.number)}
                              />
                              <span>Cap. {chapter.number}</span>
                              {chapter.versions > 1 && (
                                <small>
                                  {chapter.versions} versiones · se usa la
                                  primera
                                </small>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </>
                  )}
                </>
              )}

              {submitError && (
                <p className="pub-form-error" role="alert">
                  {submitError}
                </p>
              )}
            </>
          )}
        </div>

        <div className="pub-modal-actions">
          {preview ? (
            <>
              <button
                type="button"
                className="pub-secondary"
                disabled={submitting}
                onClick={backToResults}
              >
                <ArrowLeft size={15} aria-hidden="true" />
                Volver
              </button>
              {preview.alreadyImported ? (
                preview.existingWorkId ? (
                  <button
                    type="button"
                    className="pub-primary"
                    onClick={() =>
                      onOpenExisting(preview.existingWorkId as string)
                    }
                  >
                    Abrir en el estudio
                  </button>
                ) : null
              ) : (
                <button
                  type="button"
                  className="pub-primary"
                  disabled={
                    submitting ||
                    selectedChapters.size === 0 ||
                    preview.chapters.length === 0
                  }
                  onClick={() => void importSelected()}
                >
                  {submitting && (
                    <LoaderCircle
                      size={16}
                      className="pub-spin"
                      aria-hidden="true"
                    />
                  )}
                  {importingLabel}
                </button>
              )}
            </>
          ) : (
            <button type="button" className="pub-secondary" onClick={onClose}>
              Cerrar
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
