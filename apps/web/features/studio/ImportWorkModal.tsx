"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ExternalLink,
  Image as ImageIcon,
  Info,
  Link2,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import { request } from "./api";
import { IMPORT_SOURCE_LABELS, workTypeLabel } from "./presentation";
import type {
  ImportResult,
  ImportSearchGroup,
  ImportSearchResponse,
  ImportSearchSourceStatus,
  ImportSourceKey,
  ImportSourceSearchItem,
  ImportWorkPreview,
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
const SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,150}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOMOSTMO_ID_PATTERN =
  /^(manhwa|manga|manhua)[:/]([a-zA-Z0-9][a-zA-Z0-9_-]{0,150})$/;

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

export type DirectImportTarget = {
  source: ImportSourceKey;
  sourceId: string;
};

export function extractDirectImportTarget(
  raw: string,
): DirectImportTarget | null {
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
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (host === "manhwaweb.com" || host.endsWith(".manhwaweb.com")) {
      const last = segments.at(-1);
      if (!last) return null;
      let decoded: string;
      try {
        decoded = decodeURIComponent(last).trim();
      } catch {
        return null;
      }
      return isValidSourceId(decoded)
        ? { source: "manhwaweb", sourceId: decoded }
        : null;
    }
    if (host === "mangadex.org" || host.endsWith(".mangadex.org")) {
      const titleIndex = segments.indexOf("title");
      const candidate = titleIndex >= 0 ? segments[titleIndex + 1] : undefined;
      if (candidate && UUID_PATTERN.test(candidate)) {
        return { source: "mangadex", sourceId: candidate };
      }
      return null;
    }
    if (host === "komiwa.net" || host.endsWith(".komiwa.net")) {
      const mangaIndex = segments.indexOf("manga");
      const candidate = mangaIndex >= 0 ? segments[mangaIndex + 1] : undefined;
      if (candidate && SLUG_PATTERN.test(candidate)) {
        return { source: "komiwa", sourceId: candidate };
      }
      return null;
    }
    if (host === "somostmo.lat" || host.endsWith(".somostmo.lat")) {
      const typeSegment = segments[0]?.toLowerCase();
      const slug = segments[1];
      if (
        (typeSegment === "manhwa" ||
          typeSegment === "manga" ||
          typeSegment === "manhua") &&
        slug &&
        SLUG_PATTERN.test(slug)
      ) {
        return { source: "somostmo", sourceId: `${typeSegment}:${slug}` };
      }
      return null;
    }
    return null;
  }

  if (UUID_PATTERN.test(trimmed)) {
    return { source: "mangadex", sourceId: trimmed };
  }
  const somosMatch = SOMOSTMO_ID_PATTERN.exec(trimmed);
  if (somosMatch) {
    return {
      source: "somostmo",
      sourceId: `${somosMatch[1]}:${somosMatch[2]}`,
    };
  }
  const manhwawebSlug = extractManhwaWebSourceId(trimmed);
  if (manhwawebSlug) {
    return { source: "manhwaweb", sourceId: manhwawebSlug };
  }
  return null;
}

