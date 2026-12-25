"use client";

import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, PlayCircle } from "lucide-react";
import { workCover } from "./covers";

type HistoryItem = {
  chapterId: string;
  readAt: string;
  chapter: { id: string; number: string; title: string | null };
  work: {
    id: string;
    slug: string;
    title: string;
    type: string;
    coverUrl: string | null;
  };
};

type HistoryResponse = {
  items: HistoryItem[];
  nextOffset: number | null;
  hasMore: boolean;
};

export function ContinueReadingStrip({ userId }: { userId: string }) {
  const [items, setItems] = useState<HistoryItem[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/library/history?limit=24", {
      credentials: "include",
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error("history request failed");
        return res.json() as Promise<HistoryResponse>;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        const seen = new Set<string>();
        const unique: HistoryItem[] = [];
        for (const item of data.items ?? []) {
          if (!item?.work?.id || !item?.chapter?.id) continue;
          if (seen.has(item.work.id)) continue;
          seen.add(item.work.id);
          unique.push(item);
          if (unique.length >= 6) break;
        }
        setItems(unique);
      })
      .catch(() => {
        if (!controller.signal.aborted) setItems([]);
      });
    return () => controller.abort();
  }, [userId]);

  if (items.length === 0) return null;

  return (
    <section aria-label="Continuar leyendo" className="mb-6">
      <div className="home-section-head">
        <div className="flex min-w-0 items-center gap-3">
          <span className="home-section-bar" aria-hidden="true" />
          <h2>
            <PlayCircle aria-hidden="true" />
            Continuar leyendo
          </h2>
        </div>
        <a
          href="/mi-biblioteca"
          className="inline-flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-bold uppercase tracking-[0.06em] text-accent transition-colors hover:text-[#d6c2ff]"
        >
          Mi biblioteca <ArrowRight size={16} aria-hidden="true" />
        </a>
      </div>
      <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:grid md:grid-cols-3 md:overflow-visible md:pb-0 xl:grid-cols-6">
        {items.map((item) => {
          const cover = workCover(item.work);
          return (
            <article
              key={item.work.id}
              className="flex min-w-[168px] max-w-[196px] shrink-0 snap-start flex-col gap-2 rounded-xl border border-white/10 bg-[#121215] p-2.5 transition-colors hover:border-[#b497ff]/50 md:min-w-0 md:max-w-none"
            >
              <a
                href={`/obra/${item.work.id}`}
                className="relative block aspect-[3/4] w-full overflow-hidden rounded-[10px] bg-[#121018] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {cover ? (
                  <img
                    src={cover}
                    alt={`Portada de ${item.work.title}`}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-200 hover:scale-[1.03]"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-muted">
                    <BookOpen size={24} aria-hidden="true" />
                  </span>
                )}
              </a>
              <div className="min-w-0 flex-1">
                <a
                  href={`/obra/${item.work.id}`}
                  className="line-clamp-2 font-display text-[13.5px] font-bold leading-snug text-[#f4f1fc] transition-colors hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {item.work.title}
                </a>
                <p className="mt-1 mb-0 text-[12px] text-muted">
                  Cap. {item.chapter.number}
                </p>
              </div>
              <a
                href={`/leer/${item.chapter.id}`}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[10px] border border-[#6b559c] bg-[#2b233d] px-2.5 text-[12.5px] font-semibold text-[#f1ebff] transition-colors hover:bg-[#3a2f54] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <PlayCircle size={15} aria-hidden="true" />
                <span className="truncate">
                  Retomar Cap. {item.chapter.number}
                </span>
              </a>
            </article>
          );
        })}
      </div>
    </section>
  );
}
