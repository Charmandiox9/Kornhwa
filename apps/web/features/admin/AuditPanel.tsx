import {
  AUDIT_ACTION_LABELS,
  SUBJECT_TYPE_LABELS,
  AUDIT_FILTER_OPTIONS,
  formatDate,
  formatMetadata,
} from "./presentation";
import { type AdminModel } from "./useAdmin";

export function AuditPanel({ model }: { model: AdminModel }) {
  const {
    auditEvents,
    auditLoading,
    auditError,
    auditActionFilter,
    setAuditActionFilter,
    usersById,
    loadAudit,
  } = model;
  return (
    <div
      className="admin-panel"
      role="tabpanel"
      id="admin-panel-audit"
      aria-labelledby="admin-tab-audit"
    >
      <div className="admin-panel-head">
        <div>
          <h2>Auditoría</h2>
          <p className="admin-panel-desc">
            Últimos 50 eventos registrados en la plataforma.
          </p>
        </div>
        <button
          type="button"
          className="admin-btn-secondary"
          disabled={auditLoading}
          onClick={() => void loadAudit(auditActionFilter)}
        >
          {auditLoading ? "Actualizando…" : "Actualizar"}
        </button>
      </div>

      <div className="admin-toolbar">
        <label className="admin-field">
          Filtrar por acción
          <select
            value={auditActionFilter}
            onChange={(e) => setAuditActionFilter(e.target.value)}
          >
            <option value="">Todas las acciones</option>
            {AUDIT_FILTER_OPTIONS.map(([code, label]) => (
              <option key={code} value={code}>
                {label} ({code})
              </option>
            ))}
          </select>
        </label>
      </div>

      {auditError ? (
        <div className="admin-alert" role="alert">
          <span>{auditError}</span>
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => void loadAudit(auditActionFilter)}
          >
            Reintentar
          </button>
        </div>
      ) : auditLoading && auditEvents.length === 0 ? (
        <p className="admin-state" role="status">
          Cargando auditoría…
        </p>
      ) : auditEvents.length === 0 ? (
        <p className="admin-state">
          {auditActionFilter
            ? "No hay eventos de auditoría para la acción seleccionada."
            : "No hay eventos de auditoría registrados."}
        </p>
      ) : (
        <div className="admin-table-wrap w-full min-w-0">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Actor</th>
                <th scope="col">Acción</th>
                <th scope="col">Sujeto</th>
                <th scope="col">Metadatos</th>
              </tr>
            </thead>
            <tbody>
              {auditEvents.map((eventItem) => {
                const actionLabel =
                  AUDIT_ACTION_LABELS[eventItem.action] ?? eventItem.action;
                const subjectLabel =
                  SUBJECT_TYPE_LABELS[eventItem.subjectType] ??
                  eventItem.subjectType;
                return (
                  <tr key={eventItem.id}>
                    <td data-label="Fecha">
                      {formatDate(eventItem.createdAt)}
                    </td>
                    <td data-label="Actor">
                      {eventItem.actor ? (
                        <>
                          <span>{eventItem.actor.name}</span>
                          <span className="admin-subtext">
                            {eventItem.actor.email}
                          </span>
                        </>
                      ) : (
                        <span>Sistema</span>
                      )}
                    </td>
                    <td data-label="Acción">
                      <span>{actionLabel}</span>
                      {actionLabel !== eventItem.action && (
                        <span className="admin-subtext">
                          {eventItem.action}
                        </span>
                      )}
                    </td>
                    <td data-label="Sujeto">
                      <span>{subjectLabel}</span>
                      <span className="admin-subtext">
                        {eventItem.subjectId}
                      </span>
                    </td>
                    <td data-label="Metadatos">
                      {formatMetadata(eventItem.metadata, usersById)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
