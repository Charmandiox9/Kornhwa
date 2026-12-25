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
  ImageOff,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { describeJobError } from "./presentation";
import { type Chapter, type PageWarning } from "./types";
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

type ImageWarningCategory = "Faltante" | "Duplicada" | "Vacía" | "Otro";

type ImageWarningChapterItem = {
  workId: string;
  workTitle: string;
  workCoverUrl: string | null;
  chapter: Chapter;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string | null;
  warnings: PageWarning[];
};

type ImageWarningWorkGroup = {
  workId: string;
  workTitle: string;
  workCoverUrl: string | null;
  items: ImageWarningChapterItem[];
  totalPages: number;
};

const WARNING_CATEGORY_ORDER: ImageWarningCategory[] = [
  "Faltante",
  "Duplicada",
  "Vacía",
  "Otro",
];

type DraftReviewCategory = "Listo" | "Borrador" | "Procesando";

type DraftReviewChapterItem = {
  workId: string;
  workTitle: string;
  workCoverUrl: string | null;
  chapter: Chapter;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string | null;
  category: DraftReviewCategory;
  pageCount: number;
  warningCount: number;
};

type DraftReviewWorkGroup = {
  workId: string;
  workTitle: string;
  workCoverUrl: string | null;
  items: DraftReviewChapterItem[];
};

const DRAFT_CATEGORY_ORDER: DraftReviewCategory[] = [
  "Listo",
  "Borrador",
  "Procesando",
];

function classifyDraftReview(chapter: Chapter): DraftReviewCategory {
  if (
    chapter.revisionStatus === "PROCESSING" ||
    chapter.status === "PROCESSING"
  ) {
    return "Procesando";
  }
  if (chapter.revisionStatus === "READY" || chapter.status === "READY") {
    return "Listo";
  }
  return "Borrador";
}

