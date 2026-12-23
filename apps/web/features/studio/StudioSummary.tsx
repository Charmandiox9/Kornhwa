import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileClock,
  Image as ImageIcon,
  LoaderCircle,
  RotateCcw,
  X,
} from "lucide-react";
import { describeJobError } from "./presentation";
import { type Chapter } from "./types";
import { type PublisherModel } from "./useStudio";

type FailedChapterItem = {
  workId: string;
  workTitle: string;
  workCoverUrl: string | null;
  chapter: Chapter;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string | null;
  errorCode: string | null;
  filterKey: string;
  errorDescription: string;
};

type FailedWorkGroup = {
  workId: string;
  workTitle: string;
  workCoverUrl: string | null;
  items: FailedChapterItem[];
  retryableChapters: Chapter[];
};

function compareChapterNumbers(a: string, b: string): number {
  const numA = Number.parseFloat(a);
  const numB = Number.parseFloat(b);
  const aIsNum = !Number.isNaN(numA);
  const bIsNum = !Number.isNaN(numB);
  if (aIsNum && bIsNum && numA !== numB) {
    return numA - numB;
  }
  return a.localeCompare(b, "es", { numeric: true });
}

export function StudioSummary({ model }: { model: PublisherModel }) {
  const { works, kpis } = model;
  const [errorsOpen, setErrorsOpen] = useState(false);
  const [activeErrorCode, setActiveErrorCode] = useState<string>("ALL");
  const [collapsedWorkIds, setCollapsedWorkIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [retryingWorkId, setRetryingWorkId] = useState<string | null>(null);

  const { queuedCount, failedItems } = useMemo(() => {
    let queued = 0;
    const failed: FailedChapterItem[] = [];

    for (const work of works) {
      for (const chapter of work.chapters) {
        if (
          chapter.job?.status === "QUEUED" ||
          chapter.job?.status === "RUNNING" ||
          chapter.revisionStatus === "PROCESSING"
        ) {
          queued += 1;
        }
        if (
          chapter.job?.status === "FAILED" ||
          chapter.revisionStatus === "FAILED"
        ) {
          const errorCode = chapter.job?.errorCode ?? null;
          failed.push({
            workId: work.id,
            workTitle: work.title,
            workCoverUrl: work.coverUrl ?? null,
            chapter,
            chapterId: chapter.id,
            chapterNumber: chapter.number,
            chapterTitle: chapter.title,
            errorCode,
            filterKey: errorCode ?? "OTRO",
            errorDescription: describeJobError(
              errorCode,
              chapter.job?.errorMessage,
            ),
          });
        }
      }
    }

    return { queuedCount: queued, failedItems: failed };
  }, [works]);

  const errorCodeFilters = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of failedItems) {
      counts.set(item.filterKey, (counts.get(item.filterKey) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0], "es");
    });
  }, [failedItems]);

  const effectiveErrorCode =
    activeErrorCode !== "ALL" &&
    errorCodeFilters.some(([code]) => code === activeErrorCode)
      ? activeErrorCode
      : "ALL";

  const filteredItems = useMemo(() => {
    if (effectiveErrorCode === "ALL") return failedItems;
    return failedItems.filter((item) => item.filterKey === effectiveErrorCode);
  }, [failedItems, effectiveErrorCode]);

  const allWorkCount = useMemo(
    () => new Set(failedItems.map((item) => item.workId)).size,
    [failedItems],
  );

  const workGroups = useMemo<FailedWorkGroup[]>(() => {
    const map = new Map<string, FailedWorkGroup>();
    for (const item of filteredItems) {
      let group = map.get(item.workId);
      if (!group) {
        group = {
          workId: item.workId,
          workTitle: item.workTitle,
          workCoverUrl: item.workCoverUrl,
          items: [],
          retryableChapters: [],
        };
        map.set(item.workId, group);
      }
      group.items.push(item);
      if (item.chapter.revisionStatus === "FAILED") {
        group.retryableChapters.push(item.chapter);
      }
    }

    const groups = Array.from(map.values());
    for (const group of groups) {
      group.items.sort((a, b) =>
        compareChapterNumbers(a.chapterNumber, b.chapterNumber),
      );
      group.retryableChapters.sort((a, b) =>
        compareChapterNumbers(a.number, b.number),
      );
    }
    groups.sort((a, b) => {
      if (b.items.length !== a.items.length) {
        return b.items.length - a.items.length;
      }
      return a.workTitle.localeCompare(b.workTitle, "es");
    });
    return groups;
  }, [filteredItems]);

  useEffect(() => {
    if (!errorsOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setErrorsOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [errorsOpen]);

  function handleOpenFailedChapter(item: FailedChapterItem) {
    setErrorsOpen(false);
    model.setWorkId(item.workId);
    model.setChapterId(item.chapterId);
    model.setPreview(false);
    model.setDraftPages(null);
    model.setUndoPages(null);
  }

  function toggleWorkGroup(workId: string) {
    setCollapsedWorkIds((prev) => {
      const next = new Set(prev);
      if (next.has(workId)) {
        next.delete(workId);
      } else {
        next.add(workId);
      }
      return next;
    });
  }

  async function handleRetryWork(group: FailedWorkGroup) {
    if (retryingWorkId || group.retryableChapters.length === 0) return;
    setRetryingWorkId(group.workId);
    try {
      for (const chapter of group.retryableChapters) {
        await model.retry(chapter);
      }
    } finally {
      setRetryingWorkId(null);
    }
  }

  const totalLabel =
    failedItems.length === 1
      ? "1 capítulo con error"
      : `${failedItems.length} capítulos con error`;
  const worksLabel = allWorkCount === 1 ? "1 obra" : `${allWorkCount} obras`;

  return (
    <>
      <div className="pub-kpis" aria-label="Resumen editorial">
        <article className="pub-kpi-card">
          <div className="pub-kpi-top">
            <span>Obras publicadas</span>
            <BookOpen size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.publishedWorks}</strong>
          <small>
            {works.length === 1
              ? "1 obra en catálogo"
              : `${works.length} obras en catálogo`}
          </small>
        </article>

        <article className="pub-kpi-card">
          <div className="pub-kpi-top">
            <span>Capítulos publicados</span>
            <CheckCircle2 size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.publishedChapters}</strong>
          <small>Disponibles para lectura</small>
        </article>

        <article className="pub-kpi-card">
          <div className="pub-kpi-top">
            <span>Borrador / revisión</span>
            <FileClock size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.draftReviewChapters}</strong>
          <small>En edición o por publicar</small>
        </article>

        <article
          className={`pub-kpi-card${queuedCount > 0 ? " is-attention" : ""}`}
        >
          <div className="pub-kpi-top">
            <span>Trabajos en cola</span>
            <Activity size={17} aria-hidden="true" />
          </div>
          <strong>{queuedCount}</strong>
          <small>
            {queuedCount > 0 ? "Procesando o en espera" : "Cola vacía"}
          </small>
        </article>

        <button
          type="button"
          className={`pub-kpi-card is-clickable${
            failedItems.length > 0 ? " is-error" : ""
          }`}
          onClick={() => setErrorsOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={errorsOpen}
        >
          <div className="pub-kpi-top">
            <span>Con error</span>
            <AlertTriangle size={17} aria-hidden="true" />
          </div>
          <strong>{failedItems.length}</strong>
          <small>
            {failedItems.length > 0
              ? "Ver capítulos con error →"
              : "Sin errores activos"}
          </small>
        </button>
      </div>

      {errorsOpen && (
        <div
          className="pub-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setErrorsOpen(false);
            }
          }}
        >
          <section
            className="pub-modal pub-modal-work"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pub-errors-modal-title"
          >
            <div className="pub-modal-head">
              <div>
                <span className="pub-kicker">INCIDENCIAS DE PROCESAMIENTO</span>
                <h2 id="pub-errors-modal-title">Capítulos con error</h2>
                {failedItems.length > 0 && (
                  <p className="pub-error-summary">
                    {totalLabel} en {worksLabel}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="pub-modal-close"
                aria-label="Cerrar capítulos con error"
                onClick={() => setErrorsOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="pub-form-scroll">
              {failedItems.length === 0 ? (
                <p className="pub-error-empty">
                  No hay capítulos con error en este momento.
                </p>
              ) : (
                <div className="pub-error-content">
                  {errorCodeFilters.length > 1 && (
                    <div
                      className="pub-error-filters"
                      role="group"
                      aria-label="Filtrar errores por tipo"
                    >
                      <button
                        type="button"
                        className="pub-error-chip"
                        aria-pressed={effectiveErrorCode === "ALL"}
                        onClick={() => setActiveErrorCode("ALL")}
                      >
                        Todos ({failedItems.length})
                      </button>
                      {errorCodeFilters.map(([code, count]) => (
                        <button
                          key={code}
                          type="button"
                          className="pub-error-chip"
                          aria-pressed={effectiveErrorCode === code}
                          onClick={() => setActiveErrorCode(code)}
                        >
                          {code} ({count})
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="pub-error-groups">
                    {workGroups.map((group) => {
                      const isExpanded = !collapsedWorkIds.has(group.workId);
                      const isRetryingGroup = retryingWorkId === group.workId;
                      const panelId = `pub-error-group-${group.workId}`;
                      return (
                        <div key={group.workId} className="pub-error-group">
                          <div className="pub-error-group-head">
                            <button
                              type="button"
                              className="pub-error-group-toggle"
                              aria-expanded={isExpanded}
                              aria-controls={panelId}
                              onClick={() => toggleWorkGroup(group.workId)}
                            >
                              <span className="pub-error-group-chevron">
                                {isExpanded ? (
                                  <ChevronDown size={16} aria-hidden="true" />
                                ) : (
                                  <ChevronRight size={16} aria-hidden="true" />
                                )}
                              </span>
                              <span
                                className="pub-error-group-thumb"
                                aria-hidden="true"
                              >
                                {group.workCoverUrl ? (
                                  <img
                                    src={group.workCoverUrl}
                                    alt=""
                                    loading="lazy"
                                  />
                                ) : (
                                  <ImageIcon size={14} />
                                )}
                              </span>
                              <span className="pub-error-group-info">
                                <span className="pub-error-group-title">
                                  {group.workTitle}
                                </span>
                                <span className="pub-error-group-count">
                                  {group.items.length} con error
                                </span>
                              </span>
                            </button>

                            {group.retryableChapters.length > 0 && (
                              <button
                                type="button"
                                className="pub-error-retry-btn"
                                disabled={retryingWorkId !== null}
                                onClick={() => void handleRetryWork(group)}
                              >
                                {isRetryingGroup ? (
                                  <LoaderCircle
                                    size={15}
                                    className="pub-spin"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <RotateCcw size={15} aria-hidden="true" />
                                )}
                                <span>
                                  {isRetryingGroup
                                    ? "Reintentando…"
                                    : "Reintentar obra"}
                                </span>
                              </button>
                            )}
                          </div>

                          {isExpanded && (
                            <div id={panelId} className="pub-error-list">
                              {group.items.map((item) => (
                                <button
                                  key={`${item.workId}:${item.chapterId}`}
                                  type="button"
                                  className="pub-error-item"
                                  onClick={() => handleOpenFailedChapter(item)}
                                >
                                  <div className="pub-error-item-main">
                                    <div className="pub-error-item-row">
                                      <span className="pub-error-item-title">
                                        Cap. {item.chapterNumber}
                                        {item.chapterTitle && (
                                          <span className="pub-error-item-subtitle">
                                            {" "}
                                            — {item.chapterTitle}
                                          </span>
                                        )}
                                      </span>
                                      {item.errorCode && (
                                        <code className="pub-error-code">
                                          {item.errorCode}
                                        </code>
                                      )}
                                    </div>
                                    <span className="pub-error-item-desc">
                                      {item.errorDescription}
                                    </span>
                                  </div>
                                  <span className="pub-error-action">
                                    Ir
                                    <ArrowRight size={14} aria-hidden="true" />
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="pub-modal-actions">
              <button
                type="button"
                className="pub-ghost"
                onClick={() => setErrorsOpen(false)}
              >
                Cerrar
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
