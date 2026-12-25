"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { sileo } from "sileo";

import {
  Page,
  Chapter,
  Work,
  WithdrawTarget,
  WorksRefreshReport,
  ImportResult,
  StudioToastInput,
} from "./types";
import {
  DEMOGRAPHY_OPTIONS,
  terminal,
  isSupportedCoverFile,
  appendCacheBust,
  normalizeSearch,
  getChapterLiveStatus,
} from "./presentation";
import { request } from "./api";

export type StudioWorkSort =
  | "recent"
  | "title-asc"
  | "title-desc"
  | "year-desc"
  | "year-asc"
  | "chapters-desc"
  | "chapters-asc";

const WORK_SORT_STORAGE_KEY = "kornhwa.studio.workSort";
const VALID_WORK_SORTS: readonly StudioWorkSort[] = [
  "recent",
  "title-asc",
  "title-desc",
  "year-desc",
  "year-asc",
  "chapters-desc",
  "chapters-asc",
];

function hasProcessingChapters(w: Work): boolean {
  return w.chapters.some(
    (c) =>
      c.job?.status === "QUEUED" ||
      c.job?.status === "RUNNING" ||
      c.revisionStatus === "PROCESSING",
  );
}

function parseStudioPath(pathname: string): {
  workId: string;
  chapterId: string;
} {
  const chapterMatch = pathname.match(
    /^\/estudio\/obras\/([^/]+)\/capitulos\/([^/]+)\/?$/,
  );
  if (chapterMatch) {
    return {
      workId: decodeURIComponent(chapterMatch[1]),
      chapterId: decodeURIComponent(chapterMatch[2]),
    };
  }
  const workMatch = pathname.match(/^\/estudio\/obras\/([^/]+)\/?$/);
  if (workMatch) {
    return {
      workId: decodeURIComponent(workMatch[1]),
      chapterId: "",
    };
  }
  return { workId: "", chapterId: "" };
}

function buildStudioPath(workId: string, chapterId: string): string {
  if (!workId) return "/estudio";
  if (!chapterId) return `/estudio/obras/${encodeURIComponent(workId)}`;
  return `/estudio/obras/${encodeURIComponent(workId)}/capitulos/${encodeURIComponent(chapterId)}`;
}

