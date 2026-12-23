"use client";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { sileo } from "sileo";
import type {
  ManhwaWebImportResult,
  ManhwaWebSearchItem,
  ManhwaWebSearchResponse,
  ManhwaWebWorkPreview,
} from "@/features/studio/types";
import { adminRequest } from "./api";
import { formatDate, WORK_TYPE_LABELS } from "./presentation";
import type { AdminNote } from "./types";

type PendingFilter = "pending" | "imported" | "all";
type NoteFilter = "pending" | "done" | "all";

function resolveCoverSrc(coverUrl: string | null): string | null {
  if (!coverUrl) return null;
  const trimmed = coverUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return `/api/studio/imports/manhwaweb/image?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

function formatWorkType(value: string | null): string {
  if (!value) return "Obra";
  return WORK_TYPE_LABELS[value.toUpperCase()] ?? value;
}

function extractApiMessage(payload: unknown, fallback: string): string {
  if (
    payload &&
    typeof payload === "object" &&
    "message" in payload &&
    typeof payload.message === "string" &&
    payload.message.trim()
  ) {
    return payload.message.trim();
  }
  return fallback;
}

async function importWorkFromManhwaWeb(
  sourceId: string,
): Promise<
  | { alreadyImported: true }
  | { alreadyImported: false; result: ManhwaWebImportResult }
> {
  const previewResponse = await fetch(
    `/api/studio/imports/manhwaweb/works/${encodeURIComponent(sourceId)}`,
    {
      method: "GET",
      credentials: "include",
      headers: { "X-Kornhwa": "studio" },
      cache: "no-store",
    },
  );
  const previewPayload = (await previewResponse.json().catch(() => ({}))) as
    ManhwaWebWorkPreview | { message?: string };
  if (!previewResponse.ok) {
    throw new Error(
      extractApiMessage(
        previewPayload,
        "No se pudo consultar la obra en ManhwaWeb.",
      ),
    );
  }

  const preview = previewPayload as ManhwaWebWorkPreview;
  if (preview.alreadyImported) {
    return { alreadyImported: true };
  }

  const chapters = Array.isArray(preview.chapters) ? preview.chapters : [];
  if (chapters.length === 0) {
    throw new Error("La obra no tiene capítulos disponibles en ManhwaWeb.");
  }

  const importResponse = await fetch("/api/studio/imports/manhwaweb", {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "X-Kornhwa": "studio",
    },
    body: JSON.stringify({
      sourceId,
      chapterNumbers: chapters.map((chapter) => chapter.number),
    }),
  });
  const importPayload = (await importResponse.json().catch(() => ({}))) as
    ManhwaWebImportResult | { message?: string };
  if (!importResponse.ok) {
    throw new Error(
      extractApiMessage(
        importPayload,
        "No se pudo iniciar la importación desde ManhwaWeb.",
      ),
    );
  }

  return {
    alreadyImported: false,
    result: importPayload as ManhwaWebImportResult,
  };
}

function CoverThumb({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveCoverSrc(src);

  if (!resolved || failed) {
    return (
      <div className="admin-pending-cover" aria-hidden="true">
        <BookOpen size={20} />
      </div>
    );
  }

  return (
    <div className="admin-pending-cover">
      <img
        src={resolved}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

export function NotesPanel() {
  const [notes, setNotes] = useState<AdminNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [busyId, setBusyId] = useState("");

  // ManhwaWeb search state
  const [mwQuery, setMwQuery] = useState("");
  const [mwSearching, setMwSearching] = useState(false);
  const [mwError, setMwError] = useState("");
  const [mwResults, setMwResults] = useState<ManhwaWebSearchItem[]>([]);
  const [mwHasSearched, setMwHasSearched] = useState(false);
  const [mwAddingId, setMwAddingId] = useState("");
  const [importingId, setImportingId] = useState("");
  const [bulkImportProgress, setBulkImportProgress] = useState<{
    current: number;
    total: number;
    title: string;
  } | null>(null);

  // Filters
  const [pendingFilter, setPendingFilter] = useState<PendingFilter>("pending");
  const [noteFilter, setNoteFilter] = useState<NoteFilter>("pending");

  // Inline note editing for pending imports
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");

  // General note form state
  const [noteTitle, setNoteTitle] = useState("");
  const [noteLink, setNoteLink] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [creatingNote, setCreatingNote] = useState(false);
  const [noteFormError, setNoteFormError] = useState("");

  const loadNotes = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const data = await adminRequest<AdminNote[]>("/notes");
      setNotes(data);
    } catch (caught) {
      setLoadError(
        caught instanceof Error
          ? caught.message
          : "No se pudieron cargar las notas y pendientes.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  const pendingImportNotes = useMemo(
    () => notes.filter((item) => item.kind === "PENDING_IMPORT"),
    [notes],
  );

  const pendingImportableNotes = useMemo(
    () =>
      pendingImportNotes.filter(
        (item) =>
          item.effectiveStatus === "PENDING" &&
          item.source === "manhwaweb" &&
          Boolean(item.sourceId),
      ),
    [pendingImportNotes],
  );

  const isImportingAny = Boolean(importingId) || Boolean(bulkImportProgress);

  const generalNotes = useMemo(
    () => notes.filter((item) => item.kind === "NOTE"),
    [notes],
  );

  const pendingSourceIds = useMemo(() => {
    const set = new Set<string>();
    for (const item of pendingImportNotes) {
      if (item.sourceId && item.effectiveStatus === "PENDING") {
        set.add(item.sourceId);
      }
    }
    return set;
  }, [pendingImportNotes]);

  const filteredPendingImports = useMemo(() => {
    if (pendingFilter === "all") return pendingImportNotes;
    if (pendingFilter === "imported") {
      return pendingImportNotes.filter(
        (item) =>
          item.effectiveStatus === "IMPORTED" ||
          item.effectiveStatus === "DONE",
      );
    }
    return pendingImportNotes.filter(
      (item) => item.effectiveStatus === "PENDING",
    );
  }, [pendingImportNotes, pendingFilter]);

  const filteredGeneralNotes = useMemo(() => {
    if (noteFilter === "all") return generalNotes;
    if (noteFilter === "done") {
      return generalNotes.filter((item) => item.status === "DONE");
    }
    return generalNotes.filter((item) => item.status === "PENDING");
  }, [generalNotes, noteFilter]);

  async function handleSearchManhwaWeb(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = mwQuery.trim();
    if (!q) {
      setMwError("Escribe el nombre de una obra para buscar en ManhwaWeb.");
      return;
    }
    setMwSearching(true);
    setMwError("");
    setMwHasSearched(true);
    try {
      const response = await fetch(
        `/api/studio/imports/manhwaweb/search?q=${encodeURIComponent(q)}&page=0`,
        {
          method: "GET",
          credentials: "include",
          headers: { "X-Kornhwa": "studio" },
          cache: "no-store",
        },
      );
      const payload = (await response.json().catch(() => ({}))) as
        ManhwaWebSearchResponse | { message?: string };
      if (!response.ok) {
        throw new Error(
          "message" in payload && payload.message
            ? payload.message
            : "No se pudo consultar ManhwaWeb.",
        );
      }
      const data = payload as ManhwaWebSearchResponse;
      setMwResults(Array.isArray(data.items) ? data.items : []);
    } catch (caught) {
      setMwResults([]);
      setMwError(
        caught instanceof Error
          ? caught.message
          : "No se pudo consultar ManhwaWeb.",
      );
    } finally {
      setMwSearching(false);
    }
  }

  async function handleAddPendingImport(item: ManhwaWebSearchItem) {
    setMwAddingId(item.sourceId);
    try {
      await adminRequest<AdminNote>("/notes", {
        method: "POST",
        body: JSON.stringify({
          kind: "PENDING_IMPORT",
          title: item.title,
          source: "manhwaweb",
          sourceId: item.sourceId,
          coverUrl: item.coverUrl,
          workType: item.type,
          linkUrl: `https://manhwaweb.com/manhwa/${encodeURIComponent(item.sourceId)}`,
        }),
      });
      await loadNotes();
      sileo.success({
        title: "Obra marcada como pendiente",
        description: `«${item.title}» se agregó a pendientes por importar.`,
      });
    } catch (caught) {
      const msg =
        caught instanceof Error
          ? caught.message
          : "No se pudo guardar la obra pendiente.";
      sileo.error({ title: msg });
    } finally {
      setMwAddingId("");
    }
  }

  async function handleImportPendingNote(note: AdminNote) {
    if (!note.sourceId || isImportingAny) return;
    setImportingId(note.id);
    try {
      const outcome = await importWorkFromManhwaWeb(note.sourceId);
      await loadNotes();
      if (outcome.alreadyImported) {
        sileo.info({
          title: "Obra ya importada",
          description: `«${note.title}» ya estaba en el catálogo y su estado se actualizó.`,
        });
      } else {
        const count = outcome.result.chaptersQueued;
        const chapterWord = count === 1 ? "capítulo" : "capítulos";
        sileo.success({
          title: "Obra importada",
          description: `«${outcome.result.title}»: ${count} ${chapterWord} en cola de procesamiento.`,
        });
      }
    } catch (caught) {
      sileo.error({
        title: "No se pudo importar la obra",
        description:
          caught instanceof Error
            ? caught.message
            : "Error inesperado al importar desde ManhwaWeb.",
      });
    } finally {
      setImportingId("");
    }
  }

  async function handleImportAllPending() {
    if (pendingImportableNotes.length === 0 || isImportingAny) return;
    const queue = [...pendingImportableNotes];
    let importedCount = 0;
    let alreadyCount = 0;
    const failures: string[] = [];

    try {
      for (let index = 0; index < queue.length; index += 1) {
        const note = queue[index];
        if (!note || !note.sourceId) continue;

        setImportingId(note.id);
        setBulkImportProgress({
          current: index + 1,
          total: queue.length,
          title: note.title,
        });

        try {
          const outcome = await importWorkFromManhwaWeb(note.sourceId);
          if (outcome.alreadyImported) {
            alreadyCount += 1;
          } else {
            importedCount += 1;
          }
        } catch {
          failures.push(note.title);
        }
      }
    } finally {
      setImportingId("");
      setBulkImportProgress(null);
    }

    await loadNotes();

    if (failures.length === 0) {
      if (importedCount > 0 && alreadyCount === 0) {
        sileo.success({
          title: "Importación completada",
          description: `${importedCount} ${importedCount === 1 ? "obra enviada" : "obras enviadas"} a la cola de procesamiento.`,
        });
      } else if (importedCount === 0 && alreadyCount > 0) {
        sileo.info({
          title: "Obras ya importadas",
          description: `${alreadyCount} ${alreadyCount === 1 ? "obra ya estaba" : "obras ya estaban"} en el catálogo.`,
        });
      } else {
        sileo.success({
          title: "Importación completada",
          description: `${importedCount} importadas y ${alreadyCount} ya estaban en el catálogo.`,
        });
      }
      return;
    }

    const parts: string[] = [];
    if (importedCount > 0) parts.push(`${importedCount} importadas`);
    if (alreadyCount > 0) parts.push(`${alreadyCount} ya existentes`);
    parts.push(`${failures.length} con error`);
    const failedNames = failures.map((title) => `«${title}»`).join(", ");
    sileo.warning({
      title: "Importación finalizada con errores",
      description: `${parts.join(", ")}. Fallidas: ${failedNames}.`,
    });
  }

  async function handleSaveInlineNote(note: AdminNote) {
    setBusyId(note.id);
    try {
      const updated = await adminRequest<AdminNote>(
        `/notes/${encodeURIComponent(note.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            content: editingContent.trim() || undefined,
          }),
        },
      );
      setNotes((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setEditingNoteId(null);
      setEditingContent("");
      sileo.success({ title: "Nota actualizada" });
    } catch (caught) {
      sileo.error({
        title:
          caught instanceof Error
            ? caught.message
            : "No se pudo actualizar la nota.",
      });
    } finally {
      setBusyId("");
    }
  }

  async function handleCreateNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = noteTitle.trim();
    if (!title) {
      setNoteFormError("El título de la nota es obligatorio.");
      return;
    }
    const linkUrl = noteLink.trim();
    if (linkUrl && !/^https?:\/\//i.test(linkUrl)) {
      setNoteFormError("El enlace debe comenzar con http:// o https://");
      return;
    }

    setNoteFormError("");
    setCreatingNote(true);
    try {
      const created = await adminRequest<AdminNote>("/notes", {
        method: "POST",
        body: JSON.stringify({
          kind: "NOTE",
          title,
          content: noteContent.trim() || undefined,
          linkUrl: linkUrl || undefined,
        }),
      });
      setNotes((prev) => [created, ...prev]);
      setNoteTitle("");
      setNoteLink("");
      setNoteContent("");
      sileo.success({ title: "Nota guardada" });
    } catch (caught) {
      const msg =
        caught instanceof Error
          ? caught.message
          : "No se pudo guardar la nota.";
      setNoteFormError(msg);
      sileo.error({ title: msg });
    } finally {
      setCreatingNote(false);
    }
  }

  async function handleToggleNoteStatus(note: AdminNote) {
    const nextStatus = note.status === "DONE" ? "PENDING" : "DONE";
    setBusyId(note.id);
    try {
      const updated = await adminRequest<AdminNote>(
        `/notes/${encodeURIComponent(note.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      setNotes((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      sileo.success({
        title: nextStatus === "DONE" ? "Nota completada" : "Nota reabierta",
      });
    } catch (caught) {
      sileo.error({
        title:
          caught instanceof Error
            ? caught.message
            : "No se pudo actualizar el estado.",
      });
    } finally {
      setBusyId("");
    }
  }

  async function handleDeleteNote(note: AdminNote) {
    setBusyId(note.id);
    try {
      await adminRequest<{ deleted: true; id: string }>(
        `/notes/${encodeURIComponent(note.id)}`,
        {
          method: "DELETE",
        },
      );
      setNotes((prev) => prev.filter((item) => item.id !== note.id));
      if (editingNoteId === note.id) {
        setEditingNoteId(null);
        setEditingContent("");
      }
      sileo.success({
        title:
          note.kind === "PENDING_IMPORT"
            ? "Pendiente eliminado"
            : "Nota eliminada",
      });
    } catch (caught) {
      sileo.error({
        title:
          caught instanceof Error
            ? caught.message
            : "No se pudo eliminar el registro.",
      });
    } finally {
      setBusyId("");
    }
  }

  return (
    <div
      className="admin-panel"
      role="tabpanel"
      id="admin-panel-notes"
      aria-labelledby="admin-tab-notes"
    >
      <div className="admin-panel-head">
        <div>
          <h2>Notas y pendientes</h2>
          <p className="admin-panel-desc">
            Marca obras de ManhwaWeb pendientes por importar y guarda notas con
            enlaces internos o externos para el equipo.
          </p>
        </div>
        <button
          type="button"
          className="admin-btn-secondary admin-icon-btn"
          onClick={() => void loadNotes()}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          Actualizar
        </button>
      </div>

      {loadError && (
        <div className="admin-alert" role="alert">
          <span>{loadError}</span>
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => void loadNotes()}
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="admin-notes-stack">
        {/* Sección 1: Pendientes por importar (ManhwaWeb) */}
        <section
          className="admin-notes-stack"
          aria-labelledby="admin-pending-imports-heading"
        >
          <div className="admin-notes-subhead">
            <h3 id="admin-pending-imports-heading">
              Pendientes por importar (ManhwaWeb)
            </h3>
          </div>

          <form
            className="admin-toolbar"
            onSubmit={handleSearchManhwaWeb}
            role="search"
            aria-label="Buscar obras en ManhwaWeb"
          >
            <label className="admin-field" htmlFor="mw-pending-search">
              <span>Buscar obra en ManhwaWeb</span>
              <input
                id="mw-pending-search"
                type="search"
                value={mwQuery}
                onChange={(event) => setMwQuery(event.target.value)}
                placeholder="Ej. Solo Leveling, Nano Machine..."
                autoComplete="off"
              />
            </label>
            <button
              type="submit"
              className="admin-btn-primary admin-icon-btn"
              disabled={mwSearching}
            >
              {mwSearching ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Search size={16} />
              )}
              Buscar en ManhwaWeb
            </button>
          </form>

          {mwError && (
            <p className="admin-alert" role="alert">
              {mwError}
            </p>
          )}

          {mwHasSearched && !mwSearching && !mwError && (
            <div className="admin-mw-results" aria-live="polite">
              <div className="admin-mw-results-head">
                <span>
                  {mwResults.length === 0
                    ? "No se encontraron obras en ManhwaWeb para esa búsqueda."
                    : `${mwResults.length} ${mwResults.length === 1 ? "resultado" : "resultados"} en ManhwaWeb`}
                </span>
                {mwResults.length > 0 && (
                  <button
                    type="button"
                    className="admin-btn-secondary"
                    onClick={() => {
                      setMwResults([]);
                      setMwHasSearched(false);
                    }}
                  >
                    Limpiar resultados
                  </button>
                )}
              </div>

              {mwResults.length > 0 && (
                <ul className="admin-list">
                  {mwResults.map((item) => {
                    const isAlreadyPending = pendingSourceIds.has(
                      item.sourceId,
                    );
                    const isAdding = mwAddingId === item.sourceId;
                    return (
                      <li key={item.sourceId} className="admin-pending-card">
                        <div className="admin-pending-card-body">
                          <CoverThumb
                            src={item.coverUrl}
                            alt={`Portada de ${item.title}`}
                          />
                          <div className="admin-pending-info">
                            <p className="admin-card-title">{item.title}</p>
                            {item.alternativeTitle && (
                              <p className="admin-card-meta">
                                {item.alternativeTitle}
                              </p>
                            )}
                            <div className="admin-badges">
                              <span className="admin-badge">
                                {formatWorkType(item.type)}
                              </span>
                              {item.statusLabel && (
                                <span className="admin-badge admin-badge-muted">
                                  {item.statusLabel}
                                </span>
                              )}
                              {item.chapterCount !== null && (
                                <span className="admin-badge admin-badge-muted">
                                  {item.chapterCount} caps.
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="admin-note-actions">
                          {item.alreadyImported && item.existingWorkId ? (
                            <>
                              <span className="admin-badge admin-badge-success">
                                Ya en catálogo
                              </span>
                              <a
                                href={`/estudio/obras/${encodeURIComponent(item.existingWorkId)}`}
                                className="admin-btn-secondary admin-icon-btn"
                              >
                                Ver en Estudio
                              </a>
                            </>
                          ) : isAlreadyPending ? (
                            <button
                              type="button"
                              className="admin-btn-secondary admin-icon-btn"
                              disabled
                            >
                              <Check size={15} />
                              Pendiente por importar
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="admin-btn-primary admin-icon-btn"
                              disabled={isAdding}
                              onClick={() => void handleAddPendingImport(item)}
                            >
                              {isAdding ? (
                                <Loader2 size={15} className="animate-spin" />
                              ) : (
                                <BookmarkPlus size={15} />
                              )}
                              Pendiente por importar
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <div className="admin-notes-subhead">
            <h3>Obras pendientes por importar</h3>
            <div className="admin-pending-head-actions">
              {pendingImportableNotes.length >= 1 && (
                <button
                  type="button"
                  className="admin-btn-primary admin-icon-btn"
                  disabled={isImportingAny || loading}
                  onClick={() => void handleImportAllPending()}
                >
                  {bulkImportProgress ? (
                    <Loader2
                      size={15}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Download size={15} aria-hidden="true" />
                  )}
                  {`Importar todos (${pendingImportableNotes.length})`}
                </button>
              )}
              <div
                className="admin-filter-group"
                role="group"
                aria-label="Filtrar obras pendientes por importar"
              >
                {(
                  [
                    { id: "pending", label: "Pendientes" },
                    { id: "imported", label: "Importadas" },
                    { id: "all", label: "Todas" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="admin-filter-chip"
                    aria-pressed={pendingFilter === option.id}
                    onClick={() => setPendingFilter(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {bulkImportProgress && (
            <div
              className="admin-import-progress"
              role="status"
              aria-live="polite"
            >
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              <span>
                Importando {bulkImportProgress.current} de{" "}
                {bulkImportProgress.total}: {bulkImportProgress.title}…
              </span>
            </div>
          )}

          {loading && notes.length === 0 ? (
            <p className="admin-state">Cargando obras pendientes...</p>
          ) : filteredPendingImports.length === 0 ? (
            <p className="admin-state">
              {pendingFilter === "pending"
                ? "No hay obras pendientes por importar."
                : pendingFilter === "imported"
                  ? "Todavía no hay obras importadas desde la lista de pendientes."
                  : "Aún no has marcado ninguna obra de ManhwaWeb como pendiente."}
            </p>
          ) : (
            <ul className="admin-list">
              {filteredPendingImports.map((note) => {
                const isImported =
                  note.effectiveStatus === "IMPORTED" ||
                  Boolean(note.importedWork);
                const canDirectImport =
                  note.effectiveStatus === "PENDING" &&
                  note.source === "manhwaweb" &&
                  Boolean(note.sourceId);
                const isImportingThis = importingId === note.id;
                const isBusy = busyId === note.id;
                const isEditing = editingNoteId === note.id;
                const studioHref = note.importedWork
                  ? `/estudio/obras/${encodeURIComponent(note.importedWork.id)}`
                  : "/estudio";

                return (
                  <li key={note.id} className="admin-pending-card">
                    <div className="admin-pending-card-body">
                      <CoverThumb
                        src={note.coverUrl}
                        alt={`Portada de ${note.title}`}
                      />
                      <div className="admin-pending-info">
                        <p className="admin-card-title">{note.title}</p>
                        <div className="admin-badges">
                          <span className="admin-badge">
                            {formatWorkType(note.workType)}
                          </span>
                          <span
                            className={`admin-badge ${
                              isImported
                                ? "admin-badge-success"
                                : "admin-badge-warn"
                            }`}
                          >
                            {isImported ? "Importado" : "Pendiente"}
                          </span>
                          {note.authorName && (
                            <span className="admin-badge admin-badge-muted">
                              {note.authorName}
                            </span>
                          )}
                        </div>
                        <p className="admin-card-meta">
                          Agregada: {formatDate(note.createdAt)}
                        </p>

                        {note.linkUrl && (
                          <a
                            href={note.linkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-note-link"
                          >
                            <ExternalLink size={14} aria-hidden="true" />
                            ManhwaWeb
                          </a>
                        )}

                        {isEditing ? (
                          <div className="admin-note-inline-edit">
                            <label
                              className="sr-only"
                              htmlFor={`edit-pending-${note.id}`}
                            >
                              Nota para {note.title}
                            </label>
                            <textarea
                              id={`edit-pending-${note.id}`}
                              value={editingContent}
                              onChange={(event) =>
                                setEditingContent(event.target.value)
                              }
                              placeholder="Añade detalles sobre la importación..."
                            />
                            <div className="admin-note-inline-actions">
                              <button
                                type="button"
                                className="admin-btn-primary"
                                disabled={isBusy}
                                onClick={() => void handleSaveInlineNote(note)}
                              >
                                Guardar nota
                              </button>
                              <button
                                type="button"
                                className="admin-btn-secondary"
                                disabled={isBusy}
                                onClick={() => {
                                  setEditingNoteId(null);
                                  setEditingContent("");
                                }}
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          note.content && (
                            <p className="admin-pending-note-text">
                              {note.content}
                            </p>
                          )
                        )}
                      </div>
                    </div>

                    <div className="admin-note-actions">
                      {canDirectImport && (
                        <button
                          type="button"
                          className="admin-btn-primary admin-icon-btn"
                          disabled={isImportingAny || isBusy}
                          onClick={() => void handleImportPendingNote(note)}
                          aria-label={`Importar ${note.title}`}
                        >
                          {isImportingThis ? (
                            <Loader2
                              size={15}
                              className="animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Download size={15} aria-hidden="true" />
                          )}
                          {isImportingThis ? "Importando..." : "Importar"}
                        </button>
                      )}
                      <a
                        href={studioHref}
                        className="admin-btn-secondary admin-icon-btn"
                      >
                        Ir al Estudio
                      </a>
                      {!isEditing && (
                        <button
                          type="button"
                          className="admin-btn-secondary admin-icon-btn"
                          disabled={isBusy || isImportingThis}
                          onClick={() => {
                            setEditingNoteId(note.id);
                            setEditingContent(note.content ?? "");
                          }}
                          aria-label={`Editar nota de ${note.title}`}
                        >
                          <Pencil size={14} />
                          Nota
                        </button>
                      )}
                      <button
                        type="button"
                        className="admin-btn-danger admin-icon-btn"
                        disabled={isBusy || isImportingThis}
                        onClick={() => void handleDeleteNote(note)}
                        aria-label={`Eliminar pendiente ${note.title}`}
                      >
                        <Trash2 size={14} />
                        Eliminar
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <hr className="admin-notes-divider" />

        {/* Sección 2: Notas y enlaces */}
        <section
          className="admin-notes-stack"
          aria-labelledby="admin-general-notes-heading"
        >
          <div className="admin-notes-subhead">
            <h3 id="admin-general-notes-heading">Notas y enlaces</h3>
          </div>

          <form
            className="admin-note-form"
            onSubmit={handleCreateNote}
            noValidate
          >
            <div className="admin-note-form-row">
              <label className="admin-field" htmlFor="admin-note-title">
                <span>Título *</span>
                <input
                  id="admin-note-title"
                  type="text"
                  required
                  value={noteTitle}
                  onChange={(event) => setNoteTitle(event.target.value)}
                  placeholder="Ej. Revisar traducción del capítulo 12"
                />
              </label>

              <label className="admin-field" htmlFor="admin-note-link">
                <span>Enlace opcional</span>
                <input
                  id="admin-note-link"
                  type="url"
                  value={noteLink}
                  onChange={(event) => setNoteLink(event.target.value)}
                  placeholder="https://..."
                />
              </label>
            </div>

            <label className="admin-field" htmlFor="admin-note-content">
              <span>Nota / detalles</span>
              <textarea
                id="admin-note-content"
                value={noteContent}
                onChange={(event) => setNoteContent(event.target.value)}
                placeholder="Contexto adicional, fuente o recordatorio..."
              />
            </label>

            {noteFormError && (
              <p className="admin-alert" role="alert">
                {noteFormError}
              </p>
            )}

            <div className="admin-note-form-actions">
              <button
                type="submit"
                className="admin-btn-primary admin-icon-btn"
                disabled={creatingNote}
              >
                {creatingNote && <Loader2 size={15} className="animate-spin" />}
                Guardar nota
              </button>
            </div>
          </form>

          <div className="admin-notes-subhead">
            <h3>Lista de notas</h3>
            <div
              className="admin-filter-group"
              role="group"
              aria-label="Filtrar notas"
            >
              {(
                [
                  { id: "pending", label: "Pendientes" },
                  { id: "done", label: "Completadas" },
                  { id: "all", label: "Todas" },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="admin-filter-chip"
                  aria-pressed={noteFilter === option.id}
                  onClick={() => setNoteFilter(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {loading && notes.length === 0 ? (
            <p className="admin-state">Cargando notas...</p>
          ) : filteredGeneralNotes.length === 0 ? (
            <p className="admin-state">
              {noteFilter === "pending"
                ? "No hay notas pendientes."
                : noteFilter === "done"
                  ? "No hay notas completadas."
                  : "Aún no hay notas registradas."}
            </p>
          ) : (
            <ul className="admin-list">
              {filteredGeneralNotes.map((note) => {
                const isDone = note.status === "DONE";
                const isBusy = busyId === note.id;

                return (
                  <li key={note.id} className="admin-card">
                    <div className="admin-card-main">
                      <p className="admin-card-title">{note.title}</p>
                      <div className="admin-badges">
                        <span
                          className={`admin-badge ${
                            isDone ? "admin-badge-success" : "admin-badge-warn"
                          }`}
                        >
                          {isDone ? "Completada" : "Pendiente"}
                        </span>
                        {note.authorName && (
                          <span className="admin-badge admin-badge-muted">
                            {note.authorName}
                          </span>
                        )}
                      </div>
                      {note.content && (
                        <p className="admin-pending-note-text">
                          {note.content}
                        </p>
                      )}
                      {note.linkUrl && (
                        <a
                          href={note.linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="admin-note-link"
                        >
                          <ExternalLink size={14} aria-hidden="true" />
                          {note.linkUrl}
                        </a>
                      )}
                      <p className="admin-card-meta">
                        {formatDate(note.createdAt)}
                      </p>
                    </div>

                    <div className="admin-note-actions">
                      <button
                        type="button"
                        className="admin-btn-secondary admin-icon-btn"
                        disabled={isBusy}
                        onClick={() => void handleToggleNoteStatus(note)}
                      >
                        {isDone ? (
                          <>
                            <RotateCcw size={14} />
                            Reabrir
                          </>
                        ) : (
                          <>
                            <CheckCircle2 size={14} />
                            Marcar completada
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        className="admin-btn-danger admin-icon-btn"
                        disabled={isBusy}
                        onClick={() => void handleDeleteNote(note)}
                        aria-label={`Eliminar nota ${note.title}`}
                      >
                        <Trash2 size={14} />
                        Eliminar
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
