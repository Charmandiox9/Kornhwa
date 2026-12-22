"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Download,
  RotateCcw,
  StickyNote,
  Trash2,
  Upload,
} from "lucide-react";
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
  const [importing, setImporting] = useState(false);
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

  async function handleExport() {
    setActionError("");
    try {
      const data = await fetchJson<Record<string, unknown>>(
        "/api/library/export",
      );
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "kornhwa-biblioteca.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      sileo.success({ title: "Biblioteca exportada" });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "No se pudo exportar tu biblioteca.";
      setActionError(msg);
      sileo.error({ title: msg });
    }
  }

  async function handleImport(file: File) {
    if (importing) return;
    setImporting(true);
    setActionError("");
    setNotice("");
    let completed = 0;
    try {
      const parsed = JSON.parse(await file.text()) as {
        collection?: unknown;
        favorites?: unknown;
      };
      const collection = parsed?.collection ?? [];
      const favorites = parsed?.favorites ?? [];
      if (
        !Array.isArray(collection) ||
        !Array.isArray(favorites) ||
        (parsed?.collection == null && parsed?.favorites == null)
      ) {
        throw new Error("El archivo no contiene una biblioteca válida.");
      }
      const res = {
        importedCollection: 0,
        importedFavorites: 0,
        omittedCollection: 0,
        omittedFavorites: 0,
      };
      const total = Math.max(collection.length, favorites.length);
      for (let start = 0; start < total;) {
        let size = Math.min(100, total - start);
        let body: string;
        // Keep each request below the JSON parser limit, including UTF-8 notes.
        for (;;) {
          body = JSON.stringify({
            collection: collection.slice(start, start + size),
            favorites: favorites.slice(start, start + size),
          });
          if (new Blob([body]).size <= 90 * 1024) break;
          if (size === 1)
            throw new Error("Una entrada supera el tamaño permitido.");
          size = Math.ceil(size / 2);
        }
        const batch = await fetchJson<typeof res>("/api/library/import", {
          method: "POST",
          body,
        });
        res.importedCollection += batch.importedCollection;
        res.importedFavorites += batch.importedFavorites;
        res.omittedCollection += batch.omittedCollection;
        res.omittedFavorites += batch.omittedFavorites;
        start += size;
        completed++;
      }
      setNotice(
        `Importadas ${res.importedCollection} obras y ${res.importedFavorites} favoritos. Omitidas: ${res.omittedCollection} obras y ${res.omittedFavorites} favoritos.`,
      );
      sileo.success({ title: "Biblioteca importada" });
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : "El archivo JSON no es válido.";
      setActionError(
        completed
          ? `Importación parcial. Se confirmaron ${completed} lotes. Puedes volver a importar el archivo. ${msg}`
          : msg,
      );
      sileo.error({ title: msg });
    } finally {
      setImporting(false);
      reload();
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

            const chapterPositionPct =
              entry.progress?.chapterId &&
              Number.isFinite(Number(entry.progress.position))
                ? Math.max(
                    0,
                    Math.min(
                      100,
                      Math.round(Number(entry.progress.position) * 100),
                    ),
                  )
                : null;
            const isSelected = selectedIds.includes(entry.workId);
            const noteValue = noteDrafts[entry.workId] ?? entry.note ?? "";

            return (
              <article className="lib-collection-card" key={entry.workId}>
                <div className="flex flex-col items-center gap-2">
                  <input
                    type="checkbox"
                    aria-label={`Seleccionar ${entry.work.title}`}
                    checked={isSelected}
                    onChange={() =>
                      setSelectedIds((prev) =>
                        prev.includes(entry.workId)
                          ? prev.filter((id) => id !== entry.workId)
                          : [...prev, entry.workId],
                      )
                    }
                    className="size-4 accent-violet-400"
                  />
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
                </div>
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
                          Capítulos: {readChaptersCount} / {totalChapters}
                        </span>
                        <span>{progressPct}%</span>
                      </div>
                      <div
                        className="lib-progress-bar"
                        role="progressbar"
                        aria-valuenow={progressPct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`Capítulos completados de ${entry.work.title}`}
                      >
                        <div
                          className="lib-progress-fill"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      {chapterPositionPct !== null && (
                        <>
                          <div className="mt-1 flex justify-between text-[11px] text-emerald-300/90">
                            <span>Posición en capítulo actual</span>
                            <span>{chapterPositionPct}%</span>
                          </div>
                          <div
                            className="h-1 w-full overflow-hidden rounded-full bg-[#1e2624]"
                            role="progressbar"
                            aria-valuenow={chapterPositionPct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`Posición actual en capítulo de ${entry.work.title}`}
                          >
                            <div
                              className="h-full rounded-full bg-emerald-400"
                              style={{ width: `${chapterPositionPct}%` }}
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}
                  <details className="text-xs text-[#b8b3c6]">
                    <summary className="flex cursor-pointer items-center gap-1.5 py-1 hover:text-white">
                      <StickyNote size={13} aria-hidden="true" />
                      {entry.note ? "Ver nota privada" : "Añadir nota privada"}
                    </summary>
                    <div className="mt-1.5 grid gap-1.5">
                      <textarea
                        rows={2}
                        maxLength={1000}
                        aria-label={`Nota privada de ${entry.work.title}`}
                        placeholder="Escribe una nota privada…"
                        value={noteValue}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({
                            ...prev,
                            [entry.workId]: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-white/15 bg-[#111018] p-2 text-xs text-white"
                      />
                      <button
                        type="button"
                        className="secondary min-h-9 justify-center text-xs"
                        disabled={isBusy}
                        onClick={() => void handleSaveNote(entry)}
                      >
                        Guardar nota
                      </button>
                    </div>
                  </details>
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
