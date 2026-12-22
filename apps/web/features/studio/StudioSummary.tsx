import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileClock,
  X,
} from "lucide-react";
import { type PublisherModel } from "./useStudio";

type FailedChapterItem = {
  workId: string;
  workTitle: string;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string | null;
  errorCode: string | null;
  errorDescription: string;
};

const ERROR_DESCRIPTIONS: Record<string, string> = {
  UPSTREAM: "No se pudo obtener el contenido desde la fuente externa.",
  INVALID: "El archivo o su formato no es válido.",
  LIMIT: "El capítulo supera el límite de tamaño o cantidad de páginas.",
  UNSUPPORTED: "El formato de archivo o imagen no es compatible.",
  REVOKED: "Se retiró el permiso de publicación.",
  NoSuchKey:
    "No se encontró el archivo almacenado para procesar este capítulo.",
  S3_EMPTY_BODY: "El archivo almacenado está vacío o incompleto.",
  PROCESSING_FAILED: "Ocurrió un fallo inesperado durante el procesamiento.",
};

function describeErrorCode(errorCode: string | null): string {
  if (!errorCode) {
    return "El procesamiento falló sin un código de error específico.";
  }
  return (
    ERROR_DESCRIPTIONS[errorCode] ??
    "No se pudo procesar el capítulo. Revisa el archivo y vuelve a intentarlo."
  );
}

export function StudioSummary({ model }: { model: PublisherModel }) {
  const { works, kpis } = model;
  const [errorsOpen, setErrorsOpen] = useState(false);

  const { queuedCount, failedItems } = useMemo(() => {
    let queued = 0;
    const failed: FailedChapterItem[] = [];

    for (const work of works) {
      for (const chapter of work.chapters) {
        if (
          chapter.job?.status === "QUEUED" ||
          chapter.job?.status === "RUNNING" ||
          chapter.revisionStatus === "PROCESSING"
        ) {
          queued += 1;
        }
        if (
          chapter.job?.status === "FAILED" ||
          chapter.revisionStatus === "FAILED"
        ) {
          const errorCode = chapter.job?.errorCode ?? null;
          failed.push({
            workId: work.id,
            workTitle: work.title,
            chapterId: chapter.id,
            chapterNumber: chapter.number,
            chapterTitle: chapter.title,
            errorCode,
            errorDescription: describeErrorCode(errorCode),
          });
        }
      }
    }

    return { queuedCount: queued, failedItems: failed };
  }, [works]);

  useEffect(() => {
    if (!errorsOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setErrorsOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [errorsOpen]);

  function handleOpenFailedChapter(item: FailedChapterItem) {
    setErrorsOpen(false);
    model.setWorkId(item.workId);
    model.setChapterId(item.chapterId);
    model.setPreview(false);
    model.setDraftPages(null);
    model.setUndoPages(null);
  }

  return (
    <>
      <div className="pub-kpis" aria-label="Resumen editorial">
        <article className="pub-kpi-card">
          <div className="pub-kpi-top">
            <span>Obras publicadas</span>
            <BookOpen size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.publishedWorks}</strong>
          <small>
            {works.length === 1
              ? "1 obra en catálogo"
              : `${works.length} obras en catálogo`}
          </small>
        </article>

        <article className="pub-kpi-card">
          <div className="pub-kpi-top">
            <span>Capítulos publicados</span>
            <CheckCircle2 size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.publishedChapters}</strong>
          <small>Disponibles para lectura</small>
        </article>

        <article className="pub-kpi-card">
          <div className="pub-kpi-top">
            <span>Borrador / revisión</span>
            <FileClock size={17} aria-hidden="true" />
          </div>
          <strong>{kpis.draftReviewChapters}</strong>
          <small>En edición o por publicar</small>
        </article>

        <article
          className={`pub-kpi-card${queuedCount > 0 ? " is-attention" : ""}`}
        >
          <div className="pub-kpi-top">
            <span>Trabajos en cola</span>
            <Activity size={17} aria-hidden="true" />
          </div>
          <strong>{queuedCount}</strong>
          <small>
            {queuedCount > 0 ? "Procesando o en espera" : "Cola vacía"}
          </small>
        </article>

        <button
          type="button"
          className={`pub-kpi-card is-clickable${
            failedItems.length > 0 ? " is-error" : ""
          }`}
          onClick={() => setErrorsOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={errorsOpen}
        >
          <div className="pub-kpi-top">
            <span>Con error</span>
            <AlertTriangle size={17} aria-hidden="true" />
          </div>
          <strong>{failedItems.length}</strong>
          <small>
            {failedItems.length > 0
              ? "Ver capítulos con error →"
              : "Sin errores activos"}
          </small>
        </button>
      </div>

      {errorsOpen && (
        <div
          className="pub-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setErrorsOpen(false);
            }
          }}
        >
          <section
            className="pub-modal pub-modal-work"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pub-errors-modal-title"
          >
            <div className="pub-modal-head">
              <div>
                <span className="pub-kicker">INCIDENCIAS DE PROCESAMIENTO</span>
                <h2 id="pub-errors-modal-title">Capítulos con error</h2>
              </div>
              <button
                type="button"
                className="pub-modal-close"
                aria-label="Cerrar capítulos con error"
                onClick={() => setErrorsOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="pub-form-scroll">
              {failedItems.length === 0 ? (
                <p className="pub-error-empty">
                  No hay capítulos con error en este momento.
                </p>
              ) : (
                <div className="pub-error-list">
                  {failedItems.map((item) => (
                    <button
                      key={`${item.workId}:${item.chapterId}`}
                      type="button"
                      className="pub-error-item"
                      onClick={() => handleOpenFailedChapter(item)}
                    >
                      <div className="pub-error-item-main">
                        <span className="pub-error-item-title">
                          {item.workTitle} · Cap. {item.chapterNumber}
                          {item.chapterTitle ? ` — ${item.chapterTitle}` : ""}
                        </span>
                        <span className="pub-error-item-desc">
                          {item.errorDescription}
                        </span>
                        {item.errorCode && (
                          <span className="pub-error-meta">
                            <code className="pub-error-code">
                              {item.errorCode}
                            </code>
                          </span>
                        )}
                      </div>
                      <span className="pub-error-action">
                        Ir al capítulo
                        <ArrowRight size={15} aria-hidden="true" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="pub-modal-actions">
              <button
                type="button"
                className="pub-ghost"
                onClick={() => setErrorsOpen(false)}
              >
                Cerrar
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
