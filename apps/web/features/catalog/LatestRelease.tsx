"use client";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Flame, Star } from "lucide-react";
import { workCover } from "./covers";
import { WORK_TYPE_LABELS } from "./labels";
import type { usePublications } from "./usePublications";

type FeaturedItem = ReturnType<typeof usePublications>["rows"][number];

const AUTO_ADVANCE_MS = 8000;

export function LatestRelease({
  featured,
  items,
}: {
  featured?: FeaturedItem;
  items?: FeaturedItem[];
}) {
  const slides = items && items.length > 0 ? items : featured ? [featured] : [];
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const steps = useRef<HTMLDivElement>(null);
  const safeIndex = index >= slides.length ? 0 : index;
  const hasMultiple = slides.length > 1;

  useEffect(() => {
    const strip = steps.current;
    if (!strip) return;
    const dot = strip.children[safeIndex] as HTMLElement | undefined;
    if (dot)
      strip.scrollLeft =
        dot.offsetLeft - (strip.clientWidth - dot.offsetWidth) / 2;
  }, [safeIndex, slides.length]);

  useEffect(() => {
    if (!hasMultiple || paused) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % slides.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [hasMultiple, paused, slides.length]);

  if (slides.length === 0) return null;

  const active = slides[safeIndex];

  return (
    <section
      className="hero release-hero"
      aria-label="Destacados"
      aria-roledescription={hasMultiple ? "carrusel" : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setPaused(false);
        }
      }}
    >
      <div
        className="release-hero__backdrop"
        style={{
          backgroundImage: `url("${active.c.coverUrl || workCover(active.w)}")`,
        }}
        aria-hidden="true"
      />
      <div className="release-hero__inner">
        <div
          className="release-hero__copy"
          aria-live="polite"
          aria-atomic="true"
        >
          <div className="release-hero__eyebrow">
            <span className="release-hero__badge">
              <span>
                <Flame size={13} aria-hidden="true" />
                {active.w.featured ? "OBRA DESTACADA" : "ÚLTIMA PUBLICACIÓN"}
              </span>
            </span>
            {hasMultiple && (
              <span className="release-hero__counter tabular-nums">
                {String(safeIndex + 1).padStart(2, "0")} /{" "}
                {String(slides.length).padStart(2, "0")}
              </span>
            )}
          </div>
          <h1>
            <a href={"/obra/" + active.w.id}>{active.w.title}</a>
          </h1>
          <div className="meta">
            <b>{WORK_TYPE_LABELS[active.w.type] ?? active.w.type}</b>
            <span>Cap. {active.c.number}</span>
            {active.w.ratingAverage != null && !!active.w.ratingCount && (
              <span
                className="inline-flex items-center gap-1 font-bold tabular-nums text-amber-200"
                aria-label={`Valoración ${active.w.ratingAverage.toFixed(1)} de 5`}
              >
                <Star className="fill-current" size={14} aria-hidden="true" />
                {active.w.ratingAverage.toFixed(1)}
              </span>
            )}
          </div>
          <p className="release-hero__synopsis">{active.w.synopsis}</p>
          <div className="actions release-hero__actions">
            <a className="release-hero__cta" href={"/leer/" + active.c.id}>
              <span>
                <BookOpen size={17} aria-hidden="true" />
                Leer capítulo
              </span>
            </a>
            <a
              className="release-hero__secondary"
              href={"/obra/" + active.w.id}
            >
              Ver ficha
            </a>
          </div>
        </div>
        <a
          className="release-hero__cover-link"
          href={"/obra/" + active.w.id}
          tabIndex={-1}
          aria-hidden="true"
        >
          <img
            className="release-hero__cover"
            src={workCover(active.w)}
            alt=""
          />
        </a>
      </div>
      {hasMultiple && (
        <div
          className="release-hero__controls"
          role="group"
          aria-label="Controles de destacados"
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const next =
              (safeIndex + (e.key === "ArrowRight" ? 1 : -1) + slides.length) %
              slides.length;
            setIndex(next);
            e.currentTarget
              .querySelectorAll<HTMLButtonElement>(".release-hero__dot")
              [next]?.focus();
          }}
        >
          <button
            type="button"
            className="release-hero__arrow"
            aria-label="Destacado anterior"
            onClick={() =>
              setIndex((prev) => (prev - 1 + slides.length) % slides.length)
            }
          >
            <ChevronLeft size={16} />
          </button>
          <div
            ref={steps}
            className="release-hero__steps relative flex items-center"
            role="group"
            aria-label="Seleccionar destacado"
          >
            {slides.map((slide, slideIndex) => (
              <button
                key={slide.c.id}
                type="button"
                aria-label={`Ver destacado ${slideIndex + 1}: ${slide.w.title}`}
                aria-current={slideIndex === safeIndex ? "true" : undefined}
                onClick={() => setIndex(slideIndex)}
                className="release-hero__dot"
              />
            ))}
          </div>
          <button
            type="button"
            className="release-hero__arrow"
            aria-label="Siguiente destacado"
            onClick={() => setIndex((prev) => (prev + 1) % slides.length)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </section>
  );
}
