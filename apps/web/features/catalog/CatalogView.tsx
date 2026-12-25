"use client";
import { CatalogToolbar } from "./CatalogToolbar";
import { useCatalogFilters } from "./useCatalogFilters";

import { Pagination } from "@/components/ui/Pagination";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CloudOff,
  RotateCcw,
  SearchX,
  Sparkles,
  LayoutGrid,
  List,
  CheckCircle2,
  Clock3,
  Compass,
  Search,
} from "lucide-react";
import { usePublications, PAGE_SIZE } from "./usePublications";
import { LatestRelease } from "./LatestRelease";
import { PublishedCards, type CardLibraryState } from "./PublishedCards";
import { CardSkeleton } from "./CardSkeleton";
import { Discovery, GenreStrip, TrendingSection } from "./Discovery";
import { HorizontalShelf } from "./HorizontalShelf";
import { ContinueReadingStrip } from "./ContinueReadingStrip";
import { RecommendedForYou } from "./RecommendedForYou";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";
import type { LibraryUser } from "./types";

export function CatalogView({
  section,
  query,
  setQuery,
  user = null,
}: {
  section: string;
  query: string;
  setQuery: (value: string) => void;
  user?: (LibraryUser & { showAdultContent?: boolean }) | null;
}) {
  const home = section === "inicio",
    library = section === "biblioteca",
    latestPage = section === "ultimos";
  const [list, setList] = useState(false);
  const [latestScope, setLatestScope] = useState<"all" | "following">("all");
  const controls = useCatalogFilters(library, query, setQuery);
  const { filters, update, ready, reset } = controls;
  const {
    page,
    type,
    status,
    genre,
    excludeGenre,
    demography,
    year,
    author,
    minChapters,
    readState,
    sort,
  } = filters;
  const [cardStates, setCardStates] = useState<
    Record<string, CardLibraryState>
  >({});
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());

  const adultKey = `${user?.id ?? "anon"}:${user?.showAdultContent ? "1" : "0"}`;
  const catalog = usePublications(
    section,
    filters,
    ready,
    !!user && latestPage && latestScope === "following",
    adultKey,
  );
  const { rows, completedRows, featuredItems, newRows } = catalog;
  const landing = home && !query;
  const visibleRows = useMemo(
    () => (landing ? rows.slice(0, 12) : rows),
    [landing, rows],
  );
  const totalPages = Math.max(1, Math.ceil(catalog.total / PAGE_SIZE));
  const workIdsKey = useMemo(
    () =>
      Array.from(
        new Set(
          [...visibleRows, ...completedRows, ...newRows].map((r) => r.w.id),
        ),
      ).join(","),
    [visibleRows, completedRows, newRows],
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

  const handleChangeStatus = useCallback(
    async (workId: string, status: string | null) => {
      if (!user) return;
      setSavingIds((prev) => new Set(prev).add(workId));
      try {
        if (status === null) {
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
            body: JSON.stringify({ status }),
          });
          setCardStates((prev) => ({
            ...prev,
            [workId]: {
              collection: { status: saved.status, updatedAt: saved.updatedAt },
              progress: prev[workId]?.progress ?? null,
              readCount: prev[workId]?.readCount ?? 0,
            },
          }));
          sileo.success({ title: "Estado actualizado" });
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

  const handleToggleSave = useCallback(
    async (workId: string, currentlySaved: boolean) => {
      await handleChangeStatus(workId, currentlySaved ? null : "PENDING");
    },
    [handleChangeStatus],
  );

  const filtered = Boolean(
    query.trim() ||
    (library &&
      (type ||
        genre ||
        excludeGenre ||
        demography ||
        year ||
        author ||
        minChapters ||
        readState ||
        status ||
        sort ||
        page > 1)) ||
    (latestPage && latestScope === "following"),
  );

  useEffect(() => {
    if (!library) return;
    const key = `kornhwa:catalog-scroll:${location.search}`;
    const saveScroll = () => {
      try {
        window.sessionStorage.setItem(key, String(Math.round(window.scrollY)));
      } catch {
        // Ignorar si sessionStorage no está disponible.
      }
    };
    window.addEventListener("scroll", saveScroll, { passive: true });
    return () => window.removeEventListener("scroll", saveScroll);
  }, [
    library,
    type,
    status,
    genre,
    excludeGenre,
    demography,
    year,
    author,
    minChapters,
    readState,
    sort,
    page,
    query,
  ]);

  useEffect(() => {
    if (!library || catalog.loading) return;
    const key = `kornhwa:catalog-scroll:${location.search}`;
    try {
      const saved = Number(window.sessionStorage.getItem(key));
      if (Number.isFinite(saved) && saved > 0) {
        window.requestAnimationFrame(() => window.scrollTo(0, saved));
      }
    } catch {
      // Ignorar si sessionStorage no está disponible.
    }
  }, [library, catalog.loading]);

  if (landing) {
    return (
      <>
        {featuredItems.length > 0 && <LatestRelease items={featuredItems} />}
        <div className="home-container">
          {user && <ContinueReadingStrip userId={user.id} />}
          <GenreStrip />
          {catalog.loading ? (
            <section aria-label="Últimos capítulos" className="min-w-0">
              <div className="home-section-head">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="home-section-bar" aria-hidden="true" />
                  <h2>
                    <Clock3 aria-hidden="true" />
                    Últimos capítulos
                  </h2>
                </div>
                <a
                  href="/ultimos"
                  className="inline-flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-bold uppercase tracking-[0.06em] text-accent transition-colors hover:text-[#d6c2ff]"
                >
                  Ver todos <ArrowRight size={16} aria-hidden="true" />
                </a>
              </div>
              <CardSkeleton count={6} />
            </section>
          ) : catalog.failed ? (
            <section aria-label="Últimos capítulos" className="min-w-0">
              <div className="home-section-head">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="home-section-bar" aria-hidden="true" />
                  <h2>
                    <Clock3 aria-hidden="true" />
                    Últimos capítulos
                  </h2>
                </div>
              </div>
              <div className="catalog-state" role="alert">
                <CloudOff aria-hidden="true" />
                <strong>No se pudieron cargar las publicaciones.</strong>
                <button className="secondary" onClick={catalog.reload}>
                  <RotateCcw size={16} aria-hidden="true" />
                  Reintentar
                </button>
              </div>
            </section>
          ) : visibleRows.length === 0 ? (
            <section aria-label="Últimos capítulos" className="min-w-0">
              <div className="home-section-head">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="home-section-bar" aria-hidden="true" />
                  <h2>
                    <Clock3 aria-hidden="true" />
                    Últimos capítulos
                  </h2>
                </div>
              </div>
              <div className="empty catalog-state" role="status">
                <BookOpen aria-hidden="true" />
                <strong>Todavía no hay publicaciones.</strong>
                {user?.roles?.some(
                  (role) => role === "ADMIN" || role === "PUBLISHER",
                ) && (
                  <a href="/estudio" className="secondary">
                    Ir al Estudio <ArrowRight size={16} />
                  </a>
                )}
              </div>
            </section>
          ) : (
            <HorizontalShelf
              ariaLabel="Últimos capítulos"
              title="Últimos capítulos"
              icon={<Clock3 aria-hidden="true" />}
              href="/ultimos"
              hrefLabel="Ver todos"
            >
              <PublishedCards
                rows={visibleRows}
                states={cardStates}
                canSave={Boolean(user)}
                savingIds={savingIds}
                onToggleSave={(id, saved) => void handleToggleSave(id, saved)}
                onChangeStatus={(id, status) =>
                  void handleChangeStatus(id, status)
                }
              />
            </HorizontalShelf>
          )}
          {visibleRows.length > 0 && <TrendingSection key={adultKey} />}
          {user && (
            <RecommendedForYou
              key={adultKey}
              userId={user.id}
              states={cardStates}
              savingIds={savingIds}
              onToggleSave={(id, saved) => void handleToggleSave(id, saved)}
              onChangeStatus={(id, status) =>
                void handleChangeStatus(id, status)
              }
            />
          )}
          {newRows.length > 0 && (
            <HorizontalShelf
              ariaLabel="Recién agregadas"
              title="Obras nuevas"
              icon={<Sparkles aria-hidden="true" />}
              href="/biblioteca?sort=new"
              hrefLabel="Ver todas"
            >
              <PublishedCards
                rows={newRows}
                states={cardStates}
                canSave={Boolean(user)}
                savingIds={savingIds}
                onToggleSave={(id, saved) => void handleToggleSave(id, saved)}
                onChangeStatus={(id, status) =>
                  void handleChangeStatus(id, status)
                }
              />
            </HorizontalShelf>
          )}
          {completedRows.length > 0 && (
            <HorizontalShelf
              ariaLabel="Obras terminadas"
              title="Obras terminadas"
              icon={<CheckCircle2 aria-hidden="true" />}
              href="/biblioteca?status=COMPLETED"
              hrefLabel="Ver todas"
            >
              <PublishedCards
                rows={completedRows}
                states={cardStates}
                canSave={Boolean(user)}
                savingIds={savingIds}
                onToggleSave={(id, saved) => void handleToggleSave(id, saved)}
                onChangeStatus={(id, status) =>
                  void handleChangeStatus(id, status)
                }
              />
            </HorizontalShelf>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      {featuredItems.length > 0 && <LatestRelease items={featuredItems} />}{" "}
      {landing && user && <ContinueReadingStrip userId={user.id} />}
      <div className="heading flex-wrap">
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
        {library && (
          <div
            role="group"
            aria-label="Vista de biblioteca"
            className="flex rounded-xl border border-line bg-surface"
          >
            <button
              className="size-11 rounded-xl text-muted aria-pressed:bg-[#392859] aria-pressed:text-accent"
              aria-label="Cuadrícula"
              aria-pressed={!list}
              onClick={() => setList(false)}
            >
              <LayoutGrid size={18} />
            </button>
            <button
              className="size-11 rounded-xl text-muted aria-pressed:bg-[#392859] aria-pressed:text-accent"
              aria-label="Lista"
              aria-pressed={list}
              onClick={() => setList(true)}
            >
              <List size={20} />
            </button>
          </div>
        )}
        {home && !query && (
          <a href="/ultimos">
            Ver todos <ArrowRight />
          </a>
        )}
        {latestPage && user && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={latestScope === "all"}
              className={latestScope === "all" ? "primary" : "secondary"}
              onClick={() => setLatestScope("all")}
            >
              Todas
            </button>
            <button
              type="button"
              aria-pressed={latestScope === "following"}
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
          canFilterReadState={Boolean(user)}
        />
      )}
      {catalog.loading ? (
        <CardSkeleton count={6} />
      ) : catalog.failed ? (
        <div className="catalog-state" role="alert">
          <CloudOff aria-hidden="true" />
          <strong>No se pudieron cargar las publicaciones.</strong>
          <button className="secondary" onClick={catalog.reload}>
            <RotateCcw size={16} aria-hidden="true" />
            Reintentar
          </button>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="empty catalog-state" role="status">
          {filtered ? (
            <>
              <SearchX aria-hidden="true" />
              <strong>
                {latestPage && latestScope === "following"
                  ? "No hay capítulos recientes de obras que sigas."
                  : "No encontramos obras con estos filtros."}
              </strong>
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
            <>
              <BookOpen aria-hidden="true" />
              <strong>Todavía no hay publicaciones.</strong>
              {user?.roles?.some(
                (role) => role === "ADMIN" || role === "PUBLISHER",
              ) && (
                <a href="/estudio" className="secondary">
                  Ir al Estudio <ArrowRight size={16} />
                </a>
              )}
            </>
          )}
        </div>
      ) : (
        <div
          data-view={library && list ? "list" : "grid"}
          className={
            library && list
              ? "catalog-grid grid grid-cols-1 gap-3"
              : "catalog-grid grid grid-cols-6 gap-x-[18px] gap-y-[26px] max-[1121px]:grid-cols-4 max-[911px]:gap-x-3 max-[911px]:gap-y-5 max-[641px]:grid-cols-2"
          }
        >
          <PublishedCards
            rows={visibleRows}
            list={library && list}
            states={cardStates}
            canSave={Boolean(user)}
            savingIds={savingIds}
            onToggleSave={(id, saved) => void handleToggleSave(id, saved)}
            onChangeStatus={(id, status) => void handleChangeStatus(id, status)}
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
      {landing && visibleRows.length > 0 && <Discovery key={adultKey} />}
      {landing && user && (
        <RecommendedForYou
          key={adultKey}
          userId={user.id}
          states={cardStates}
          savingIds={savingIds}
          onToggleSave={(id, saved) => void handleToggleSave(id, saved)}
          onChangeStatus={(id, status) => void handleChangeStatus(id, status)}
        />
      )}
      {[
        {
          items: newRows,
          label: "Recién agregadas",
          href: "/biblioteca?sort=new",
          Icon: Sparkles,
        },
        {
          items: completedRows,
          label: "Obras terminadas",
          href: "/biblioteca?status=COMPLETED",
          Icon: CheckCircle2,
        },
      ].map(
        ({ items, label, href, Icon }) =>
          items.length > 0 && (
            <section key={label} aria-label={label}>
              <div className="heading">
                <h2>
                  <Icon />
                  {label}
                </h2>
                <a href={href}>
                  Ver todas <ArrowRight />
                </a>
              </div>
              <div className="catalog-grid grid grid-cols-6 gap-x-[18px] gap-y-[26px] max-[1121px]:grid-cols-4 max-[911px]:gap-x-3 max-[911px]:gap-y-5 max-[641px]:grid-cols-2">
                <PublishedCards
                  rows={items}
                  states={cardStates}
                  canSave={Boolean(user)}
                  savingIds={savingIds}
                  onToggleSave={(id, saved) => void handleToggleSave(id, saved)}
                  onChangeStatus={(id, status) =>
                    void handleChangeStatus(id, status)
                  }
                />
              </div>
            </section>
          ),
      )}
    </>
  );
}
