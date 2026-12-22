"use client";
import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  Hash,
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
type Ranking = {
  period: string;
  items: (RankedWork & { readers: number })[];
};
const periods = [
  ["day", "24 h"],
  ["week", "Semana"],
  ["month", "Mes"],
] as const;

export function Discovery() {
  const [period, setPeriod] = useState("week");
  const trends = useResource<Ranking>(
    "/api/catalog/stats/trending?period=" + period + "&limit=6",
  );
  const genres = useResource<{ name: string; workCount: number }[]>(
    "/api/catalog/stats/genres?limit=10",
  );
  return (
    <>
      <section aria-label="Tendencias" className="discovery">
        <div className="heading flex-wrap">
          <h2>
            <TrendingUp />
            Tendencias
          </h2>
          <div
            role="group"
            aria-label="Periodo de tendencias"
            className="flex rounded-xl border border-line bg-surface p-1"
          >
            {periods.map(([key, label]) => (
              <button
                key={key}
                aria-pressed={period === key}
                onClick={() => setPeriod(key)}
                className="min-h-11 rounded-lg px-4 text-sm font-semibold text-muted aria-pressed:bg-[#392859] aria-pressed:text-[#dbcaff]"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {trends.loading ? (
          <Skeleton className="h-24" />
        ) : trends.failed ? (
          <button className="secondary" onClick={trends.reload}>
            Reintentar tendencias
          </button>
        ) : trends.result?.items.length ? (
          <ol className="m-0 grid list-none grid-cols-3 gap-3 p-0 max-[911px]:grid-cols-2 max-[641px]:grid-cols-1">
            {trends.result.items.map((item, i) => (
              <li key={item.id} className="min-w-0">
                <a className="rank-link" href={"/obra/" + item.id}>
                  <b className="font-display text-2xl font-extrabold text-accent">
                    {String(i + 1).padStart(2, "0")}
                  </b>
                  <img
                    src={workCover(item)}
                    loading="lazy"
                    alt=""
                    className="h-[76px] w-14 rounded-lg object-cover"
                  />
                  <div className="min-w-0">
                    <strong className="block truncate text-[15px]">
                      {item.title}
                    </strong>
                    <span className="mt-1 block text-xs text-muted">
                      {WORK_TYPE_LABELS[item.type] ?? item.type}
                    </span>
                    <span className="mt-2 flex items-center gap-1.5 text-xs text-accent">
                      <UsersRound size={14} />
                      {item.readers}{" "}
                      {item.readers === 1 ? "lector" : "lectores"}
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
      {genres.failed ? (
        <button onClick={genres.reload} className="secondary mt-6">
          Reintentar géneros
        </button>
      ) : (
        !!genres.result?.length && (
          <section aria-label="Géneros populares">
            <div className="heading">
              <h2>
                <Hash />
                Géneros populares
              </h2>
              <a href="/biblioteca">
                Explorar <ArrowRight />
              </a>
            </div>
            <div className="flex flex-wrap gap-2">
              {genres.result.map((g) => (
                <a
                  key={g.name}
                  className="min-h-11 rounded-full border border-line bg-surface px-4 text-sm font-semibold hover:border-accent"
                  href={"/biblioteca?genre=" + encodeURIComponent(g.name)}
                >
                  {g.name}
                  <span className="text-xs text-accent">{g.workCount}</span>
                </a>
              ))}
            </div>
          </section>
        )
      )}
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
      <button className="secondary mt-5" onClick={library.reload}>
        Reintentar mis lecturas
      </button>
    );
  if (!entries?.length) return null;
  return (
    <section aria-label="Continuar leyendo">
      <div className="heading">
        <h2>
          <BookOpen />
          Continuar leyendo
        </h2>
        <a href="/mi-biblioteca">
          Ver lista <ArrowRight />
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
              <ChevronRight size={18} className="text-accent" />
            </a>
          );
        })}
      </div>
    </section>
  );
}

export function RelatedWorks({ work }: { work: WorkSummary }) {
  const genre = work.genres[0];
  const result = useResource<{ items: RankedWork[] }>(
    genre
      ? "/api/catalog/summary?limit=5&genre=" + encodeURIComponent(genre)
      : null,
  );
  const items = result.result?.items
    .filter((item) => item.id !== work.id)
    .slice(0, 4);
  if (!items?.length || result.failed || result.loading) return null;
  return (
    <section aria-label="Obras similares">
      <div className="heading flex-wrap">
        <h2>Más de {genre}</h2>
        <a href={"/biblioteca?genre=" + encodeURIComponent(genre)}>
          Ver todas <ArrowRight />
        </a>
      </div>
      <div className="grid grid-cols-4 gap-3 max-[1121px]:grid-cols-2 max-[641px]:grid-cols-1">
        {items.map((item) => (
          <a
            key={item.id}
            className="rank-link min-w-0"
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
              <span className="mt-2 block text-xs text-accent">
                {WORK_TYPE_LABELS[item.type] ?? item.type}
              </span>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
