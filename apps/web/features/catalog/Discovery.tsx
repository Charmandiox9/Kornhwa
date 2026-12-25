"use client";
import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  Hash,
  Star,
  TrendingUp,
  UsersRound,
} from "lucide-react";
import { useResource } from "@/hooks/useResource";
import { Skeleton } from "@/components/ui/Skeleton";
import { workCover } from "./covers";
import { WORK_TYPE_LABELS } from "./labels";
import type { CollectionEntry, WorkSummary } from "./types";

type RankedWork = Pick<WorkSummary, "id" | "title" | "type" | "coverUrl"> & {
  cover: string | null;
};
type RelatedWork = RankedWork & {
  status?: string;
  chapterCount?: number;
  followers?: number;
  ratingAverage?: number | null;
  ratingCount?: number;
  sharedGenres?: string[];
};
type Ranking = {
  period: string;
  items: (RankedWork & { readers: number })[];
};

const periods = [
  ["day", "24 h"],
  ["week", "Semana"],
  ["month", "Mes"],
] as const;

const typeFilters = [
  ["", "Todos"],
  ["MANHWA", "Manhwa"],
  ["MANGA", "Manga"],
  ["MANHUA", "Manhua"],
  ["COMIC", "Cómic"],
] as const;

const discoveryShortcuts = [
  { href: "/biblioteca?sort=rating", label: "Mejor valoradas" },
  { href: "/biblioteca?sort=popular", label: "Más populares" },
  { href: "/biblioteca?status=COMPLETED", label: "Terminadas" },
] as const;

