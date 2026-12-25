import { ChapterCoverEditor } from "./ChapterCoverEditor";
import { PageArrangement } from "./PageArrangement";
import { useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  FileUp,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import { stateLabel, formatPagesCount, describeJobError } from "./presentation";
import { sileo } from "sileo";
import { request } from "./api";
import { RevisionHistory } from "./RevisionHistory";
import { SchedulePublishPanel } from "./SchedulePublishPanel";
import { PageLightbox } from "./PageLightbox";
import { ChapterUpdateCompareModal } from "./ChapterUpdateCompareModal";
import { type PublisherModel } from "./useStudio";
import { type Chapter } from "./types";

function ChapterPager({
  prevChapter,
  nextChapter,
  currentIndex,
  totalChapters,
  hasUnsavedOrder,
  onNavigate,
  position,
}: {
  prevChapter: Chapter | null;
  nextChapter: Chapter | null;
  currentIndex: number;
  totalChapters: number;
  hasUnsavedOrder: boolean;
  onNavigate: (target: Chapter, scrollToTop: boolean) => void;
  position: "top" | "bottom";
}) {
  if (totalChapters <= 1 || currentIndex < 0) return null;
  const isBottom = position === "bottom";
  const unsavedHint = hasUnsavedOrder
    ? " (descarta cambios sin guardar en el orden)"
    : "";

  return (
    <nav
      aria-label={
        isBottom
          ? "Navegación inferior entre capítulos"
          : "Navegación entre capítulos"
      }
      className={
        isBottom
          ? "mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4"
          : "mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3"
      }
    >
      <button
        type="button"
        className="pub-secondary min-h-11"
        disabled={!prevChapter}
        title={
          prevChapter
            ? `Ir al capítulo ${prevChapter.number}${prevChapter.title ? ` · ${prevChapter.title}` : ""}${unsavedHint}`
            : "Este es el primer capítulo"
        }
        onClick={() => prevChapter && onNavigate(prevChapter, isBottom)}
      >
        <ChevronLeft size={16} aria-hidden="true" />
        {prevChapter ? `Cap. ${prevChapter.number}` : "Cap. anterior"}
      </button>

      <span className="text-xs font-medium text-[#9e99b0] tabular-nums">
        Capítulo {currentIndex + 1} de {totalChapters}
      </span>

      <button
        type="button"
        className="pub-secondary min-h-11"
        disabled={!nextChapter}
        title={
          nextChapter
            ? `Ir al capítulo ${nextChapter.number}${nextChapter.title ? ` · ${nextChapter.title}` : ""}${unsavedHint}`
            : "Este es el último capítulo"
        }
        onClick={() => nextChapter && onNavigate(nextChapter, isBottom)}
      >
        {nextChapter ? `Cap. ${nextChapter.number}` : "Cap. siguiente"}
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>
  );
}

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
    setChapterId,
    chapterUploadDrag,
    setChapterUploadDrag,
    input,
    work,
    chapter,
    action,
    upload,
    retry,
    correct,
    savePages,
    pages,
    editable,
    canPublish,
    chapterLiveStatus,
  } = model;
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [revisionBusy, setRevisionBusy] = useState<"copy" | "discard" | null>(
    null,
  );
  if (!work || !chapter) return null;
  const orderedChapters = work.chapters;
  const currentIndex = orderedChapters.findIndex(
    (item) => item.id === chapter.id,
  );
  const prevChapter =
    currentIndex > 0 ? orderedChapters[currentIndex - 1] : null;
  const nextChapter =
    currentIndex >= 0 && currentIndex < orderedChapters.length - 1
      ? orderedChapters[currentIndex + 1]
      : null;

  function navigateToChapter(target: Chapter, scrollToTop: boolean) {
    setChapterId(target.id);
    setPreview(false);
    setDraftPages(null);
    setUndoPages(null);
    if (scrollToTop) {
      document
        .querySelector(".pub-editor")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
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
      <ChapterPager
        prevChapter={prevChapter}
        nextChapter={nextChapter}
        currentIndex={currentIndex}
        totalChapters={orderedChapters.length}
        hasUnsavedOrder={Boolean(draftPages)}
        onNavigate={navigateToChapter}
        position="top"
      />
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
            {(() => {
              const revLabel =
                stateLabel[chapter.revisionStatus] ?? chapter.revisionStatus;
              const isCorrection =
                Boolean(chapter.currentRevisionId) &&
                chapter.currentRevisionId !== chapter.revisionId;
              const isDuplicate =
                chapterLiveStatus &&
                !isCorrection &&
                revLabel.toLowerCase() ===
                  chapterLiveStatus.label.toLowerCase();
              if (isDuplicate) return null;
              return (
                <span className="pub-status">
                  {revLabel}
                  {isCorrection ? " · Corrección" : ""}
                </span>
              );
            })()}
            <span className="pub-muted-sm">
              {formatPagesCount(chapter.pageCount ?? pages.length)}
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
          {work.status !== "WITHDRAWN" && work.source === "manhwaweb" && (
            <button
              type="button"
              className="pub-secondary"
              title="Comparar imágenes con ManhwaWeb y actualizar si hay cambios"
              onClick={() => setCompareOpen(true)}
            >
              <RefreshCw size={16} aria-hidden="true" />
              Actualizar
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
      <ChapterCoverEditor model={model} />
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
                    : "Arrastra un PDF, un archivo .cbz / .zip o imágenes JPG, PNG o WebP, o elígelos desde tu equipo. Máximo 150 MB, 25 MB por imagen y 450 páginas."}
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
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <AlertTriangle
                  size={18}
                  className="mt-0.5 shrink-0 text-rose-300"
                  aria-hidden="true"
                />
                <div className="grid min-w-0 gap-1">
                  <strong className="text-sm font-semibold text-rose-100">
                    No se pudo procesar el capítulo
                  </strong>
                  <p className="text-sm text-rose-100/90 break-words">
                    {describeJobError(
                      chapter.job.errorCode,
                      chapter.job.errorMessage,
                    )}
                  </p>
                  {chapter.job.errorCode && (
                    <span className="mt-0.5">
                      <code className="inline-block rounded bg-black/30 px-2 py-0.5 font-mono text-xs text-rose-200/90">
                        Código: {chapter.job.errorCode}
                      </code>
                    </span>
                  )}
                </div>
              </div>
              {chapter.revisionStatus === "FAILED" && (
                <button
                  type="button"
                  className="pub-secondary min-h-11 shrink-0 active:scale-[0.97] transition-transform"
                  disabled={model.retryingChapterId === chapter.id}
                  onClick={() => void retry()}
                >
                  {model.retryingChapterId === chapter.id ? (
                    <>
                      <LoaderCircle
                        size={15}
                        className="pub-spin"
                        aria-hidden="true"
                      />
                      Reintentando…
                    </>
                  ) : (
                    <>
                      <RotateCcw size={15} aria-hidden="true" />
                      Reintentar
                    </>
                  )}
                </button>
              )}
            </div>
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
      {model.chapterLoading && pages.length === 0 ? (
        <div
          className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#14131d] px-4 py-8 text-sm text-[#d6d3e2]"
          role="status"
        >
          <LoaderCircle size={16} className="pub-spin" aria-hidden="true" />
          <span>Cargando páginas del capítulo…</span>
        </div>
      ) : (
        <PageArrangement model={model} setLightboxIndex={setLightboxIndex} />
      )}
      <div className="pub-footer">
        <span>
          {model.chapterLoading && pages.length === 0 ? (
            <span className="inline-flex items-center gap-2">
              <LoaderCircle size={14} className="pub-spin" aria-hidden="true" />
              Cargando páginas del capítulo…
            </span>
          ) : (chapter.pageCount ?? chapter.pages.length) ? (
            `${formatPagesCount(chapter.pageCount ?? chapter.pages.length)} listas para revisar`
          ) : (
            "Importa páginas para habilitar la publicación"
          )}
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
      <ChapterPager
        prevChapter={prevChapter}
        nextChapter={nextChapter}
        currentIndex={currentIndex}
        totalChapters={orderedChapters.length}
        hasUnsavedOrder={Boolean(draftPages)}
        onNavigate={navigateToChapter}
        position="bottom"
      />
      {lightboxIndex !== null && (
        <PageLightbox
          pages={pages}
          version={chapter.version}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
      {compareOpen && work.source === "manhwaweb" && (
        <ChapterUpdateCompareModal
          chapterId={chapter.id}
          chapterNumber={chapter.number}
          onClose={() => setCompareOpen(false)}
          onUpdated={async () => {
            sileo.success({
              title: "Actualización encolada",
              description:
                "El capítulo se actualizará con la versión de ManhwaWeb.",
            });
            await model.refresh();
          }}
        />
      )}
    </>
  );
}
