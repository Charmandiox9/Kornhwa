"use client";
import {
  ArrowLeft,
  Download,
  Image as ImageIcon,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import {
  workTypeLabel,
  getChapterLiveStatus,
  formatPagesCount,
} from "./presentation";
import { useStudio } from "./useStudio";
import { Dashboard } from "./Dashboard";
import { WorkOverview } from "./WorkOverview";
import { PageEditor } from "./PageEditor";
import { EditorialForm } from "./EditorialForm";
import { ImportWorkModal } from "./ImportWorkModal";
import { UpdateReportModal } from "./UpdateReportModal";
import { ToastStack } from "./ToastStack";
import { StudioSummary } from "./StudioSummary";

export default function Publisher(props: Parameters<typeof useStudio>[0]) {
  const model = useStudio(props);
  const {
    setWorkId,
    chapterId,
    setChapterId,
    loading,
    error,
    setError,
    notice,
    setPreview,
    setUndoPages,
    confirm,
    setConfirm,
    withdrawTarget,
    setWithdrawTarget,
    form,
    setDraftPages,
    work,
    chapter,
    openCreateWorkModal,
    openEditWorkModal,
    openImportModal,
    closeImportModal,
    openExistingWorkFromImport,
    handleImportedWork,
    refreshFromSource,
    closeUpdateReport,
    importOpen,
    updatingWorks,
    updateReport,
    toasts,
    dismissToast,
    notify,
    openCreateChapterModal,
    publish,
    confirmWithdraw,
    workCoverSrc,
  } = model;
  return (
    <section className="publisher">
      <header className="pub-head">
        <div>
          <span className="pub-kicker">KORNHWA · ESTUDIO EDITORIAL</span>
          <h1>Publicaciones</h1>
          <p>
            Gestiona tu catálogo, supervisa entregas en cola y publica
            capítulos.
          </p>
        </div>
        <div className="pub-head-actions flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            className="pub-secondary"
            disabled={updatingWorks}
            onClick={() => void refreshFromSource()}
          >
            {updatingWorks ? (
              <LoaderCircle size={16} className="pub-spin" aria-hidden="true" />
            ) : (
              <RefreshCw size={16} aria-hidden="true" />
            )}
            {updatingWorks ? "Actualizando…" : "Actualizar obras"}
          </button>
          <button
            type="button"
            className="pub-secondary"
            onClick={openImportModal}
          >
            <Download size={16} aria-hidden="true" />
            Importar
          </button>
          <button
            type="button"
            className="pub-primary"
            onClick={openCreateWorkModal}
          >
            <Plus size={18} /> Nueva obra
          </button>
        </div>
      </header>

      <StudioSummary model={model} />

      {error && (
        <div className="pub-alert" role="alert">
          <span>{error}</span>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => setError("")}
          >
            <X size={17} />
          </button>
        </div>
      )}
      {notice && (
        <p className="pub-notice" role="status">
          {notice}
        </p>
      )}

      {loading ? (
        <div className="pub-empty-panel">
          <LoaderCircle size={26} className="pub-spin" aria-hidden="true" />
          <p>Cargando catálogo del estudio…</p>
        </div>
      ) : !work ? (
        /* ================= VISTA PRINCIPAL DE OBRAS ================= */
        <Dashboard model={model} />
      ) : (
        /* ================= WORKSPACE DE OBRA SELECCIONADA ================= */
        <div className="pub-workspace">
          <div className="pub-workspace-bar">
            <button
              type="button"
              className="pub-secondary pub-back-btn"
              onClick={() => {
                setWorkId("");
                setChapterId("");
                setDraftPages(null);
                setUndoPages(null);
                setPreview(false);
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Todas las obras</span>
            </button>
            <div className="pub-workspace-bar-actions flex items-center flex-wrap gap-2.5">
              <button
                type="button"
                className="pub-secondary"
                onClick={() => openEditWorkModal(work)}
              >
                <Pencil size={15} aria-hidden="true" />
                Editar obra
              </button>
              <button
                type="button"
                className="pub-primary"
                disabled={work.status === "WITHDRAWN"}
                onClick={() => openCreateChapterModal(work)}
              >
                <Plus size={16} aria-hidden="true" />
                Subir capítulo
              </button>
            </div>
          </div>

          <div className="pub-layout">
            <aside className="pub-sidebar">
              <div className="pub-sidebar-work">
                <div className="pub-sidebar-thumb">
                  {workCoverSrc ? (
                    <img src={workCoverSrc} alt={`Portada de ${work.title}`} />
                  ) : (
                    <ImageIcon size={18} aria-hidden="true" />
                  )}
                </div>
                <div className="pub-sidebar-meta">
                  <strong>{work.title}</strong>
                  <span>
                    {workTypeLabel[work.type] ?? work.type}
                    {work.demography ? ` · ${work.demography}` : ""}
                  </span>
                  {chapter && (
                    <button
                      type="button"
                      className="pub-sidebar-link"
                      onClick={() => {
                        setChapterId("");
                        setPreview(false);
                        setDraftPages(null);
                        setUndoPages(null);
                      }}
                    >
                      Portada y ficha
                    </button>
                  )}
                </div>
              </div>

              <div className="pub-chapter-head">
                <h2>Capítulos ({work.chapters.length})</h2>
                <button
                  type="button"
                  aria-label="Subir capítulo"
                  onClick={() => openCreateChapterModal(work)}
                  disabled={work.status === "WITHDRAWN"}
                >
                  <Plus size={18} />
                </button>
              </div>

              <div className="pub-chapter-list grid gap-1.5">
                {work.chapters.map((c) => {
                  const live = getChapterLiveStatus(c);
                  return (
                    <button
                      type="button"
                      className={`pub-chapter ${
                        chapterId === c.id ? "selected" : ""
                      }`}
                      key={c.id}
                      onClick={() => {
                        setChapterId(c.id);
                        setPreview(false);
                        setDraftPages(null);
                        setUndoPages(null);
                      }}
                    >
                      <span className="pub-chapter-name text-[13px] font-semibold wrap-anywhere">
                        Cap. {c.number}
                        {c.title ? ` · ${c.title}` : ""}
                      </span>
                      <span className="pub-chapter-sub flex items-center justify-between flex-wrap gap-1.5 w-full">
                        <small className={`pub-live-pill is-${live.tone}`}>
                          {(live.tone === "queued" ||
                            live.tone === "processing") && (
                            <LoaderCircle
                              size={11}
                              className="pub-spin"
                              aria-hidden="true"
                            />
                          )}
                          {live.label}
                        </small>
                        <small className="pub-chapter-pages">
                          {formatPagesCount(c.pages.length)}
                        </small>
                      </span>
                    </button>
                  );
                })}
                {work.chapters.length === 0 && (
                  <p className="pub-muted">
                    Aún no hay capítulos. Usa + para subir el primero.
                  </p>
                )}
              </div>
            </aside>

            <section className="pub-editor">
              {!chapter ? (
                <WorkOverview model={model} />
              ) : (
                <PageEditor model={model} />
              )}
            </section>
          </div>
        </div>
      )}

      {form && <EditorialForm model={model} />}

      {importOpen && (
        <ImportWorkModal
          onClose={closeImportModal}
          onImported={handleImportedWork}
          onOpenExisting={openExistingWorkFromImport}
          onNotify={notify}
        />
      )}

      {updateReport && (
        <UpdateReportModal report={updateReport} onClose={closeUpdateReport} />
      )}

      {confirm && (
        <div className="pub-modal-backdrop">
          <section className="pub-modal" role="dialog" aria-modal="true">
            <h2>Confirmar publicación</h2>
            <p>
              Confirmo que tengo autorización para publicar {work?.title},
              capítulo {chapter?.number}, con {chapter?.pages.length} páginas.
            </p>
            <div>
              <button
                type="button"
                className="pub-secondary"
                onClick={() => setConfirm(false)}
              >
                Revisar
              </button>
              <button
                type="button"
                className="pub-primary"
                onClick={() => void publish()}
              >
                Confirmar y publicar
              </button>
            </div>
          </section>
        </div>
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {withdrawTarget && (
        <div className="pub-modal-backdrop">
          <section className="pub-modal" role="dialog" aria-modal="true">
            <h2>Confirmar retirada</h2>
            <p>
              {withdrawTarget.kind === "chapter"
                ? `El capítulo ${withdrawTarget.chapter.number} dejará de estar disponible para nuevas lecturas.`
                : `La obra "${withdrawTarget.work.title}" y sus capítulos publicados dejarán de estar disponibles para nuevas lecturas.`}
            </p>
            <div>
              <button
                type="button"
                className="pub-secondary"
                onClick={() => setWithdrawTarget(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="pub-primary"
                onClick={() => void confirmWithdraw()}
              >
                Retirar
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
