"use client";
import { ChevronRight } from "lucide-react";
import {
  WORK_TYPE_LABELS,
  WORK_STATUS_LABELS,
} from "@/features/catalog/labels";
import { workCover } from "@/features/catalog/covers";
import { usePublications } from "@/features/catalog/usePublications";

export function PublishedCards({
  rows,
}: {
  rows: ReturnType<typeof usePublications>["rows"];
}) {
  return rows.map(({ w, c }) => {
    const typeLabel = WORK_TYPE_LABELS[w.type] ?? w.type;
    const statusLabel = w.status ? WORK_STATUS_LABELS[w.status] : undefined;
    return (
      <article key={c.id}>
        <a
          className="cover group relative block aspect-[0.72] w-full overflow-hidden rounded-[13px]"
          href={"#serie/" + w.id}
        >
          <img
            className="size-full object-cover transition-transform duration-250 group-hover:scale-[1.045] motion-reduce:transition-none"
            loading="lazy"
            src={workCover(w)}
            alt={w.title}
          />
          <span className="lib-card-type">{typeLabel}</span>
          {w.demography && (
            <span className="lib-card-demography">{w.demography}</span>
          )}
          {statusLabel && (
            <span className="lib-card-status">{statusLabel}</span>
          )}
        </a>
        <a
          className="title mt-3 mb-[3px] font-display text-[16px] font-extrabold tracking-[-0.25px] max-[641px]:text-[15px]"
          href={"#serie/" + w.id}
        >
          {w.title}
        </a>
        <a
          className="chapter gap-[3px] text-[13px] text-[#b9afca] [&_svg]:w-[14px]"
          href={"#publicado/" + c.id}
        >
          Capítulo {c.number}
          <ChevronRight />
        </a>
      </article>
    );
  });
}
