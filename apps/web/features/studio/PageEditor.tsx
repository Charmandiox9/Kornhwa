import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Copy,
  Eye,
  FileUp,
  Image as ImageIcon,
  ImagePlus,
  LayoutGrid,
  List,
  LoaderCircle,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import {
  READER_BG_CSS,
  READER_WIDTH_CSS,
  useReaderPrefs,
} from "@/features/reader/useReaderPrefs";
import { stateLabel, formatPagesCount } from "./presentation";
import { sileo } from "sileo";
import { request } from "./api";
import { RevisionHistory } from "./RevisionHistory";
import { SchedulePublishPanel } from "./SchedulePublishPanel";
import { PageLightbox } from "./PageLightbox";
import { type PublisherModel } from "./useStudio";

export function PageEditor({ model }: { model: PublisherModel }) {
  const {
    progress,
    preview,
    setPreview,
    undoPages,
    setUndoPages,
    setConfirm,
    setWithdrawTarget,
    draftPages,
    setDraftPages,
    chapterUploadDrag,
    setChapterUploadDrag,
    draggingPageIndex,
    setDraggingPageIndex,
    dragOverPageIndex,
    setDragOverPageIndex,
    drag,
    input,
    work,
    chapter,
    action,
    upload,
    retry,
    correct,
    savePages,
    move,
    pages,
    editable,
    canPublish,
    chapterLiveStatus,
    chapterCoverSrc,
    workCoverSrc,
    uploadingChapterCover,
    chapterCoverInput,
    handleUpdateChapterCover,
    handleRemoveChapterCover,
  } = model;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [compactView, setCompactView] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [revisionBusy, setRevisionBusy] = useState<"copy" | "discard" | null>(
    null,
  );
  const { prefs: readerPrefs } = useReaderPrefs();

  useEffect(() => {
    setSelectedIds([]);
  }, [model.chapter?.id, model.chapter?.revisionId]);

  if (!work || !chapter) return null;

  const selectedSet = new Set(selectedIds);
  const validSelectedCount = pages.filter((p) => selectedSet.has(p.id)).length;
  const displayedChapterCover = chapterCoverSrc ?? workCoverSrc;

  function toggleSelected(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function moveSelected(direction: -1 | 1) {
    if (!validSelectedCount) return;
    const next = [...pages];
    let changed = false;
    if (direction === -1) {
      for (let i = 1; i < next.length; i += 1) {
        if (selectedSet.has(next[i].id) && !selectedSet.has(next[i - 1].id)) {
          [next[i - 1], next[i]] = [next[i], next[i - 1]];
          changed = true;
        }
      }
    } else {
      for (let i = next.length - 2; i >= 0; i -= 1) {
        if (selectedSet.has(next[i].id) && !selectedSet.has(next[i + 1].id)) {
          [next[i], next[i + 1]] = [next[i + 1], next[i]];
          changed = true;
        }
      }
    }
    if (!changed) return;
    setUndoPages(pages);
    setDraftPages(next);
  }

  function removeSelected() {
    if (!validSelectedCount) return;
    const remaining = pages.filter((p) => !selectedSet.has(p.id));
    if (remaining.length === 0) return;
    setUndoPages(pages);
    setDraftPages(remaining);
    setSelectedIds([]);
  }
  const isCorrectionDraft = Boolean(
    chapter.currentRevisionId &&
    chapter.revisionId &&
    chapter.currentRevisionId !== chapter.revisionId &&
    ["DRAFT", "READY", "FAILED"].includes(chapter.revisionStatus),
  );

  async function copyCurrentPages() {
    if (!chapter?.revisionId) return;
    setRevisionBusy("copy");
    try {
      await request(
        `/chapters/${encodeURIComponent(chapter.id)}/revisions/${encodeURIComponent(chapter.revisionId)}/copy-current`,
        { method: "POST" },
      );
      sileo.success({
        title: "Páginas copiadas desde la versión publicada",
      });
      await model.refresh();
    } catch (err: unknown) {
      sileo.error({
        title:
          err instanceof Error
            ? err.message
            : "No se pudieron copiar las páginas actuales.",
      });
    } finally {
      setRevisionBusy(null);
    }
  }

  async function discardCurrentDraft() {
    if (!chapter?.revisionId) return;
    setRevisionBusy("discard");
    try {
      await request(
        `/chapters/${encodeURIComponent(chapter.id)}/revisions/${encodeURIComponent(chapter.revisionId)}`,
        { method: "DELETE" },
      );
      setDraftPages(null);
      setUndoPages(null);
      setPreview(false);
      sileo.info({
        title: "Borrador descartado · Volviste a la versión publicada",
      });
      await model.refresh();
    } catch (err: unknown) {
      sileo.error({
        title:
          err instanceof Error
            ? err.message
            : "No se pudo descartar el borrador.",
      });
    } finally {
      setRevisionBusy(null);
    }
  }

  return (
    <>
      <div className="pub-title">
        <div>
          <span className="pub-kicker">
            {work.title} · CAPÍTULO {chapter.number}
          </span>
          <h2>{chapter.title || "Capítulo " + chapter.number}</h2>
          <div className="pub-chapter-title-badges flex flex-wrap items-center gap-2">
            {chapterLiveStatus && (
              <span className={`pub-live-pill is-${chapterLiveStatus.tone}`}>
                {(chapterLiveStatus.tone === "queued" ||
                  chapterLiveStatus.tone === "processing") && (
                  <LoaderCircle
                    size={12}
                    className="pub-spin"
                    aria-hidden="true"
                  />
                )}
                {chapterLiveStatus.label}
              </span>
            )}
            <span className="pub-status">
              {stateLabel[chapter.revisionStatus] ?? chapter.revisionStatus}
              {chapter.currentRevisionId &&
              chapter.currentRevisionId !== chapter.revisionId
                ? " · Corrección"
                : ""}
            </span>
            <span className="pub-muted-sm">
              {formatPagesCount(pages.length)}
            </span>
          </div>
        </div>
        <div className="pub-actions">
          {!!pages.length && (
            <button
              type="button"
              className="pub-secondary"
              onClick={() => setPreview(!preview)}
            >
              <Eye size={17} />
              {preview ? "Editar" : "Previsualizar"}
            </button>
          )}
          {chapter.currentRevisionId === chapter.revisionId &&
            work.status !== "WITHDRAWN" && (
              <button
                type="button"
                className="pub-secondary"
                onClick={() => void correct()}
              >
                Crear corrección
              </button>
            )}
          {isCorrectionDraft && (
            <button
              type="button"
              className="pub-secondary danger"
              disabled={revisionBusy !== null || progress !== null}
              onClick={() => void discardCurrentDraft()}
            >
              <Trash2 size={16} />
              {revisionBusy === "discard"
                ? "Descartando…"
                : "Descartar borrador"}
            </button>
          )}
          {chapter.status === "PUBLISHED" && (
            <button
              type="button"
              className="pub-secondary danger"
              onClick={() => setWithdrawTarget({ kind: "chapter", chapter })}
            >
              Retirar
            </button>
          )}
          {editable && (
            <button
              type="button"
              className="pub-primary"
              disabled={!canPublish}
              onClick={() => setConfirm(true)}
            >
              <Send size={17} />
              Publicar
            </button>
          )}
        </div>
      </div>
      <div className="pub-chapter-cover-card">
        <div className="pub-chapter-cover-thumb">
          {displayedChapterCover ? (
            <img
              src={displayedChapterCover}
              alt={`Portada del capítulo ${chapter.number}`}
            />
          ) : (
            <ImageIcon size={20} aria-hidden="true" />
          )}
        </div>
        <div className="pub-chapter-cover-copy">
          <strong>Portada del capítulo</strong>
          <p>
            {chapter.coverUrl
              ? "Este capítulo tiene su propia portada."
              : "Sin portada propia: se usa la portada de la obra."}
          </p>
          <div className="pub-chapter-cover-actions">
            <button
              type="button"
              className="pub-secondary pub-btn-sm"
              disabled={work.status === "WITHDRAWN" || uploadingChapterCover}
              onClick={() => chapterCoverInput.current?.click()}
            >
              {uploadingChapterCover ? (
                <LoaderCircle
                  size={15}
                  className="pub-spin"
                  aria-hidden="true"
                />
              ) : (
                <ImagePlus size={15} aria-hidden="true" />
              )}
              {uploadingChapterCover
                ? "Subiendo…"
                : chapter.coverUrl
                  ? "Cambiar portada"
                  : "Subir portada"}
            </button>
            {chapter.coverUrl && (
              <button
                type="button"
                className="pub-secondary danger pub-btn-sm"
                disabled={work.status === "WITHDRAWN" || uploadingChapterCover}
                onClick={() => void handleRemoveChapterCover()}
              >
                Quitar portada
              </button>
            )}
            <input
              ref={chapterCoverInput}
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Seleccionar portada del capítulo"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = "";
                if (file) void handleUpdateChapterCover(file);
              }}
            />
          </div>
        </div>
      </div>
      {["DRAFT", "FAILED"].includes(chapter.revisionStatus) &&
        work.status !== "WITHDRAWN" && (
          <div
            className={`pub-upload${chapterUploadDrag ? " is-drag-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              if (progress === null) setChapterUploadDrag(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setChapterUploadDrag(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setChapterUploadDrag(false);
              if (progress !== null) return;
              if (e.dataTransfer.files?.length) {
                upload(e.dataTransfer.files);
              }
            }}
          >
            <div>
              <FileUp />
              <div>
                <strong>Importar páginas</strong>
                <p>
                  {chapterUploadDrag
                    ? "Suelta aquí el PDF, las imágenes o el archivo .cbz / .zip para subirlos."
                    : "Arrastra un PDF, un archivo .cbz / .zip o imágenes JPG, PNG o WebP, o elígelos desde tu equipo. Máximo 150 MB, 15 MB por imagen y 200 páginas."}
                </p>
              </div>
            </div>
            {isCorrectionDraft && pages.length === 0 && (
              <button
                type="button"
                className="pub-secondary"
                disabled={revisionBusy !== null || progress !== null}
                onClick={() => void copyCurrentPages()}
              >
                <Copy size={16} />
                {revisionBusy === "copy"
                  ? "Copiando…"
                  : "Copiar páginas actuales"}
              </button>
            )}
            <button
              type="button"
              className="pub-secondary"
              disabled={progress !== null}
              onClick={() => input.current?.click()}
            >
              <Upload size={17} />
              Elegir archivos
            </button>
            <input
              ref={input}
              hidden
              type="file"
              multiple
              accept=".pdf,.cbz,.zip,image/jpeg,image/png,image/webp"
              onChange={(e) => {
                upload(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
        )}
      {progress !== null && (
        <div className="pub-progress">
          <progress max="100" value={progress} />
          <span>{progress}%</span>
        </div>
      )}
      {chapter.job && chapter.job.status !== "SUCCEEDED" && (
        <div className="pub-job" role="status">
          {chapter.job.status === "FAILED" ? (
            <>
              No se pudo procesar el archivo.{" "}
              {chapter.job.errorCode === "REVOKED"
                ? "Se retiró el permiso de publicación."
                : "Comprueba el formato y vuelve a intentarlo."}
              {chapter.revisionStatus === "FAILED" && (
                <button type="button" onClick={() => void retry()}>
                  <RotateCcw size={15} />
                  Reintentar
                </button>
              )}
            </>
          ) : (
            <div className="grid w-full gap-2">
              <div className="flex items-center gap-2">
                <LoaderCircle size={17} className="pub-spin" />
                <span>
                  {chapter.job.status === "QUEUED"
                    ? "En cola de procesamiento"
                    : chapter.job.progress
                      ? `Procesando ${chapter.job.progress.done} / ${chapter.job.progress.total} páginas (${Math.round((chapter.job.progress.done / chapter.job.progress.total) * 100)}%)`
                      : "Procesando páginas"}
                </span>
              </div>
              {chapter.job.progress && chapter.job.progress.total > 0 && (
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.round((chapter.job.progress.done / chapter.job.progress.total) * 100))}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {!!pages.length && (
        <div className="pub-pages-head">
          <div>
            <h3>{preview ? "Vista previa" : "Orden de lectura"}</h3>
            <span>
              {formatPagesCount(pages.length)}
              {editable ? " · Arrastra o usa las flechas" : ""}
            </span>
          </div>
          {undoPages && (
            <button
              type="button"
              className="pub-secondary"
              onClick={() => {
                setDraftPages(undoPages);
                setUndoPages(null);
              }}
            >
              <Undo2 size={16} />
              Deshacer
            </button>
          )}
          {draftPages && (
            <button
              type="button"
              className="pub-primary"
              onClick={() => void action(() => savePages(draftPages))}
            >
              Guardar orden
            </button>
          )}
        </div>
      )}
      {editable && !preview && pages.length > 1 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-white/10 bg-[#171620] px-3 py-2 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="pub-secondary min-h-10"
              onClick={() =>
                setSelectedIds(
                  validSelectedCount === pages.length
                    ? []
                    : pages.map((p) => p.id),
                )
              }
            >
              {validSelectedCount === pages.length ? (
                <Square size={15} />
              ) : (
                <CheckSquare size={15} />
              )}
              {validSelectedCount === pages.length
                ? "Limpiar selección"
                : "Seleccionar todas"}
            </button>
            {validSelectedCount > 0 && (
              <>
                <span className="text-[#c5a6ff] font-semibold">
                  {validSelectedCount} seleccionada
                  {validSelectedCount === 1 ? "" : "s"}
                </span>
                <button
                  type="button"
                  className="pub-secondary min-h-10"
                  onClick={() => moveSelected(-1)}
                >
                  <ArrowUp size={15} />
                  Subir bloque
                </button>
                <button
                  type="button"
                  className="pub-secondary min-h-10"
                  onClick={() => moveSelected(1)}
                >
                  <ArrowDown size={15} />
                  Bajar bloque
                </button>
                <button
                  type="button"
                  className="pub-secondary danger min-h-10"
                  disabled={validSelectedCount >= pages.length}
                  onClick={removeSelected}
                >
                  <Trash2 size={15} />
                  Eliminar seleccionadas
                </button>
              </>
            )}
          </div>
          <button
            type="button"
            className="pub-secondary min-h-10"
            aria-pressed={compactView}
            onClick={() => setCompactView((prev) => !prev)}
          >
            {compactView ? <LayoutGrid size={15} /> : <List size={15} />}
            {compactView ? "Cuadrícula" : "Lista compacta"}
          </button>
        </div>
      )}
      {preview ? (
        <div
          className="pub-preview rounded-[14px] p-3"
          style={{
            background: READER_BG_CSS[readerPrefs.background],
            gap: `${readerPrefs.gap}px`,
            display: "grid",
            justifyItems: "center",
          }}
          aria-label="Vista previa privada del borrador"
        >
          <span className="rounded-full border border-white/20 bg-[#171620] px-3 py-1 text-[12px] text-[#c5a6ff]">
            Vista previa privada (no afecta historial ni métricas)
          </span>
          {pages.map((p, i) => (
            <img
              key={p.id + ":" + chapter.version}
              src={"/api/studio/pages/" + p.id}
              alt={"Página " + (i + 1)}
              loading="lazy"
              style={{ width: READER_WIDTH_CSS[readerPrefs.width] }}
            />
          ))}
        </div>
      ) : (
        <div className={`pub-grid${compactView ? " !grid-cols-1" : ""}`}>
          {pages.map((p, i) => (
            <article
              key={p.id + ":" + chapter.version}
              className={`${draggingPageIndex === i ? "is-dragging" : ""}${
                dragOverPageIndex === i ? " is-drag-over" : ""
              }${selectedSet.has(p.id) ? " ring-2 ring-accent" : ""}`.trim()}
              draggable={editable}
              onDragStart={(e) => {
                drag.current = i;
                setDraggingPageIndex(i);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(i));
              }}
              onDragEnd={() => {
                drag.current = -1;
                setDraggingPageIndex(null);
                setDragOverPageIndex(null);
              }}
              onDragOver={(e) => {
                if (!editable) return;
                e.preventDefault();
                if (drag.current !== -1 && drag.current !== i) {
                  setDragOverPageIndex(i);
                } else if (
                  drag.current === -1 &&
                  !draftPages &&
                  progress === null &&
                  Array.from(e.dataTransfer.types).includes("Files")
                ) {
                  setDragOverPageIndex(i);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverPageIndex((current) =>
                    current === i ? null : current,
                  );
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (editable && drag.current !== -1) {
                  move(drag.current, i);
                } else if (
                  editable &&
                  !draftPages &&
                  progress === null &&
                  e.dataTransfer.files?.length
                ) {
                  upload(e.dataTransfer.files, p.id);
                }
                drag.current = -1;
                setDraggingPageIndex(null);
                setDragOverPageIndex(null);
              }}
            >
              <button
                type="button"
                className="block w-full cursor-zoom-in border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-accent"
                aria-label={`Ampliar página ${i + 1}${p.originalName ? ` (${p.originalName})` : ""}`}
                onClick={() => setLightboxIndex(i)}
              >
                <img
                  draggable={false}
                  src={"/api/studio/pages/" + p.id + "/thumb"}
                  alt={"Miniatura de página " + (i + 1)}
                  loading="lazy"
                />
              </button>
              <span className="pub-page-number">{i + 1}</span>
              {p.originalName && (
                <span
                  className="mb-1 block w-full truncate text-center text-[11px] text-[#b4aec4]"
                  title={p.originalName}
                >
                  {p.originalName}
                </span>
              )}
              {editable && pages.length > 1 && (
                <button
                  type="button"
                  className="mb-1 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-[8px] border border-white/15 bg-[#1b1a23] px-2 text-[12px]"
                  aria-pressed={selectedSet.has(p.id)}
                  aria-label={
                    selectedSet.has(p.id)
                      ? `Quitar página ${i + 1} de la selección`
                      : `Seleccionar página ${i + 1}`
                  }
                  onClick={() => toggleSelected(p.id)}
                >
                  {selectedSet.has(p.id) ? (
                    <CheckSquare size={14} className="text-accent" />
                  ) : (
                    <Square size={14} />
                  )}
                  {selectedSet.has(p.id) ? "Seleccionada" : "Seleccionar"}
                </button>
              )}
              {p.warning && <p className="page-warning">{p.warning}</p>}
              {editable && (
                <>
                  <div>
                    <button
                      type="button"
                      disabled={!i}
                      aria-label={"Mover página " + (i + 1) + " arriba"}
                      onClick={() => move(i, i - 1)}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={i === pages.length - 1}
                      aria-label={"Mover página " + (i + 1) + " abajo"}
                      onClick={() => move(i, i + 1)}
                    >
                      <ArrowDown size={16} />
                    </button>
                    <button
                      type="button"
                      disabled={pages.length === 1}
                      aria-label={"Eliminar página " + (i + 1)}
                      onClick={() => {
                        setUndoPages(pages);
                        setDraftPages(pages.filter((page) => page.id !== p.id));
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <label className="pub-goto">
                    Mover a
                    <select
                      aria-label={"Posición de página " + (i + 1)}
                      value={i + 1}
                      onChange={(e) => move(i, Number(e.target.value) - 1)}
                    >
                      {pages.map((_, j) => (
                        <option key={j}>{j + 1}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="pub-replace"
                    disabled={!!draftPages || progress !== null}
                    onClick={(e) =>
                      e.currentTarget.nextElementSibling instanceof
                        HTMLInputElement &&
                      e.currentTarget.nextElementSibling.click()
                    }
                  >
                    Reemplazar
                  </button>
                  <input
                    type="file"
                    aria-label={"Reemplazar página " + (i + 1)}
                    hidden
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      upload(e.target.files, p.id);
                      e.target.value = "";
                    }}
                  />
                </>
              )}
            </article>
          ))}
        </div>
      )}
      <div className="pub-footer">
        <span>
          {chapter.pages.length
            ? `${formatPagesCount(chapter.pages.length)} listas para revisar`
            : "Importa páginas para habilitar la publicación"}
        </span>
        {chapter.status === "PUBLISHED" && (
          <a className="pub-secondary" href={`/leer/${chapter.id}`}>
            Abrir publicación
          </a>
        )}
      </div>
      <SchedulePublishPanel
        chapter={chapter}
        workWithdrawn={work.status === "WITHDRAWN"}
        hasUnsavedChanges={Boolean(draftPages)}
        onUpdated={async () => {
          await model.refresh();
        }}
      />
      <RevisionHistory
        chapterId={chapter.id}
        refreshKey={`${chapter.revisionId}:${chapter.version}:${chapter.revisionStatus}`}
        canRestore={!editable && work.status !== "WITHDRAWN"}
        onRestored={async () => {
          await model.refresh();
        }}
      />
      {lightboxIndex !== null && (
        <PageLightbox
          pages={pages}
          version={chapter.version}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </>
  );
}