function mergeGroups(
  current: ImportSearchGroup[],
  incoming: ImportSearchGroup[],
): ImportSearchGroup[] {
  if (!current.length) return incoming;
  const result = current.map((group) => ({
    ...group,
    alternativeTitles: [...group.alternativeTitles],
    sources: [...group.sources],
  }));
  const indexByKey = new Map(result.map((group, index) => [group.key, index]));
  for (const group of incoming) {
    const index = indexByKey.get(group.key);
    if (index === undefined) {
      indexByKey.set(group.key, result.length);
      result.push({
        ...group,
        alternativeTitles: [...group.alternativeTitles],
        sources: [...group.sources],
      });
      continue;
    }
    const existing = result[index]!;
    const seen = new Set(
      existing.sources.map((item) => `${item.source}:${item.sourceId}`),
    );
    for (const item of group.sources) {
      const key = `${item.source}:${item.sourceId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      existing.sources.push(item);
    }
    if (!existing.coverUrl && group.coverUrl) {
      existing.coverUrl = group.coverUrl;
    }
    for (const alternative of group.alternativeTitles) {
      if (!existing.alternativeTitles.includes(alternative)) {
        existing.alternativeTitles.push(alternative);
      }
    }
  }
  return result;
}

function sourceBadgeClass(source: ImportSourceKey): string {
  return `pub-status pub-import-source-badge is-${source}`;
}

function countChaptersLabel(count: number): string {
  return count === 1 ? "1 capítulo" : `${count} capítulos`;
}

type Props = {
  onClose: () => void;
  onImported: (result: ImportResult) => Promise<void> | void;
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
  const [groups, setGroups] = useState<ImportSearchGroup[]>([]);
  const [sourceStatuses, setSourceStatuses] = useState<
    ImportSearchSourceStatus[]
  >([]);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [failedQuery, setFailedQuery] = useState<string | null>(null);
  const [loadingPreviewKey, setLoadingPreviewKey] = useState<string | null>(
    null,
  );
  const [previewError, setPreviewError] = useState("");
  const [failedPreview, setFailedPreview] = useState<DirectImportTarget | null>(
    null,
  );
  const [preview, setPreview] = useState<ImportWorkPreview | null>(null);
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
      setSearchError("Escribe un título para buscar en las fuentes.");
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
      setGroups([]);
      setSourceStatuses([]);
      setExpandedKeys(new Set());
      setPreview(null);
      setPreviewError("");
      setDirectError("");
      setFailedPreview(null);
      setSubmitError("");
    }
    try {
      const response = await request<ImportSearchResponse>(
        `/imports/search?q=${encodeURIComponent(q)}&page=${pageToLoad}`,
      );
      setSearched(true);
      setPage(response.page);
      setHasMore(response.hasMore);
      setSourceStatuses(response.sources);
      setGroups((current) =>
        append ? mergeGroups(current, response.groups) : response.groups,
      );
    } catch (error) {
      const message = (error as Error).message;
      setSearchError(message);
      setFailedQuery(q);
      if (!append) setSearched(false);
      onNotify({
        kind: "error",
        title: "No se pudo buscar en las fuentes",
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

  async function openPreview(source: ImportSourceKey, sourceId: string) {
    if (loadingPreviewKey || loadingDirect || submitting) return;
    setPreviewError("");
    setDirectError("");
    setFailedPreview(null);
    setSubmitError("");
    setLoadingPreviewKey(`${source}:${sourceId}`);
    try {
      const data = await request<ImportWorkPreview>(
        `/imports/${source}/works/${encodeURIComponent(sourceId)}`,
      );
      setPreview(data);
      setSelectedChapters(
        new Set(data.chapters.map((chapter) => chapter.number)),
      );
    } catch (error) {
      const message = (error as Error).message;
      setPreviewError(message);
      setFailedPreview({ source, sourceId });
      onNotify({
        kind: "error",
        title: "No se pudo cargar la obra",
        message,
      });
    } finally {
      setLoadingPreviewKey(null);
    }
  }

  async function submitDirectLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loadingDirect || loadingPreviewKey || submitting) return;
    const target = extractDirectImportTarget(directInput);
    if (!target) {
      setDirectError(
        "Pega un enlace válido de ManhwaWeb, MangaDex, Komiwa o SomosTMO, o su identificador.",
      );
      return;
    }
    setDirectError("");
    setLoadingDirect(true);
    try {
      await openPreview(target.source, target.sourceId);
    } finally {
      setLoadingDirect(false);
    }
  }

  function toggleGroup(key: string) {
    setExpandedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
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
      const result = await request<ImportResult>(`/imports/${preview.source}`, {
        method: "POST",
        body: JSON.stringify({
          sourceId: preview.sourceId,
          chapterNumbers: chapterNumbersToSend,
        }),
      });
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

  const failedSources = sourceStatuses.filter((status) => status.error);
  const allSourcesFailed =
    searched &&
    groups.length === 0 &&
    sourceStatuses.length > 0 &&
    failedSources.length === sourceStatuses.length;
  const previewLoading = loadingPreviewKey !== null || loadingDirect;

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
            <span className="pub-kicker">
              FUENTES EXTERNAS · MANHWAWEB · MANGADEX · KOMIWA · SOMOSTMO
            </span>
            <h2 id="pub-import-title">
              {preview ? "Configurar importación" : "Importar desde fuentes"}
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
                    placeholder="Título de la obra…"
                    aria-label="Buscar obra en las fuentes"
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
                  O pega un enlace directo de ManhwaWeb, MangaDex, Komiwa o
                  SomosTMO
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
                      placeholder="https://mangadex.org/title/… o slug"
                      aria-label="Enlace directo de obra"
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
                    disabled={previewLoading || directInput.trim().length === 0}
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
                    Busca por título en ManhwaWeb, MangaDex, Komiwa y SomosTMO.
                    Si varias fuentes tienen la misma obra se agruparán: abre el
                    desplegable para ver cada fuente, su URL, estado, capítulos
                    e información, e importa desde la que prefieras.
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
                  <span>Buscando en las fuentes…</span>
                </div>
              )}

              {previewLoading && !searching && (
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
                  {failedPreview && (
                    <button
                      type="button"
                      className="pub-secondary pub-btn-sm"
                      disabled={previewLoading}
                      onClick={() =>
                        void openPreview(
                          failedPreview.source,
                          failedPreview.sourceId,
                        )
                      }
                    >
                      Reintentar
                    </button>
                  )}
                </div>
              )}

              {!searching &&
                searched &&
                failedSources.length > 0 &&
                !allSourcesFailed && (
                  <div className="pub-import-source-warnings" role="status">
                    {failedSources.map((status) => (
                      <p key={status.source}>
                        No se pudo consultar {status.sourceLabel}:{" "}
                        {status.error}
                      </p>
                    ))}
                  </div>
                )}

              {!searching && searched && groups.length === 0 && (
                <div className="pub-import-state is-empty">
                  <Search size={24} aria-hidden="true" />
                  <strong>Sin resultados en las fuentes</strong>
                  <span>
                    {allSourcesFailed
                      ? "Ninguna fuente respondió a la búsqueda. Inténtalo de nuevo en unos segundos."
                      : "No encontramos obras con ese título. Prueba con otras palabras o revisa la ortografía."}
                  </span>
                </div>
              )}

              {groups.length > 0 && (
                <ul className="pub-import-groups" aria-label="Resultados">
                  {groups.map((group) => {
                    const expanded = expandedKeys.has(group.key);
                    const panelId = `pub-import-group-${group.key.replace(
                      /[^a-zA-Z0-9_-]/g,
                      "_",
                    )}`;
                    const sourceNames = group.sources.map(
                      (item) => item.sourceLabel,
                    );
                    const uniqueSourceNames = [...new Set(sourceNames)];
                    return (
                      <li
                        className={`pub-import-group${
                          expanded ? " is-expanded" : ""
                        }`}
                        key={group.key}
                      >
                        <div className="pub-import-group-head">
                          <ImportCover
                            src={group.coverUrl}
                            title={group.title}
                            decorative
                          />
                          <div className="pub-import-group-info">
                            <strong>{group.title}</strong>
                            {group.alternativeTitles.length > 0 && (
                              <span className="pub-import-alt">
                                {group.alternativeTitles
                                  .slice(0, 2)
                                  .join(" · ")}
                              </span>
                            )}
                            <div className="pub-import-badges">
                              {uniqueSourceNames.map((label) => (
                                <span
                                  className="pub-status pub-import-source-chip"
                                  key={label}
                                >
                                  {label}
                                </span>
                              ))}
                              <span className="pub-muted-sm">
                                {group.sources.length === 1
                                  ? "1 fuente"
                                  : `${group.sources.length} fuentes`}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="pub-secondary pub-btn-sm pub-import-group-toggle"
                            aria-expanded={expanded}
                            aria-controls={panelId}
                            disabled={submitting}
                            onClick={() => toggleGroup(group.key)}
                          >
                            <span>
                              {expanded ? "Ocultar fuentes" : "Ver fuentes"}
                            </span>
                            <ChevronDown
                              size={15}
                              aria-hidden="true"
                              className={expanded ? "is-open" : undefined}
                            />
                          </button>
                        </div>
                        {expanded && (
                          <div className="pub-import-group-panel" id={panelId}>
                            {group.sources.map((item) => {
                              const itemKey = `${item.source}:${item.sourceId}`;
                              const loadingThis = loadingPreviewKey === itemKey;
                              return (
                                <article
                                  className="pub-import-source"
                                  key={itemKey}
                                >
                                  <div className="pub-import-source-head">
                                    <span
                                      className={sourceBadgeClass(item.source)}
                                    >
                                      {item.sourceLabel}
                                    </span>
                                    <strong className="pub-import-source-title">
                                      {item.title}
                                    </strong>
                                    {item.alreadyImported && (
                                      <span className="pub-status pub-status-accent">
                                        Ya importada
                                      </span>
                                    )}
                                  </div>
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
                                        {countChaptersLabel(item.chapterCount)}
                                      </span>
                                    )}
                                    {item.year !== null && (
                                      <span className="pub-muted-sm">
                                        {item.year}
                                      </span>
                                    )}
                                  </div>
                                  {(item.author ||
                                    (item.alternativeTitle &&
                                      item.alternativeTitle !==
                                        group.title)) && (
                                    <p className="pub-import-meta">
                                      {item.author
                                        ? `Autoría: ${item.author}`
                                        : ""}
                                      {item.author &&
                                      item.alternativeTitle &&
                                      item.alternativeTitle !== group.title
                                        ? " · "
                                        : ""}
                                      {item.alternativeTitle &&
                                      item.alternativeTitle !== group.title
                                        ? `También conocida como: ${item.alternativeTitle}`
                                        : ""}
                                    </p>
                                  )}
                                  <a
                                    className="pub-import-source-url"
                                    href={item.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <span>{item.url}</span>
                                    <ExternalLink
                                      size={13}
                                      aria-hidden="true"
                                    />
                                  </a>
                                  {item.description && (
                                    <p className="pub-import-source-desc">
                                      {item.description}
                                    </p>
                                  )}
                                  <div className="pub-import-source-actions">
                                    {item.alreadyImported &&
                                    item.existingWorkId ? (
                                      <button
                                        type="button"
                                        className="pub-secondary pub-btn-sm"
                                        onClick={() =>
                                          onOpenExisting(
                                            item.existingWorkId as string,
                                          )
                                        }
                                      >
                                        Abrir en el estudio
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="pub-primary pub-btn-sm"
                                        aria-label={`Importar desde ${item.sourceLabel}`}
                                        disabled={previewLoading || submitting}
                                        onClick={() =>
                                          void openPreview(
                                            item.source,
                                            item.sourceId,
                                          )
                                        }
                                      >
                                        {loadingThis && (
                                          <LoaderCircle
                                            size={14}
                                            className="pub-spin"
                                            aria-hidden="true"
                                          />
                                        )}
                                        {loadingThis ? "Cargando…" : "Importar"}
                                      </button>
                                    )}
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {hasMore && groups.length > 0 && (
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
                    <span className={sourceBadgeClass(preview.source)}>
                      {preview.sourceLabel}
                    </span>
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
                    {preview.releaseYear !== null && (
                      <span className="pub-status">{preview.releaseYear}</span>
                    )}
                  </div>
                  <p className="pub-import-meta">
                    {preview.author}
                    {preview.artist && preview.artist !== preview.author
                      ? ` · Ilust. ${preview.artist}`
                      : ""}
                    {preview.language ? ` · ${preview.language}` : ""}
                  </p>
                  {preview.aliases.length > 0 && (
                    <p className="pub-import-meta">
                      También conocida como: {preview.aliases.join(" · ")}
                    </p>
                  )}
                  <a
                    className="pub-import-source-url"
                    href={preview.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>{preview.url}</span>
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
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
                    <strong>
                      Esta obra ya fue importada en el estudio desde{" "}
                      {preview.sourceLabel}.
                    </strong>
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
                    Se creará como borrador privado con la ficha y la portada de{" "}
                    {preview.sourceLabel}. Los capítulos se procesan en segundo
                    plano, en cola, y quedarán listos para revisar y publicar.
                  </p>

                  {preview.unavailableChapterCount > 0 && (
                    <p className="pub-import-warning">
                      {preview.unavailableChapterCount === 1
                        ? "1 capítulo no tiene páginas importables y no se puede importar."
                        : `${preview.unavailableChapterCount} capítulos no tienen páginas importables y no se pueden importar.`}
                    </p>
                  )}

                  {preview.chapters.length === 0 ? (
                    <div className="pub-import-state is-empty">
                      <strong>Sin capítulos importables</strong>
                      <span>
                        Esta obra no tiene capítulos con páginas importables en{" "}
                        {preview.sourceLabel}.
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
                              {chapter.title && (
                                <small className="pub-import-chapter-title">
                                  {chapter.title}
                                </small>
                              )}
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
