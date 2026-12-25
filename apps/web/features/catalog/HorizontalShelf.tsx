"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";

export function HorizontalShelf({
  id,
  ariaLabel,
  title,
  eyebrow,
  icon,
  href,
  hrefLabel = "Ver todos",
  headerExtra,
  children,
}: {
  id?: string;
  ariaLabel: string;
  title: string;
  eyebrow?: string;
  icon?: ReactNode;
  href?: string;
  hrefLabel?: string;
  headerExtra?: ReactNode;
  children: ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    updateScrollState();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(updateScrollState)
        : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [updateScrollState, children]);

  const scrollByPage = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const distance = Math.max(240, Math.round(el.clientWidth * 0.8));
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({
      left: direction * distance,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };

  return (
    <section id={id} aria-label={ariaLabel} className="min-w-0">
      <div className="home-section-head">
        <div className="flex min-w-0 items-center gap-3">
          <span className="home-section-bar" aria-hidden="true" />
          <div className="min-w-0">
            {eyebrow && (
              <span className="mb-0.5 block text-[11px] font-bold uppercase tracking-[0.14em] text-accent">
                {eyebrow}
              </span>
            )}
            <h2>
              {icon}
              <span>{title}</span>
            </h2>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {headerExtra}
          {(canPrev || canNext) && (
            <div
              className="hidden items-center gap-1.5 sm:flex"
              aria-label={`Desplazar ${ariaLabel}`}
            >
              <button
                type="button"
                className="flex size-11 items-center justify-center rounded-full border border-white/10 bg-[#121215] text-neutral-200 transition-colors hover:border-accent hover:text-accent disabled:opacity-30"
                disabled={!canPrev}
                aria-label={`Anterior en ${ariaLabel}`}
                onClick={() => scrollByPage(-1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="flex size-11 items-center justify-center rounded-full border border-white/10 bg-[#121215] text-neutral-200 transition-colors hover:border-accent hover:text-accent disabled:opacity-30"
                disabled={!canNext}
                aria-label={`Siguiente en ${ariaLabel}`}
                onClick={() => scrollByPage(1)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          )}
          {href && (
            <a
              href={href}
              className="inline-flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-bold uppercase tracking-[0.06em] text-accent transition-colors hover:text-[#d6c2ff]"
            >
              {hrefLabel}
              <ArrowRight size={16} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
      <div
        ref={trackRef}
        onScroll={updateScrollState}
        className="home-shelf-track"
      >
        {children}
      </div>
    </section>
  );
}
