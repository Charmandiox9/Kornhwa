"use client";
import { useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Flame } from "lucide-react";
import { workCover } from "./covers";
import { WORK_TYPE_LABELS } from "./labels";
import type { usePublications } from "./usePublications";

type FeaturedItem = ReturnType<typeof usePublications>["rows"][number];

export function LatestRelease({
  featured,
  items,
}: {
  featured?: FeaturedItem;
  items?: FeaturedItem[];
}) {
  const slides = items && items.length > 0 ? items : featured ? [featured] : [];
  const [index, setIndex] = useState(0);
  if (slides.length === 0) return null;

  const safeIndex = index >= slides.length ? 0 : index;
  const active = slides[safeIndex];
  const hasMultiple = slides.length > 1;

  return (
    <section
      className="hero relative isolate mt-[30px] flex min-h-[388px] items-center overflow-hidden rounded-[22px] px-[4%] pt-[42px] pb-[61px] max-[641px]:mt-[17px] max-[641px]:min-h-[432px] max-[641px]:items-end max-[641px]:rounded-2xl max-[641px]:px-[18px] max-[641px]:pt-[150px] max-[641px]:pb-[60px]"
      aria-label="Destacados"
      aria-roledescription={hasMultiple ? "carrusel" : undefined}
      style={{
        backgroundImage:
          "url(" + (active.c.coverUrl || workCover(active.w)) + ")",
      }}
    >
      <div className="w-[52%] max-[1121px]:w-[60%] max-[911px]:w-[69%] max-[641px]:w-full">
        <div className="flex items-center gap-[9px] text-[12px] font-[750] tracking-[1.7px] text-[#c5a6ff]">
          <Flame size={17} />{" "}
          {active.w.featured ? "OBRA DESTACADA" : "ÚLTIMA PUBLICACIÓN"}
        </div>
        <h1>
          <a href={"/obra/" + active.w.id}>{active.w.title}</a>
        </h1>
        <div className="meta">
          <b>{WORK_TYPE_LABELS[active.w.type] ?? active.w.type}</b>
          <span>Cap. {active.c.number}</span>
        </div>
        <p className="max-[641px]:line-clamp-2">{active.w.synopsis}</p>
        <div className="actions">
          <a className="primary" href={"/leer/" + active.c.id}>
            <BookOpen />
            Leer capítulo
          </a>
          <a className="secondary" href={"/obra/" + active.w.id}>
            Ver ficha
          </a>
        </div>
      </div>
      {hasMultiple && (
        <div className="absolute right-5 bottom-5 flex items-center gap-2 max-[641px]:right-4 max-[641px]:bottom-3.5">
          <button
            type="button"
            className="flex size-9 items-center justify-center rounded-full border border-white/20 bg-[#120f1dd9] text-[#f4f1fc] hover:border-accent hover:text-accent"
            aria-label="Destacado anterior"
            onClick={() =>
              setIndex((prev) => (prev - 1 + slides.length) % slides.length)
            }
          >
            <ChevronLeft size={16} />
          </button>
          <div
            className="flex items-center gap-1.5"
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
                className={`h-2 rounded-full transition-all ${
                  slideIndex === safeIndex
                    ? "w-5 bg-accent"
                    : "w-2 bg-white/35 hover:bg-white/60"
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            className="flex size-9 items-center justify-center rounded-full border border-white/20 bg-[#120f1dd9] text-[#f4f1fc] hover:border-accent hover:text-accent"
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
