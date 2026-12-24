import { useRef, useState } from "react";
import {
  ClipboardPaste,
  Download,
  FileDown,
  FolderArchive,
  Image as ImageIcon,
  ImagePlus,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  Send,
  Upload,
} from "lucide-react";
import { sileo } from "sileo";
import {
  extractImageFromDataTransfer,
  readImageFromClipboard,
} from "./clipboardCover";
import {
  stateLabel,
  workTypeLabel,
  workStatusTone,
  getChapterLiveStatus,
  getWorkJobSummary,
  formatPagesCount,
  formatPublishedChaptersSummary,
  appendCacheBust,
} from "./presentation";
import { BatchChaptersPanel } from "./BatchChaptersPanel";
import { getReadyChaptersForBulkPublish } from "./BulkPublishModal";
import { type PublisherModel } from "./useStudio";

export function WorkOverview({
  model,
  onOpenBulkPublish,
}: {
  model: PublisherModel;
  onOpenBulkPublish?: () => void;
}) {
  const {
    setChapterId,
    setPreview,
    setUndoPages,
    setWithdrawTarget,
    setDraftPages,
    workCoverDrag,
    setWorkCoverDrag,
    uploadingCover,
    workCoverInput,
    work,
    openEditWorkModal,
    openCreateChapterModal,
    handleUpdateWorkCover,
    workCoverSrc,
    coverBust,
  } = model;
  const [pastingCover, setPastingCover] = useState(false);
  const workZipInput = useRef<HTMLInputElement | null>(null);
  const hasPublishedChapters =
    work?.chapters.some((c) => c.status === "PUBLISHED" && c.currentRevisionId) ??
    false;
  const jobSummary = work
    ? getWorkJobSummary(work)
    : { queued: 0, paused: 0, running: 0, active: 0, failed: 0 };
  if (!work) return null;
  const coverDisabled = work.status === "WITHDRAWN" || uploadingCover;
  const readyCount = getReadyChaptersForBulkPublish(work).length;

  async function handlePasteWorkCover() {
    if (coverDisabled || pastingCover) return;
    setPastingCover(true);
    try {
      const { file, error } = await readImageFromClipboard();
      if (file) {
        void handleUpdateWorkCover(file);
      } else if (error) {
        sileo.warning({ title: error });
      }
    } finally {
      setPastingCover(false);
    }
  }

  return (
    <div className="pub-work-overview grid gap-6">
      <div className="pub-work-hero">
        <div
          className={`pub-cover-drop pub-cover-panel${
            workCoverDrag ? " is-drag-over" : ""
          }${work.status === "WITHDRAWN" ? " is-disabled" : ""}`}
          tabIndex={0}
          onDragOver={(e) => {
            e.preventDefault();
            if (!coverDisabled) {
              setWorkCoverDrag(true);
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setWorkCoverDrag(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setWorkCoverDrag(false);
            if (coverDisabled) return;
            const droppedFile = extractImageFromDataTransfer(e.dataTransfer);
            if (droppedFile) {
              void handleUpdateWorkCover(droppedFile);
            } else {
              sileo.warning({
                title: "Arrastra una imagen JPG, PNG o WebP para la portada.",
              });
            }
          }}
          onPaste={(e) => {
            if (coverDisabled) return;
            const pastedFile = extractImageFromDataTransfer(e.clipboardData);
            if (pastedFile) {
              e.preventDefault();
              void handleUpdateWorkCover(pastedFile);
            }
          }}
        >
          <div className="pub-cover-thumb">
            {workCoverSrc ? (
              <img src={workCoverSrc} alt={`Portada de ${work.title}`} />
            ) : (
              <div className="pub-cover-placeholder">
                <ImageIcon size={28} aria-hidden="true" />
                <span>Sin portada</span>
              </div>
            )}
          </div>
          <div className="pub-cover-drop-copy">
            <strong>Portada de la obra</strong>
            <p>
              {workCoverDrag
                ? "Suelta la imagen para actualizar la portada."
                : "Arrastra, pega (Ctrl+V) o selecciona una imagen (JPG, PNG, WebP)."}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className="pub-secondary"
                disabled={coverDisabled}
                onClick={() => workCoverInput.current?.click()}
              >
                {uploadingCover ? (
                  <>
                    <LoaderCircle size={16} className="pub-spin" />
                    Subiendo portada…
                  </>
                ) : (
                  <>
                    <ImagePlus size={16} />
                    {workCoverSrc ? "Actualizar portada" : "Subir portada"}
                  </>
                )}
              </button>
              <button
                type="button"
                className="pub-secondary"
                disabled={coverDisabled || pastingCover}
                onClick={() => void handlePasteWorkCover()}
              >
                <ClipboardPaste size={15} aria-hidden="true" />
                Pegar
              </button>
            </div>
            <input
              ref={workCoverInput}
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Seleccionar nueva portada"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = "";
                if (file) void handleUpdateWorkCover(file);
              }}
            />
          </div>
        </div>

        <div className="pub-work-meta">
          <div className="pub-work-badges">
            <span className="pub-status">
              {workTypeLabel[work.type] ?? work.type}
            </span>
            {work.demography && (
              <span className="pub-status pub-status-accent">
                {work.demography}
              </span>
            )}
            {work.category && (
              <span className="pub-status">{work.category}</span>
            )}
            {work.contentRating && (
              <span className="pub-status">{work.contentRating}</span>
            )}
            <span className={`pub-status ${workStatusTone(work.status)}`}>
              {stateLabel[work.status] ?? work.status}
            </span>
            <span className="pub-status">
              {work.downloadsEnabled ? "Descargas activas" : "Solo lectura"}
            </span>
            {jobSummary.paused > 0 && (
              <span className="pub-live-pill is-paused">
                {jobSummary.paused} en pausa
              </span>
            )}
          </div>
          <h2>{work.title}</h2>
          {work.aliases && work.aliases.length > 0 && (
            <p className="pub-work-aliases">
              Nombres asociados: {work.aliases.join(" · ")}
            </p>
          )}
          <dl className="pub-work-dl">
            {work.author && (
              <div>
                <dt>Autoría</dt>
                <dd>{work.author}</dd>
              </div>
            )}
            {work.artist && (
              <div>
                <dt>Ilustrador</dt>
                <dd>{work.artist}</dd>
              </div>
            )}
            {work.releaseYear && (
              <div>
                <dt>Año</dt>
                <dd>{work.releaseYear}</dd>
              </div>
            )}
          </dl>
          {work.genres.length > 0 && (
            <div className="pub-work-genres flex flex-wrap gap-1.5">
              {work.genres.map((genre) => (
                <span className="pub-genre-chip" key={genre}>
                  {genre}
                </span>
              ))}
            </div>
          )}
          {work.synopsis && (
            <p className="pub-work-synopsis m-0 text-[#cfcadc] text-[14px] leading-[1.6] wrap-anywhere">
              {work.synopsis}
            </p>
          )}
          <div className="pub-work-actions flex flex-wrap gap-2.5 mt-1">
            <button
              type="button"
              className="pub-primary"
              disabled={work.status === "WITHDRAWN"}
              onClick={() => openCreateChapterModal(work)}
            >
              <Upload size={16} aria-hidden="true" />
              Subir capítulo
            </button>
            <button
              type="button"
              className="pub-secondary"
              disabled={work.status === "WITHDRAWN" || model.importingZip}
              onClick={() => workZipInput.current?.click()}
            >
              {model.importingZip ? (
                <>
                  <LoaderCircle size={16} className="pub-spin" aria-hidden="true" />
                  Importando ZIP{model.progress !== null ? ` (${model.progress}%)` : "…"}
                </>
              ) : (
                <>
                  <FolderArchive size={16} aria-hidden="true" />
                  Importar ZIP por lotes
                </>
              )}
            </button>
            <input
              ref={workZipInput}
              hidden
              type="file"
              accept=".zip,application/zip"
              aria-label="Seleccionar ZIP de obra completa"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = "";
                if (file) void model.importWorkZip(work.id, file);
              }}
            />
            {hasPublishedChapters && (
              <a
                className="pub-secondary"
                href={`/api/downloads/works/${encodeURIComponent(work.id)}`}
                download
              >
                <Download size={16} aria-hidden="true" />
                Descargar obra (.zip)
              </a>
            )}
            <a
              className="pub-secondary"
              href={`/api/studio/works/${encodeURIComponent(work.id)}/export`}
              download
              title="Exportar metadatos, portada, capítulos e imágenes/portadas en un ZIP portátil"
            >
              <FileDown size={16} aria-hidden="true" />
              Exportar obra (.zip)
            </a>
            {jobSummary.paused > 0 && (
              <button
                type="button"
                className="pub-secondary"
                onClick={() => void model.resumeWorkJobs(work.id)}
              >
                <Play size={15} aria-hidden="true" />
                Reanudar obra ({jobSummary.paused})
              </button>
            )}
            {jobSummary.queued > 0 && (
              <button
                type="button"
                className="pub-secondary"
                onClick={() => void model.pauseWorkJobs(work.id)}
              >
                <Pause size={15} aria-hidden="true" />
                Pausar cola ({jobSummary.queued})
              </button>
            )}
            <button
              type="button"
              className="pub-secondary"
              onClick={() => openEditWorkModal(work)}
            >
              <Pencil size={16} aria-hidden="true" />
              Editar obra
            </button>
            {!["DRAFT", "WITHDRAWN"].includes(work.status) && (
              <button
                type="button"
                className="pub-secondary danger"
                onClick={() => setWithdrawTarget({ kind: "work", work })}
              >
                Retirar obra
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="pub-work-chapters">
        <div className="pub-work-chapters-head">
          <div>
            <h3>Lista de capítulos</h3>
            <span>{formatPublishedChaptersSummary(work)}</span>
          </div>
          {onOpenBulkPublish &&
            readyCount > 0 &&
            work.status !== "WITHDRAWN" && (
              <button
                type="button"
                className="pub-secondary min-h-11"
                onClick={onOpenBulkPublish}
              >
                <Send size={15} aria-hidden="true" />
                Publicar en masa ({readyCount})
              </button>
            )}
        </div>
        <BatchChaptersPanel
          workId={work.id}
          disabled={work.status === "WITHDRAWN"}
          onCreated={async () => {
            await model.refresh();
          }}
        />

        {work.chapters.length === 0 ? (
          <div className="pub-chapters-empty">
            <p>
              Esta obra aún no tiene capítulos. Crea el primero para importar
              páginas en PDF, imágenes o .cbz / .zip.
            </p>
            <button
              type="button"
              className="pub-secondary"
              disabled={work.status === "WITHDRAWN"}
              onClick={() => openCreateChapterModal(work)}
            >
              <Plus size={16} aria-hidden="true" />
              Subir primer capítulo
            </button>
          </div>
        ) : (
          <div className="pub-chapter-rows grid gap-2">
            {work.chapters.map((c) => {
              const live = getChapterLiveStatus(c);
              const chapterCoverSrc = c.coverUrl
                ? appendCacheBust(c.coverUrl, coverBust[c.id])
                : workCoverSrc;
              return (
                <div className="pub-chapter-row" key={c.id}>
                  <div className="pub-chapter-row-main">
                    <span className="pub-chapter-row-thumb">
                      {chapterCoverSrc ? (
                        <img src={chapterCoverSrc} alt="" loading="lazy" />
                      ) : (
                        <ImageIcon size={16} aria-hidden="true" />
                      )}
                    </span>
                    <div className="pub-chapter-row-text">
                      <strong>
                        Cap. {c.number}
                        {c.title ? ` · ${c.title}` : ""}
                      </strong>
                      <div className="pub-chapter-row-meta flex flex-wrap items-center gap-2">
                        <span className={`pub-live-pill is-${live.tone}`}>
                          {(live.tone === "queued" ||
                            live.tone === "processing") && (
                            <LoaderCircle
                              size={12}
                              className="pub-spin"
                              aria-hidden="true"
                            />
                          )}
                          {live.label}
                        </span>
                        {live.hasPendingCorrection && (
                          <span className="pub-live-pill is-ready">
                            Corrección en curso
                          </span>
                        )}
                        {c.scheduledAt && (
                          <span className="pub-live-pill is-ready">
                            Programado
                          </span>
                        )}
                        <span className="pub-muted-sm">
                          {formatPagesCount(c.pageCount ?? c.pages.length)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="pub-chapter-row-actions flex items-center gap-2">
                    {c.job?.status === "PAUSED" && (
                      <button
                        type="button"
                        className="pub-secondary pub-btn-sm"
                        onClick={() => void model.resumeChapterJob(c.id)}
                      >
                        <Play size={13} aria-hidden="true" />
                        Reanudar
                      </button>
                    )}
                    {c.job?.status === "QUEUED" && (
                      <button
                        type="button"
                        className="pub-secondary pub-btn-sm"
                        onClick={() => void model.pauseChapterJob(c.id)}
                      >
                        <Pause size={13} aria-hidden="true" />
                        Pausar
                      </button>
                    )}
                    {c.status === "PUBLISHED" && c.currentRevisionId && (
                      <a
                        className="pub-secondary pub-btn-sm"
                        href={`/api/downloads/chapters/${encodeURIComponent(c.id)}`}
                        download
                        title={`Descargar capítulo ${c.number} (.zip)`}
                        aria-label={`Descargar capítulo ${c.number}`}
                      >
                        <Download size={14} aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      className="pub-secondary pub-btn-sm"
                      onClick={() => {
                        setChapterId(c.id);
                        setPreview(false);
                        setDraftPages(null);
                        setUndoPages(null);
                      }}
                    >
                      Gestionar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
