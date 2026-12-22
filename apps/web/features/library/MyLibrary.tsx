"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, RotateCcw, Trash2 } from "lucide-react";
import {
  LibraryUser,
  CollectionStatus,
  CollectionEntry,
} from "@/features/catalog/types";
import {
  WORK_TYPE_LABELS,
  WORK_STATUS_LABELS,
  COLLECTION_STATUS_OPTIONS,
  COLLECTION_STATUS_BY_FILTER,
} from "@/features/catalog/labels";
import { workCover } from "@/features/catalog/covers";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";
import { useResource } from "@/hooks/useResource";
import { HistoryPanel } from "./HistoryPanel";
import { PersonalLists } from "./PersonalLists";

export function MyLibrary({
  user,
  filter,
  onFilterChange,
}: {
  user: LibraryUser | null;
  filter?: string;
  onFilterChange?: (nextFilter: string) => void;
}) {
  const [internalFilter, setInternalFilter] = useState("");
  const activeFilter = filter !== undefined ? filter : internalFilter;
  const setFilter = useCallback(
    (next: string) => {
      if (onFilterChange) {
        onFilterChange(next);
      } else {
        setInternalFilter(next);
      }
    },
    [onFilterChange],
  );

  const collectionPath = user?.id ? "/api/library/collection" : null;
  const { result, loading, failed, errorMessage, reload } =
    useResource<CollectionEntry[]>(collectionPath);

  const [items, setItems] = useState<CollectionEntry[]>([]);
  const [busyWorkIds, setBusyWorkIds] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    setItems(result ?? []);
  }, [result]);

  const normalizedFilter = COLLECTION_STATUS_BY_FILTER[activeFilter] ?? "";

  const filteredItems = useMemo(() => {
    if (!normalizedFilter) return items;
    return items.filter((entry) => entry.status === normalizedFilter);
  }, [items, normalizedFilter]);

  async function handleStatusChange(workId: string, status: CollectionStatus) {
    setActionError("");
    setNotice("");
    setBusyWorkIds((prev) =>
      prev.includes(workId) ? prev : [...prev, workId],
    );
    try {
      const saved = await fetchJson<{
        workId: string;
        status: CollectionStatus;
        updatedAt: string;
      }>(`/api/library/collection/${encodeURIComponent(workId)}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      });
      setItems((prev) =>
        prev.map((entry) =>
          entry.workId === workId
            ? { ...entry, status: saved.status, updatedAt: saved.updatedAt }
            : entry,
        ),
      );
      sileo.success({ title: "Estado actualizado" });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el estado.";
      setActionError(msg);
      sileo.error({ title: msg });
    } finally {
      setBusyWorkIds((prev) => prev.filter((item) => item !== workId));
    }
  }

  async function handleRemove(entry: CollectionEntry) {
    setActionError("");
    setNotice("");
    setBusyWorkIds((prev) =>
      prev.includes(entry.workId) ? prev : [...prev, entry.workId],
    );
    try {
      await fetchJson<{ removed: boolean }>(
        `/api/library/collection/${encodeURIComponent(entry.workId)}`,
        { method: "DELETE" },
      );
      setItems((prev) => prev.filter((item) => item.workId !== entry.workId));
      setNotice(
        `Se quitó «${entry.work.title}» de tu lista. Tu progreso de lectura se conserva.`,
      );
      sileo.info({ title: `Quitado: ${entry.work.title}` });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudo quitar la obra de tu lista.";
      setActionError(msg);
      sileo.error({ title: msg });
    } finally {
      setBusyWorkIds((prev) => prev.filter((item) => item !== entry.workId));
    }
  }

  if (!user) {
    return (
      <section className="lib-collection" aria-label="Mi colección">
        <div className="lib-collection-head">
          <div>
            <h1>Mis manhwas</h1>
            <p className="lib-library-intro">
              Guarda tus series y sincroniza tu progreso en todos tus
              dispositivos.
            </p>
          </div>
        </div>
        <div className="lib-empty-card">
          <div className="lib-empty-icon" aria-hidden="true">
            <BookOpen size={28} />
          </div>
          <h2>Inicia sesión para ver tu lista</h2>
          <p>
            Organiza tus lecturas por estado (Siguiendo, Pendiente, Terminado y
            más) y retoma siempre desde la última página.
          </p>
          <a className="primary lib-empty-cta" href="/ingresar">
            Iniciar sesión
          </a>
        </div>
      </section>
    );
  }

  const filterChoices: {
    value: string;
    label: string;
    count: number;
  }[] = [
    { value: "", label: "Todos", count: items.length },
    ...COLLECTION_STATUS_OPTIONS.map((option) => ({
      value: option.label,
      label: option.label,
      count: items.filter((entry) => entry.status === option.value).length,
    })),
  ];

  return (
    <section className="lib-collection" aria-label="Mi colección">
      <div className="lib-collection-head">
        <div>
          <div className="lib-collection-title-row flex items-center gap-3">
            <h1>Mis manhwas</h1>
            <span className="lib-count-pill">{items.length}</span>
          </div>
          <p className="lib-library-intro">
            Organiza tus series por estado. Si quitas una obra de tu lista, tu
            progreso de lectura se conserva.
          </p>
        </div>
        <a className="secondary lib-explore-btn" href="/biblioteca">
          Explorar biblioteca
        </a>
      </div>

      <div className="lib-tabs" role="tablist" aria-label="Filtrar por estado">
        {filterChoices.map((choice) => {
          const isSelected =
            choice.value === ""
              ? !normalizedFilter
              : COLLECTION_STATUS_BY_FILTER[choice.value] === normalizedFilter;
          return (
            <button
              type="button"
              role="tab"
              aria-selected={isSelected}
              key={choice.label}
              onClick={() => setFilter(choice.value)}
              className={`lib-tab${isSelected ? " is-active" : ""}`}
            >
              <span>{choice.label}</span>
              <span className="lib-tab-count">{choice.count}</span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div className="lib-notice" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="lib-inline-btn"
            onClick={() => setNotice("")}
          >
            Cerrar
          </button>
        </div>
      )}

      {actionError && (
        <div className="lib-alert" role="alert">
          <span>{actionError}</span>
          <button
            type="button"
            className="lib-inline-btn"
            onClick={() => setActionError("")}
          >
            Cerrar
          </button>
        </div>
      )}

      {loading ? (
        <p className="lib-loading text-[#a49fb5] py-8 px-0 text-center">
          Cargando tus manhwas…
        </p>
      ) : failed ? (
        <div className="lib-empty-card">
          <div className="lib-empty-icon" aria-hidden="true">
            <RotateCcw size={26} />
          </div>
          <h2>No pudimos cargar tu colección</h2>
          <p>{errorMessage || "No se pudo cargar Mis manhwas."}</p>
          <button
            type="button"
            className="secondary lib-empty-cta"
            onClick={reload}
          >
            <RotateCcw size={16} />
            Reintentar
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="lib-empty-card">
          <div className="lib-empty-icon" aria-hidden="true">
            <BookOpen size={28} />
          </div>
          <h2>Tu biblioteca personal está vacía</h2>
          <p>
            Explora el catálogo y guarda tus mangas, manhwas o cómics favoritos
            para seguir su avance y no perder ningún capítulo.
          </p>
          <a className="primary lib-empty-cta" href="/biblioteca">
            Explorar biblioteca
          </a>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="lib-empty-card">
          <div className="lib-empty-icon" aria-hidden="true">
            <BookOpen size={26} />
          </div>
          <h2>Sin obras en este estado</h2>
          <p>
            Aún no tienes series marcadas con este filtro. Prueba ver todas tus
            obras guardadas.
          </p>
          <button
            type="button"
            className="secondary lib-empty-cta"
            onClick={() => setFilter("")}
          >
            Ver todas
          </button>
        </div>
      ) : (
        <div className="lib-collection-grid">
          {filteredItems.map((entry) => {
            const isBusy = busyWorkIds.includes(entry.workId);
            const typeLabel =
              WORK_TYPE_LABELS[entry.work.type] ?? entry.work.type;
            const workStatusLabel =
              WORK_STATUS_LABELS[entry.work.status] ?? entry.work.status;
            const totalChapters = entry.chapterCount ?? 0;
            const readChaptersCount = entry.readCount ?? 0;
            const progressPct =
              totalChapters > 0
                ? Math.min(
                    100,
                    Math.round((readChaptersCount / totalChapters) * 100),
                  )
                : 0;
            const targetChapter = entry.nextUnreadChapter
              ? entry.nextUnreadChapter
              : entry.progress?.chapterId
                ? { id: entry.progress.chapterId, number: "" }
                : entry.work.latestChapter
                  ? {
                      id: entry.work.latestChapter.id,
                      number: entry.work.latestChapter.number,
                    }
                  : null;
            const readHref = targetChapter
              ? "/leer/" + targetChapter.id
              : "/obra/" + entry.workId;
            const readLabel = entry.nextUnreadChapter
              ? readChaptersCount > 0 || entry.progress?.chapterId
                ? `Continuar Cap. ${entry.nextUnreadChapter.number}`
                : `Leer Cap. ${entry.nextUnreadChapter.number}`
              : entry.progress?.chapterId
                ? "Continuar"
                : entry.work.latestChapter?.id
                  ? "Leer"
                  : "Ver obra";

            return (
              <article className="lib-collection-card" key={entry.workId}>
                <a
                  className="lib-collection-cover"
                  href={"/obra/" + entry.workId}
                >
                  {(entry.work.coverUrl || entry.work.cover) && (
                    <img
                      loading="lazy"
                      src={workCover(entry.work)}
                      alt={entry.work.title}
                    />
                  )}
                </a>
                <div className="lib-collection-body flex-1 min-w-0 flex flex-col gap-2">
                  <a
                    className="lib-collection-title"
                    href={"/obra/" + entry.workId}
                  >
                    {entry.work.title}
                  </a>
                  <div className="lib-collection-meta text-[12px] text-[#b8b3c6] flex flex-wrap gap-1.5">
                    <span>{typeLabel}</span>
                    {workStatusLabel && <span>· {workStatusLabel}</span>}
                    {entry.work.latestChapter && (
                      <span>· Cap. {entry.work.latestChapter.number}</span>
                    )}
                  </div>
                  {totalChapters > 0 && (
                    <div className="lib-progress-wrap">
                      <div className="lib-progress-text flex justify-between text-[12px] text-[#a9a3bc]">
                        <span>
                          {readChaptersCount} / {totalChapters} leídos
                        </span>
                        <span>{progressPct}%</span>
                      </div>
                      <div
                        className="lib-progress-bar"
                        role="progressbar"
                        aria-valuenow={progressPct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`Progreso de ${entry.work.title}`}
                      >
                        <div
                          className="lib-progress-fill"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                  <div className="lib-collection-controls">
                    <select
                      aria-label={`Estado de ${entry.work.title}`}
                      value={entry.status}
                      disabled={isBusy}
                      onChange={(e) =>
                        void handleStatusChange(
                          entry.workId,
                          e.target.value as CollectionStatus,
                        )
                      }
                    >
                      {COLLECTION_STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <div className="lib-collection-actions">
                      <a className="primary" href={readHref}>
                        <BookOpen size={15} />
                        {readLabel}
                      </a>
                      <button
                        type="button"
                        className="secondary"
                        disabled={isBusy}
                        aria-label={`Quitar ${entry.work.title} de mi lista`}
                        title="Quitar de la lista (tu progreso se conserva)"
                        onClick={() => void handleRemove(entry)}
                      >
                        <Trash2 size={15} />
                        Quitar
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <PersonalLists mode="favorites" />
      <PersonalLists mode="lists" />
      <HistoryPanel />
    </section>
  );
}
