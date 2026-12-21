import { BookOpen, Flame } from "lucide-react";
import { workCover } from "./covers";
import { WORK_TYPE_LABELS } from "./labels";
import type { usePublications } from "./usePublications";
export function LatestRelease({
  featured,
}: {
  featured: ReturnType<typeof usePublications>["rows"][number];
}) {
  return (
    <section
      className="hero relative isolate mt-[30px] flex min-h-[388px] items-center overflow-hidden rounded-[22px] px-[4%] pt-[42px] pb-[61px] max-[641px]:mt-[17px] max-[641px]:min-h-[432px] max-[641px]:items-end max-[641px]:rounded-2xl max-[641px]:px-[18px] max-[641px]:pt-[150px] max-[641px]:pb-[60px]"
      aria-label="Última publicación"
      style={{
        backgroundImage: "url(" + workCover(featured.w) + ")",
      }}
    >
      <div className="w-[52%] max-[1121px]:w-[60%] max-[911px]:w-[69%] max-[641px]:w-full">
        <div className="flex items-center gap-[9px] text-[12px] font-[750] tracking-[1.7px] text-[#c5a6ff]">
          <Flame size={17} /> ÚLTIMA PUBLICACIÓN
        </div>
        <h1>
          <a href={"#serie/" + featured.w.id}>{featured.w.title}</a>
        </h1>
        <div className="meta">
          <b>{WORK_TYPE_LABELS[featured.w.type] ?? featured.w.type}</b>
          <span>Cap. {featured.c.number}</span>
        </div>
        <p className="max-[641px]:line-clamp-2">{featured.w.synopsis}</p>
        <div className="actions">
          <a className="primary" href={"#publicado/" + featured.c.id}>
            <BookOpen />
            Leer capítulo
          </a>
          <a className="secondary" href={"#serie/" + featured.w.id}>
            Ver ficha
          </a>
        </div>
      </div>
    </section>
  );
}
