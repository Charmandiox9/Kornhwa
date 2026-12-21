"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  Compass,
  Search,
} from "lucide-react";
import { usePublications } from "./usePublications";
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
  clearQuery,
  user = null,
}: {
  section: string;
  query: string;
  clearQuery: () => void;
  user?: LibraryUser | null;
}) {
  const home = section === "inicio",
    library = section === "biblioteca",
    latestPage = section === "ultimos";
  const [filter, setFilter] = useState(""),
    [statusFilter, setStatusFilter] = useState(""),
    [genreFilter, setGenreFilter] = useState(""),
    [latestScope, setLatestScope] = useState<"all" | "following">("all");
  const [cardStates, setCardStates] = useState<
    Record<string, CardLibraryState>
  >({});
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [collection, setCollection] = useState<CollectionEntry[]>([]);

  const catalog = usePublications(section, query, library ? filter : "", {
    genre: library ? genreFilter : undefined,
    status: library ? statusFilter : undefined,
  });

  const workIdsKey = useMemo(
    () =>
      Array.from(new Set(catalog.rows.map((r) => r.w.id)))
        .slice(0, 100)
        .join(","),
    [catalog.rows],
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
    if (!user?.id || (!home && !latestPage)) {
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
  }, [user?.id, home, latestPage]);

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

  const followingIds = useMemo(
    () =>
      new Set(
        collection
          .filter((entry) => entry.status === "FOLLOWING")
          .map((entry) => entry.workId),
      ),
    [collection],
  );

  const visibleRows = useMemo(() => {
    if (latestPage && latestScope === "following" && user) {
      return catalog.rows.filter((r) => followingIds.has(r.w.id));
    }
    return catalog.rows;
  }, [catalog.rows, latestPage, latestScope, user, followingIds]);

  const featuredItems =
    home && !query && !catalog.failed && !catalog.loading
      ? catalog.rows.slice(0, 5)
      : [];

  const completedRows = useMemo(() => {
    if (!home || query) return [];
    const seen = new Set<string>();
    return catalog.rows
      .filter((r) => {
        if (r.w.status !== "COMPLETED" || seen.has(r.w.id)) return false;
        seen.add(r.w.id);
        return true;
      })
      .slice(0, 6);
  }, [home, query, catalog.rows]);

  const continueReading = useMemo(() => {
    if (!home || query || !user) return [];
    return collection.filter((entry) => entry.progress?.chapterId).slice(0, 6);
  }, [home, query, user, collection]);

  const filtered = Boolean(
    query.trim() ||
    (library && (filter || genreFilter || statusFilter)) ||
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
        <div className="mb-7 flex flex-wrap items-center gap-[9px] max-[641px]:[&_button]:text-[12px]">
          {["", "Manhwa", "Manhua", "Manga", "Cómic"].map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={filter === f ? "primary" : "secondary"}
            >
              {f || "Todos"}
            </button>
          ))}
          {catalog.genres.length > 0 && (
            <select
              aria-label="Filtrar por género"
              value={genreFilter}
              onChange={(e) => setGenreFilter(e.target.value)}
            >
              <option value="">Todos los géneros</option>
              {catalog.genres.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Filtrar por estado"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Todos los estados</option>
            <option value="ONGOING">En curso</option>
            <option value="COMPLETED">Terminado</option>
            <option value="HIATUS">En pausa</option>
            <option value="CANCELLED">Cancelado</option>
          </select>
        </div>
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
      ) : catalog.empty || visibleRows.length === 0 ? (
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
                  clearQuery();
                  setFilter("");
                  setGenreFilter("");
                  setStatusFilter("");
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
