import { useState } from "react";
import { Star } from "lucide-react";
import { sileo } from "sileo";
import { fetchJson } from "@/lib/http";
import {
  WORK_TYPE_LABELS,
  WORK_STATUS_LABELS,
  formatRole,
} from "./presentation";
import { type AdminModel } from "./useAdmin";

export function AssignmentsPanel({ model }: { model: AdminModel }) {
  const {
    usersLoading,
    usersError,
    works,
    worksLoading,
    worksError,
    selectedWorkId,
    setSelectedWorkId,
    assignUserId,
    setAssignUserId,
    actionBusyKey,
    usersById,
    loadUsers,
    loadWorks,
    selectedWork,
    availableAssignees,
    clearFeedback,
    assignUser,
    unassignUser,
  } = model;
  const [togglingFeatured, setTogglingFeatured] = useState(false);

  async function toggleFeatured(workId: string, currentFeatured: boolean) {
    setTogglingFeatured(true);
    try {
      const next = !currentFeatured;
      await fetchJson<{ id: string; featured: boolean }>(
        `/api/admin/works/${encodeURIComponent(workId)}/featured`,
        {
          method: "PATCH",
          headers: { "x-kornhwa": "admin" },
          body: JSON.stringify({ featured: next }),
        },
      );
      sileo.success({
        title: next
          ? "Obra destacada en el inicio"
          : "Obra quitada de destacados",
      });
      await loadWorks();
    } catch (err: unknown) {
      sileo.error({
        title:
          err instanceof Error
            ? err.message
            : "No se pudo actualizar el estado destacado.",
      });
    } finally {
      setTogglingFeatured(false);
    }
  }

  return (
    <div
      className="admin-panel"
      role="tabpanel"
      id="admin-panel-assignments"
      aria-labelledby="admin-tab-assignments"
    >
      <div className="admin-panel-head">
        <div>
          <h2>Asignaciones</h2>
          <p className="admin-panel-desc">
            Asigna publicadores o usuarios autorizados para gestionar cada obra.
          </p>
        </div>
        <button
          type="button"
          className="admin-btn-secondary"
          disabled={worksLoading || usersLoading}
          onClick={() => {
            void loadWorks();
            void loadUsers();
          }}
        >
          {worksLoading || usersLoading ? "Actualizando…" : "Actualizar"}
        </button>
      </div>

      {worksError || usersError ? (
        <div className="admin-alert" role="alert">
          <span>{worksError || usersError}</span>
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => {
              void loadWorks();
              void loadUsers();
            }}
          >
            Reintentar
          </button>
        </div>
      ) : (worksLoading || usersLoading) && works.length === 0 ? (
        <p className="admin-state" role="status">
          Cargando obras y usuarios…
        </p>
      ) : works.length === 0 ? (
        <p className="admin-state">No hay obras registradas.</p>
      ) : (
        <>
          <div className="admin-toolbar">
            <label className="admin-field">
              Obra
              <select
                value={selectedWorkId}
                onChange={(e) => {
                  clearFeedback();
                  setSelectedWorkId(e.target.value);
                }}
              >
                {works.map((work) => (
                  <option key={work.id} value={work.id}>
                    {work.title} (
                    {WORK_STATUS_LABELS[work.status] ?? work.status})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {selectedWork && (
            <>
              <div className="admin-work-summary">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="admin-card-title">{selectedWork.title}</p>
                  <button
                    type="button"
                    className={
                      selectedWork.featured
                        ? "admin-btn-primary"
                        : "admin-btn-secondary"
                    }
                    aria-pressed={Boolean(selectedWork.featured)}
                    disabled={togglingFeatured}
                    onClick={() =>
                      void toggleFeatured(
                        selectedWork.id,
                        Boolean(selectedWork.featured),
                      )
                    }
                  >
                    <Star
                      size={15}
                      fill={selectedWork.featured ? "currentColor" : "none"}
                    />
                    {togglingFeatured
                      ? "Guardando…"
                      : selectedWork.featured
                        ? "Destacada en inicio"
                        : "Destacar en inicio"}
                  </button>
                </div>
                <div className="admin-badges">
                  <span className="admin-badge admin-badge-muted">
                    {WORK_TYPE_LABELS[selectedWork.type] ?? selectedWork.type}
                  </span>
                  <span className="admin-badge">
                    {WORK_STATUS_LABELS[selectedWork.status] ??
                      selectedWork.status}
                  </span>
                  <span className="admin-badge admin-badge-muted">
                    {selectedWork.downloadsEnabled
                      ? "Descargas activas"
                      : "Descargas deshabilitadas"}
                  </span>
                </div>
              </div>

              <form className="admin-assign-form" onSubmit={assignUser}>
                <label className="admin-field">
                  Asignar usuario a esta obra
                  <select
                    value={assignUserId}
                    disabled={availableAssignees.length === 0}
                    onChange={(e) => setAssignUserId(e.target.value)}
                  >
                    {availableAssignees.length === 0 ? (
                      <option value="">
                        Todos los usuarios ya están asignados
                      </option>
                    ) : (
                      availableAssignees.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} ({item.email}) ·{" "}
                          {item.roles.length
                            ? item.roles.map(formatRole).join(", ")
                            : "Lector"}
                        </option>
                      ))
                    )}
                  </select>
                </label>
                <button
                  type="submit"
                  className="admin-btn-primary"
                  disabled={
                    !assignUserId ||
                    availableAssignees.length === 0 ||
                    actionBusyKey ===
                      `assign:${selectedWork.id}:${assignUserId}`
                  }
                >
                  {actionBusyKey === `assign:${selectedWork.id}:${assignUserId}`
                    ? "Asignando…"
                    : "Asignar"}
                </button>
              </form>

              {selectedWork.assignedUserIds.length === 0 ? (
                <p className="admin-state">
                  Esta obra no tiene usuarios asignados.
                </p>
              ) : (
                <ul className="admin-list">
                  {selectedWork.assignedUserIds.map((assignedId) => {
                    const assignedUser = usersById.get(assignedId);
                    const busyKey = `unassign:${selectedWork.id}:${assignedId}`;
                    const busy = actionBusyKey === busyKey;
                    const roleText = assignedUser?.roles.length
                      ? assignedUser.roles.map(formatRole).join(", ")
                      : "Lector";
                    return (
                      <li key={assignedId} className="admin-card">
                        <div className="admin-card-main">
                          <p className="admin-card-title">
                            {assignedUser ? assignedUser.name : assignedId}
                          </p>
                          <p className="admin-card-meta">
                            {assignedUser
                              ? `${assignedUser.email} · ${roleText}`
                              : "Usuario asignado"}
                          </p>
                        </div>
                        <div className="admin-card-actions">
                          <button
                            type="button"
                            className="admin-btn-danger"
                            aria-label={`Quitar asignación de ${
                              assignedUser ? assignedUser.name : assignedId
                            }`}
                            disabled={busy}
                            onClick={() =>
                              void unassignUser(selectedWork.id, assignedId)
                            }
                          >
                            {busy ? "Quitando…" : "Quitar"}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
