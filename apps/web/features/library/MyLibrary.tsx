"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Download, RotateCcw, Upload } from "lucide-react";
import {
  LibraryUser,
  CollectionStatus,
  CollectionEntry,
} from "@/features/catalog/types";
import {
  COLLECTION_STATUS_OPTIONS,
  COLLECTION_STATUS_BY_FILTER,
} from "@/features/catalog/labels";
import { useResource } from "@/hooks/useResource";
import { fetchJson } from "@/lib/http";
import { sileo } from "sileo";
import { HistoryPanel } from "./HistoryPanel";
import { PersonalLists } from "./PersonalLists";
import { CollectionWorkCard } from "./CollectionWorkCard";
import { useLibraryTransfer } from "./useLibraryTransfer";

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
  const [sortBy, setSortBy] = useState<
    "pending" | "recent" | "title" | "progress"
  >("pending");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchStatus, setBatchStatus] = useState<CollectionStatus>("READING");
  const [batchBusy, setBatchBusy] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const importInputRef = useRef<HTMLInputElement>(null);
  const [busyWorkIds, setBusyWorkIds] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    setItems(result ?? []);
  }, [result]);

  const normalizedFilter = COLLECTION_STATUS_BY_FILTER[activeFilter] ?? "";

  const stats = useMemo(() => {
    const totalWorks = items.length;
    const activeWorks = items.filter(
      (e) => e.status === "FOLLOWING" || e.status === "READING",
    ).length;
    const completedWorks = items.filter((e) => e.status === "COMPLETED").length;
    const totalChapters = items.reduce(
      (acc, e) => acc + (e.chapterCount ?? 0),
      0,
    );
    const totalRead = items.reduce((acc, e) => acc + (e.readCount ?? 0), 0);
    const overallPct =
      totalChapters > 0
        ? Math.min(100, Math.round((totalRead / totalChapters) * 100))
        : 0;
    return {
      totalWorks,
      activeWorks,
      completedWorks,
      totalRead,
      totalChapters,
      overallPct,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const base = normalizedFilter
      ? items.filter((entry) => entry.status === normalizedFilter)
      : [...items];
    return [...base].sort((a, b) => {
      const aTotal = a.chapterCount ?? 0;
      const bTotal = b.chapterCount ?? 0;
      const aRead = Math.min(a.readCount ?? 0, aTotal);
      const bRead = Math.min(b.readCount ?? 0, bTotal);
      const aPending = Math.max(0, aTotal - aRead);
      const bPending = Math.max(0, bTotal - bRead);
      if (sortBy === "pending") {
        const aDone = aPending === 0;
        const bDone = bPending === 0;
        if (aDone !== bDone) return aDone ? 1 : -1;
        if (!aDone && aRead !== bRead) return aRead - bRead;
        if (aPending !== bPending) return bPending - aPending;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      }
      if (sortBy === "title") {
        return a.work.title.localeCompare(b.work.title, "es");
      }
      if (sortBy === "progress") {
        const aPct = aTotal > 0 ? aRead / aTotal : 0;
        const bPct = bTotal > 0 ? bRead / bTotal : 0;
        if (bPct !== aPct) return bPct - aPct;
        return a.work.title.localeCompare(b.work.title, "es");
      }
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });
  }, [items, normalizedFilter, sortBy]);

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

  async function handleSaveNote(entry: CollectionEntry) {
    const draft = noteDrafts[entry.workId] ?? entry.note ?? "";
    setActionError("");
    setBusyWorkIds((prev) =>
      prev.includes(entry.workId) ? prev : [...prev, entry.workId],
    );
    try {
      const saved = await fetchJson<{
        workId: string;
        status: CollectionStatus;
        note: string | null;
        updatedAt: string;
      }>(`/api/library/collection/${encodeURIComponent(entry.workId)}`, {
        method: "PUT",
        body: JSON.stringify({ status: entry.status, note: draft }),
      });
      setItems((prev) =>
        prev.map((item) =>
          item.workId === entry.workId
            ? { ...item, note: saved.note, updatedAt: saved.updatedAt }
            : item,
        ),
      );
      sileo.success({ title: "Nota privada guardada" });
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : "No se pudo guardar la nota.";
      setActionError(msg);
      sileo.error({ title: msg });
    } finally {
      setBusyWorkIds((prev) => prev.filter((item) => item !== entry.workId));
    }
  }

  async function handleBatchAction(action: "status" | "remove") {
    if (!selectedIds.length) return;
    setActionError("");
    setBatchBusy(true);
    try {
      await fetchJson<{ updatedCount: number }>(
        "/api/library/collection/batch",
        {
          method: "POST",
          body: JSON.stringify(
            action === "status"
              ? { workIds: selectedIds, action, status: batchStatus }
              : { workIds: selectedIds, action },
          ),
        },
      );
      if (action === "remove") {
        setItems((prev) =>
          prev.filter((item) => !selectedIds.includes(item.workId)),
        );
        sileo.info({ title: `Quitadas ${selectedIds.length} obras` });
      } else {
        setItems((prev) =>
          prev.map((item) =>
            selectedIds.includes(item.workId)
              ? { ...item, status: batchStatus }
              : item,
          ),
        );
        sileo.success({ title: `Actualizadas ${selectedIds.length} obras` });
      }
      setSelectedIds([]);
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudo completar la edición múltiple.";
      setActionError(msg);
      sileo.error({ title: msg });
    } finally {
      setBatchBusy(false);
    }
  }

  const { importing, handleExport, handleImport } = useLibraryTransfer({
    onNotice: setNotice,
    onError: setActionError,
    reload,
  });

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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="secondary lib-explore-btn"
            onClick={() => void handleExport()}
          >
            <Download size={15} aria-hidden="true" />
            Exportar
          </button>
          <button
            type="button"
            className="secondary lib-explore-btn"
            onClick={() => importInputRef.current?.click()}
            disabled={importing}
          >
            <Upload size={15} aria-hidden="true" />
            {importing ? "Importando…" : "Importar"}
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json"
            hidden
            aria-label="Importar biblioteca JSON"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void handleImport(file);
            }}
          />
          <a className="secondary lib-explore-btn" href="/biblioteca">
            Explorar biblioteca
          </a>
        </div>
      </div>

      {items.length > 0 && (
        <section
          aria-label="Estadísticas personales"
          className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          <div className="rounded-xl border border-white/10 bg-[#171620] px-3.5 py-2.5">
            <span className="block text-xs text-[#9e99b0]">
              Obras guardadas
            </span>
            <strong className="text-lg font-extrabold text-[#f4f1ff]">
              {stats.totalWorks}
            </strong>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#171620] px-3.5 py-2.5">
            <span className="block text-xs text-[#9e99b0]">En curso</span>
            <strong className="text-lg font-extrabold text-[#f4f1ff]">
              {stats.activeWorks}
            </strong>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#171620] px-3.5 py-2.5">
            <span className="block text-xs text-[#9e99b0]">Terminadas</span>
            <strong className="text-lg font-extrabold text-[#f4f1ff]">
              {stats.completedWorks}
            </strong>
          </div>
          <div className="rounded-xl border border-white/10 bg-[#171620] px-3.5 py-2.5">
            <span className="block text-xs text-[#9e99b0]">
              Capítulos leídos
            </span>
            <strong className="text-lg font-extrabold text-[#f4f1ff]">
              {stats.totalRead} ({stats.overallPct}%)
            </strong>
          </div>
        </section>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs text-[#b8b3c6]">
          <span>Ordenar:</span>
          <select
            aria-label="Ordenar mi biblioteca"
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as "pending" | "recent" | "title" | "progress",
              )
            }
            className="min-h-10 rounded-lg border border-white/15 bg-[#171620] px-2.5 text-xs text-white"
          >
            <option value="pending">Pendientes primero</option>
            <option value="recent">Actualización reciente</option>
            <option value="title">Título A–Z</option>
            <option value="progress">Mayor progreso</option>
          </select>
        </label>
        {filteredItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="secondary min-h-10 px-3 text-xs"
              onClick={() =>
                setSelectedIds(
                  selectedIds.length === filteredItems.length
                    ? []
                    : filteredItems.map((e) => e.workId),
                )
              }
            >
              {selectedIds.length === filteredItems.length
                ? "Limpiar selección"
                : "Seleccionar visibles"}
            </button>
            {selectedIds.length > 0 && (
              <>
                <select
                  aria-label="Estado para edición múltiple"
                  value={batchStatus}
                  disabled={batchBusy}
                  onChange={(e) =>
                    setBatchStatus(e.target.value as CollectionStatus)
                  }
                  className="min-h-10 rounded-lg border border-white/15 bg-[#171620] px-2.5 text-xs text-white"
                >
                  {COLLECTION_STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="primary min-h-10 px-3 text-xs"
                  disabled={batchBusy}
                  onClick={() => void handleBatchAction("status")}
                >
                  Aplicar ({selectedIds.length})
                </button>
                <button
                  type="button"
                  className="secondary min-h-10 px-3 text-xs text-rose-300"
                  disabled={batchBusy}
                  onClick={() => void handleBatchAction("remove")}
                >
                  Quitar ({selectedIds.length})
                </button>
              </>
            )}
          </div>
        )}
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
          {filteredItems.map((entry) => (
            <CollectionWorkCard
              key={entry.workId}
              entry={entry}
              busy={busyWorkIds.includes(entry.workId)}
              selected={selectedIds.includes(entry.workId)}
              note={noteDrafts[entry.workId] ?? entry.note ?? ""}
              onSelect={() =>
                setSelectedIds((prev) =>
                  prev.includes(entry.workId)
                    ? prev.filter((id) => id !== entry.workId)
                    : [...prev, entry.workId],
                )
              }
              onNoteChange={(value) =>
                setNoteDrafts((prev) => ({ ...prev, [entry.workId]: value }))
              }
              onSaveNote={() => void handleSaveNote(entry)}
              onStatusChange={(status) =>
                void handleStatusChange(entry.workId, status)
              }
              onRemove={() => void handleRemove(entry)}
            />
          ))}
        </div>
      )}
      <PersonalLists mode="favorites" />
      <PersonalLists mode="lists" />
      <HistoryPanel />
    </section>
  );
}
