"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import {
  LibraryUser,
  ChapterDetail,
  ReadingProgress,
  LibraryWorkState,
} from "@/features/catalog/types";
import { ApiError, fetchJson } from "@/lib/http";
import { sileo } from "sileo";
import { useResource } from "@/hooks/useResource";
import { Panel } from "@/features/reader/Panel";
import {
  READER_BG_CSS,
  READER_WIDTH_CSS,
  type ReaderBackground,
  type ReaderGap,
  type ReaderWidth,
  useReaderPrefs,
} from "@/features/reader/useReaderPrefs";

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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const { prefs, updatePrefs } = useReaderPrefs();
  const hideTimerRef = useRef<number | null>(null);
  const readerRootRef = useRef<HTMLDivElement | null>(null);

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
        if (forceToggle) {
          sileo.success({
            title: response.read
              ? "Capítulo marcado como leído"
              : "Capítulo desmarcado",
          });
        }
      } catch (error: unknown) {
        const msg =
          error instanceof Error
            ? error.message
            : "No se pudo marcar el capítulo como leído.";
        setProgressError(msg);
        sileo.error({ title: msg });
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
              sileo.warning({
                title: "Tu progreso cambió en otro dispositivo",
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

  // Fullscreen capability and state tracking
  useEffect(() => {
    setCanFullscreen(
      typeof document !== "undefined" && Boolean(document.fullscreenEnabled),
    );
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (readerRootRef.current?.requestFullscreen) {
        await readerRootRef.current.requestFullscreen();
      }
    } catch {
      // Ignorar si el navegador bloquea pantalla completa.
    }
  }, []);

  // Auto-hide top toolbar after inactivity (stays visible while settings open or focused)
  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (settingsOpen) return;
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 3200);
  }, [settingsOpen]);

  useEffect(() => {
    if (settingsOpen) {
      setControlsVisible(true);
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      return;
    }
    revealControls();
    const onActivity = () => revealControls();
    window.addEventListener("pointermove", onActivity, { passive: true });
    window.addEventListener("touchstart", onActivity, { passive: true });
    window.addEventListener("scroll", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity);
    return () => {
      window.removeEventListener("pointermove", onActivity);
      window.removeEventListener("touchstart", onActivity);
      window.removeEventListener("scroll", onActivity);
      window.removeEventListener("keydown", onActivity);
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, [settingsOpen, revealControls]);

  // Preload up to 2 neighbor pages in paginated mode
  useEffect(() => {
    if (!result || !single) return;
    const step = prefs.doublePage ? 2 : 1;
    const preloadIndices = [index + step, index + step + 1].filter(
      (i) => i >= 0 && i < result.pages.length,
    );
    const images: HTMLImageElement[] = [];
    for (const i of preloadIndices) {
      const page = result.pages[i];
      if (!page) continue;
      const img = new Image();
      img.src = "/media/pages/" + encodeURIComponent(page.id);
      images.push(img);
    }
    return () => {
      for (const img of images) {
        img.src = "";
      }
    };
  }, [result, single, index, prefs.doublePage]);

  // Keyboard navigation: Escape -> close settings or work detail, ArrowLeft / ArrowRight respect reading direction
  useEffect(() => {
    if (!result) return;
    const step = prefs.doublePage ? 2 : 1;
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
        if (settingsOpen) {
          setSettingsOpen(false);
        } else {
          window.location.href = "/obra/" + result!.work.id;
        }
        return;
      }

      if (!single) return;
      const forward = prefs.direction === "rtl" ? "ArrowLeft" : "ArrowRight";
      const backward = prefs.direction === "rtl" ? "ArrowRight" : "ArrowLeft";
      if (event.key === forward) {
        if (index + step < result!.pages.length) {
          event.preventDefault();
          goToSinglePage(index + step);
        } else if (index + 1 < result!.pages.length) {
          event.preventDefault();
          goToSinglePage(result!.pages.length - 1);
        }
      } else if (event.key === backward) {
        if (index > 0) {
          event.preventDefault();
          goToSinglePage(Math.max(0, index - step));
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    result,
    single,
    index,
    goToSinglePage,
    prefs.direction,
    prefs.doublePage,
    settingsOpen,
  ]);

  if (loading) {
    return (
      <main className="wrap">
        <a className="back" href="/biblioteca">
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
        <a className="back" href="/biblioteca">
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

  const link = "/obra/" + result.work.id;
  const step = prefs.doublePage ? 2 : 1;
  const currentSinglePage = result.pages[index] ?? result.pages[0];
  const pairedPage =
    single && prefs.doublePage && index + 1 < result.pages.length
      ? result.pages[index + 1]
      : null;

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
    <div
      ref={readerRootRef}
      className="reader"
      style={
        {
          "--reader-bg": READER_BG_CSS[prefs.background],
          "--reader-width": READER_WIDTH_CSS[prefs.width],
        } as React.CSSProperties
      }
    >
      <div
        className={`lib-reader-tools${!controlsVisible && !settingsOpen ? " is-hidden" : ""}`}
      >
        <div className="lib-reader-tools-left">
          <a href={link} aria-label="Volver a la obra">
            <ArrowLeft />
          </a>
          <strong className="lib-reader-title min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
            {result.work.title} · Cap. {result.number}
          </strong>
        </div>
        <div className="lib-reader-tools-right">
          {result.prevChapterId && (
            <a
              href={"/leer/" + result.prevChapterId}
              className="flex min-h-10 min-w-10 items-center justify-center rounded-[9px] border border-white/15 bg-[#292733de] px-2.5 text-[13px] font-[650] hover:border-accent hover:text-accent"
              aria-label="Capítulo anterior"
              title="Capítulo anterior"
            >
              <ChevronLeft size={16} />
            </a>
          )}
          {result.nextChapterId && (
            <a
              href={"/leer/" + result.nextChapterId}
              className="flex min-h-10 min-w-10 items-center justify-center rounded-[9px] border border-white/15 bg-[#292733de] px-2.5 text-[13px] font-[650] hover:border-accent hover:text-accent"
              aria-label="Capítulo siguiente"
              title="Capítulo siguiente"
            >
              <ChevronRight size={16} />
            </a>
          )}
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
          <button
            type="button"
            aria-label="Ajustes de lectura"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((prev) => !prev)}
          >
            <SlidersHorizontal size={15} />
            Ajustes
          </button>
          {canFullscreen && (
            <button
              type="button"
              aria-label={
                isFullscreen
                  ? "Salir de pantalla completa"
                  : "Pantalla completa"
              }
              onClick={() => void toggleFullscreen()}
            >
              {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
            </button>
          )}
        </div>
      </div>

      {settingsOpen && (
        <div
          className="mx-auto mt-3 w-[min(92%,720px)] rounded-[14px] border border-white/15 bg-[#171620] p-4 shadow-xl"
          role="dialog"
          aria-label="Ajustes de lectura"
        >
          <div className="grid grid-cols-2 gap-4 max-[641px]:grid-cols-1">
            <label className="grid gap-1.5 text-[13px]">
              <span className="text-[#b8b3c7]">Ancho</span>
              <select
                value={prefs.width}
                onChange={(e) =>
                  updatePrefs({ width: e.target.value as ReaderWidth })
                }
              >
                <option value="600">Compacto (600 px)</option>
                <option value="720">Estándar (720 px)</option>
                <option value="900">Amplio (900 px)</option>
                <option value="1100">Extra amplio (1100 px)</option>
                <option value="full">Ancho completo</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-[13px]">
              <span className="text-[#b8b3c7]">Fondo</span>
              <select
                value={prefs.background}
                onChange={(e) =>
                  updatePrefs({
                    background: e.target.value as ReaderBackground,
                  })
                }
              >
                <option value="dark">Negro</option>
                <option value="gray">Gris oscuro</option>
                <option value="light">Blanco suave</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-[13px]">
              <span className="text-[#b8b3c7]">Dirección (paginado)</span>
              <select
                value={prefs.direction}
                onChange={(e) =>
                  updatePrefs({
                    direction: e.target.value === "rtl" ? "rtl" : "ltr",
                  })
                }
              >
                <option value="ltr">Occidental (izq. → der.)</option>
                <option value="rtl">Japonesa (der. → izq.)</option>
              </select>
              <span className="text-[11px] leading-[1.35] text-[#9e99b0]">
                Solo aplica en modo «Por páginas» y doble página. Invierte el
                orden visual y las flechas ← / →.
              </span>
            </label>
            <label className="grid gap-1.5 text-[13px]">
              <span className="text-[#b8b3c7]">Separación (continuo)</span>
              <select
                value={String(prefs.gap)}
                onChange={(e) =>
                  updatePrefs({ gap: Number(e.target.value) as ReaderGap })
                }
              >
                <option value="0">Sin espacio (0 px)</option>
                <option value="4">Ajustada (4 px)</option>
                <option value="12">Media (12 px)</option>
                <option value="24">Amplia (24 px)</option>
              </select>
            </label>
          </div>
          {single && (
            <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2.5 text-[13px]">
              <input
                type="checkbox"
                checked={prefs.doublePage}
                onChange={(e) => updatePrefs({ doublePage: e.target.checked })}
              />
              Mostrar doble página en pantallas anchas
            </label>
          )}
        </div>
      )}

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
          <div
            className={`lib-reader-pages${
              prefs.doublePage && pairedPage
                ? ` is-double${prefs.direction === "rtl" ? " is-rtl" : ""}`
                : ""
            }`}
            onClick={revealControls}
          >
            <Panel
              page={currentSinglePage}
              index={index}
              key={currentSinglePage.id}
            />
            {pairedPage && (
              <Panel page={pairedPage} index={index + 1} key={pairedPage.id} />
            )}
          </div>
        )
      ) : (
        <div
          className="lib-reader-pages"
          style={{ gap: `${prefs.gap}px` }}
          onClick={revealControls}
        >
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
            className="secondary min-h-11"
            disabled={!index}
            onClick={() => goToSinglePage(Math.max(0, index - step))}
          >
            <ChevronLeft size={16} />
            Anterior
          </button>
          <span className="lib-reader-counter text-[14px] text-[#d3cfdf] min-w-17 text-center">
            {pairedPage ? `${index + 1}–${index + 2}` : index + 1} /{" "}
            {result.pages.length}
          </span>
          <button
            type="button"
            className="secondary min-h-11"
            disabled={
              index + step >= result.pages.length &&
              !pairedPage &&
              index + 1 >= result.pages.length
            }
            onClick={() =>
              goToSinglePage(Math.min(result.pages.length - 1, index + step))
            }
          >
            Siguiente
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      <nav className="lib-reader-nav" aria-label="Navegación de capítulos">
        {result.prevChapterId && (
          <a href={"/leer/" + result.prevChapterId} className="secondary">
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
          <a href={"/leer/" + result.nextChapterId} className="primary">
            Capítulo siguiente
            <ChevronRight size={16} />
          </a>
        )}
      </nav>
    </div>
  );
}
