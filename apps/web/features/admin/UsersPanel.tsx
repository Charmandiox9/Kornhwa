import { formatRole } from "./presentation";
import { type AdminModel } from "./useAdmin";

export function UsersPanel({ model }: { model: AdminModel }) {
  const {
    users,
    usersLoading,
    usersError,
    userSearch,
    setUserSearch,
    actionBusyKey,
    loadUsers,
    filteredUsers,
    toggleRole,
    user,
  } = model;
  return (
    <div
      className="admin-panel"
      role="tabpanel"
      id="admin-panel-users"
      aria-labelledby="admin-tab-users"
    >
      <div className="admin-panel-head">
        <div>
          <h2>Usuarios y roles</h2>
          <p className="admin-panel-desc">
            Otorga o revoca permisos de Publicador y Administrador.
          </p>
        </div>
        <button
          type="button"
          className="admin-btn-secondary"
          disabled={usersLoading}
          onClick={() => void loadUsers()}
        >
          {usersLoading ? "Actualizando…" : "Actualizar"}
        </button>
      </div>

      <div className="admin-toolbar">
        <label className="admin-field">
          Buscar usuario
          <input
            type="search"
            placeholder="Filtrar por nombre o correo…"
            value={userSearch}
            onChange={(e) => setUserSearch(e.target.value)}
          />
        </label>
      </div>

      {usersError ? (
        <div className="admin-alert" role="alert">
          <span>{usersError}</span>
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => void loadUsers()}
          >
            Reintentar
          </button>
        </div>
      ) : usersLoading && users.length === 0 ? (
        <p className="admin-state" role="status">
          Cargando usuarios…
        </p>
      ) : filteredUsers.length === 0 ? (
        <p className="admin-state">
          {users.length === 0
            ? "No hay usuarios registrados."
            : "Ningún usuario coincide con la búsqueda."}
        </p>
      ) : (
        <ul className="admin-list">
          {filteredUsers.map((item) => {
            const isSelf = item.id === user?.id;
            const hasPublisher = item.roles.includes("PUBLISHER");
            const hasAdmin = item.roles.includes("ADMIN");
            const visibleRoles = item.roles.length
              ? item.roles.map(formatRole)
              : ["Lector"];
            const publisherBusy = actionBusyKey === `role:${item.id}:PUBLISHER`;
            const adminBusy = actionBusyKey === `role:${item.id}:ADMIN`;

            return (
              <li key={item.id} className="admin-card">
                <div className="admin-card-main">
                  <p className="admin-card-title">
                    {item.name}
                    {isSelf ? " (tú)" : ""}
                  </p>
                  <p className="admin-card-meta">
                    {item.email} · {item.assignedWorkIds.length}{" "}
                    {item.assignedWorkIds.length === 1
                      ? "obra asignada"
                      : "obras asignadas"}
                  </p>
                  <div className="admin-badges">
                    {visibleRoles.map((roleLabel) => (
                      <span key={roleLabel} className="admin-badge">
                        {roleLabel}
                      </span>
                    ))}
                    <span
                      className={
                        item.emailVerified
                          ? "admin-badge admin-badge-muted"
                          : "admin-badge admin-badge-warn"
                      }
                    >
                      {item.emailVerified ? "Verificado" : "Sin verificar"}
                    </span>
                  </div>
                </div>

                <div className="admin-card-actions">
                  <button
                    type="button"
                    className={
                      hasPublisher ? "admin-btn-danger" : "admin-btn-secondary"
                    }
                    aria-label={`${
                      hasPublisher ? "Quitar" : "Otorgar"
                    } rol Publicador a ${item.name}`}
                    disabled={publisherBusy}
                    onClick={() =>
                      void toggleRole(item, "PUBLISHER", !hasPublisher)
                    }
                  >
                    {publisherBusy
                      ? "Guardando…"
                      : hasPublisher
                        ? "Quitar Publicador"
                        : "Otorgar Publicador"}
                  </button>
                  <button
                    type="button"
                    className={
                      hasAdmin ? "admin-btn-danger" : "admin-btn-primary"
                    }
                    aria-label={`${
                      hasAdmin ? "Quitar" : "Otorgar"
                    } rol Administrador a ${item.name}`}
                    title={
                      hasAdmin && isSelf
                        ? "No puedes quitarte tu propio rol de administrador."
                        : undefined
                    }
                    disabled={adminBusy || (hasAdmin && isSelf)}
                    onClick={() => void toggleRole(item, "ADMIN", !hasAdmin)}
                  >
                    {adminBusy
                      ? "Guardando…"
                      : hasAdmin
                        ? "Quitar Administrador"
                        : "Otorgar Administrador"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