function classifyImageWarning(warning: string): ImageWarningCategory {
  const normalized = warning.toLowerCase();
  if (normalized.includes("falta imagen")) return "Faltante";
  if (normalized.includes("repite")) return "Duplicada";
  if (normalized.includes("vacía") || normalized.includes("uniforme")) {
    return "Vacía";
  }
  return "Otro";
}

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
  const [expandedWorkIds, setExpandedWorkIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [retryingWorkId, setRetryingWorkId] = useState<string | null>(null);
  const [imageWarningsOpen, setImageWarningsOpen] = useState(false);
  const [activeWarningCategory, setActiveWarningCategory] = useState<
    ImageWarningCategory | "ALL"
  >("ALL");
  const [expandedWarningWorkIds, setExpandedWarningWorkIds] = useState<
    Set<string>
  >(() => new Set());
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueSort, setQueueSort] = useState<
    "alpha-asc" | "alpha-desc" | "count-desc" | "count-asc"
  >("alpha-asc");
  const [expandedQueueWorkIds, setExpandedQueueWorkIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [activeDraftCategory, setActiveDraftCategory] = useState<
    DraftReviewCategory | "ALL"
  >("ALL");
  const [expandedDraftWorkIds, setExpandedDraftWorkIds] = useState<Set<string>>(
    () => new Set(),
  );

  const {
    queuedCount,
    pausedCount,
    queuedItems,
    failedItems,
    imageWarningItems,
    totalWarningPages,
    draftReviewItems,
  } = useMemo(() => {
    let queued = 0;
    let paused = 0;
    const queuedList: Array<{
      workId: string;
      workTitle: string;
      workCoverUrl: string | null;
      chapterId: string;
      chapterNumber: string;
      chapterTitle: string | null;
      status: string;
    }> = [];
    const failed: FailedChapterItem[] = [];
    const imgWarnings: ImageWarningChapterItem[] = [];
    const drafts: DraftReviewChapterItem[] = [];
    let warningPages = 0;

    for (const work of works) {
      for (const chapter of work.chapters) {
        if (
          chapter.job?.status === "QUEUED" ||
          chapter.job?.status === "RUNNING" ||
          chapter.job?.status === "PAUSED" ||
          chapter.revisionStatus === "PROCESSING"
        ) {
          const jobStatus = chapter.job?.status ?? chapter.revisionStatus;
          if (jobStatus === "PAUSED") paused += 1;
          else queued += 1;
          queuedList.push({
            workId: work.id,
            workTitle: work.title,
            workCoverUrl: work.coverUrl ?? null,
            chapterId: chapter.id,
            chapterNumber: chapter.number,
            chapterTitle: chapter.title,
            status: jobStatus,
          });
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

        const rawWarnings: PageWarning[] =
          chapter.pages.length > 0
            ? chapter.pages
                .filter(
                  (page): page is typeof page & { warning: string } =>
                    typeof page.warning === "string" && page.warning.length > 0,
                )
                .map((page) => ({
                  id: page.id,
                  position: page.position,
                  warning: page.warning,
                }))
            : (chapter.pageWarnings ?? []).filter((page) =>
                Boolean(page.warning),
              );

        if (rawWarnings.length > 0) {
          const sortedWarnings = [...rawWarnings].sort(
            (a, b) => a.position - b.position,
          );
          warningPages += sortedWarnings.length;
          imgWarnings.push({
            workId: work.id,
            workTitle: work.title,
            workCoverUrl: work.coverUrl ?? null,
            chapter,
            chapterId: chapter.id,
            chapterNumber: chapter.number,
            chapterTitle: chapter.title,
            warnings: sortedWarnings,
          });
        }

        if (
          ["DRAFT", "READY", "PROCESSING"].includes(chapter.status) ||
          ["DRAFT", "READY", "PROCESSING"].includes(chapter.revisionStatus)
        ) {
          const pageCount = chapter.pageCount ?? chapter.pages.length;
          const warningCount =
            chapter.pages.length > 0
              ? chapter.pages.filter((page) => Boolean(page.warning)).length
              : (chapter.pageWarnings?.length ?? 0);
          drafts.push({
            workId: work.id,
            workTitle: work.title,
            workCoverUrl: work.coverUrl ?? null,
            chapter,
            chapterId: chapter.id,
            chapterNumber: chapter.number,
            chapterTitle: chapter.title,
            category: classifyDraftReview(chapter),
            pageCount,
            warningCount,
          });
        }
      }
    }

    return {
      queuedCount: queued,
      pausedCount: paused,
      queuedItems: queuedList,
      failedItems: failed,
      imageWarningItems: imgWarnings,
      totalWarningPages: warningPages,
      draftReviewItems: drafts,
    };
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
    if (!errorsOpen && !imageWarningsOpen && !draftsOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setErrorsOpen(false);
        setImageWarningsOpen(false);
        setDraftsOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [errorsOpen, imageWarningsOpen, draftsOpen]);

  const warningCategoryFilters = useMemo(() => {
    const counts = new Map<ImageWarningCategory, number>();
    for (const item of imageWarningItems) {
      for (const warning of item.warnings) {
        const category = classifyImageWarning(warning.warning);
        counts.set(category, (counts.get(category) ?? 0) + 1);
      }
    }
    return WARNING_CATEGORY_ORDER.filter((category) =>
      counts.has(category),
    ).map((category) => [category, counts.get(category) ?? 0] as const);
  }, [imageWarningItems]);

  const effectiveWarningCategory: ImageWarningCategory | "ALL" =
    activeWarningCategory !== "ALL" &&
    warningCategoryFilters.some(([cat]) => cat === activeWarningCategory)
      ? activeWarningCategory
      : "ALL";

  const filteredImageWarningItems = useMemo(() => {
    if (effectiveWarningCategory === "ALL") return imageWarningItems;
    const filtered: ImageWarningChapterItem[] = [];
    for (const item of imageWarningItems) {
      const matchingWarnings = item.warnings.filter(
        (warning) =>
          classifyImageWarning(warning.warning) === effectiveWarningCategory,
      );
      if (matchingWarnings.length > 0) {
        filtered.push({ ...item, warnings: matchingWarnings });
      }
    }
    return filtered;
  }, [imageWarningItems, effectiveWarningCategory]);

  const allWarningWorkCount = useMemo(
    () => new Set(imageWarningItems.map((item) => item.workId)).size,
    [imageWarningItems],
  );

  const imageWarningGroups = useMemo<ImageWarningWorkGroup[]>(() => {
    const map = new Map<string, ImageWarningWorkGroup>();
    for (const item of filteredImageWarningItems) {
      let group = map.get(item.workId);
      if (!group) {
        group = {
          workId: item.workId,
          workTitle: item.workTitle,
          workCoverUrl: item.workCoverUrl,
          items: [],
          totalPages: 0,
        };
        map.set(item.workId, group);
      }
      group.items.push(item);
      group.totalPages += item.warnings.length;
    }

    const groups = Array.from(map.values());
    for (const group of groups) {
      group.items.sort((a, b) =>
        compareChapterNumbers(a.chapterNumber, b.chapterNumber),
      );
    }
    groups.sort((a, b) => {
      if (b.items.length !== a.items.length) {
        return b.items.length - a.items.length;
      }
      return a.workTitle.localeCompare(b.workTitle, "es");
    });
    return groups;
  }, [filteredImageWarningItems]);

  const draftCategoryFilters = useMemo(() => {
    const counts = new Map<DraftReviewCategory, number>();
    for (const item of draftReviewItems) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return DRAFT_CATEGORY_ORDER.filter((category) => counts.has(category)).map(
      (category) => [category, counts.get(category) ?? 0] as const,
    );
  }, [draftReviewItems]);

  const effectiveDraftCategory: DraftReviewCategory | "ALL" =
    activeDraftCategory !== "ALL" &&
    draftCategoryFilters.some(([cat]) => cat === activeDraftCategory)
      ? activeDraftCategory
      : "ALL";

  const filteredDraftItems = useMemo(() => {
    if (effectiveDraftCategory === "ALL") return draftReviewItems;
    return draftReviewItems.filter(
      (item) => item.category === effectiveDraftCategory,
    );
  }, [draftReviewItems, effectiveDraftCategory]);

  const allDraftWorkCount = useMemo(
    () => new Set(draftReviewItems.map((item) => item.workId)).size,
    [draftReviewItems],
  );

  const draftWorkGroups = useMemo<DraftReviewWorkGroup[]>(() => {
    const map = new Map<string, DraftReviewWorkGroup>();
    for (const item of filteredDraftItems) {
      let group = map.get(item.workId);
      if (!group) {
        group = {
          workId: item.workId,
          workTitle: item.workTitle,
          workCoverUrl: item.workCoverUrl,
          items: [],
        };
        map.set(item.workId, group);
      }
      group.items.push(item);
    }

    const groups = Array.from(map.values());
    for (const group of groups) {
      group.items.sort((a, b) =>
        compareChapterNumbers(a.chapterNumber, b.chapterNumber),
      );
    }
    groups.sort((a, b) => {
      if (b.items.length !== a.items.length) {
        return b.items.length - a.items.length;
      }
      return a.workTitle.localeCompare(b.workTitle, "es");
    });
    return groups;
  }, [filteredDraftItems]);

  function handleOpenFailedChapter(item: {
    workId: string;
    chapterId: string;
  }) {
    setErrorsOpen(false);
    setImageWarningsOpen(false);
    setDraftsOpen(false);
    model.setWorkId(item.workId);
    model.setChapterId(item.chapterId);
    model.setPreview(false);
    model.setDraftPages(null);
    model.setUndoPages(null);
  }

  function toggleDraftWorkGroup(workId: string) {
    setExpandedDraftWorkIds((prev) => {
      const next = new Set(prev);
      if (next.has(workId)) {
        next.delete(workId);
      } else {
        next.add(workId);
      }
      return next;
    });
  }

  function toggleWarningWorkGroup(workId: string) {
    setExpandedWarningWorkIds((prev) => {
      const next = new Set(prev);
      if (next.has(workId)) {
        next.delete(workId);
      } else {
        next.add(workId);
      }
      return next;
    });
  }

  function toggleQueueWorkGroup(workId: string) {
    setExpandedQueueWorkIds((prev) => {
      const next = new Set(prev);
      if (next.has(workId)) next.delete(workId);
      else next.add(workId);
      return next;
    });
  }

  const queuedWorkGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        workId: string;
        workTitle: string;
        workCoverUrl: string | null;
        items: typeof queuedItems;
        queued: number;
        paused: number;
        running: number;
      }
    >();
    for (const item of queuedItems) {
      let group = map.get(item.workId);
      if (!group) {
        group = {
          workId: item.workId,
          workTitle: item.workTitle,
          workCoverUrl: item.workCoverUrl,
          items: [],
          queued: 0,
          paused: 0,
          running: 0,
        };
        map.set(item.workId, group);
      }
      group.items.push(item);
      if (item.status === "PAUSED") group.paused += 1;
      else if (item.status === "RUNNING") group.running += 1;
      else group.queued += 1;
    }
    const groups = Array.from(map.values());
    for (const group of groups) {
      group.items.sort((a, b) =>
        compareChapterNumbers(a.chapterNumber, b.chapterNumber),
      );
    }
    groups.sort((a, b) => {
      if (queueSort === "alpha-desc") {
        return b.workTitle.localeCompare(a.workTitle, "es", {
          sensitivity: "base",
        });
      }
      if (queueSort === "count-desc") {
        if (b.items.length !== a.items.length) {
          return b.items.length - a.items.length;
        }
        return a.workTitle.localeCompare(b.workTitle, "es", {
          sensitivity: "base",
        });
      }
      if (queueSort === "count-asc") {
        if (a.items.length !== b.items.length) {
          return a.items.length - b.items.length;
        }
        return a.workTitle.localeCompare(b.workTitle, "es", {
          sensitivity: "base",
        });
      }
      return a.workTitle.localeCompare(b.workTitle, "es", {
        sensitivity: "base",
      });
    });
    return groups;
  }, [queuedItems, queueSort]);

  function toggleWorkGroup(workId: string) {
    setExpandedWorkIds((prev) => {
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
  const warningChaptersLabel =
    imageWarningItems.length === 1
      ? "1 capítulo"
      : `${imageWarningItems.length} capítulos`;
  const warningPagesLabel =
    totalWarningPages === 1 ? "1 imagen" : `${totalWarningPages} imágenes`;
  const warningWorksLabel =
    allWarningWorkCount === 1 ? "1 obra" : `${allWarningWorkCount} obras`;
  const draftChaptersLabel =
    draftReviewItems.length === 1
      ? "1 capítulo"
      : `${draftReviewItems.length} capítulos`;
  const draftWorksLabel =
    allDraftWorkCount === 1 ? "1 obra" : `${allDraftWorkCount} obras`;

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

        <button
          type="button"
          className="pub-kpi-card is-clickable"
          onClick={() => setDraftsOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={draftsOpen}
        >
          <div className="pub-kpi-top">
            <span>Borrador / revisión</span>
            <FileClock size={17} aria-hidden="true" />
          </div>
          <strong>{draftReviewItems.length}</strong>
          <small>
            {draftReviewItems.length > 0
              ? "Ver en edición / por publicar →"
              : "Sin borradores pendientes"}
          </small>
        </button>

        <button
          type="button"
          className={`pub-kpi-card is-clickable${
            queuedCount > 0 || pausedCount > 0 ? " is-attention" : ""
          }`}
          onClick={() => setQueueOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={queueOpen}
        >
          <div className="pub-kpi-top">
            <span>Trabajos en cola</span>
            <Activity size={17} aria-hidden="true" />
          </div>
          <strong>{queuedCount + pausedCount}</strong>
          <small>
            {queuedCount + pausedCount > 0
              ? pausedCount > 0
                ? `${queuedCount} en cola · ${pausedCount} pausado(s) →`
                : "Ver y pausar cola →"
              : "Cola vacía"}
          </small>
        </button>

        <button
          type="button"
          className={`pub-kpi-card is-clickable${
            imageWarningItems.length > 0 ? " is-warning" : ""
          }`}
          onClick={() => setImageWarningsOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={imageWarningsOpen}
        >
          <div className="pub-kpi-top">
            <span>Imágenes con error</span>
            <ImageOff size={17} aria-hidden="true" />
          </div>
          <strong>{imageWarningItems.length}</strong>
          <small>
            {imageWarningItems.length > 0
              ? `${
                  totalWarningPages === 1
                    ? "1 imagen por revisar"
                    : `${totalWarningPages} imágenes por revisar`
                } →`
              : "Sin imágenes con error"}
          </small>
        </button>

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
                      const isExpanded = expandedWorkIds.has(group.workId);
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

      {imageWarningsOpen && (
        <div
          className="pub-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setImageWarningsOpen(false);
            }
          }}
        >
          <section
            className="pub-modal pub-modal-work"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pub-imgwarn-modal-title"
          >
            <div className="pub-modal-head">
              <div>
                <span className="pub-kicker">INCIDENCIAS DE IMÁGENES</span>
                <h2 id="pub-imgwarn-modal-title">
                  Capítulos con imágenes con error
                </h2>
                {imageWarningItems.length > 0 && (
                  <p className="pub-error-summary">
                    {warningChaptersLabel} ({warningPagesLabel}) en{" "}
                    {warningWorksLabel}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="pub-modal-close"
                aria-label="Cerrar capítulos con imágenes con error"
                onClick={() => setImageWarningsOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="pub-form-scroll">
              {imageWarningItems.length === 0 ? (
                <p className="pub-error-empty">
                  No hay capítulos con imágenes con error en este momento.
                </p>
              ) : (
                <div className="pub-error-content">
                  {warningCategoryFilters.length > 1 && (
                    <div
                      className="pub-error-filters"
                      role="group"
                      aria-label="Filtrar incidencias de imágenes por tipo"
                    >
                      <button
                        type="button"
                        className="pub-error-chip pub-imgwarn-chip"
                        aria-pressed={effectiveWarningCategory === "ALL"}
                        onClick={() => setActiveWarningCategory("ALL")}
                      >
                        Todos ({totalWarningPages})
                      </button>
                      {warningCategoryFilters.map(([category, count]) => (
                        <button
                          key={category}
                          type="button"
                          className="pub-error-chip pub-imgwarn-chip"
                          aria-pressed={effectiveWarningCategory === category}
                          onClick={() => setActiveWarningCategory(category)}
                        >
                          {category} ({count})
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="pub-error-groups">
                    {imageWarningGroups.map((group) => {
                      const isExpanded = expandedWarningWorkIds.has(
                        group.workId,
                      );
                      const panelId = `pub-imgwarn-group-${group.workId}`;
                      const groupChaptersLabel =
                        group.items.length === 1
                          ? "1 cap."
                          : `${group.items.length} caps.`;
                      const groupPagesLabel =
                        group.totalPages === 1
                          ? "1 imagen"
                          : `${group.totalPages} imágenes`;
                      return (
                        <div
                          key={group.workId}
                          className="pub-error-group pub-imgwarn-group"
                        >
                          <div className="pub-error-group-head pub-imgwarn-group-head">
                            <button
                              type="button"
                              className="pub-error-group-toggle"
                              aria-expanded={isExpanded}
                              aria-controls={panelId}
                              onClick={() =>
                                toggleWarningWorkGroup(group.workId)
                              }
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
                                <span className="pub-imgwarn-pill">
                                  {groupChaptersLabel} · {groupPagesLabel}
                                </span>
                              </span>
                            </button>
                          </div>

                          {isExpanded && (
                            <div id={panelId} className="pub-error-list">
                              {group.items.map((item) => {
                                const count = item.warnings.length;
                                const countLabel =
                                  count === 1
                                    ? "1 imagen"
                                    : `${count} imágenes`;
                                return (
                                  <div
                                    key={`${item.workId}:${item.chapterId}`}
                                    className="pub-error-item pub-imgwarn-item"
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
                                        <span className="pub-imgwarn-pill">
                                          {countLabel}
                                        </span>
                                      </div>
                                      <ul className="pub-imgwarn-pages">
                                        {item.warnings.map((w) => (
                                          <li
                                            key={w.id}
                                            className="pub-imgwarn-page flex-wrap gap-2"
                                          >
                                            <span className="pub-imgwarn-badge">
                                              Pág. {w.position}
                                            </span>
                                            <span className="pub-imgwarn-text">
                                              {w.warning}
                                            </span>
                                            <button
                                              type="button"
                                              className="pub-ghost ml-auto min-h-7 px-2 text-[12px]"
                                              onClick={() =>
                                                void model.dismissPageWarning(
                                                  w.id,
                                                  item.chapterId,
                                                )
                                              }
                                            >
                                              Descartar
                                            </button>
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                    <div className="grid shrink-0 justify-items-end gap-1.5">
                                      <button
                                        type="button"
                                        className="pub-secondary min-h-8 px-2.5 text-[12px]"
                                        onClick={() =>
                                          void model.dismissChapterWarnings(
                                            item.chapterId,
                                          )
                                        }
                                      >
                                        <Trash2 size={13} aria-hidden="true" />
                                        Descartar capítulo
                                      </button>
                                      <button
                                        type="button"
                                        className="pub-error-action pub-imgwarn-action"
                                        onClick={() =>
                                          handleOpenFailedChapter(item)
                                        }
                                      >
                                        Ir al capítulo
                                        <ArrowRight
                                          size={14}
                                          aria-hidden="true"
                                        />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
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
                onClick={() => setImageWarningsOpen(false)}
              >
                Cerrar
              </button>
            </div>
          </section>
        </div>
      )}

      {draftsOpen && (
        <div
          className="pub-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setDraftsOpen(false);
            }
          }}
        >
          <section
            className="pub-modal pub-modal-work"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pub-drafts-modal-title"
          >
            <div className="pub-modal-head">
              <div>
                <span className="pub-kicker">PENDIENTES DE PUBLICACIÓN</span>
                <h2 id="pub-drafts-modal-title">
                  Capítulos en borrador o revisión
                </h2>
                {draftReviewItems.length > 0 && (
                  <p className="pub-error-summary">
                    {draftChaptersLabel} en {draftWorksLabel}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="pub-modal-close"
                aria-label="Cerrar capítulos en borrador o revisión"
                onClick={() => setDraftsOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="pub-form-scroll">
              {draftReviewItems.length === 0 ? (
                <p className="pub-error-empty">
                  No hay capítulos en borrador o revisión en este momento.
                </p>
              ) : (
                <div className="pub-error-content">
                  {draftCategoryFilters.length > 1 && (
                    <div
                      className="pub-error-filters"
                      role="group"
                      aria-label="Filtrar capítulos en borrador o revisión por estado"
                    >
                      <button
                        type="button"
                        className="pub-error-chip pub-draft-chip"
                        aria-pressed={effectiveDraftCategory === "ALL"}
                        onClick={() => setActiveDraftCategory("ALL")}
                      >
                        Todos ({draftReviewItems.length})
                      </button>
                      {draftCategoryFilters.map(([category, count]) => (
                        <button
                          key={category}
                          type="button"
                          className="pub-error-chip pub-draft-chip"
                          aria-pressed={effectiveDraftCategory === category}
                          onClick={() => setActiveDraftCategory(category)}
                        >
                          {category} ({count})
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="pub-error-groups">
                    {draftWorkGroups.map((group) => {
                      const isExpanded = expandedDraftWorkIds.has(group.workId);
                      const panelId = `pub-draft-group-${group.workId}`;
                      const groupChaptersLabel =
                        group.items.length === 1
                          ? "1 cap."
                          : `${group.items.length} caps.`;
                      return (
                        <div
                          key={group.workId}
                          className="pub-error-group pub-draft-group"
                        >
                          <div className="pub-error-group-head pub-draft-group-head">
                            <button
                              type="button"
                              className="pub-error-group-toggle"
                              aria-expanded={isExpanded}
                              aria-controls={panelId}
                              onClick={() => toggleDraftWorkGroup(group.workId)}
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
                                <span className="pub-draft-pill">
                                  {groupChaptersLabel}
                                </span>
                              </span>
                            </button>
                          </div>

                          {isExpanded && (
                            <div id={panelId} className="pub-error-list">
                              {group.items.map((item) => {
                                const pagesLabel =
                                  item.pageCount === 0
                                    ? "Sin páginas"
                                    : item.pageCount === 1
                                      ? "1 página"
                                      : `${item.pageCount} páginas`;
                                const warningsLabel =
                                  item.warningCount === 1
                                    ? "1 aviso de imagen"
                                    : `${item.warningCount} avisos de imagen`;
                                return (
                                  <button
                                    key={`${item.workId}:${item.chapterId}`}
                                    type="button"
                                    className="pub-error-item pub-draft-item"
                                    onClick={() =>
                                      handleOpenFailedChapter(item)
                                    }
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
                                        <span
                                          className={`pub-draft-pill${
                                            item.category === "Listo"
                                              ? " is-ready"
                                              : item.category === "Procesando"
                                                ? " is-processing"
                                                : " is-draft"
                                          }`}
                                        >
                                          {item.category}
                                        </span>
                                      </div>
                                      <div className="pub-draft-meta">
                                        <span>{pagesLabel}</span>
                                        {item.warningCount > 0 && (
                                          <span className="pub-draft-warning">
                                            · {warningsLabel}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <span className="pub-error-action pub-draft-action">
                                      Ir al capítulo
                                      <ArrowRight
                                        size={14}
                                        aria-hidden="true"
                                      />
                                    </span>
                                  </button>
                                );
                              })}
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
                onClick={() => setDraftsOpen(false)}
              >
                Cerrar
              </button>
            </div>
          </section>
        </div>
      )}

      {queueOpen && (
        <div
          className="pub-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQueueOpen(false);
          }}
        >
          <section
            className="pub-modal pub-modal-errors flex max-h-[84vh] flex-col overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="studio-queue-modal-title"
          >
            <div className="pub-modal-head flex shrink-0 items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="studio-queue-modal-title">Trabajos en cola</h2>
                <p>
                  {queuedWorkGroups.length} obra(s) · {queuedCount} en espera/procesando · {pausedCount} pausado(s)
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <select
                  aria-label="Ordenar trabajos en cola"
                  className="min-h-8 rounded-[8px] border border-white/15 bg-[#1b1a23] px-2.5 text-[12px] text-[#e9e6f0]"
                  value={queueSort}
                  onChange={(e) =>
                    setQueueSort(
                      e.target.value as
                        | "alpha-asc"
                        | "alpha-desc"
                        | "count-desc"
                        | "count-asc",
                    )
                  }
                >
                  <option value="alpha-asc">A–Z</option>
                  <option value="alpha-desc">Z–A</option>
                  <option value="count-desc">Más capítulos</option>
                  <option value="count-asc">Menos capítulos</option>
                </select>
                <button
                  type="button"
                  className="pub-icon-btn shrink-0"
                  aria-label="Cerrar"
                  onClick={() => setQueueOpen(false)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="pub-error-modal-body min-h-0 flex-1 overflow-y-auto">
              {queuedWorkGroups.length === 0 ? (
                <p className="pub-empty-hint">
                  No hay trabajos en cola ni pausados en este momento.
                </p>
              ) : (
                <div className="pub-error-groups">
                  {queuedWorkGroups.map((group) => {
                    const isExpanded = expandedQueueWorkIds.has(group.workId);
                    const panelId = `queue-group-${group.workId}`;
                    const summaryParts: string[] = [];
                    if (group.running > 0) summaryParts.push(`${group.running} procesando`);
                    if (group.queued > 0) summaryParts.push(`${group.queued} en cola`);
                    if (group.paused > 0) summaryParts.push(`${group.paused} pausado(s)`);
                    return (
                      <div key={group.workId} className="pub-error-group">
                        <div className="pub-error-group-head flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            className="pub-error-group-toggle min-w-0 flex-1"
                            aria-expanded={isExpanded}
                            aria-controls={panelId}
                            onClick={() => toggleQueueWorkGroup(group.workId)}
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
                              <span className="pub-imgwarn-pill">
                                {summaryParts.join(" · ")}
                              </span>
                            </span>
                          </button>
                          <div className="flex shrink-0 items-center gap-1.5 pr-2">
                            {group.queued > 0 && (
                              <button
                                type="button"
                                className="pub-secondary min-h-8 px-2.5 text-[12px]"
                                onClick={() =>
                                  void model.pauseWorkJobs(group.workId)
                                }
                              >
                                <Pause size={13} aria-hidden="true" />
                                Pausar obra
                              </button>
                            )}
                            {group.paused > 0 && (
                              <button
                                type="button"
                                className="pub-secondary min-h-8 px-2.5 text-[12px]"
                                onClick={() =>
                                  void model.resumeWorkJobs(group.workId)
                                }
                              >
                                <Play size={13} aria-hidden="true" />
                                Reanudar obra
                              </button>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div id={panelId} className="pub-error-list">
                            {group.items.map((item) => (
                              <div
                                key={`${item.workId}:${item.chapterId}`}
                                className="pub-error-item"
                              >
                                <div className="pub-error-item-main">
                                  <span className="pub-error-item-title">
                                    Cap. {item.chapterNumber}
                                    {item.chapterTitle
                                      ? ` — ${item.chapterTitle}`
                                      : ""}
                                  </span>
                                  <span className="pub-error-item-subtitle">
                                    {item.status === "PAUSED"
                                      ? "Pausado"
                                      : item.status === "RUNNING"
                                        ? "Procesando ahora"
                                        : "En cola"}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  {item.status === "QUEUED" && (
                                    <button
                                      type="button"
                                      className="pub-secondary min-h-8 px-2.5 text-[12px]"
                                      onClick={() =>
                                        void model.pauseChapterJob(item.chapterId)
                                      }
                                    >
                                      <Pause size={13} aria-hidden="true" />
                                      Pausar
                                    </button>
                                  )}
                                  {item.status === "PAUSED" && (
                                    <button
                                      type="button"
                                      className="pub-secondary min-h-8 px-2.5 text-[12px]"
                                      onClick={() =>
                                        void model.resumeChapterJob(
                                          item.chapterId,
                                        )
                                      }
                                    >
                                      <Play size={13} aria-hidden="true" />
                                      Reanudar
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pub-modal-actions shrink-0">
              {queuedCount > 0 && (
                <button
                  type="button"
                  className="pub-secondary"
                  onClick={() => void model.pauseAllQueuedJobs()}
                >
                  <Pause size={14} aria-hidden="true" />
                  Pausar en cola
                </button>
              )}
              {pausedCount > 0 && (
                <button
                  type="button"
                  className="pub-secondary"
                  onClick={() => void model.resumeAllPausedJobs()}
                >
                  <Play size={14} aria-hidden="true" />
                  Reanudar pausados
                </button>
              )}
              <button
                type="button"
                className="pub-ghost"
                onClick={() => setQueueOpen(false)}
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
