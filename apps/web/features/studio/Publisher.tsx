"use client";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  Download,
  Image as ImageIcon,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import {
  workTypeLabel,
  getChapterLiveStatus,
  formatPagesCount,
  appendCacheBust,
} from "./presentation";
import { useStudio } from "./useStudio";
import { Dashboard } from "./Dashboard";
import { WorkOverview } from "./WorkOverview";
import { PageEditor } from "./PageEditor";
import { EditorialForm } from "./EditorialForm";
import { ImportWorkModal } from "./ImportWorkModal";
import { UpdateReportModal } from "./UpdateReportModal";
import {
  BulkPublishModal,
  getReadyChaptersForBulkPublish,
} from "./BulkPublishModal";
import { StudioSummary } from "./StudioSummary";
import {
  recordStudioImport,
  StudioImportsView,
  StudioQueueView,
  StudioScheduleView,
  StudioStatsView,
  type StudioSectionId,
} from "./StudioSections";

export default function Publisher(props: Parameters<typeof useStudio>[0]) {
  const model = useStudio(props);
  const {
    setWorkId,
    chapterId,
    setChapterId,
    loading,
    error,
    setError,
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
    notify,
    openCreateChapterModal,
    publish,
    confirmWithdraw,
    workCoverSrc,
    coverBust,
  } = model;
  const [studioSection, setStudioSection] = useState<StudioSectionId>("obras");
  const [chapterQuery, setChapterQuery] = useState("");
  const [chapterOrders, setChapterOrders] = useState<
    Record<string, "asc" | "desc">
  >({});
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(
        "kornhwa:studio-chapter-order:v1",
      );
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        return;
      const cleaned: Record<string, "asc" | "desc"> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (v === "asc" || v === "desc") cleaned[k] = v;
      }
      setChapterOrders(cleaned);
    } catch {
      // Ignorar errores de almacenamiento local.
    }
  }, []);
  const chapterOrder: "asc" | "desc" =
    (work ? chapterOrders[work.id] : undefined) ?? "asc";
  function toggleChapterOrder() {
    if (!work) return;
    const nextOrder: "asc" | "desc" = chapterOrder === "asc" ? "desc" : "asc";
    setChapterOrders((prev) => {
      const updated = { ...prev, [work.id]: nextOrder };
      try {
        window.localStorage.setItem(
          "kornhwa:studio-chapter-order:v1",
          JSON.stringify(updated),
        );
      } catch {
        // Ignorar errores de cuota/modo privado.
      }
      return updated;
    });
  }
  const [bulkPublishOpen, setBulkPublishOpen] = useState(false);
  const readyChapters = useMemo(
    () => (work ? getReadyChaptersForBulkPublish(work) : []),
    [work],
  );
  const scheduledTotal = useMemo(
    () =>
      model.works.reduce(
        (acc, w) =>
          acc + w.chapters.filter((c) => Boolean(c.scheduledAt)).length,
        0,
      ),
    [model.works],
  );
  const queueTotal = useMemo(
    () =>
      model.works.reduce(
        (acc, w) =>
          acc +
          w.chapters.filter(
            (c) =>
              c.job && ["QUEUED", "RUNNING", "FAILED"].includes(c.job.status),
          ).length,
        0,
      ),
    [model.works],
  );
  const visibleChapters = useMemo(() => {
    if (!work) return [];
    const base =
      chapterOrder === "desc" ? [...work.chapters].reverse() : work.chapters;
    const q = chapterQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (c) =>
        c.number.toLowerCase().includes(q) ||
        (c.title ?? "").toLowerCase().includes(q),
    );
  }, [work, chapterQuery, chapterOrder]);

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
            disabled={updatingWorks}
            title="Revisar solo obras en emisión (ONGOING) importadas de ManhwaWeb"
            onClick={() => void refreshFromSource(true)}
          >
            <RefreshCw size={16} aria-hidden="true" />
            Sincronizar en emisión
          </button>
          <button
            type="button"
            className="pub-secondary"
            onClick={openImportModal}
          >
            <Download size={16} aria-hidden="true" />
            Importar
          </button>
          <label
            className="pub-secondary cursor-pointer"
            title="Importar una obra completa desde un archivo .zip exportado en Kornhwa"
          >
            <input
              type="file"
              accept=".zip,application/zip"
              hidden
              disabled={model.importingBundle}
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = "";
                if (file) void model.importWorkBundle(file);
              }}
            />
            {model.importingBundle
              ? `Importando bundle${model.progress !== null ? ` (${model.progress}%)` : "…"}`
              : "Importar obra (.zip)"}
          </label>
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

      {loading ? (
        <div className="pub-empty-panel">
          <LoaderCircle size={26} className="pub-spin" aria-hidden="true" />
          <p>Cargando catálogo del estudio…</p>
        </div>
      ) : !work ? (
        <>
          <nav
            aria-label="Secciones del Estudio"
            className="mb-5 flex flex-wrap gap-2 border-b border-white/10 pb-4 max-[641px]:grid max-[641px]:grid-cols-2"
          >
            {(
              [
                ["obras", "Obras"],
                [
                  "programacion",
                  `Programación${scheduledTotal ? ` (${scheduledTotal})` : ""}`,
                ],
                [
                  "subidas",
                  `Cola y subidas${queueTotal ? ` (${queueTotal})` : ""}`,
                ],
                ["importaciones", "Importaciones"],
                ["estadisticas", "Estadísticas"],
              ] as [StudioSectionId, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-current={studioSection === id ? "page" : undefined}
                onClick={() => setStudioSection(id)}
                className={`min-h-11 rounded-xl px-3.5 text-sm font-semibold transition-colors max-[641px]:px-1 max-[641px]:last:col-span-2 ${
                  studioSection === id
                    ? "bg-[#362955] text-accent"
                    : "bg-[#171620] text-[#b4aec4] hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
          {studioSection === "obras" && <Dashboard model={model} />}
          {studioSection === "programacion" && (
            <StudioScheduleView
              works={model.works}
              onOpenChapter={(wId, cId) => {
                setWorkId(wId);
                setChapterId(cId);
              }}
            />
          )}
          {studioSection === "subidas" && (
            <StudioQueueView
              works={model.works}
              onOpenChapter={(wId, cId) => {
                setWorkId(wId);
                setChapterId(cId);
              }}
            />
          )}
          {studioSection === "importaciones" && <StudioImportsView />}
          {studioSection === "estadisticas" && (
            <StudioStatsView
              works={model.works}
              onOpenWork={(wId) => {
                setWorkId(wId);
                setChapterId("");
              }}
            />
          )}
        </>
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
              {readyChapters.length > 0 && work.status !== "WITHDRAWN" && (
                <button
                  type="button"
                  className="pub-secondary"
                  onClick={() => setBulkPublishOpen(true)}
                >
                  <Send size={15} aria-hidden="true" />
                  Publicar listos ({readyChapters.length})
                </button>
              )}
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
            <aside className="pub-sidebar lg:sticky lg:top-20 lg:self-start">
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

              <div className="pub-chapter-head mb-3">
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

              {work.chapters.length > 5 && (
                <div className="mb-2 flex items-center gap-1.5">
                  <label className="pub-chapter-search">
                    <Search
                      size={13}
                      className="text-[#9e99b0]"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      aria-label="Filtrar capítulos del estudio"
                      placeholder="Buscar cap…"
                      value={chapterQuery}
                      onChange={(e) => setChapterQuery(e.target.value)}
                      className="w-full min-w-0 bg-transparent text-[#f4f1fc] outline-none placeholder:text-[#7f7a92]"
                    />
                  </label>
                  <button
                    type="button"
                    className="flex size-11 flex-none items-center justify-center rounded-[10px] border border-white/15 bg-[#1b1a23] text-[#d6d3e2] transition-colors hover:border-accent hover:text-accent"
                    aria-label={
                      chapterOrder === "asc"
                        ? "Ordenar de más reciente a más antiguo"
                        : "Ordenar de más antiguo a más reciente"
                    }
                    title={
                      chapterOrder === "asc"
                        ? "Orden: 1 → N (clic para invertir)"
                        : "Orden: N → 1 (clic para invertir)"
                    }
                    onClick={toggleChapterOrder}
                  >
                    <ArrowUpDown size={14} aria-hidden="true" />
                  </button>
                </div>
              )}

              <div className="pub-chapter-list grid max-h-[56vh] gap-2 overflow-y-auto">
                {visibleChapters.map((c) => {
                  const live = getChapterLiveStatus(c);
                  const chapterCoverSrc = c.coverUrl
                    ? appendCacheBust(c.coverUrl, coverBust[c.id])
                    : workCoverSrc;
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
                      <span className="pub-chapter-thumb">
                        {chapterCoverSrc ? (
                          <img src={chapterCoverSrc} alt="" loading="lazy" />
                        ) : (
                          <ImageIcon size={14} aria-hidden="true" />
                        )}
                      </span>
                      <span className="pub-chapter-body">
                        <span className="flex w-full items-center justify-between gap-2">
                          <strong className="pub-chapter-name truncate text-[13.5px] font-semibold tracking-normal text-[#f5f2fc]">
                            Cap. {c.number}
                          </strong>
                          <small
                            className={`pub-live-pill is-${live.tone} shrink-0`}
                          >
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
                        </span>
                        <span className="flex w-full items-center justify-between gap-2 text-[11.5px] text-[#9e99b0]">
                          <span className="pub-chapter-pages shrink-0 tabular-nums">
                            {formatPagesCount(c.pageCount ?? c.pages.length)}
                          </span>
                          {c.title && (
                            <span className="min-w-0 truncate text-right text-[#8d87a1]">
                              {c.title}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })}
                {work.chapters.length === 0 && (
                  <p className="pub-muted">
                    Aún no hay capítulos. Usa + para subir el primero.
                  </p>
                )}
                {work.chapters.length > 0 && visibleChapters.length === 0 && (
                  <p className="pub-muted">
                    Sin capítulos que coincidan con «{chapterQuery}».
                  </p>
                )}
              </div>
            </aside>

            <section className="pub-editor">
              {!chapter ? (
                <WorkOverview
                  model={model}
                  onOpenBulkPublish={() => setBulkPublishOpen(true)}
                />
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
          onImported={async (res) => {
            recordStudioImport({
              kind: "import",
              title: res.title,
              chaptersQueued: res.chaptersQueued,
              warnings: res.warnings.length,
              errors: 0,
            });
            await handleImportedWork(res);
          }}
          onOpenExisting={openExistingWorkFromImport}
          onNotify={notify}
        />
      )}

      {bulkPublishOpen && work && (
        <BulkPublishModal
          work={work}
          readyChapters={readyChapters}
          workCoverSrc={workCoverSrc}
          coverBust={coverBust}
          onClose={() => setBulkPublishOpen(false)}
          onPublished={async () => {
            await model.refresh();
          }}
          onInspectChapter={(id) => {
            setBulkPublishOpen(false);
            setChapterId(id);
            setPreview(false);
            setDraftPages(null);
            setUndoPages(null);
          }}
        />
      )}

      {updateReport && (
        <UpdateReportModal
          report={updateReport}
          onClose={() => {
            recordStudioImport({
              kind: "refresh",
              title: `Actualización de ${updateReport.checked} obras`,
              chaptersQueued: updateReport.chaptersQueued,
              warnings: updateReport.skipped.length,
              errors: updateReport.errors.length,
            });
            closeUpdateReport();
          }}
        />
      )}

      {confirm && chapter && (
        <div className="pub-modal-backdrop">
          <section className="pub-modal" role="dialog" aria-modal="true">
            <h2>Confirmar publicación</h2>
            <p>
              Confirmo que tengo autorización para publicar {work?.title},
              capítulo {chapter.number}, con {chapter.pages.length} páginas.
            </p>
            <ul
              aria-label="Validación previa de publicación"
              className="my-3 grid list-none gap-1.5 rounded-xl border border-white/10 bg-[#12111a] p-3 text-xs text-[#d6d0e6]"
            >
              <li>
                ✓ Páginas listas: <strong>{chapter.pages.length}</strong>
              </li>
              <li>
                {chapter.coverUrl
                  ? "✓ Portada propia del capítulo configurada"
                  : "• Sin portada propia (se usará la portada de la obra)"}
              </li>
              {chapter.pages.some((p) => Boolean(p.warning)) ? (
                <li className="text-amber-300">
                  ⚠ {chapter.pages.filter((p) => Boolean(p.warning)).length}{" "}
                  página(s) con advertencia (revisa duplicados o calidad)
                </li>
              ) : (
                <li className="text-emerald-300">
                  ✓ Sin advertencias en páginas
                </li>
              )}
              {chapter.scheduledAt && (
                <li className="text-amber-200">
                  • Este capítulo tenía una publicación programada; publicar
                  ahora la reemplazará.
                </li>
              )}
            </ul>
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