export function TrendingSection() {
  const [period, setPeriod] = useState("week");
  const [typeFilter, setTypeFilter] = useState("");
  const trendingParams = new URLSearchParams({ period, limit: "6" });
  if (typeFilter) trendingParams.set("type", typeFilter);

  const trends = useResource<Ranking>(
    `/api/catalog/stats/trending?${trendingParams.toString()}`,
  );
  return (
    <section aria-label="Tendencias" className="discovery">
      <div className="home-section-head">
        <div className="flex min-w-0 items-center gap-3">
          <span className="home-section-bar" aria-hidden="true" />
          <h2>
            <TrendingUp aria-hidden="true" />
            Tendencias
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filtrar tendencias por formato"
            className="flex flex-wrap rounded-xl border border-white/10 bg-[#121215] p-1"
          >
            {typeFilters.map(([key, label]) => (
              <button
                key={key || "all"}
                type="button"
                aria-pressed={typeFilter === key}
                onClick={() => setTypeFilter(key)}
                className="min-h-11 rounded-lg px-3 text-sm font-semibold text-neutral-400 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-pressed:bg-[#7946e8] aria-pressed:text-white"
              >
                {label}
              </button>
            ))}
          </div>
          <div
            role="group"
            aria-label="Periodo de tendencias"
            className="flex rounded-xl border border-white/10 bg-[#121215] p-1"
          >
            {periods.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={period === key}
                onClick={() => setPeriod(key)}
                className="min-h-11 rounded-lg px-4 text-sm font-semibold text-neutral-400 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-pressed:bg-[#7946e8] aria-pressed:text-white"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {trends.loading ? (
        <Skeleton className="h-24" />
      ) : trends.failed ? (
        <button
          type="button"
          className="secondary min-h-11"
          onClick={trends.reload}
        >
          Reintentar tendencias
        </button>
      ) : trends.result?.items.length ? (
        <ol className="m-0 grid list-none grid-cols-3 gap-3.5 p-0 max-[911px]:grid-cols-2 max-[641px]:grid-cols-1">
          {trends.result.items.map((item, i) => (
            <li key={item.id} className="min-w-0">
              <a
                className="rank-link flex items-center gap-3.5 rounded-xl border border-white/10 bg-[#121215] p-3 transition-colors hover:border-[#b497ff]/60"
                href={"/obra/" + item.id}
              >
                <b
                  className={
                    i < 3
                      ? "w-9 shrink-0 text-center font-display text-3xl font-black italic tabular-nums text-[#b497ff]"
                      : "w-9 shrink-0 text-center font-display text-3xl font-black italic tabular-nums text-[#7946e8]/80"
                  }
                >
                  {String(i + 1).padStart(2, "0")}
                </b>
                <img
                  src={workCover(item)}
                  loading="lazy"
                  alt=""
                  className="aspect-[2/3] w-14 shrink-0 rounded-lg border border-white/10 object-cover"
                />
                <div className="min-w-0">
                  <strong className="line-clamp-2 font-display text-[15px] font-bold text-white">
                    {item.title}
                  </strong>
                  <span className="mt-1 block text-xs font-semibold uppercase tracking-[0.04em] text-neutral-400">
                    {WORK_TYPE_LABELS[item.type] ?? item.type}
                  </span>
                  <span className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-accent">
                    <UsersRound size={14} aria-hidden="true" />
                    {item.readers} {item.readers === 1 ? "lector" : "lectores"}
                  </span>
                </div>
              </a>
            </li>
          ))}
        </ol>
      ) : (
        <p role="status" className="text-muted">
          Aún no hay lecturas registradas en este periodo.
        </p>
      )}
    </section>
  );
}

export function GenreStrip() {
  const genres = useResource<{ name: string; workCount: number }[]>(
    "/api/catalog/stats/genres?limit=14",
  );
  if (genres.failed) {
    return (
      <button
        type="button"
        onClick={genres.reload}
        className="secondary mt-6 min-h-11"
      >
        Reintentar géneros
      </button>
    );
  }
  if (genres.loading) {
    return (
      <section
        aria-label="Géneros populares"
        className="home-genre-strip mt-8 mb-2"
      >
        <Skeleton className="h-12 w-full rounded-xl" />
      </section>
    );
  }
  if (!genres.result?.length) return null;

  return (
    <section
      aria-label="Géneros populares"
      className="home-genre-strip mt-8 mb-2"
    >
      <div className="home-section-head !mt-0 !mb-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="home-section-bar" aria-hidden="true" />
          <h2>
            <Hash aria-hidden="true" />
            Explora por género
          </h2>
        </div>
        <a
          href="/biblioteca"
          className="inline-flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-bold uppercase tracking-[0.06em] text-accent transition-colors hover:text-[#d6c2ff]"
        >
          Explorar <ArrowRight size={16} aria-hidden="true" />
        </a>
      </div>
      <div
        className="flex gap-2 overflow-x-auto pb-2 snap-x snap-proximity [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-label="Accesos rápidos de descubrimiento"
      >
        {discoveryShortcuts.map((shortcut) => (
          <a
            key={shortcut.href}
            href={shortcut.href}
            className="inline-flex min-h-11 shrink-0 snap-start items-center gap-1.5 rounded-lg border border-[#b497ff]/35 bg-[#7946e8]/15 px-4 text-sm font-bold text-[#e2d4ff] transition-colors hover:border-[#b497ff] hover:bg-[#7946e8]/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {shortcut.label}
            <ArrowRight size={14} aria-hidden="true" />
          </a>
        ))}
        {genres.result.map((g) => (
          <a
            key={g.name}
            className="inline-flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-lg border border-white/10 bg-[#121215] px-4 text-sm font-semibold text-neutral-200 transition-colors hover:border-[#b497ff] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            href={"/biblioteca?genre=" + encodeURIComponent(g.name)}
          >
            {g.name}
            <span className="text-xs font-bold tabular-nums text-accent">
              {g.workCount}
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

export function Discovery() {
  return (
    <>
      <TrendingSection />
      <GenreStrip />
    </>
  );
}

export function ContinueReading() {
  const library = useResource<CollectionEntry[]>("/api/library/collection");
  const entries = library.result
    ?.filter((e) => e.progress?.chapterId)
    .sort((a, b) => b.progress!.updatedAt.localeCompare(a.progress!.updatedAt))
    .slice(0, 6);
  if (library.failed)
    return (
      <button
        type="button"
        className="secondary mt-5 min-h-11"
        onClick={library.reload}
      >
        Reintentar mis lecturas
      </button>
    );
  if (!entries?.length) return null;
  return (
    <section aria-label="Continuar leyendo">
      <div className="heading">
        <h2>
          <BookOpen aria-hidden="true" />
          Continuar leyendo
        </h2>
        <a
          href="/mi-biblioteca"
          className="inline-flex min-h-11 items-center gap-1"
        >
          Ver lista <ArrowRight aria-hidden="true" />
        </a>
      </div>
      <div className="grid grid-cols-3 gap-3 max-[911px]:grid-cols-2 max-[641px]:grid-cols-1">
        {entries.map((entry) => {
          const chapter = entry.progress!.chapterId;
          const match = [
            entry.nextUnreadChapter,
            entry.work.latestChapter,
          ].find((c) => c?.id === chapter);
          return (
            <a
              className="rank-link"
              key={entry.workId}
              href={"/leer/" + chapter}
            >
              <img
                src={workCover(entry.work)}
                alt=""
                className="h-[76px] w-14 rounded-lg object-cover"
              />
              <div className="min-w-0 flex-1">
                <strong className="block truncate font-display text-sm">
                  {entry.work.title}
                </strong>
                <span className="mt-1 block text-xs text-muted">
                  {match ? "Capítulo " + match.number : "Retomar lectura"}
                </span>
                {!!entry.chapterCount && (
                  <progress
                    className="mt-2 block h-1 w-full accent-accent"
                    aria-label="Capítulos leídos"
                    max={entry.chapterCount}
                    value={entry.readCount ?? 0}
                  />
                )}
              </div>
              <ChevronRight
                size={18}
                className="text-accent"
                aria-hidden="true"
              />
            </a>
          );
        })}
      </div>
    </section>
  );
}

export function RelatedWorks({
  work,
  variant = "grid",
}: {
  work: WorkSummary;
  variant?: "grid" | "sidebar";
}) {
  const genre = work.genres[0];
  const limit = variant === "sidebar" ? 6 : 4;
  const result = useResource<{ items: RelatedWork[]; total?: number }>(
    `/api/catalog/works/${encodeURIComponent(work.id)}/related?limit=${limit}`,
  );
  const items = result.result?.items
    .filter((item) => item.id !== work.id)
    .slice(0, limit);

  if (result.loading) {
    return (
      <section aria-label="Relacionados" className={variant === "sidebar" ? "work-related-sidebar" : undefined}>
        <div className={variant === "sidebar" ? "work-section-heading" : "heading flex-wrap"}>
          <h2>{variant === "sidebar" ? "Relacionados" : "Obras similares"}</h2>
        </div>
        <div
          role="status"
          aria-label="Cargando obras similares"
          className={
            variant === "sidebar"
              ? "flex flex-col gap-3"
              : "grid grid-cols-4 gap-3 max-[1121px]:grid-cols-2 max-[641px]:grid-cols-1"
          }
        >
          {Array.from({ length: variant === "sidebar" ? 4 : 4 }, (_, index) => (
            <Skeleton
              key={index}
              className={
                variant === "sidebar"
                  ? "h-[74px] w-full rounded-xl"
                  : "h-24 w-full rounded-xl"
              }
            />
          ))}
        </div>
      </section>
    );
  }

  if (result.failed) {
    return (
      <section aria-label="Relacionados" className={variant === "sidebar" ? "work-related-sidebar" : undefined}>
        <div className={variant === "sidebar" ? "work-section-heading" : "heading flex-wrap"}>
          <h2>{variant === "sidebar" ? "Relacionados" : "Obras similares"}</h2>
        </div>
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-4 text-sm text-muted"
        >
          <p className="m-0">No se pudieron cargar las obras similares.</p>
          <button
            type="button"
            className="secondary min-h-11"
            onClick={result.reload}
          >
            Reintentar similares
          </button>
        </div>
      </section>
    );
  }

  if (!items?.length) return null;

  if (variant === "sidebar") {
    return (
      <section aria-label="Relacionados" className="work-related-sidebar">
        <div className="work-section-heading">
          <h2>Relacionados</h2>
          {genre && (
            <a href={"/biblioteca?genre=" + encodeURIComponent(genre)}>
              Ver más
            </a>
          )}
        </div>
        <div className="flex flex-col gap-2.5">
          {items.map((item) => {
            const hasRating =
              typeof item.ratingAverage === "number" && item.ratingAverage > 0;
            return (
              <a
                key={item.id}
                href={"/obra/" + item.id}
                className="group flex items-center gap-3 rounded-xl border border-transparent p-1.5 transition-colors hover:border-white/10 hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <img
                  loading="lazy"
                  src={workCover(item)}
                  alt=""
                  className="h-[72px] w-[52px] shrink-0 rounded-lg border border-white/10 object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                />
                <div className="min-w-0 flex-1">
                  <strong className="line-clamp-2 text-[14px] font-bold leading-snug text-[#f2effa] transition-colors group-hover:text-white">
                    {item.title}
                  </strong>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-[#9d98ad]">
                    {typeof item.chapterCount === "number" && (
                      <span>{item.chapterCount} cap.</span>
                    )}
                    <span className="lowercase">
                      {WORK_TYPE_LABELS[item.type] ?? item.type}
                    </span>
                    {hasRating && (
                      <span
                        className="inline-flex items-center gap-0.5 font-semibold text-amber-300"
                        aria-label={`Valoración ${item.ratingAverage!.toFixed(1)} de 5`}
                      >
                        <Star
                          size={10}
                          className="fill-amber-300 text-amber-300"
                          aria-hidden="true"
                        />
                        {item.ratingAverage!.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Obras similares">
      <div className="heading flex-wrap">
        <h2>Obras similares</h2>
        {genre && (
          <a
            href={"/biblioteca?genre=" + encodeURIComponent(genre)}
            className="inline-flex min-h-11 items-center gap-1"
          >
            Ver todas <ArrowRight aria-hidden="true" />
          </a>
        )}
      </div>
      <div className="grid grid-cols-4 gap-3 max-[1121px]:grid-cols-2 max-[641px]:grid-cols-1">
        {items.map((item) => {
          const shared = item.sharedGenres?.slice(0, 2) ?? [];
          const hasRating =
            typeof item.ratingAverage === "number" && item.ratingAverage > 0;
          return (
            <a
              key={item.id}
              className="rank-link min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              href={"/obra/" + item.id}
            >
              <img
                loading="lazy"
                className="h-20 w-14 rounded-lg object-cover"
                src={workCover(item)}
                alt=""
              />
              <div className="min-w-0">
                <strong className="line-clamp-2 wrap-anywhere text-sm">
                  {item.title}
                </strong>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-accent">
                    {WORK_TYPE_LABELS[item.type] ?? item.type}
                  </span>
                  {hasRating && (
                    <span
                      className="inline-flex items-center gap-1 font-semibold text-amber-200"
                      aria-label={`Valoración ${item.ratingAverage!.toFixed(1)} de 5`}
                    >
                      <Star
                        size={12}
                        className="fill-amber-300 text-amber-300"
                        aria-hidden="true"
                      />
                      {item.ratingAverage!.toFixed(1)}
                    </span>
                  )}
                </div>
                {shared.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {shared.map((sharedGenre) => (
                      <span
                        key={sharedGenre}
                        className="rounded-full border border-line bg-[#1d172c] px-2 py-0.5 text-[11px] font-medium text-muted"
                      >
                        {sharedGenre}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </a>
          );
        })}
      </div>
    </section>
  );
}