export function useStudio({
  initialWorkId,
  initialChapterId,
  initialAction,
}: {
  initialWorkId?: string;
  initialChapterId?: string;
  initialAction?: string;
} = {}) {
  const [works, setWorks] = useState<Work[]>([]);
  const [workId, setWorkId] = useState(initialWorkId ?? "");
  const [chapterId, setChapterId] = useState(
    initialWorkId && initialChapterId ? initialChapterId : "",
  );
  const [loading, setLoading] = useState(true);
  const [chapterLoading, setChapterLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [preview, setPreview] = useState(false);
  const [undoPages, setUndoPages] = useState<Page[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [withdrawTarget, setWithdrawTarget] = useState<WithdrawTarget>(null);
  const [form, setForm] = useState<
    "create-work" | "edit-work" | "chapter" | null
  >(null);
  const [editingWork, setEditingWork] = useState<Work | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [updatingWorks, setUpdatingWorks] = useState(false);
  const [updateReport, setUpdateReport] = useState<WorksRefreshReport | null>(
    null,
  );
  const [draftPages, setDraftPages] = useState<Page[] | null>(null);
  const [modalCoverFile, setModalCoverFile] = useState<File | null>(null);
  const [modalCoverPreview, setModalCoverPreview] = useState<string | null>(
    null,
  );
  const [modalCoverDrag, setModalCoverDrag] = useState(false);
  const [workCoverDrag, setWorkCoverDrag] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingChapterCover, setUploadingChapterCover] = useState(false);
  const [retryingChapterId, setRetryingChapterId] = useState<string | null>(
    null,
  );
  const [coverBust, setCoverBust] = useState<Record<string, number>>({});
  const [chapterUploadDrag, setChapterUploadDrag] = useState(false);
  const [draggingPageIndex, setDraggingPageIndex] = useState<number | null>(
    null,
  );
  const [dragOverPageIndex, setDragOverPageIndex] = useState<number | null>(
    null,
  );

  // Dashboard filter & view state
  const [searchQuery, setSearchQuery] = useState("");
  const [filterFormat, setFilterFormat] = useState("");
  const [filterDemography, setFilterDemography] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [workSort, setWorkSortState] = useState<StudioWorkSort>("recent");
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(WORK_SORT_STORAGE_KEY);
      if (stored && (VALID_WORK_SORTS as readonly string[]).includes(stored)) {
        setWorkSortState(stored as StudioWorkSort);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const setWorkSort = useCallback((next: StudioWorkSort) => {
    setWorkSortState(next);
    try {
      window.localStorage.setItem(WORK_SORT_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const appliedInitialRef = useRef(false);
  const fromPopStateRef = useRef(false);
  const lastViewKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (appliedInitialRef.current || !initialWorkId || !works.length) return;
    const matchedWork = works.find((w) => w.id === initialWorkId);
    if (matchedWork) {
      setWorkId(initialWorkId);
      if (
        initialChapterId &&
        matchedWork.chapters.some((c) => c.id === initialChapterId)
      ) {
        setChapterId(initialChapterId);
      }
      if (initialAction === "nuevo-capitulo") setForm("chapter");
      appliedInitialRef.current = true;
    }
  }, [initialWorkId, initialChapterId, initialAction, works]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!window.location.pathname.startsWith("/estudio")) return;
    if (fromPopStateRef.current) {
      fromPopStateRef.current = false;
      return;
    }
    const nextPath = buildStudioPath(workId, chapterId);
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, "", nextPath);
    }
    if (lastViewKeyRef.current !== null && lastViewKeyRef.current !== workId) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
    lastViewKeyRef.current = workId;
  }, [workId, chapterId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function handlePopState() {
      if (!window.location.pathname.startsWith("/estudio")) return;
      const parsed = parseStudioPath(window.location.pathname);
      fromPopStateRef.current = true;
      setWorkId(parsed.workId);
      setChapterId(parsed.chapterId);
      setPreview(false);
      setDraftPages(null);
      setUndoPages(null);
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const drag = useRef(-1);
  const input = useRef<HTMLInputElement>(null);
  const modalCoverInput = useRef<HTMLInputElement>(null);
  const workCoverInput = useRef<HTMLInputElement>(null);
  const chapterCoverInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPreview(false);
    setDraftPages(null);
    setUndoPages(null);
    setChapterUploadDrag(false);
    setWorkCoverDrag(false);
    setDraggingPageIndex(null);
    setDragOverPageIndex(null);
    setError("");
  }, [workId, chapterId]);

  useEffect(() => {
    return () => {
      if (modalCoverPreview) URL.revokeObjectURL(modalCoverPreview);
    };
  }, [modalCoverPreview]);

  useEffect(() => {
    if (!form && !confirm && !withdrawTarget) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (form && !savingForm) {
        setForm(null);
        setEditingWork(null);
        setModalCoverFile(null);
        setModalCoverPreview(null);
        setModalCoverDrag(false);
        setError("");
      } else if (confirm) {
        setConfirm(false);
      } else if (withdrawTarget) {
        setWithdrawTarget(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [form, savingForm, confirm, withdrawTarget]);

  const work = works.find((item) => item.id === workId) ?? null;
  const chapter = work?.chapters.find((item) => item.id === chapterId) ?? null;

  const refresh = useCallback(async () => {
    const data = await request<Work[]>("/works?light=true");
    setWorks((prev) => {
      if (!prev.length) return data;
      const prevChapters = new Map<string, Chapter>();
      for (const w of prev) {
        for (const c of w.chapters) {
          prevChapters.set(c.id, c);
        }
      }
      return data.map((w) => ({
        ...w,
        chapters: w.chapters.map((c) => {
          const existing = prevChapters.get(c.id);
          if (
            existing &&
            existing.pages.length > 0 &&
            c.pages.length === 0 &&
            existing.revisionId === c.revisionId &&
            existing.version === c.version
          ) {
            return {
              ...c,
              pages: existing.pages,
              pageCount:
                c.pageCount ?? existing.pageCount ?? existing.pages.length,
            };
          }
          return c;
        }),
      }));
    });
    return data;
  }, []);

  useEffect(() => {
    void refresh()
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [refresh]);

  // On-demand chapter page loading for lightweight catalog responses
  useEffect(() => {
    if (!chapter || chapter.pages.length > 0 || (chapter.pageCount ?? 0) <= 0) {
      setChapterLoading(false);
      return;
    }
    let cancelled = false;
    setChapterLoading(true);
    void request<Chapter>(`/chapters/${chapter.id}`)
      .then((fresh) => {
        if (cancelled) return;
        setWorks((current) =>
          current.map((w) => ({
            ...w,
            chapters: w.chapters.map((c) => (c.id === fresh.id ? fresh : c)),
          })),
        );
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setChapterLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    chapterId,
    chapter?.id,
    chapter?.revisionId,
    chapter?.version,
    chapter?.pages.length,
    chapter?.pageCount,
  ]);

  // Live poll for active chapter job
  useEffect(() => {
    if (!chapterId || !chapter?.job || terminal.includes(chapter.job.status))
      return;
    let cancelled = false;
    let inFlight = false;
    const poll = () => {
      if (cancelled || document.hidden || inFlight) return;
      inFlight = true;
      void request<Chapter>(`/chapters/${chapterId}`)
        .then((fresh) => {
          if (cancelled) return;
          setWorks((current) =>
            current.map((w) =>
              w.id === workId
                ? {
                    ...w,
                    chapters: w.chapters.map((c) =>
                      c.id === chapterId ? fresh : c,
                    ),
                  }
                : w,
            ),
          );
        })
        .catch((e: Error) => {
          if (!cancelled) setError(e.message);
        })
        .finally(() => {
          inFlight = false;
        });
    };
    const onVisibilityChange = () => {
      if (!document.hidden) poll();
    };
    const timer = window.setInterval(poll, 1800);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [chapterId, chapter?.job?.status, workId]);

  // Live poll across catalog when any background job is queued or running (outside single-chapter view)
  const hasAnyActiveBackgroundJob = useMemo(
    () =>
      works.some((w) =>
        w.chapters.some(
          (c) =>
            c.id !== chapterId &&
            ((c.job && !terminal.includes(c.job.status)) ||
              c.revisionStatus === "PROCESSING"),
        ),
      ),
    [works, chapterId],
  );

  useEffect(() => {
    if (!hasAnyActiveBackgroundJob) return;
    let inFlight = false;
    const poll = () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      void refresh()
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    };
    const onVisibilityChange = () => {
      if (!document.hidden) poll();
    };
    const timer = window.setInterval(poll, 4000);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [hasAnyActiveBackgroundJob, refresh]);

  // KPI metrics calculated directly from works
  const kpis = useMemo(() => {
    let publishedWorks = 0;
    let publishedChapters = 0;
    let draftReviewChapters = 0;
    let jobsInQueueOrError = 0;

    for (const w of works) {
      if (w.status !== "DRAFT" && w.status !== "WITHDRAWN") {
        publishedWorks += 1;
      }
      for (const c of w.chapters) {
        if (c.status === "PUBLISHED") {
          publishedChapters += 1;
        }
        if (
          ["DRAFT", "READY", "PROCESSING"].includes(c.status) ||
          ["DRAFT", "READY", "PROCESSING"].includes(c.revisionStatus)
        ) {
          draftReviewChapters += 1;
        }
        if (c.job && ["QUEUED", "RUNNING", "FAILED"].includes(c.job.status)) {
          jobsInQueueOrError += 1;
        }
      }
    }
    return {
      publishedWorks,
      publishedChapters,
      draftReviewChapters,
      jobsInQueueOrError,
    };
  }, [works]);

  const demographyFilterOptions = useMemo(() => {
    const set = new Set<string>(DEMOGRAPHY_OPTIONS);
    for (const w of works) {
      if (w.demography) set.add(w.demography);
    }
    return Array.from(set);
  }, [works]);

  const filteredWorks = useMemo(() => {
    const q = normalizeSearch(searchQuery);
    const filtered = works.filter((w) => {
      if (filterFormat && w.type !== filterFormat) return false;
      if (filterDemography && (w.demography ?? "") !== filterDemography)
        return false;
      if (filterStatus && w.status !== filterStatus) return false;
      if (q) {
        const matchesTitle = normalizeSearch(w.title).includes(q);
        const matchesAuthor = normalizeSearch(w.author ?? "").includes(q);
        const matchesAlias = (w.aliases ?? []).some((alias) =>
          normalizeSearch(alias).includes(q),
        );
        if (!matchesTitle && !matchesAuthor && !matchesAlias) return false;
      }
      return true;
    });

    const compareTitle = (a: Work, b: Work) =>
      a.title.localeCompare(b.title, "es", {
        sensitivity: "base",
        numeric: true,
      });

    return filtered
      .map((item, index) => ({
        item,
        index,
        processing: hasProcessingChapters(item) ? 1 : 0,
      }))
      .sort((a, b) => {
        if (a.processing !== b.processing) {
          return b.processing - a.processing;
        }
        switch (workSort) {
          case "title-asc":
            return compareTitle(a.item, b.item);
          case "title-desc":
            return compareTitle(b.item, a.item);
          case "year-desc": {
            const aHas = a.item.releaseYear != null;
            const bHas = b.item.releaseYear != null;
            if (aHas !== bHas) return aHas ? -1 : 1;
            if (aHas && bHas && a.item.releaseYear !== b.item.releaseYear) {
              return (
                (b.item.releaseYear as number) - (a.item.releaseYear as number)
              );
            }
            return compareTitle(a.item, b.item);
          }
          case "year-asc": {
            const aHas = a.item.releaseYear != null;
            const bHas = b.item.releaseYear != null;
            if (aHas !== bHas) return aHas ? -1 : 1;
            if (aHas && bHas && a.item.releaseYear !== b.item.releaseYear) {
              return (
                (a.item.releaseYear as number) - (b.item.releaseYear as number)
              );
            }
            return compareTitle(a.item, b.item);
          }
          case "chapters-desc":
            if (a.item.chapters.length !== b.item.chapters.length) {
              return b.item.chapters.length - a.item.chapters.length;
            }
            return compareTitle(a.item, b.item);
          case "chapters-asc":
            if (a.item.chapters.length !== b.item.chapters.length) {
              return a.item.chapters.length - b.item.chapters.length;
            }
            return compareTitle(a.item, b.item);
          case "recent":
          default:
            return a.index - b.index;
        }
      })
      .map((entry) => entry.item);
  }, [
    works,
    searchQuery,
    filterFormat,
    filterDemography,
    filterStatus,
    workSort,
  ]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() || filterFormat || filterDemography || filterStatus,
  );

  function clearFilters() {
    setSearchQuery("");
    setFilterFormat("");
    setFilterDemography("");
    setFilterStatus("");
  }

  function openWorkWorkspace(targetWorkId: string) {
    setWorkId(targetWorkId);
    setChapterId("");
    setError("");
    setNotice("");
  }

  function openCreateWorkModal() {
    setError("");
    setEditingWork(null);
    setModalCoverFile(null);
    setModalCoverPreview(null);
    setModalCoverDrag(false);
    setForm("create-work");
  }

  function openEditWorkModal(targetWork: Work) {
    setError("");
    setEditingWork(targetWork);
    setModalCoverFile(null);
    setModalCoverPreview(null);
    setModalCoverDrag(false);
    setForm("edit-work");
  }

  const activeProcessingRef = useRef<Map<string, boolean>>(new Map());

  const notify = useCallback(
    (toast: StudioToastInput & { duration?: number }) => {
      const defaultDuration =
        toast.kind === "error" || toast.kind === "warning" ? 10000 : 6500;
      const options = {
        title: toast.title,
        ...(toast.message ? { description: toast.message } : {}),
        duration: toast.duration ?? defaultDuration,
      };
      if (toast.kind === "success") sileo.success(options);
      else if (toast.kind === "error") sileo.error(options);
      else if (toast.kind === "warning") sileo.warning(options);
      else sileo.info(options);
    },
    [],
  );

  // Notify when chapters finish background processing (READY or FAILED)
  useEffect(() => {
    const nextProcessing = new Map<string, boolean>();
    const completedReady: Array<{ work: Work; chapter: Chapter }> = [];
    const completedFailed: Array<{ work: Work; chapter: Chapter }> = [];

    for (const w of works) {
      for (const c of w.chapters) {
        const isProcessing =
          Boolean(c.job && !terminal.includes(c.job.status)) ||
          c.revisionStatus === "PROCESSING";
        if (isProcessing) {
          nextProcessing.set(c.id, true);
        } else if (activeProcessingRef.current.has(c.id)) {
          if (
            c.revisionStatus === "READY" &&
            c.pages.length > 0 &&
            c.job?.status !== "FAILED"
          ) {
            completedReady.push({ work: w, chapter: c });
          } else if (
            c.job?.status === "FAILED" ||
            c.revisionStatus === "FAILED"
          ) {
            completedFailed.push({ work: w, chapter: c });
          }
        }
      }
    }

    activeProcessingRef.current = nextProcessing;

    if (completedReady.length > 0 && completedReady.length <= 2) {
      for (const { work: w, chapter: c } of completedReady) {
        notify({
          kind: "info",
          title: `Cap. ${c.number} de ${w.title} listo para publicar`,
          message: `Procesamiento completado (${c.pages.length} ${c.pages.length === 1 ? "página" : "páginas"}). Ya puedes revisarlo y publicarlo.`,
          duration: 7000,
        });
      }
    } else if (completedReady.length >= 3) {
      const workTitles = Array.from(
        new Set(completedReady.map((item) => item.work.title)),
      );
      const worksSummary =
        workTitles.length === 1
          ? workTitles[0]
          : `${workTitles.slice(0, 2).join(", ")}${workTitles.length > 2 ? ` y ${workTitles.length - 2} más` : ""}`;
      notify({
        kind: "info",
        title: `${completedReady.length} capítulos listos para publicar`,
        message: `${worksSummary}. Ya pueden revisarse y publicarse en masa.`,
        duration: 7500,
      });
    }

    if (completedFailed.length > 0) {
      const failedSummary =
        completedFailed.length === 1
          ? `Cap. ${completedFailed[0].chapter.number} de ${completedFailed[0].work.title}`
          : completedFailed
              .slice(0, 3)
              .map((item) => `Cap. ${item.chapter.number} (${item.work.title})`)
              .join(", ") +
            (completedFailed.length > 3
              ? ` y ${completedFailed.length - 3} más`
              : "");
      notify({
        kind: "warning",
        title:
          completedFailed.length === 1
            ? "Error al procesar capítulo"
            : `${completedFailed.length} capítulos fallaron al procesar`,
        message: `${failedSummary}. Revísalos para reintentar.`,
        duration: 9000,
      });
    }
  }, [works, notify]);

  function openImportModal() {
    setError("");
    setNotice("");
    setImportOpen(true);
  }

  function closeImportModal() {
    setImportOpen(false);
  }

  function openExistingWorkFromImport(targetWorkId: string) {
    setImportOpen(false);
    setWorkId(targetWorkId);
    setChapterId("");
    setError("");
    setNotice("");
  }

  async function handleImportedWork(result: ImportResult) {
    setImportOpen(false);
    setWorkId(result.workId);
    setChapterId("");
    setError("");
    const chaptersLabel =
      result.chaptersQueued === 1
        ? "1 capítulo"
        : `${result.chaptersQueued} capítulos`;
    const warningList = result.warnings ?? [];
    const warningsText = warningList.length ? ` ${warningList.join(" ")}` : "";
    setNotice(
      `Obra «${result.title}» importada: ${chaptersLabel} en cola de procesamiento.${warningsText}`,
    );
    notify({
      kind: warningList.length ? "warning" : "success",
      title: warningList.length
        ? "Obra importada con avisos"
        : "Obra importada",
      message: `«${result.title}»: ${chaptersLabel} en cola de procesamiento.${warningsText}`,
    });
    try {
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      notify({
        kind: "error",
        title: "No se pudo refrescar el catálogo del Estudio",
        message: (e as Error).message,
      });
    }
  }

  async function refreshFromSource(onlyOngoing = false) {
    if (updatingWorks) return;
    setError("");
    setNotice("");
    setUpdatingWorks(true);
    try {
      const report = await request<WorksRefreshReport>(
        `/imports/refresh${onlyOngoing ? "?onlyOngoing=true" : ""}`,
        { method: "POST", body: "{}" },
      );
      setUpdateReport(report);
      const updatedCount = report.updated.length;
      const issues = report.skipped.length + report.errors.length;
      if (report.checked === 0) {
        notify({
          kind: "info",
          title: onlyOngoing
            ? "No hay obras en emisión para actualizar"
            : "No hay obras para actualizar",
          message: onlyOngoing
            ? "Ninguna obra importada de las fuentes está marcada como en emisión."
            : "Crea o importa una obra antes de actualizar.",
        });
      } else if (updatedCount > 0) {
        const chaptersLabel =
          report.chaptersQueued === 1
            ? "1 capítulo nuevo"
            : `${report.chaptersQueued} capítulos nuevos`;
        notify({
          kind: "success",
          title: "Obras actualizadas",
          message: `${updatedCount} ${
            updatedCount === 1 ? "obra actualizada" : "obras actualizadas"
          } · ${chaptersLabel} en cola.${
            issues
              ? ` ${issues} ${issues === 1 ? "aviso" : "avisos"} en el reporte.`
              : ""
          }`,
        });
      } else if (report.errors.length > 0) {
        notify({
          kind: "error",
          title: "No se pudieron actualizar todas las obras",
          message: `${report.errors.length} ${
            report.errors.length === 1 ? "obra con error" : "obras con error"
          }. Revisa el reporte para ver el detalle.`,
        });
      } else if (report.skipped.length > 0) {
        notify({
          kind: "warning",
          title: "Revisión completada sin coincidencias",
          message: `${report.skipped.length} ${
            report.skipped.length === 1
              ? "obra sin coincidencia"
              : "obras sin coincidencia"
          } en las fuentes. Revisa el reporte.`,
        });
      } else {
        notify({
          kind: "info",
          title: "Todo al día",
          message: `Se revisaron ${report.checked} ${
            report.checked === 1 ? "obra" : "obras"
          } y no hay capítulos nuevos.`,
        });
      }
      try {
        await refresh();
      } catch (e) {
        setError((e as Error).message);
        notify({
          kind: "error",
          title: "No se pudo refrescar el catálogo del Estudio",
          message: (e as Error).message,
        });
      }
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      notify({
        kind: "error",
        title: "No se pudieron actualizar las obras",
        message,
      });
    } finally {
      setUpdatingWorks(false);
    }
  }

  function closeUpdateReport() {
    setUpdateReport(null);
  }

  function openCreateChapterModal(targetWork?: Work) {
    if (targetWork && targetWork.id !== workId) {
      setWorkId(targetWork.id);
      setChapterId("");
    }
    setError("");
    setForm("chapter");
  }

  async function action(run: () => Promise<void>) {
    setError("");
    setNotice("");
    try {
      await run();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function closeFormModal() {
    if (savingForm) return;
    setForm(null);
    setEditingWork(null);
    setModalCoverFile(null);
    setModalCoverPreview(null);
    setModalCoverDrag(false);
    setError("");
  }

  function selectModalCover(file: File | null) {
    if (!file) {
      setModalCoverFile(null);
      setModalCoverPreview(null);
      return;
    }
    if (!isSupportedCoverFile(file)) {
      setError("La portada debe ser una imagen JPG, PNG o WebP.");
      return;
    }
    setError("");
    setModalCoverFile(file);
    setModalCoverPreview(URL.createObjectURL(file));
  }

  async function uploadWorkCover(targetWorkId: string, file: File) {
    if (!isSupportedCoverFile(file)) {
      throw new Error("La portada debe ser una imagen JPG, PNG o WebP.");
    }
    const body = new FormData();
    body.append("file", file);
    const result = await request<{ coverUrl?: string | null }>(
      `/works/${encodeURIComponent(targetWorkId)}/cover`,
      { method: "POST", body },
    );
    const version = Date.now();
    setCoverBust((prev) => ({ ...prev, [targetWorkId]: version }));
    if (result?.coverUrl) {
      setWorks((current) =>
        current.map((item) =>
          item.id === targetWorkId
            ? { ...item, coverUrl: result.coverUrl }
            : item,
        ),
      );
    }
  }

  async function handleUpdateWorkCover(file: File | null) {
    if (!file || !work || work.status === "WITHDRAWN" || uploadingCover) return;
    setError("");
    setNotice("");
    setUploadingCover(true);
    try {
      await uploadWorkCover(work.id, file);
      await refresh();
      setNotice("Portada actualizada.");
      notify({ kind: "success", title: "Portada actualizada." });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleUpdateChapterCover(file: File | null) {
    if (
      !file ||
      !chapter ||
      !work ||
      work.status === "WITHDRAWN" ||
      uploadingChapterCover
    )
      return;
    if (!isSupportedCoverFile(file)) {
      const message = "La portada debe ser una imagen JPG, PNG o WebP.";
      setError(message);
      notify({
        kind: "error",
        title: "No se pudo actualizar la portada del capítulo",
        message,
      });
      return;
    }
    setError("");
    setNotice("");
    setUploadingChapterCover(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const result = await request<{ coverUrl?: string | null }>(
        `/chapters/${encodeURIComponent(chapter.id)}/cover`,
        { method: "POST", body },
      );
      const coverUrl =
        result?.coverUrl ?? `/api/media/chapters/${chapter.id}/cover`;
      setCoverBust((prev) => ({ ...prev, [chapter.id]: Date.now() }));
      setWorks((current) =>
        current.map((item) =>
          item.id === work.id
            ? {
                ...item,
                chapters: item.chapters.map((c) =>
                  c.id === chapter.id ? { ...c, coverUrl } : c,
                ),
              }
            : item,
        ),
      );
      setNotice("Portada del capítulo actualizada.");
      notify({
        kind: "success",
        title: "Portada del capítulo actualizada",
        message: `Cap. ${chapter.number}${chapter.title ? ` · ${chapter.title}` : ""}`,
      });
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      notify({
        kind: "error",
        title: "No se pudo actualizar la portada del capítulo",
        message,
      });
    } finally {
      setUploadingChapterCover(false);
    }
  }

  async function handleRemoveChapterCover() {
    if (
      !chapter ||
      !work ||
      !chapter.coverUrl ||
      uploadingChapterCover ||
      work.status === "WITHDRAWN"
    )
      return;
    setError("");
    setNotice("");
    setUploadingChapterCover(true);
    try {
      await request(`/chapters/${encodeURIComponent(chapter.id)}/cover`, {
        method: "DELETE",
      });
      setCoverBust((prev) => {
        const next = { ...prev };
        delete next[chapter.id];
        return next;
      });
      setWorks((current) =>
        current.map((item) =>
          item.id === work.id
            ? {
                ...item,
                chapters: item.chapters.map((c) =>
                  c.id === chapter.id ? { ...c, coverUrl: null } : c,
                ),
              }
            : item,
        ),
      );
      setNotice(
        "Portada del capítulo eliminada. Se usará la portada de la obra.",
      );
      notify({
        kind: "success",
        title: "Portada del capítulo eliminada",
        message: `Cap. ${chapter.number}: se usará la portada de la obra.`,
      });
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      notify({
        kind: "error",
        title: "No se pudo quitar la portada del capítulo",
        message,
      });
    } finally {
      setUploadingChapterCover(false);
    }
  }

  async function submitWorkForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingForm) return;
    const isEdit = form === "edit-work" && editingWork !== null;
    const data = new FormData(event.currentTarget);
    const rawYear = String(data.get("releaseYear") ?? "").trim();
    const parsedYear = rawYear ? Number.parseInt(rawYear, 10) : null;
    if (
      rawYear &&
      (!/^\d{4}$/.test(rawYear) ||
        !Number.isInteger(parsedYear) ||
        parsedYear! < 1900 ||
        parsedYear! > 2100)
    ) {
      setError("El año de publicación debe ser un número entre 1900 y 2100.");
      return;
    }
    const artist = String(data.get("artist") ?? "").trim();
    const demography = String(data.get("demography") ?? "").trim();
    const category = String(data.get("category") ?? "").trim();
    const contentRating = String(data.get("contentRating") ?? "").trim();
    const aliases = String(data.get("aliases") ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const genres = String(data.get("genres") ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const basePayload = {
      title: String(data.get("title") ?? "").trim(),
      aliases,
      author: String(data.get("author") ?? "").trim(),
      artist: artist || null,
      type: String(data.get("type") ?? "MANHWA"),
      demography: demography || null,
      category: category || null,
      contentRating: contentRating || null,
      releaseYear: parsedYear,
      genres,
      synopsis: String(data.get("synopsis") ?? "").trim(),
      downloadsEnabled: data.has("downloadsEnabled"),
    };
    const pendingCover = modalCoverFile;
    setSavingForm(true);
    try {
      await action(async () => {
        if (isEdit && editingWork) {
          const nextStatus = String(
            data.get("status") ?? editingWork.status,
          ).trim();
          await request(`/works/${encodeURIComponent(editingWork.id)}`, {
            method: "PATCH",
            body: JSON.stringify({
              ...basePayload,
              status: nextStatus || editingWork.status,
            }),
          });
          let coverError = "";
          if (pendingCover) {
            try {
              await uploadWorkCover(editingWork.id, pendingCover);
            } catch (err) {
              coverError = (err as Error).message;
            }
          }
          await refresh();
          setForm(null);
          setEditingWork(null);
          setModalCoverFile(null);
          setModalCoverPreview(null);
          setModalCoverDrag(false);
          if (coverError) {
            setError(
              `Obra actualizada, pero no se pudo subir la portada: ${coverError}`,
            );
          } else {
            const message = pendingCover
              ? "Obra y portada actualizadas."
              : "Obra actualizada.";
            setNotice(message);
            notify({ kind: "success", title: message });
          }
          return;
        }

        const result = await request<{ id: string }>("/works", {
          method: "POST",
          body: JSON.stringify(basePayload),
        });
        let coverError = "";
        if (pendingCover) {
          try {
            await uploadWorkCover(result.id, pendingCover);
          } catch (err) {
            coverError = (err as Error).message;
          }
        }
        await refresh();
        setWorkId(result.id);
        setChapterId("");
        setForm(null);
        setEditingWork(null);
        setModalCoverFile(null);
        setModalCoverPreview(null);
        setModalCoverDrag(false);
        if (coverError) {
          setError(
            `Obra creada, pero no se pudo subir la portada: ${coverError}`,
          );
        } else {
          const message = pendingCover
            ? "Obra y portada creadas."
            : "Obra creada.";
          setNotice(message);
          notify({ kind: "success", title: message });
        }
      });
    } finally {
      setSavingForm(false);
    }
  }

  async function createChapter(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!work || savingForm) return;
    const data = new FormData(event.currentTarget);
    setSavingForm(true);
    try {
      await action(async () => {
        const c = await request<{ id: string }>(`/works/${work.id}/chapters`, {
          method: "POST",
          body: JSON.stringify({
            number: String(data.get("number")).trim(),
            title: String(data.get("title")).trim(),
          }),
        });
        await refresh();
        setChapterId(c.id);
        setForm(null);
        const message = "Capítulo creado. Ya puedes importar las páginas.";
        setNotice(message);
        notify({ kind: "success", title: message });
      });
    } finally {
      setSavingForm(false);
    }
  }

  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      const items = event.clipboardData?.items;
      if (!items) return;
      const images: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            const ext =
              blob.type === "image/jpeg"
                ? "jpg"
                : blob.type === "image/webp"
                  ? "webp"
                  : "png";
            const named =
              blob.name && blob.name !== "image.png"
                ? blob
                : new File(
                    [blob],
                    `pegado-${Date.now()}-${images.length + 1}.${ext}`,
                    {
                      type: blob.type,
                    },
                  );
            images.push(named);
          }
        }
      }
      if (!images.length) return;
      if (form === "create-work" || form === "edit-work") {
        event.preventDefault();
        selectModalCover(images[0]);
        const message = "Portada pegada desde el portapapeles.";
        setNotice(message);
        notify({ kind: "success", title: message });
      } else if (chapter && !form && !confirm) {
        event.preventDefault();
        upload(images);
        const message =
          images.length === 1
            ? "Imagen pegada desde el portapapeles."
            : `${images.length} imágenes pegadas desde el portapapeles.`;
        setNotice(message);
        notify({ kind: "success", title: message });
      } else if (work && work.status !== "WITHDRAWN" && !form && !confirm) {
        event.preventDefault();
        void handleUpdateWorkCover(images[0]);
      }
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  });

  function updateChapter(next: Chapter) {
    setWorks((all) =>
      all.map((w) =>
        w.id === workId
          ? {
              ...w,
              chapters: w.chapters.map((c) => (c.id === next.id ? next : c)),
            }
          : w,
      ),
    );
  }

  function upload(files: FileList | File[] | null, replaceId?: string) {
    if (!files || !chapter) return;
    const selected = Array.from(files);
    if (!selected.length) return;
    if (selected.length > 1 && typeof crypto !== "undefined" && crypto.subtle) {
      void Promise.all(
        selected.map(async (file) => {
          const buf = await file.arrayBuffer();
          const digest = await crypto.subtle.digest("SHA-256", buf);
          const hex = Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
          return { name: file.name, hex };
        }),
      )
        .then((hashes) => {
          const seen = new Map<string, string>();
          const duplicates: string[] = [];
          for (const item of hashes) {
            const existing = seen.get(item.hex);
            if (existing) duplicates.push(`${item.name} (= ${existing})`);
            else seen.set(item.hex, item.name);
          }
          if (duplicates.length > 0) {
            notify({
              kind: "warning",
              title: `Duplicados detectados por huella (${duplicates.length})`,
              message: duplicates.slice(0, 3).join(", "),
            });
          }
        })
        .catch(() => {
          // No bloquear la subida si falla el cálculo de huella.
        });
    }
    const body = new FormData();
    selected.forEach((file) => body.append("files", file));
    const xhr = new XMLHttpRequest();
    setError("");
    setNotice("");
    setProgress(0);
    xhr.open(
      "POST",
      replaceId
        ? "/api/studio/pages/" +
            replaceId +
            "/replace?version=" +
            chapter.version
        : `/api/studio/chapters/${chapter.id}/import`,
    );
    xhr.setRequestHeader("X-Kornhwa", "studio");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable)
        setProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      setProgress(null);
      let result: { message?: string } | null = null;
      try {
        result = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        result = null;
      }
      if (xhr.status !== 202) {
        const fallback =
          xhr.status === 413
            ? "Los archivos superan el límite permitido por el servidor (HTTP 413)."
            : xhr.status === 502 || xhr.status === 504
              ? `El servidor tardó demasiado en responder (HTTP ${xhr.status}). Comprueba el borrador antes de reintentar.`
              : `No se pudo subir el lote (HTTP ${xhr.status || "error"}). Inténtalo de nuevo.`;
        const msg =
          typeof result?.message === "string" && result.message.trim()
            ? result.message
            : fallback;
        setError(msg);
        notify({
          kind: "error",
          title: "Error al subir páginas",
          message: msg,
        });
        if (xhr.status === 409) {
          void request<Chapter>(`/chapters/${chapter.id}`)
            .then(updateChapter)
            .catch(() => {});
        }
        return;
      }
      setNotice("");
      void request<Chapter>(`/chapters/${chapter.id}`)
        .then(updateChapter)
        .catch((e: Error) => setError(e.message));
    };
    xhr.onerror = () => {
      setProgress(null);
      setError("Se interrumpió la carga. Puedes volver a intentarlo.");
    };
    xhr.send(body);
  }

  async function retry(targetChapter?: Chapter) {
    const target = targetChapter ?? chapter;
    if (!target || retryingChapterId === target.id) return;
    setError("");
    setNotice("");
    setRetryingChapterId(target.id);
    try {
      await request(`/chapters/${target.id}/retry`, { method: "POST" });
      const fresh = await request<Chapter>(`/chapters/${target.id}`);
      updateChapter(fresh);
      notify({
        kind: "info",
        title: "Reintento en cola",
        message: `Cap. ${target.number} volvió a la cola de procesamiento.`,
      });
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      notify({
        kind: "error",
        title: "No se pudo reintentar",
        message,
      });
    } finally {
      setRetryingChapterId(null);
    }
  }

  async function correct() {
    if (!chapter) return;
    await action(async () => {
      await request(`/chapters/${chapter.id}/revisions`, { method: "POST" });
      updateChapter(await request<Chapter>(`/chapters/${chapter.id}`));
      const message = "Nueva revisión lista para corregir.";
      setNotice(message);
      notify({ kind: "success", title: message });
    });
  }

  async function savePages(next: Page[]) {
    if (!chapter?.revisionId || !next.length) return;
    try {
      const result = await request<Chapter | { version: number }>(
        `/chapters/${chapter.id}/pages`,
        {
          method: "PUT",
          body: JSON.stringify({
            revisionId: chapter.revisionId,
            version: chapter.version,
            pageIds: next.map((p) => p.id),
          }),
        },
      );
      if ("pages" in result) updateChapter(result);
      else updateChapter({ ...chapter, pages: next, version: result.version });
      setDraftPages(null);
      const message = "Orden guardado.";
      setNotice(message);
      notify({ kind: "success", title: message });
      setUndoPages(null);
    } catch (e) {
      setDraftPages(null);
      setUndoPages(null);
      updateChapter(await request<Chapter>(`/chapters/${chapter.id}`));
      throw e;
    }
  }

  function move(from: number, to: number) {
    if (
      !chapter ||
      from < 0 ||
      from === to ||
      to < 0 ||
      from >= pages.length ||
      to >= pages.length
    )
      return;
    const base = draftPages ?? chapter.pages;
    const next = [...base];
    next.splice(to, 0, ...next.splice(from, 1));
    setUndoPages(base);
    setDraftPages(next);
  }

  async function publish() {
    if (!chapter?.revisionId) return;
    await action(async () => {
      setConfirm(false);
      await request(`/chapters/${chapter.id}/publish`, {
        method: "POST",
        body: JSON.stringify({
          revisionId: chapter.revisionId,
          version: chapter.version,
          confirmed: true,
        }),
      });
      await refresh();
      setConfirm(false);
      setPreview(false);
      setNotice("Capítulo publicado.");
      notify({
        kind: "success",
        title: "Capítulo publicado.",
        message: work
          ? `${work.title} · Cap. ${chapter.number} ya está disponible para lectura.`
          : `Cap. ${chapter.number} ya está disponible para lectura.`,
      });
    });
  }

  async function confirmWithdraw() {
    if (!withdrawTarget) return;
    await action(async () => {
      if (withdrawTarget.kind === "chapter") {
        await request(`/chapters/${withdrawTarget.chapter.id}/withdraw`, {
          method: "POST",
        });
        await refresh();
        const message = "Capítulo retirado de lectura pública.";
        setNotice(message);
        notify({ kind: "success", title: message });
      } else {
        await request(`/works/${withdrawTarget.work.id}/withdraw`, {
          method: "POST",
        });
        await refresh();
        const message = "Obra retirada de lectura pública.";
        setNotice(message);
        notify({ kind: "success", title: message });
      }
      setWithdrawTarget(null);
    });
  }

  const workCoverSrc = work?.coverUrl
    ? appendCacheBust(work.coverUrl, coverBust[work.id])
    : null;
  const chapterCoverSrc = chapter?.coverUrl
    ? appendCacheBust(chapter.coverUrl, coverBust[chapter.id])
    : null;
  const pages = draftPages ?? chapter?.pages ?? [];
  const editable =
    chapter?.revisionStatus === "READY" &&
    work?.status !== "WITHDRAWN" &&
    progress === null;
  const canPublish =
    !draftPages &&
    editable &&
    !!chapter?.pages.length &&
    chapter.revisionStatus === "READY";

  const existingEditCoverUrl =
    form === "edit-work" && editingWork?.coverUrl
      ? appendCacheBust(editingWork.coverUrl, coverBust[editingWork.id])
      : null;
  const modalDisplayedCover = modalCoverPreview ?? existingEditCoverUrl;
  const chapterLiveStatus = chapter ? getChapterLiveStatus(chapter) : null;

  const [importingZip, setImportingZip] = useState(false);
  const [importingBundle, setImportingBundle] = useState(false);
  const [deletingWork, setDeletingWork] = useState(false);

  const dismissPageWarning = useCallback(
    async (pageId: string, targetChapterId?: string) => {
      try {
        await request(
          `/pages/${encodeURIComponent(pageId)}/warning`,
          { method: "DELETE" },
        );
        setWorks((prev) =>
          prev.map((w) => ({
            ...w,
            chapters: w.chapters.map((c) => {
              if (targetChapterId && c.id !== targetChapterId) return c;
              return {
                ...c,
                pages: c.pages.map((p) =>
                  p.id === pageId ? { ...p, warning: undefined } : p,
                ),
                pageWarnings: c.pageWarnings?.filter((pw) => pw.id !== pageId),
              };
            }),
          })),
        );
        setDraftPages((prev) =>
          prev
            ? prev.map((p) =>
                p.id === pageId ? { ...p, warning: undefined } : p,
              )
            : prev,
        );
        notify({ kind: "success", title: "Aviso descartado" });
      } catch (e) {
        notify({
          kind: "error",
          title: "No se pudo descartar el aviso",
          message: e instanceof Error ? e.message : "Inténtalo de nuevo.",
        });
      }
    },
    [notify],
  );

  const dismissChapterWarnings = useCallback(
    async (targetChapterId: string) => {
      try {
        const res = (await request(
          `/chapters/${encodeURIComponent(targetChapterId)}/warnings`,
          { method: "DELETE" },
        )) as { dismissed?: number };
        setWorks((prev) =>
          prev.map((w) => ({
            ...w,
            chapters: w.chapters.map((c) =>
              c.id === targetChapterId
                ? {
                    ...c,
                    pages: c.pages.map((p) => ({ ...p, warning: undefined })),
                    pageWarnings: [],
                  }
                : c,
            ),
          })),
        );
        setDraftPages((prev) =>
          prev ? prev.map((p) => ({ ...p, warning: undefined })) : prev,
        );
        notify({
          kind: "success",
          title: "Avisos del capítulo descartados",
          message:
            typeof res?.dismissed === "number"
              ? `${res.dismissed} aviso(s) limpiado(s).`
              : undefined,
        });
      } catch (e) {
        notify({
          kind: "error",
          title: "No se pudieron descartar los avisos",
          message: e instanceof Error ? e.message : "Inténtalo de nuevo.",
        });
      }
    },
    [notify],
  );

  const pauseChapterJob = useCallback(
    async (targetChapterId: string) => {
      try {
        await request(
          `/chapters/${encodeURIComponent(targetChapterId)}/job/pause`,
          { method: "POST" },
        );
        setWorks((prev) =>
          prev.map((w) => ({
            ...w,
            chapters: w.chapters.map((c) =>
              c.id === targetChapterId && c.job
                ? { ...c, job: { ...c.job, status: "PAUSED" } }
                : c,
            ),
          })),
        );
        notify({ kind: "info", title: "Trabajo pausado" });
      } catch (e) {
        notify({
          kind: "error",
          title: "No se pudo pausar el trabajo",
          message: e instanceof Error ? e.message : "Inténtalo de nuevo.",
        });
      }
    },
    [notify],
  );

  const resumeChapterJob = useCallback(
    async (targetChapterId: string) => {
      try {
        await request(
          `/chapters/${encodeURIComponent(targetChapterId)}/job/resume`,
          { method: "POST" },
        );
        setWorks((prev) =>
          prev.map((w) => ({
            ...w,
            chapters: w.chapters.map((c) =>
              c.id === targetChapterId && c.job
                ? { ...c, job: { ...c.job, status: "QUEUED" } }
                : c,
            ),
          })),
        );
        notify({ kind: "success", title: "Trabajo reanudado" });
      } catch (e) {
        notify({
          kind: "error",
          title: "No se pudo reanudar el trabajo",
          message: e instanceof Error ? e.message : "Inténtalo de nuevo.",
        });
      }
    },
    [notify],
  );

  const pauseAllQueuedJobs = useCallback(async () => {
    try {
      const res = (await request("/jobs/pause-queued", {
        method: "POST",
      })) as { paused?: number };
      setWorks((prev) =>
        prev.map((w) => ({
          ...w,
          chapters: w.chapters.map((c) =>
            c.job?.status === "QUEUED"
              ? { ...c, job: { ...c.job, status: "PAUSED" } }
              : c,
          ),
        })),
      );
      notify({
        kind: "info",
        title: "Cola pausada",
        message: `${res?.paused ?? 0} trabajo(s) en pausa.`,
      });
    } catch (e) {
      notify({
        kind: "error",
        title: "No se pudo pausar la cola",
        message: e instanceof Error ? e.message : "Inténtalo de nuevo.",
      });
    }
  }, [notify]);

  const resumeAllPausedJobs = useCallback(async () => {
    try {
      const res = (await request("/jobs/resume-paused", {
        method: "POST",
      })) as { resumed?: number };
      setWorks((prev) =>
        prev.map((w) => ({
          ...w,
          chapters: w.chapters.map((c) =>
            c.job?.status === "PAUSED"
              ? { ...c, job: { ...c.job, status: "QUEUED" } }
              : c,
          ),
        })),
      );
      notify({
        kind: "success",
        title: "Cola reanudada",
        message: `${res?.resumed ?? 0} trabajo(s) reanudado(s).`,
      });
    } catch (e) {
      notify({
        kind: "error",
        title: "No se pudo reanudar la cola",
        message: e instanceof Error ? e.message : "Inténtalo de nuevo.",
      });
    }
  }, [notify]);

  const pauseWorkJobs = useCallback(
    async (targetWorkId: string) => {
      try {
        const res = (await request(
          `/works/${encodeURIComponent(targetWorkId)}/jobs/pause`,
          { method: "POST" },
        )) as { paused?: number };
        setWorks((prev) =>
          prev.map((w) =>
            w.id === targetWorkId
              ? {
                  ...w,
                  chapters: w.chapters.map((c) =>
                    c.job?.status === "QUEUED"
                      ? { ...c, job: { ...c.job, status: "PAUSED" } }
                      : c,
                  ),
                }
              : w,
          ),
        );
        notify({
          kind: "info",
          title: "Trabajos de la obra pausados",
          message: `${res?.paused ?? 0} trabajo(s) en pausa.`,
        });
      } catch (e) {
        notify({
          kind: "error",
          title: "No se pudieron pausar los trabajos",
          message: e instanceof Error ? e.message : "Inténtalo de nuevo.",
        });
      }
    },
    [notify],
  );

  const resumeWorkJobs = useCallback(
    async (targetWorkId: string) => {
      try {
        const res = (await request(
          `/works/${encodeURIComponent(targetWorkId)}/jobs/resume`,
          { method: "POST" },
        )) as { resumed?: number };
        setWorks((prev) =>
          prev.map((w) =>
            w.id === targetWorkId
              ? {
                  ...w,
                  chapters: w.chapters.map((c) =>
                    c.job?.status === "PAUSED"
                      ? { ...c, job: { ...c.job, status: "QUEUED" } }
                      : c,
                  ),
                }
              : w,
          ),
        );
        notify({
          kind: "success",
          title: "Trabajos de la obra reanudados",
          message: `${res?.resumed ?? 0} trabajo(s) en cola.`,
        });
      } catch (e) {
        notify({
          kind: "error",
          title: "No se pudieron reanudar los trabajos",
          message: e instanceof Error ? e.message : "Inténtalo de nuevo.",
        });
      }
    },
    [notify],
  );

  const importWorkZip = useCallback(
    async (targetWorkId: string, file: File) => {
      if (importingZip) return;
      if (!/\.zip$/i.test(file.name)) {
        notify({
          kind: "warning",
          title: "Selecciona un archivo .zip de obra completa.",
        });
        return;
      }
      setImportingZip(true);
      setError("");
      setProgress(0);
      try {
        const result = await new Promise<{
          createdChapters: string[];
          updatedChapters: string[];
          skippedChapters: Array<{ number: string; reason: string }>;
          totalChapters: number;
          totalImages: number;
        }>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open(
            "POST",
            `/api/studio/works/${encodeURIComponent(targetWorkId)}/import-zip`,
          );
          xhr.withCredentials = true;
          xhr.setRequestHeader("X-Kornhwa", "studio");
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              setProgress(Math.round((ev.loaded / ev.total) * 100));
            }
          };
          xhr.onload = () => {
            let parsed: Record<string, unknown> = {};
            try {
              parsed = JSON.parse(xhr.responseText || "{}") as Record<
                string,
                unknown
              >;
            } catch {
              // ignore
            }
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(
                parsed as {
                  createdChapters: string[];
                  updatedChapters: string[];
                  skippedChapters: Array<{ number: string; reason: string }>;
                  totalChapters: number;
                  totalImages: number;
                },
              );
            } else {
              reject(
                new Error(
                  typeof parsed.message === "string"
                    ? parsed.message
                    : "No se pudo importar el ZIP de la obra.",
                ),
              );
            }
          };
          xhr.onerror = () =>
            reject(new Error("Error de red al subir el ZIP."));
          const formData = new FormData();
          formData.append("file", file);
          xhr.send(formData);
        });
        const skippedCount = result.skippedChapters?.length ?? 0;
        notify({
          kind: skippedCount > 0 ? "warning" : "success",
          title: `ZIP importado: ${result.totalChapters} capítulo(s) en cola`,
          message:
            skippedCount > 0
              ? `${result.totalImages} imágenes enviadas · ${skippedCount} capítulo(s) omitido(s).`
              : `${result.totalImages} imágenes enviadas al procesador.`,
        });
        await refresh();
      } catch (e) {
        const msg =
          e instanceof Error
            ? e.message
            : "No se pudo importar el ZIP de la obra.";
        setError(msg);
        notify({
          kind: "error",
          title: "Error al importar ZIP",
          message: msg,
        });
      } finally {
        setImportingZip(false);
        setProgress(null);
      }
    },
    [importingZip, notify, refresh],
  );

  const importWorkBundle = useCallback(
    async (file: File) => {
      if (importingBundle) return;
      if (!/\.zip$/i.test(file.name)) {
        notify({
          kind: "warning",
          title: "Selecciona un archivo .zip exportado desde Kornhwa.",
        });
        return;
      }
      setImportingBundle(true);
      setError("");
      setProgress(0);
      try {
        const result = await new Promise<{
          workId: string;
          title: string;
          chaptersQueued: number;
          coverImported: boolean;
          totalImages: number;
        }>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open("POST", "/api/studio/works/import-bundle");
          xhr.withCredentials = true;
          xhr.setRequestHeader("X-Kornhwa", "studio");
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable && ev.total > 0) {
              setProgress(Math.round((ev.loaded / ev.total) * 100));
            }
          };
          xhr.onload = () => {
            let parsed: Record<string, unknown> = {};
            try {
              parsed = JSON.parse(xhr.responseText || "{}") as Record<
                string,
                unknown
              >;
            } catch {
              // ignore
            }
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(
                parsed as {
                  workId: string;
                  title: string;
                  chaptersQueued: number;
                  coverImported: boolean;
                  totalImages: number;
                },
              );
            } else {
              reject(
                new Error(
                  typeof parsed.message === "string"
                    ? parsed.message
                    : "No se pudo importar la obra desde el bundle ZIP.",
                ),
              );
            }
          };
          xhr.onerror = () =>
            reject(new Error("Error de red al subir el bundle ZIP."));
          const formData = new FormData();
          formData.append("file", file);
          xhr.send(formData);
        });
        notify({
          kind: "success",
          title: `Obra importada: ${result.title}`,
          message: `${result.chaptersQueued} capítulo(s) en cola (${result.totalImages} imágenes).`,
        });
        await refresh();
        setWorkId(result.workId);
        setChapterId("");
      } catch (e) {
        const msg =
          e instanceof Error
            ? e.message
            : "No se pudo importar la obra desde el bundle ZIP.";
        setError(msg);
        notify({
          kind: "error",
          title: "Error al importar obra",
          message: msg,
        });
      } finally {
        setImportingBundle(false);
        setProgress(null);
      }
    },
    [importingBundle, notify, refresh],
  );

  const deleteWork = useCallback(
    async (targetWorkId: string) => {
      if (deletingWork) return;
      setDeletingWork(true);
      try {
        const res = (await request(
          `/works/${encodeURIComponent(targetWorkId)}`,
          { method: "DELETE" },
        )) as { deletedChapters?: number; deletedObjects?: number };
        setWorks((prev) => prev.filter((w) => w.id !== targetWorkId));
        setForm(null);
        setEditingWork(null);
        if (workId === targetWorkId) {
          setWorkId("");
          setChapterId("");
          setDraftPages(null);
          setUndoPages(null);
        }
        notify({
          kind: "success",
          title: "Obra eliminada definitivamente",
          message: `Se eliminaron ${res?.deletedChapters ?? 0} capítulo(s) y ${res?.deletedObjects ?? 0} archivo(s).`,
        });
      } catch (e) {
        notify({
          kind: "error",
          title: "No se pudo eliminar la obra",
          message: e instanceof Error ? e.message : "Inténtalo de nuevo.",
        });
      } finally {
        setDeletingWork(false);
      }
    },
    [deletingWork, notify, workId],
  );

  return {
    works,
    refresh,
    setWorkId,
    chapterId,
    setChapterId,
    loading,
    chapterLoading,
    error,
    setError,
    notice,
    progress,
    preview,
    setPreview,
    undoPages,
    setUndoPages,
    confirm,
    setConfirm,
    withdrawTarget,
    setWithdrawTarget,
    form,
    editingWork,
    savingForm,
    importOpen,
    updatingWorks,
    updateReport,
    notify,
    draftPages,
    setDraftPages,
    modalCoverPreview,
    modalCoverDrag,
    setModalCoverDrag,
    workCoverDrag,
    setWorkCoverDrag,
    uploadingCover,
    uploadingChapterCover,
    retryingChapterId,
    coverBust,
    chapterUploadDrag,
    setChapterUploadDrag,
    draggingPageIndex,
    setDraggingPageIndex,
    dragOverPageIndex,
    setDragOverPageIndex,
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
    drag,
    input,
    modalCoverInput,
    workCoverInput,
    chapterCoverInput,
    work,
    chapter,
    kpis,
    demographyFilterOptions,
    filteredWorks,
    hasActiveFilters,
    clearFilters,
    openWorkWorkspace,
    openCreateWorkModal,
    openEditWorkModal,
    openImportModal,
    closeImportModal,
    openExistingWorkFromImport,
    handleImportedWork,
    refreshFromSource,
    closeUpdateReport,
    openCreateChapterModal,
    action,
    closeFormModal,
    selectModalCover,
    handleUpdateWorkCover,
    handleUpdateChapterCover,
    handleRemoveChapterCover,
    submitWorkForm,
    createChapter,
    upload,
    retry,
    correct,
    savePages,
    move,
    publish,
    confirmWithdraw,
    workCoverSrc,
    chapterCoverSrc,
    pages,
    editable,
    canPublish,
    modalDisplayedCover,
    chapterLiveStatus,
    importingZip,
    importingBundle,
    deletingWork,
    dismissPageWarning,
    dismissChapterWarnings,
    pauseChapterJob,
    resumeChapterJob,
    pauseWorkJobs,
    resumeWorkJobs,
    pauseAllQueuedJobs,
    resumeAllPausedJobs,
    importWorkZip,
    importWorkBundle,
    deleteWork,
  };
}
export type PublisherModel = ReturnType<typeof useStudio>;
