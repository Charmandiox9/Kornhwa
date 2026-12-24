"use client";
import { useEffect } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, X } from "lucide-react";
import { IMPORT_SOURCE_LABELS } from "./presentation";
import type { WorksRefreshReport } from "./types";

export function UpdateReportModal({
  report,
  onClose,
}: {
  report: WorksRefreshReport;
  onClose: () => void;
}) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const updatedCount = report.updated.length;
  const issueCount = report.skipped.length + report.errors.length;
  const allUpToDate =
    report.checked > 0 &&
    updatedCount === 0 &&
    report.skipped.length === 0 &&
    report.errors.length === 0;

  return (
    <div className="pub-modal-backdrop">
      <section
        className="pub-modal pub-modal-work pub-import-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pub-refresh-title"
      >
        <div className="pub-modal-head">
          <div>
            <span className="pub-kicker">ACTUALIZACIÓN · FUENTES</span>
            <h2 id="pub-refresh-title">Resultado de la actualización</h2>
          </div>
          <button
            type="button"
            className="pub-modal-close"
            aria-label="Cerrar reporte de actualización"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="pub-form-scroll pub-import-scroll">
          {report.checked === 0 ? (
            <div className="pub-import-state is-empty">
              <RefreshCw size={24} aria-hidden="true" />
              <strong>No hay obras activas para actualizar</strong>
              <span>
                Cuando tengas obras en el Estudio importadas de una fuente o
                creadas con el mismo título que en ManhwaWeb, podrás traer aquí
                sus capítulos nuevos.
              </span>
            </div>
          ) : (
            <>
              <div className="pub-import-report-summary">
                <CheckCircle2 size={20} aria-hidden="true" />
                <div>
                  <strong>
                    Se revisaron {report.checked}{" "}
                    {report.checked === 1 ? "obra" : "obras"}: {updatedCount}{" "}
                    {updatedCount === 1 ? "actualizada" : "actualizadas"} y{" "}
                    {report.upToDate} al día.
                  </strong>
                  {report.chaptersQueued > 0 && (
                    <span>
                      {report.chaptersQueued}{" "}
                      {report.chaptersQueued === 1
                        ? "capítulo nuevo en cola de procesamiento"
                        : "capítulos nuevos en cola de procesamiento"}
                      .
                    </span>
                  )}
                  {issueCount > 0 && (
                    <span>
                      {report.skipped.length} sin coincidencia y{" "}
                      {report.errors.length} con error.
                    </span>
                  )}
                </div>
              </div>

              {allUpToDate && (
                <p className="pub-import-note">
                  Todo está al día: no se encontraron capítulos nuevos en tus
                  fuentes para tus obras.
                </p>
              )}

              {report.updated.length > 0 && (
                <section className="pub-import-report-section">
                  <h3>Obras actualizadas</h3>
                  <ul className="pub-import-report-list">
                    {report.updated.map((item) => (
                      <li className="pub-import-report-item" key={item.workId}>
                        <div className="pub-import-report-head">
                          <strong>{item.title}</strong>
                          <span className="pub-import-report-tags">
                            {item.source && (
                              <span className="pub-status">
                                {IMPORT_SOURCE_LABELS[item.source] ??
                                  item.source}
                              </span>
                            )}
                            <span className="pub-status pub-status-accent">
                              {item.matchedBy === "source"
                                ? "Importada"
                                : "Coincidencia por título"}
                            </span>
                          </span>
                        </div>
                        <div className="pub-import-added">
                          <span>Capítulos nuevos:</span>
                          {item.addedChapters.map((chapter) => (
                            <span
                              className="pub-status is-ongoing"
                              key={chapter}
                            >
                              Cap. {chapter}
                            </span>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {report.skipped.length > 0 && (
                <section className="pub-import-report-section">
                  <h3>Obras omitidas</h3>
                  <ul className="pub-import-report-list">
                    {report.skipped.map((item) => (
                      <li
                        className="pub-import-report-item is-skipped"
                        key={item.workId}
                      >
                        <strong>{item.title}</strong>
                        <span>{item.reason}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {report.errors.length > 0 && (
                <section className="pub-import-report-section">
                  <h3>Obras con error</h3>
                  <ul className="pub-import-report-list">
                    {report.errors.map((item) => (
                      <li
                        className="pub-import-report-item is-error"
                        key={item.workId}
                      >
                        <strong>
                          <AlertTriangle size={14} aria-hidden="true" />
                          {item.title}
                        </strong>
                        <span>{item.reason}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>

        <div className="pub-modal-actions">
          <button type="button" className="pub-primary" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </section>
    </div>
  );
}
