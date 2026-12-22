"use client";
import { CatalogToolbar } from "./CatalogToolbar";
import { useCatalogFilters } from "./useCatalogFilters";

import { Pagination } from "@/components/ui/Pagination";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  Compass,
  Search,
} from "lucide-react";
import { usePublications, PAGE_SIZE } from "./usePublications";
import { LatestRelease } from "./LatestRelease";
import { PublishedCards, type CardLibraryState } from "./PublishedCards";
import { CardSkeleton } from "./CardSkeleton";
import { workCover } from "./covers";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";
import type { CollectionEntry, LibraryUser } from "./types";

export function CatalogView({
  section,
  query,
  setQuery,
  user = null,
}: {
  section: string;
  query: string;
  setQuery: (value: string) => void;
  user?: LibraryUser | null;
}) {
  const home = section === "inicio",
    library = section === "biblioteca",
    latestPage = section === "ultimos";
  const [latestScope, setLatestScope] = useState<"all" | "following">("all");
  const controls = useCatalogFilters(library, query, setQuery);
  const { filters, update, ready, reset } = controls;
  const { page, type, status, genre, sort } = filters;
  const [cardStates, setCardStates] = useState<
    Record<string, CardLibraryState>
  >({});
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [collection, setCollection] = useState<CollectionEntry[]>([]);

  const catalog = usePublications(
    section,
    filters,
    ready,
    !!user && latestPage && latestScope === "following",
  );
  const { rows: visibleRows, completedRows, featuredItems } = catalog;
  const totalPages = Math.max(1, Math.ceil(catalog.total / PAGE_SIZE));
  const workIdsKey = useMemo(
    () =>
      Array.from(
        new Set([...visibleRows, ...completedRows].map((r) => r.w.id)),
      ).join(","),
    [visibleRows, completedRows],
  );
  useEffect(() => {
    if (!user?.id || !workIdsKey) {
      setCardStates({});
      return;
    }
    const controller = new AbortController();
    void fetchJson<{ states: Record<string, CardLibraryState> }>(
      `/api/library/state?workIds=${encodeURIComponent(workIdsKey)}`,
      {},
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) setCardStates(res.states);
      })
      .catch(() => {
        // Silencioso: las tarjetas siguen funcionando sin estado personal.
      });
    return () => controller.abort();
  }, [user?.id, workIdsKey]);

  useEffect(() => {
    if (!user?.id || !home) {
      setCollection([]);
      return;
    }
    const controller = new AbortController();
    void fetchJson<CollectionEntry[]>(
      "/api/library/collection",
      {},
      controller.signal,
    )
      .then((rows) => {
        if (!controller.signal.aborted) setCollection(rows);
      })
      .catch(() => {
        // Silencioso: las secciones personales se ocultan si no cargan.
      });
    return () => controller.abort();
  }, [user?.id, home]);

  const handleToggleSave = useCallback(
    async (workId: string, currentlySaved: boolean) => {
      if (!user) return;
      setSavingIds((prev) => new Set(prev).add(workId));
      try {
        if (currentlySaved) {
          await fetchJson<{ removed: boolean }>(
            `/api/library/collection/${encodeURIComponent(workId)}`,
            { method: "DELETE" },
          );
          setCardStates((prev) => ({
            ...prev,
            [workId]: {
              collection: null,
              progress: prev[workId]?.progress ?? null,
              readCount: prev[workId]?.readCount ?? 0,
            },
          }));
          sileo.info({ title: "Quitado de Mis manhwas" });
        } else {
          const saved = await fetchJson<{
            workId: string;
            status: string;
            updatedAt: string;
          }>(`/api/library/collection/${encodeURIComponent(workId)}`, {
            method: "PUT",
            body: JSON.stringify({ status: "PENDING" }),
          });
          setCardStates((prev) => ({
            ...prev,
            [workId]: {
              collection: { status: saved.status, updatedAt: saved.updatedAt },
              progress: prev[workId]?.progress ?? null,
              readCount: prev[workId]?.readCount ?? 0,
            },
          }));
          sileo.success({ title: "Guardado en Mis manhwas" });
        }
      } catch {
        sileo.error({ title: "No se pudo actualizar tu lista" });
      } finally {
        setSavingIds((prev) => {
          const next = new Set(prev);
          next.delete(workId);
          return next;
        });
      }
    },
    [user],
  );

  const continueReading = useMemo(() => {
    if (!home || query || !user) return [];
    return collection.filter((entry) => entry.progress?.chapterId).slice(0, 6);
  }, [home, query, user, collection]);

  const filtered = Boolean(
    query.trim() ||
    (library && (type || genre || status || sort || page > 1)) ||
    (latestPage && latestScope === "following"),
  );

  return (
    <>
      {featuredItems.length > 0 && <LatestRelease items={featuredItems} />}{" "}
      {continueReading.length > 0 && (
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
          <div className="grid grid-cols-3 gap-4 max-[911px]:grid-cols-2 max-[641px]:grid-cols-1">
            {continueReading.map((entry) => {
              const targetChapterId =
                entry.progress?.chapterId ?? entry.nextUnreadChapter?.id;
              const coverSrc =
                entry.work.coverUrl ??
                (entry.work.cover
                  ? `/media/pages/${entry.work.cover}`
                  : workCover({
                      id: entry.work.id,
                      title: entry.work.title,
                      type: entry.work.type,
                      cover: entry.work.cover ?? "",
                      coverUrl: entry.work.coverUrl ?? null,
                    } as never));
              return (
                <a
                  key={entry.workId}
                  href={
                    targetChapterId
                      ? `/leer/${targetChapterId}`
                      : `/obra/${entry.workId}`
                  }
                  className="flex items-center gap-3.5 rounded-[14px] border border-white/10 bg-[#171620] p-2.5 transition-colors hover:border-accent"
                >
                  <img
                    src={coverSrc}
                    alt={entry.work.title}
                    className="h-[74px] w-[54px] flex-none rounded-[8px] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <strong className="block truncate font-display text-[14px] font-bold">
                      {entry.work.title}
                    </strong>
                    <span className="mt-1 block text-[12px] text-[#b9afca]">
                      {entry.nextUnreadChapter
                        ? `Continuar · Cap. ${entry.nextUnreadChapter.number}`
                        : "Retomar lectura"}
                    </span>
                    {entry.chapterCount && entry.chapterCount > 0 && (
                      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full bg-accent"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                ((entry.readCount ?? 0) / entry.chapterCount) *
                                  100,
                              ),
                            )}%`,
                          }}
                        />
                      </div>
                    )}
                  </div>
                </a>
              );
            })}
          </div>
        </section>
      )}
      <div className="heading">
        <h2>
          {query ? (
            <>
              <Search />
              Resultados
            </>
          ) : section === "biblioteca" ? (
            <>
              <Compass />
              Biblioteca
            </>
          ) : (
            <>
              <Clock3 />
              Últimos capítulos
            </>
          )}
        </h2>
        {home && !query && (
          <a href="/ultimos">
            Ver todos <ArrowRight />
          </a>
        )}
        {latestPage && user && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={latestScope === "all" ? "primary" : "secondary"}
              onClick={() => setLatestScope("all")}
            >
              Todas
            </button>
            <button
              type="button"
              className={latestScope === "following" ? "primary" : "secondary"}
              onClick={() => setLatestScope("following")}
            >
              Seguidas
            </button>
          </div>
        )}
      </div>
      {library && (
        <CatalogToolbar
          controls={controls}
          catalog={catalog}
          filtered={filtered}
        />
      )}
      {catalog.loading ? (
        <CardSkeleton count={6} />
      ) : catalog.failed ? (
        <div role="alert">
          No se pudieron cargar las publicaciones.{" "}
          <button className="secondary" onClick={catalog.reload}>
            Reintentar
          </button>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="empty" role="status">
          {filtered ? (
            <>
              <p>
                {latestPage && latestScope === "following"
                  ? "No hay capítulos recientes de obras que sigas."
                  : "No encontramos obras con estos filtros."}
              </p>
              <button
                className="secondary"
                onClick={() => {
                  reset();
                  setLatestScope("all");
                }}
              >
                {latestPage && latestScope === "following"
                  ? "Ver todas"
                  : "Limpiar filtros"}
              </button>
            </>
          ) : (
            "Todavía no hay publicaciones."
          )}
        </div>
      ) : (
        <div className="catalog-grid grid grid-cols-6 gap-x-[18px] gap-y-[26px] max-[1121px]:grid-cols-4 max-[911px]:gap-x-3 max-[911px]:gap-y-5 max-[641px]:grid-cols-2">
          <PublishedCards
            rows={visibleRows}
            states={cardStates}
            canSave={Boolean(user)}
            savingIds={savingIds}
            onToggleSave={(id, saved) => void handleToggleSave(id, saved)}
          />
        </div>
      )}
      {(library || query) &&
        !catalog.failed &&
        !catalog.loading &&
        totalPages > 1 && (
          <Pagination
            page={page}
            pages={totalPages}
            onChange={(page) => {
              update({ page });
              window.scrollTo(0, 0);
            }}
          />
        )}
      {completedRows.length > 0 && (
        <section aria-label="Obras terminadas">
          <div className="heading">
            <h2>
              <CheckCircle2 />
              Obras terminadas
            </h2>
          </div>
          <div className="catalog-grid grid grid-cols-6 gap-x-[18px] gap-y-[26px] max-[1121px]:grid-cols-4 max-[911px]:gap-x-3 max-[911px]:gap-y-5 max-[641px]:grid-cols-2">
            <PublishedCards
              rows={completedRows}
              states={cardStates}
              canSave={Boolean(user)}
              savingIds={savingIds}
              onToggleSave={(id, saved) => void handleToggleSave(id, saved)}
            />
          </div>
        </section>
      )}
    </>
  );
}
