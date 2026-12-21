"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from "lucide-react";
import {
  LibraryUser,
  ChapterDetail,
  ReadingProgress,
  LibraryWorkState,
} from "@/features/catalog/types";
import { ApiError, fetchJson } from "@/lib/http";
import { useResource } from "@/hooks/useResource";
import { Panel } from "@/features/reader/Panel";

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
  const { result, loading, failed, errorMessage, reload } =
    useResource<ChapterDetail>(chapterPath);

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

  const isRead = Boolean(result && library?.readChapterIds.includes(result.id));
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
  }, [
    result,
    user?.id,
    libraryReady,
    library?.progress,
    scrollToContinuousPage,
  ]);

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
          if (
            !page?.stableId ||
            page.stableId === lastSavedStableIdRef.current
          ) {
            nextIndex = queuedPageIndexRef.current;
            continue;
          }

          const total = result.pages.length;
          const position =
            total <= 1 ? 1 : Number((nextIndex / (total - 1)).toFixed(4));

          try {
            const saved = await fetchJson<ReadingProgress & { workId: string }>(
              `/api/library/progress/${encodeURIComponent(result.work.id)}`,
              {
                method: "PUT",
                body: JSON.stringify({
                  chapterId: result.id,
                  pageId: page.stableId,
                  position,
                  version: versionRef.current,
                }),
              },
            );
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
                ReadingProgress | undefined;
              let freshState: LibraryWorkState | null = null;
              try {
                freshState = await fetchJson<LibraryWorkState>(
                  `/api/library/works/${encodeURIComponent(result.work.id)}`,
                );
              } catch {
                // Fall back to `current` included in 409 payload if refetch fails.
              }
              const resolvedProgress =
                freshState?.progress ?? currentBody ?? null;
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
  }, [
    result,
    single,
    user?.id,
    libraryReady,
    enqueueProgressSave,
    markChapterRead,
  ]);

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
          <strong className="lib-reader-title min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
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
              <div className="lib-notice-actions flex items-center gap-2 flex-wrap">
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
        <div className="lib-reader-pager flex items-center justify-center gap-3.5 flex-wrap p-4">
          <button
            type="button"
            className="secondary"
            disabled={!index}
            onClick={() => goToSinglePage(index - 1)}
          >
            <ChevronLeft size={16} />
            Anterior
          </button>
          <span className="lib-reader-counter text-[14px] text-[#d3cfdf] min-w-17 text-center">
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
          <a href={"#publicado/" + result.prevChapterId} className="secondary">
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
