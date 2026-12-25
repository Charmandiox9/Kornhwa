"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  GalleryHorizontal,
  Maximize,
  Minimize,
  Minus,
  Plus,
  RotateCcw,
  Rows3,
  SlidersHorizontal,
  List,
} from "lucide-react";
import {
  LibraryUser,
  ChapterDetail,
  LibraryWorkState,
} from "@/features/catalog/types";
import { ReaderSettings, ReaderDialog, ChapterPicker } from "./ReaderDialog";
import { useReaderGestures } from "./useReaderGestures";
import { useReaderPreload } from "./useReaderPreload";
import { locate, useReadingProgress } from "./useReadingProgress";
import { useReaderPosition } from "./useReaderPosition";
import { useAutoScroll } from "./useAutoScroll";
import { ReaderTopProgress } from "./ReaderTopProgress";
import { ReaderFloatingControls } from "./ReaderFloatingControls";
import { sileo } from "sileo";
import { useResource } from "@/hooks/useResource";
import { ReaderSeek } from "./ReaderSeek";
import { Panel } from "@/features/reader/Panel";
import {
  READER_BG_CSS,
  READER_WIDTH_CSS,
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

  const workId = result?.work.id;
  const preferences = useReaderPrefs(workId, result?.work.type);
  const library = useResource<LibraryWorkState>(
    user?.id && workId
      ? "/api/library/works/" + encodeURIComponent(workId)
      : null,
  );
  if (
    loading ||
    !preferences.ready ||
    (user?.id && workId && !library.result && !library.failed)
  ) {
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

  return (
    <Reader
      result={result}
      preferences={preferences}
      library={library.result}
      unavailable={library.failed}
      retry={library.reload}
    />
  );
}

function Reader({
  result,
  preferences,
  library,
  unavailable,
  retry,
}: {
  result: ChapterDetail;
  preferences: ReturnType<typeof useReaderPrefs>;
  library?: LibraryWorkState;
  unavailable: boolean;
  retry: () => void;
}) {
  const { prefs, updateWorkPrefs } = preferences;
  const single = prefs.paged;
  const [dialog, setDialog] = useState<"settings" | "chapters" | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [uiForcedHidden, setUiForcedHidden] = useState(false);
  const [autoNextSeconds, setAutoNextSeconds] = useState<number | null>(null);
  const [slideDir, setSlideDir] = useState<"next" | "prev" | "none">("none");
  const autoScroll = useAutoScroll({ disabled: single });
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [wide, setWide] = useState(
    () => window.matchMedia("(min-width: 800px)").matches,
  );
  const hideTimerRef = useRef<number | undefined>(undefined);
  const swipeStartRef = useRef<{ x: number; y: number; id: number } | null>(
    null,
  );
  const didSwipeRef = useRef(false);
  const step = single && wide && prefs.doublePage ? 2 : 1;
  const total = result.pages.length;
  const [resume] = useState(() => locate(result, library?.progress));
  const [resumeNotice, setResumeNotice] = useState(
    resume ? "Retomaste en página " + (resume.index + 1) : "",
  );
  useEffect(() => {
    if (!resumeNotice) return;
    const timer = window.setTimeout(() => setResumeNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [resumeNotice]);
  const {
    isRead,
    markingRead,
    markChapterRead,
    save,
    conflict,
    resolve,
    progressError,
    setProgressError,
  } = useReadingProgress(result, library);
  const remote = locate(result, conflict?.remote);
  const {
    index,
    goTo,
    pages: pageRefs,
    current,
    flush,
  } = useReaderPosition(
    total,
    single,
    step,
    prefs.width + ":" + prefs.gap + ":" + prefs.zoom,
    resume,
    save,
    markChapterRead,
  );
  const link = "/obra/" + result.work.id;
  const currentSinglePage = result.pages[index];
  const pairedPage = step === 2 ? result.pages[index + 1] : null;
  const previous = (allowChapterJump = false) => {
    if (index > 0) {
      setSlideDir("prev");
      goTo(index - step);
    } else if (allowChapterJump && prefs.swipeChapters && result.prevChapterId) {
      sileo.info({ title: "Abriendo capítulo anterior…" });
      location.assign("/leer/" + result.prevChapterId);
    }
  };
  const next = (allowChapterJump = false) => {
    if (index + step < total) {
      setSlideDir("next");
      goTo(index + step);
    } else if (allowChapterJump && prefs.swipeChapters && result.nextChapterId) {
      sileo.info({ title: "Abriendo capítulo siguiente…" });
      location.assign("/leer/" + result.nextChapterId);
    }
  };

  useReaderPreload(result.pages, index, step, single);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 800px)");
    const resize = () => setWide(media.matches);
    const change = () => setIsFullscreen(!!document.fullscreenElement);
    setCanFullscreen(!!document.fullscreenEnabled);
    media.addEventListener("change", resize);
    document.addEventListener("fullscreenchange", change);
    return () => {
      media.removeEventListener("change", resize);
      document.removeEventListener("fullscreenchange", change);
    };
  }, []);
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      sileo.error({ title: "No se pudo activar la pantalla completa." });
    }
  }
  const revealControls = useCallback(() => {
    window.clearTimeout(hideTimerRef.current);
    setUiForcedHidden(false);
    setControlsVisible(true);
    if (!dialog)
      hideTimerRef.current = window.setTimeout(
        () => setControlsVisible(false),
        3200,
      );
  }, [dialog]);
  function toggleControls() {
    if (controlsVisible && !uiForcedHidden) {
      window.clearTimeout(hideTimerRef.current);
      setControlsVisible(false);
    } else revealControls();
  }
  function toggleHideUI() {
    if (!uiForcedHidden && controlsVisible) {
      window.clearTimeout(hideTimerRef.current);
      setUiForcedHidden(true);
      setControlsVisible(false);
    } else {
      revealControls();
    }
  }
  const gestures = useReaderGestures({
    enabled: single && prefs.gestures && !dialog,
    direction: prefs.direction,
    onPrevious: () => previous(true),
    onNext: () => next(true),
    onCenter: toggleControls,
  });
  useEffect(() => {
    revealControls();
    window.addEventListener("keydown", revealControls);
    return () => {
      window.removeEventListener("keydown", revealControls);
      window.clearTimeout(hideTimerRef.current);
    };
  }, [revealControls]);
  useEffect(() => {
    function navigate(e: KeyboardEvent) {
      if (
        dialog ||
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target instanceof HTMLElement &&
          e.target.closest("input,select,textarea,[contenteditable=true]"))
      )
        return;
      if (e.key === "Escape" && !document.fullscreenElement) {
        if (uiForcedHidden) {
          revealControls();
          return;
        }
        location.assign(link);
        return;
      }
      if ((e.key === "f" || e.key === "F") && canFullscreen) {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }
      if (!single) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        if ((e.key === "ArrowRight") === (prefs.direction === "ltr")) next();
        else previous();
      }
    }
    window.addEventListener("keydown", navigate);
    return () => window.removeEventListener("keydown", navigate);
  });
  const hidden = (uiForcedHidden || !controlsVisible) && !dialog;
  const atChapterEnd = total > 0 && index + step >= total;
  useEffect(() => {
    if (!prefs.autoNextChapter || !result.nextChapterId || !atChapterEnd || dialog) {
      setAutoNextSeconds(null);
      return;
    }
    setAutoNextSeconds((prev) => (prev === null ? 5 : prev));
  }, [prefs.autoNextChapter, result.nextChapterId, atChapterEnd, dialog]);
  useEffect(() => {
    if (autoNextSeconds === null || !result.nextChapterId) return;
    if (autoNextSeconds <= 0) {
      location.assign("/leer/" + result.nextChapterId);
      return;
    }
    const timer = window.setTimeout(() => {
      setAutoNextSeconds((prev) => (prev === null ? null : prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [autoNextSeconds, result.nextChapterId]);
  const computedReaderWidth =
    prefs.width === "full"
      ? "100%"
      : `min(100%, ${Math.round(Number(prefs.width) * (prefs.zoom / 100))}px)`;
  const imageFilter = [
    prefs.brightness < 100 ? `brightness(${prefs.brightness / 100})` : "",
    prefs.nightMode ? "sepia(0.18) contrast(0.95) brightness(0.92)" : "",
  ]
    .filter(Boolean)
    .join(" ");
  function handleReaderSurfaceClick(e: React.MouseEvent<HTMLDivElement>) {
    if (single || dialog) return;
    if (didSwipeRef.current) {
      didSwipeRef.current = false;
      return;
    }
    if ((window.visualViewport?.scale ?? 1) > 1) return;
    if (window.getSelection()?.toString()) return;
    if (
      e.target instanceof Element &&
      e.target.closest(
        "button, a, input, select, textarea, dialog, nav, [role='region'], [role='dialog'], .lib-reader-tools, .reader-seek, .lib-reader-banner-wrap, .reader-auto-next-banner, .lib-reader-nav",
      )
    ) {
      return;
    }
    const width = window.innerWidth || 1;
    const ratio = e.clientX / width;
    if (prefs.gestures && (ratio < 0.25 || ratio > 0.75)) {
      const goNext = (ratio > 0.75) === (prefs.direction === "ltr");
      if (goNext && result.nextChapterId) {
        sileo.info({ title: "Abriendo capítulo siguiente…" });
        location.assign("/leer/" + result.nextChapterId);
      } else if (!goNext && result.prevChapterId) {
        sileo.info({ title: "Abriendo capítulo anterior…" });
        location.assign("/leer/" + result.prevChapterId);
      } else {
        toggleControls();
      }
      return;
    }
    toggleControls();
  }
  return (
    <div
      className="reader"
      data-night={prefs.nightMode ? "true" : "false"}
      onClick={handleReaderSurfaceClick}
      style={
        {
          "--reader-bg": prefs.nightMode
            ? "#08070a"
            : READER_BG_CSS[prefs.background],
          "--reader-filter": imageFilter || "none",
          "--reader-zoom": String(prefs.zoom / 100),
          "--reader-spread":
            prefs.width === "full" ? "100%" : Number(prefs.width) * 2 + "px",
          "--reader-width": computedReaderWidth,
        } as React.CSSProperties
      }
    >
      {total > 0 && (
        <ReaderTopProgress
          index={index}
          total={total}
          hidden={hidden}
          onJump={(pageIdx) => goTo(pageIdx, 0, true)}
        />
      )}
      <div className={`lib-reader-tools${hidden ? " is-hidden" : ""}`}>
        <div className="lib-reader-tools-left">
          <a href={link} aria-label="Volver a la obra">
            <ArrowLeft />
          </a>
          <button
            aria-label="Elegir capítulo"
            onClick={() => setDialog("chapters")}
          >
            <List size={18} />
          </button>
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
          {library && (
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
                  <span className="max-[641px]:sr-only">Leído</span>
                </>
              ) : (
                <>
                  <Check size={15} />
                  <span className="max-[641px]:sr-only">Marcar como leído</span>
                </>
              )}
            </button>
          )}
          <div
            className="lib-reader-modes flex items-center gap-1"
            role="group"
            aria-label="Modo de lectura"
          >
            <button
              type="button"
              aria-pressed={!single}
              onClick={() => {
                flush();
                setSlideDir("none");
                updateWorkPrefs({ paged: false, doublePage: false });
              }}
            >
              <Rows3 size={15} />
              <span className="max-[641px]:sr-only">Continuo</span>
            </button>
            <button
              type="button"
              aria-pressed={single && !prefs.doublePage}
              onClick={() => {
                flush();
                setSlideDir("none");
                updateWorkPrefs({ paged: true, doublePage: false });
              }}
            >
              <GalleryHorizontal size={15} />
              <span className="max-[641px]:sr-only">Por páginas</span>
            </button>
            <button
              type="button"
              aria-pressed={single && prefs.doublePage}
              title="Vista tipo manga de 2 páginas juntas (en pantallas >= 800 px)"
              onClick={() => {
                flush();
                setSlideDir("none");
                updateWorkPrefs({ paged: true, doublePage: true });
              }}
            >
              <BookOpen size={15} />
              <span className="max-[641px]:sr-only">Manga (2 págs.)</span>
            </button>
          </div>
          <div className="reader-zoom-pill max-[641px]:hidden" role="group" aria-label="Zoom de lectura">
            <button
              type="button"
              aria-label="Reducir zoom"
              disabled={prefs.zoom <= 50}
              onClick={() =>
                updateWorkPrefs({ zoom: Math.max(50, prefs.zoom - 10) })
              }
            >
              <Minus size={14} aria-hidden="true" />
            </button>
            <span className="min-w-10 text-center text-xs font-bold tabular-nums text-neutral-200">
              {prefs.zoom}%
            </span>
            <button
              type="button"
              aria-label="Aumentar zoom"
              disabled={prefs.zoom >= 200}
              onClick={() =>
                updateWorkPrefs({ zoom: Math.min(200, prefs.zoom + 10) })
              }
            >
              <Plus size={14} aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            aria-label="Ajustes de lectura"
            aria-expanded={dialog === "settings"}
            onClick={() => setDialog("settings")}
          >
            <SlidersHorizontal size={15} />
            <span className="max-[641px]:hidden">Ajustes</span>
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

      {dialog && (
        <ReaderDialog
          title={dialog === "settings" ? "Configuración" : "Capítulos"}
          eyebrow={dialog === "settings" ? "Preferencias" : undefined}
          variant={dialog === "settings" ? "drawer" : "modal"}
          onClose={() => setDialog(null)}
        >
          {dialog === "settings" ? (
            <ReaderSettings {...preferences} />
          ) : (
            <ChapterPicker workId={result.work.id} id={result.id} />
          )}
        </ReaderDialog>
      )}
      {(unavailable || conflict || resumeNotice || progressError) && (
        <div className="lib-reader-banner-wrap">
          {unavailable && (
            <div className="lib-alert" role="alert">
              No se pudo recuperar el progreso. Guardado en pausa.
              <button className="lib-inline-btn" onClick={retry}>
                Reintentar
              </button>
            </div>
          )}
          {resumeNotice && !conflict && (
            <div className="lib-notice" role="status">
              {resumeNotice}
              <button
                className="lib-inline-btn"
                onClick={() => setResumeNotice("")}
              >
                Cerrar
              </button>
            </div>
          )}
          {conflict && (
            <div className="lib-notice" role="alert">
              <span>
                Tu progreso cambió en otro dispositivo. Guardado en pausa.
              </span>
              {remote ? (
                <button
                  className="lib-inline-btn"
                  onClick={() => {
                    goTo(remote.index, remote.offset, false);
                    resolve();
                    setResumeNotice("");
                  }}
                >
                  Ir a página {remote.index + 1}
                </button>
              ) : conflict.remote?.chapterId &&
                conflict.remote.chapterId !== result.id ? (
                <a
                  className="lib-inline-btn"
                  href={"/leer/" + conflict.remote.chapterId}
                >
                  Abrir lectura guardada
                </a>
              ) : null}
              <button
                className="lib-inline-btn"
                onClick={() => {
                  resolve();
                  setResumeNotice("");
                  void save(current.current);
                }}
              >
                Guardar aquí
              </button>
            </div>
          )}
          {progressError && !conflict && (
            <div className="lib-alert" role="alert">
              {progressError}
              <button
                className="lib-inline-btn"
                onClick={() => {
                  setProgressError("");
                  void save(current.current);
                }}
              >
                Reintentar
              </button>
            </div>
          )}
        </div>
      )}
      {single ? (
        currentSinglePage && (
          <div className="lib-reader-stage">
            <button
              type="button"
              className={`lib-reader-side-btn is-left${!controlsVisible ? " is-hidden" : ""}`}
              aria-label={
                prefs.direction === "rtl"
                  ? "Página siguiente"
                  : "Página anterior"
              }
              disabled={
                prefs.direction === "rtl" ? index + step >= total : index <= 0
              }
              onClick={() =>
                prefs.direction === "rtl" ? next() : previous()
              }
            >
              <ChevronLeft size={20} />
            </button>
            <div
              key={index}
              className={`lib-reader-pages is-paged${
                prefs.fitScreen || (prefs.doublePage && pairedPage)
                  ? " is-fit"
                  : ""
              }${
                prefs.doublePage && pairedPage ? " is-double" : ""
              }${prefs.direction === "rtl" ? " is-rtl" : ""}${
                slideDir === "next"
                  ? " reader-slide-next"
                  : slideDir === "prev"
                    ? " reader-slide-prev"
                    : ""
              }`}
              {...gestures}
              onClick={
                prefs.gestures
                  ? undefined
                  : (e) => {
                      if (!(e.target as HTMLElement).closest("button"))
                        toggleControls();
                    }
              }
              data-gestures={prefs.gestures}
            >
              {[currentSinglePage, pairedPage].map(
                (page, delta) =>
                  page && (
                    <div
                      className="lib-reader-page"
                      key={page.id}
                      ref={(el) => {
                        pageRefs.current[index + delta] = el;
                      }}
                    >
                      <Panel eager page={page} index={index + delta} />
                    </div>
                  ),
              )}{" "}
            </div>
            <button
              type="button"
              className={`lib-reader-side-btn is-right${!controlsVisible ? " is-hidden" : ""}`}
              aria-label={
                prefs.direction === "rtl"
                  ? "Página anterior"
                  : "Página siguiente"
              }
              disabled={
                prefs.direction === "rtl" ? index <= 0 : index + step >= total
              }
              onClick={() =>
                prefs.direction === "rtl" ? previous() : next()
              }
            >
              <ChevronRight size={20} />
            </button>
          </div>
        )
      ) : (
        <div
          className="lib-reader-pages"
          style={{ gap: `${prefs.gap}px` }}
          onPointerDown={(e) => {
            if (
              !prefs.swipeChapters ||
              dialog ||
              !e.isPrimary ||
              e.button !== 0 ||
              (window.visualViewport?.scale ?? 1) > 1
            ) {
              swipeStartRef.current = null;
              return;
            }
            if (
              e.target instanceof Element &&
              e.target.closest("button, a, input, select, textarea")
            ) {
              swipeStartRef.current = null;
              return;
            }
            swipeStartRef.current = {
              x: e.clientX,
              y: e.clientY,
              id: e.pointerId,
            };
          }}
          onPointerUp={(e) => {
            const start = swipeStartRef.current;
            swipeStartRef.current = null;
            if (!start || start.id !== e.pointerId || !prefs.swipeChapters) {
              return;
            }
            if ((window.visualViewport?.scale ?? 1) > 1) return;
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            if (Math.abs(dx) < 72 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
            didSwipeRef.current = true;
            const goNext = prefs.direction === "ltr" ? dx < 0 : dx > 0;
            if (goNext && result.nextChapterId) {
              sileo.info({ title: "Abriendo capítulo siguiente…" });
              location.assign("/leer/" + result.nextChapterId);
            } else if (!goNext && result.prevChapterId) {
              sileo.info({ title: "Abriendo capítulo anterior…" });
              location.assign("/leer/" + result.prevChapterId);
            }
          }}
          onPointerCancel={() => {
            swipeStartRef.current = null;
          }}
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

      {total > 0 && (
        <ReaderSeek
          index={index}
          total={total}
          pages={result.pages}
          hidden={hidden}
          direction={single ? prefs.direction : "ltr"}
          jump={goTo}
          reveal={revealControls}
        />
      )}
      {single && result.pages.length > 0 && (
        <div className="lib-reader-pager flex items-center justify-center gap-3.5 flex-wrap p-4">
          <button
            type="button"
            className="secondary min-h-11"
            disabled={!index}
            onClick={() => previous()}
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
            disabled={index + step >= total}
            onClick={() => next()}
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

      {autoNextSeconds !== null && result.nextChapterId && (
        <div
          className="reader-auto-next-banner"
          role="status"
          aria-live="polite"
        >
          <span>
            Siguiente capítulo en <strong>{autoNextSeconds}s</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="secondary min-h-9 px-3 text-xs"
              onClick={() => setAutoNextSeconds(null)}
            >
              Cancelar
            </button>
            <a
              href={"/leer/" + result.nextChapterId}
              className="primary min-h-9 px-3 text-xs"
            >
              Ir ahora
            </a>
          </div>
        </div>
      )}

      <ReaderFloatingControls
        chapterNumber={result.number}
        prevChapterId={result.prevChapterId}
        nextChapterId={result.nextChapterId}
        hidden={hidden}
        isPaged={single}
        canFullscreen={canFullscreen}
        isFullscreen={isFullscreen}
        onToggleFullscreen={() => void toggleFullscreen()}
        onOpenChapters={() => setDialog("chapters")}
        onOpenSettings={() => setDialog("settings")}
        onToggleHideUI={toggleHideUI}
        autoScroll={autoScroll}
      />
    </div>
  );
}
