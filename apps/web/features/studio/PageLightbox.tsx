"use client";
import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { Page } from "./types";

type SlideDirection = "up" | "down" | "left" | "right" | "none";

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
      img.src = `/api/studio/pages/${p.id}`;
      imgs.push(img);
    }
    return () => {
      for (const img of imgs) img.src = "";
    };
  }, [index, pages]);

  // Keyboard navigation: Left/Right or Up/Down + Escape
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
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
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, goTo, onClose]);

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

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#08070de8] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Vista individual de página ${index + 1} de ${pages.length}`}
    >
      <header className="flex flex-none items-center justify-between gap-3 border-b border-white/10 bg-[#12111ae6] px-4 py-3">
        <div className="min-w-0">
          <strong className="block truncate font-display text-[15px] font-extrabold text-[#f4f1fc]">
            Página {index + 1} / {pages.length}
            {page.originalName ? ` · ${page.originalName}` : ""}
          </strong>
          <span className="text-[12px] text-[#9e99b0]">
            Usa ← → o ↑ ↓ para navegar · Esc para cerrar
          </span>
        </div>
        <button
          type="button"
          className="flex size-10 flex-none items-center justify-center rounded-[10px] border border-white/15 bg-[#1b1a23] text-[#f4f1fc] hover:border-accent hover:text-accent"
          aria-label="Cerrar vista individual"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 max-[641px]:p-2"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <button
          type="button"
          className="absolute left-3 top-1/2 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-[#15141ee6] text-[#f4f1fc] hover:border-accent hover:text-accent disabled:opacity-30"
          aria-label="Página anterior"
          disabled={index === 0}
          onClick={() => goTo(index - 1, "left")}
        >
          <ChevronLeft size={22} />
        </button>

        <div className="flex h-full max-h-full w-full max-w-[min(92vw,960px)] items-start justify-center overflow-y-auto py-2">
          <img
            key={`${page.id}:${version}`}
            src={`/api/studio/pages/${page.id}`}
            alt={`Página ${index + 1}${page.originalName ? ` (${page.originalName})` : ""}`}
            className={`max-w-full rounded-[10px] shadow-[0_18px_50px_#0009] ${animClass}`}
          />
        </div>

        <button
          type="button"
          className="absolute right-3 top-1/2 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-[#15141ee6] text-[#f4f1fc] hover:border-accent hover:text-accent disabled:opacity-30"
          aria-label="Página siguiente"
          disabled={index + 1 >= pages.length}
          onClick={() => goTo(index + 1, "right")}
        >
          <ChevronRight size={22} />
        </button>
      </div>

      <footer className="flex flex-none items-center justify-center gap-3 border-t border-white/10 bg-[#12111ae6] px-4 py-3">
        <button
          type="button"
          className="pub-secondary min-h-10"
          disabled={index === 0}
          onClick={() => goTo(index - 1, "up")}
        >
          <ArrowUp size={15} />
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
          <ArrowDown size={15} />
        </button>
      </footer>
    </div>
  );
}
