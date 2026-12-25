"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Page } from "./types";

type SlideDirection = "up" | "down" | "left" | "right" | "none";

const MIN_ZOOM = 50;
const MAX_ZOOM = 300;
const ZOOM_STEP = 25;
const DEFAULT_ZOOM = 100;
const DOUBLE_CLICK_ZOOM = 175;

function clampZoom(value: number) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
}

export function PageLightbox({
  pages,
  version,
  initialIndex,
  onClose,
}: {
  pages: Page[];
  version: number;
  initialIndex: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(
    Math.max(0, Math.min(pages.length - 1, initialIndex)),
  );
  const [direction, setDirection] = useState<SlideDirection>("none");
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [fitMode, setFitMode] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const goTo = useCallback(
    (nextIndex: number, dir: SlideDirection) => {
      if (nextIndex < 0 || nextIndex >= pages.length || nextIndex === index) {
        return;
      }
      setDirection(dir);
      setIndex(nextIndex);
    },
    [pages.length, index],
  );

  const zoomIn = useCallback(() => {
    setFitMode(false);
    setZoom((prev) => clampZoom(prev + ZOOM_STEP));
  }, []);

  const zoomOut = useCallback(() => {
    setFitMode(false);
    setZoom((prev) => clampZoom(prev - ZOOM_STEP));
  }, []);

  const resetZoom = useCallback(() => {
    setFitMode(false);
    setZoom(DEFAULT_ZOOM);
  }, []);

  const toggleFitMode = useCallback(() => {
    setFitMode((prev) => !prev);
  }, []);

  const handleImageDoubleClick = useCallback(() => {
    if (!fitMode && zoom > DEFAULT_ZOOM) {
      setFitMode(false);
      setZoom(DEFAULT_ZOOM);
    } else {
      setFitMode(false);
      setZoom(DOUBLE_CLICK_ZOOM);
    }
  }, [fitMode, zoom]);

  // Reset scroll to top when changing page while preserving zoom
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = 0;
      el.scrollLeft = 0;
    }
  }, [index]);

  // Lock page scroll while open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Preload adjacent full images
  useEffect(() => {
    const targets = [index - 1, index + 1].filter(
      (i) => i >= 0 && i < pages.length,
    );
    const imgs: HTMLImageElement[] = [];
    for (const i of targets) {
      const p = pages[i];
      if (!p) continue;
      const img = new Image();
      img.src = `/api/studio/pages/${p.id}?v=${version}`;
      imgs.push(img);
    }
    return () => {
      for (const img of imgs) img.src = "";
    };
  }, [index, pages]);

  // Keyboard navigation & zoom shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goTo(index + 1, "right");
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goTo(index - 1, "left");
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        goTo(index + 1, "down");
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        goTo(index - 1, "up");
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomIn();
      } else if (e.key === "-") {
        e.preventDefault();
        zoomOut();
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoom();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFitMode();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, goTo, onClose, zoomIn, zoomOut, resetZoom, toggleFitMode]);

  // Ctrl/Cmd + wheel zoom without intercepting normal scroll
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    function onWheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.deltaY < 0) {
        zoomIn();
      } else if (e.deltaY > 0) {
        zoomOut();
      }
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomIn, zoomOut]);

  const page = pages[index];
  if (!page) return null;

  const animClass =
    direction === "down"
      ? "pub-lightbox-slide-down"
      : direction === "up"
        ? "pub-lightbox-slide-up"
        : direction === "right"
          ? "pub-lightbox-slide-right"
          : direction === "left"
            ? "pub-lightbox-slide-left"
            : "";

  const isZoomedIn = !fitMode && zoom > DEFAULT_ZOOM;

  const scrollContainerClass = fitMode
    ? "flex h-full max-h-full w-full items-center justify-center overflow-hidden px-14 py-2 max-[641px]:px-2"
    : isZoomedIn
      ? "block h-full max-h-full w-full overflow-auto px-14 py-2 max-[641px]:px-2"
      : "flex h-full max-h-full w-full max-w-[min(92vw,960px)] items-start justify-center overflow-auto py-2";

  const imageClass = fitMode
    ? `max-h-full max-w-full w-auto h-auto rounded-[10px] object-contain shadow-[0_18px_50px_#0009] cursor-zoom-in ${animClass}`
    : isZoomedIn
      ? `mx-auto block h-auto max-w-none shrink-0 rounded-[10px] shadow-[0_18px_50px_#0009] cursor-zoom-out ${animClass}`
      : `mx-auto block h-auto max-w-full rounded-[10px] shadow-[0_18px_50px_#0009] cursor-zoom-in ${animClass}`;

  const imageStyle = fitMode ? undefined : { width: `${zoom}%` };

  const toolbarBtnClass =
    "flex min-h-10 min-w-10 items-center justify-center rounded-[10px] border border-white/15 bg-[#1b1a23] px-2.5 text-[13px] font-semibold text-[#f4f1fc] transition hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-[#12111a] disabled:cursor-not-allowed disabled:opacity-35";

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#08070de8] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Vista individual de página ${index + 1} de ${pages.length}`}
    >
      <header className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#12111ae6] px-4 py-3 max-[641px]:px-3 max-[641px]:py-2.5">
        <div className="min-w-0 flex-1">
          <strong className="block truncate font-display text-[15px] font-extrabold text-[#f4f1fc]">
            Página {index + 1} / {pages.length}
            {page.originalName ? ` · ${page.originalName}` : ""}
          </strong>
          <span className="text-[12px] text-[#9e99b0]">
            Usa ← → o ↑ ↓ para navegar · + / - / 0 para zoom · f para ajustar ·
            Esc para cerrar
          </span>
        </div>

        <div
          className="order-3 flex w-full items-center justify-center gap-1.5 sm:order-2 sm:w-auto"
          role="group"
          aria-label="Controles de zoom"
        >
          <button
            type="button"
            className={toolbarBtnClass}
            aria-label="Alejar zoom"
            title="Alejar zoom (-)"
            disabled={zoom <= MIN_ZOOM}
            onClick={zoomOut}
          >
            <ZoomOut size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`${toolbarBtnClass} min-w-[60px] tabular-nums`}
            aria-label="Restablecer zoom al 100%"
            title="Restablecer zoom al 100% (0)"
            onClick={resetZoom}
          >
            {zoom}%
          </button>
          <button
            type="button"
            className={toolbarBtnClass}
            aria-label="Acercar zoom"
            title="Acercar zoom (+)"
            disabled={zoom >= MAX_ZOOM}
            onClick={zoomIn}
          >
            <ZoomIn size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`${toolbarBtnClass} gap-1.5 ${
              fitMode ? "border-accent text-accent" : ""
            }`}
            aria-label={
              fitMode ? "Salir de ajustar a pantalla" : "Ajustar a pantalla"
            }
            aria-pressed={fitMode}
            title="Ajustar a pantalla (f)"
            onClick={toggleFitMode}
          >
            {fitMode ? (
              <Minimize2 size={15} aria-hidden="true" />
            ) : (
              <Maximize2 size={15} aria-hidden="true" />
            )}
            <span className="max-[420px]:sr-only">Ajustar</span>
          </button>
        </div>

        <button
          type="button"
          className="order-2 flex size-10 flex-none items-center justify-center rounded-[10px] border border-white/15 bg-[#1b1a23] text-[#f4f1fc] hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-[#12111a] sm:order-3"
          aria-label="Cerrar vista individual"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div
        ref={viewportRef}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 max-[641px]:p-2"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <button
          type="button"
          className="absolute left-3 top-1/2 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-[#15141ee6] text-[#f4f1fc] hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-30"
          aria-label="Página anterior"
          disabled={index === 0}
          onClick={() => goTo(index - 1, "left")}
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </button>

        <div
          ref={scrollContainerRef}
          className={scrollContainerClass}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <img
            key={`${page.id}:${version}`}
            src={`/api/studio/pages/${page.id}?v=${version}`}
            alt={`Página ${index + 1}${page.originalName ? ` (${page.originalName})` : ""}`}
            className={imageClass}
            style={imageStyle}
            onDoubleClick={handleImageDoubleClick}
          />
        </div>

        <button
          type="button"
          className="absolute right-3 top-1/2 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-[#15141ee6] text-[#f4f1fc] hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-30"
          aria-label="Página siguiente"
          disabled={index + 1 >= pages.length}
          onClick={() => goTo(index + 1, "right")}
        >
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </div>

      <footer className="flex flex-none items-center justify-center gap-3 border-t border-white/10 bg-[#12111ae6] px-4 py-3">
        <button
          type="button"
          className="pub-secondary min-h-10"
          disabled={index === 0}
          onClick={() => goTo(index - 1, "up")}
        >
          <ArrowUp size={15} aria-hidden="true" />
          Subir (Anterior)
        </button>
        <span className="min-w-16 text-center text-[13px] font-semibold text-[#d3cfdf]">
          {index + 1} / {pages.length}
        </span>
        <button
          type="button"
          className="pub-secondary min-h-10"
          disabled={index + 1 >= pages.length}
          onClick={() => goTo(index + 1, "down")}
        >
          Bajar (Siguiente)
          <ArrowDown size={15} aria-hidden="true" />
        </button>
      </footer>
    </div>
  );
}
