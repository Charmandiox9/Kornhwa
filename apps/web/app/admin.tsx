"use client";

import {
  FormEvent,
  KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AccountUser } from "./account";
import "./admin.css";

type Role = "READER" | "PUBLISHER" | "ADMIN";
type AdminTab = "users" | "assignments" | "audit";

type AdminUser = {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  createdAt: string;
  roles: Role[];
  assignedWorkIds: string[];
};

type AdminWork = {
  id: string;
  title: string;
  type: string;
  status: string;
  downloadsEnabled: boolean;
  assignedUserIds: string[];
};

type AuditActor = {
  id: string;
  email: string;
  name: string;
};

type AuditEventItem = {
  id: string;
  action: string;
  subjectType: string;
  subjectId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: AuditActor | null;
};

type Props = {
  user: AccountUser | null;
};

const TABS: { id: AdminTab; label: string }[] = [
  { id: "users", label: "Usuarios y roles" },
  { id: "assignments", label: "Asignaciones" },
  { id: "audit", label: "Auditoría" },
];

const ROLE_LABELS: Record<string, string> = {
  READER: "Lector",
  PUBLISHER: "Publicador",
  ADMIN: "Administrador",
};

const WORK_TYPE_LABELS: Record<string, string> = {
  MANGA: "Manga",
  MANHWA: "Manhwa",
  MANHUA: "Manhua",
  COMIC: "Cómic",
};

const WORK_STATUS_LABELS: Record<string, string> = {
  ONGOING: "En curso",
  COMPLETED: "Terminada",
  HIATUS: "En pausa",
  CANCELLED: "Cancelada",
  DRAFT: "Borrador",
  PUBLISHED: "Publicada",
  WITHDRAWN: "Retirada",
};

const AUDIT_ACTION_LABELS: Record<string, string> = {
  ROLE_GRANTED: "Rol otorgado",
  ROLE_REVOKED: "Rol revocado",
  WORK_ASSIGNED: "Obra asignada",
  WORK_UNASSIGNED: "Asignación retirada",
  PROFILE_UPDATED: "Perfil actualizado",
  CHAPTER_DOWNLOADED: "Capítulo descargado",
  WORK_CREATED: "Obra creada",
  CHAPTER_CREATED: "Capítulo creado",
  REVISION_CREATED: "Revisión creada",
  IMPORT_QUEUED: "Importación en cola",
  CHAPTER_PUBLISHED: "Capítulo publicado",
  CHAPTER_WITHDRAWN: "Capítulo retirado",
  WORK_WITHDRAWN: "Obra retirada",
};

const SUBJECT_TYPE_LABELS: Record<string, string> = {
  USER: "Usuario",
  WORK: "Obra",
  CHAPTER: "Capítulo",
  REVISION: "Revisión",
};

const AUDIT_FILTER_OPTIONS = Object.entries(AUDIT_ACTION_LABELS);

const dateFormatter = new Intl.DateTimeFormat("es", {
  dateStyle: "short",
  timeStyle: "medium",
});

function formatRole(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

function formatDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : dateFormatter.format(parsed);
}

function formatMetadata(
  metadata: Record<string, unknown> | null,
  usersById: Map<string, AdminUser>,
): string {
  if (!metadata || Object.keys(metadata).length === 0) return "—";
  const parts: string[] = [];
  for (const [key, value] of Object.entries(metadata)) {
    if (key === "role" && typeof value === "string") {
      parts.push(`Rol: ${formatRole(value)}`);
    } else if (key === "userId" && typeof value === "string") {
      const target = usersById.get(value);
      parts.push(
        target
          ? `Usuario: ${target.name} (${target.email})`
          : `Usuario: ${value}`,
      );
    } else if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      parts.push(`${key}: ${String(value)}`);
    } else if (value !== null && value !== undefined) {
      parts.push(`${key}: ${JSON.stringify(value)}`);
    }
  }
  return parts.length > 0 ? parts.join(" · ") : "—";
}

async function adminRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-Kornhwa", "admin");
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`/api/admin${path}`, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => ({}))) as {
    message?: string;
  };
  if (!response.ok) {
    throw new Error(payload.message || "No se pudo completar la operación.");
  }
  return payload as T;
}

export default function Admin({ user }: Props) {
  const isAdmin = Boolean(user?.roles.includes("ADMIN"));
  const [activeTab, setActiveTab] = useState<AdminTab>("users");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [userSearch, setUserSearch] = useState("");

  const [works, setWorks] = useState<AdminWork[]>([]);
  const [worksLoading, setWorksLoading] = useState(false);
  const [worksError, setWorksError] = useState("");
  const [selectedWorkId, setSelectedWorkId] = useState("");
  const [assignUserId, setAssignUserId] = useState("");

  const [auditEvents, setAuditEvents] = useState<AuditEventItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("");

  const [actionBusyKey, setActionBusyKey] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  const usersById = useMemo(() => {
    const map = new Map<string, AdminUser>();
    for (const item of users) map.set(item.id, item);
    return map;
  }, [users]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError("");
    try {
      const data = await adminRequest<AdminUser[]>("/users");
      setUsers(data);
    } catch (caught) {
      setUsersError(
        caught instanceof Error
          ? caught.message
          : "No se pudieron cargar los usuarios.",
      );
    } finally {
      setUsersLoading(false);
    }
  }, []);

  const loadWorks = useCallback(async () => {
    setWorksLoading(true);
    setWorksError("");
    try {
      const data = await adminRequest<AdminWork[]>("/works");
      setWorks(data);
      setSelectedWorkId((current) =>
        current && data.some((work) => work.id === current)
          ? current
          : (data[0]?.id ?? ""),
      );
    } catch (caught) {
      setWorksError(
        caught instanceof Error
          ? caught.message
          : "No se pudieron cargar las obras.",
      );
    } finally {
      setWorksLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async (actionFilter: string) => {
    setAuditLoading(true);
    setAuditError("");
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (actionFilter) params.set("action", actionFilter);
      const data = await adminRequest<AuditEventItem[]>(
        `/audit?${params.toString()}`,
      );
      setAuditEvents(data);
    } catch (caught) {
      setAuditError(
        caught instanceof Error
          ? caught.message
          : "No se pudo cargar la auditoría.",
      );
    } finally {
      setAuditLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void loadUsers();
    void loadWorks();
  }, [isAdmin, loadUsers, loadWorks]);

  useEffect(() => {
    if (!isAdmin || activeTab !== "audit") return;
    void loadAudit(auditActionFilter);
  }, [isAdmin, activeTab, auditActionFilter, loadAudit]);

  const filteredUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase();
    if (!query) return users;
    return users.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.email.toLowerCase().includes(query),
    );
  }, [users, userSearch]);

  const selectedWork = useMemo(
    () => works.find((work) => work.id === selectedWorkId) ?? null,
    [works, selectedWorkId],
  );

  const availableAssignees = useMemo(() => {
    if (!selectedWork) return [];
    const assigned = new Set(selectedWork.assignedUserIds);
    return users.filter((item) => !assigned.has(item.id));
  }, [selectedWork, users]);

  useEffect(() => {
    setAssignUserId((current) =>
      current && availableAssignees.some((item) => item.id === current)
        ? current
        : (availableAssignees[0]?.id ?? ""),
    );
  }, [availableAssignees]);

  function clearFeedback() {
    setNotice("");
    setActionError("");
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex = index;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    setActiveTab(TABS[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  }

  async function toggleRole(
    target: AdminUser,
    role: "PUBLISHER" | "ADMIN",
    grant: boolean,
  ) {
    if (!user) return;
    if (!grant && role === "ADMIN" && target.id === user.id) return;
    clearFeedback();
    const key = `role:${target.id}:${role}`;
    setActionBusyKey(key);
    try {
      const result = grant
        ? await adminRequest<{ userId: string; roles: Role[] }>(
            `/users/${encodeURIComponent(target.id)}/roles`,
            {
              method: "POST",
              body: JSON.stringify({ role }),
            },
          )
        : await adminRequest<{ userId: string; roles: Role[] }>(
            `/users/${encodeURIComponent(target.id)}/roles/${encodeURIComponent(role)}`,
            {
              method: "DELETE",
            },
          );
      setUsers((prev) =>
        prev.map((item) =>
          item.id === result.userId ? { ...item, roles: result.roles } : item,
        ),
      );
      setNotice(
        grant
          ? `Rol ${formatRole(role)} otorgado a ${target.name}.`
          : `Rol ${formatRole(role)} revocado a ${target.name}.`,
      );
    } catch (caught) {
      setActionError(
        caught instanceof Error
          ? caught.message
          : "No se pudo actualizar el rol.",
      );
    } finally {
      setActionBusyKey("");
    }
  }

  async function assignUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedWork || !assignUserId) return;
    clearFeedback();
    const key = `assign:${selectedWork.id}:${assignUserId}`;
    setActionBusyKey(key);
    try {
      const result = await adminRequest<{
        workId: string;
        assignedUserIds: string[];
      }>(`/works/${encodeURIComponent(selectedWork.id)}/assignments`, {
        method: "POST",
        body: JSON.stringify({ userId: assignUserId }),
      });
      setWorks((prev) =>
        prev.map((work) =>
          work.id === result.workId
            ? { ...work, assignedUserIds: result.assignedUserIds }
            : work,
        ),
      );
      setUsers((prev) =>
        prev.map((item) =>
          item.id === assignUserId &&
          !item.assignedWorkIds.includes(result.workId)
            ? {
                ...item,
                assignedWorkIds: [...item.assignedWorkIds, result.workId],
              }
            : item,
        ),
      );
      const assignedTarget = usersById.get(assignUserId);
      setNotice(
        `Usuario ${assignedTarget ? assignedTarget.name : assignUserId} asignado a «${selectedWork.title}».`,
      );
    } catch (caught) {
      setActionError(
        caught instanceof Error
          ? caught.message
          : "No se pudo asignar el usuario.",
      );
    } finally {
      setActionBusyKey("");
    }
  }

  async function unassignUser(workId: string, targetUserId: string) {
    clearFeedback();
    const key = `unassign:${workId}:${targetUserId}`;
    setActionBusyKey(key);
    try {
      const result = await adminRequest<{
        workId: string;
        assignedUserIds: string[];
      }>(
        `/works/${encodeURIComponent(workId)}/assignments/${encodeURIComponent(targetUserId)}`,
        {
          method: "DELETE",
        },
      );
      setWorks((prev) =>
        prev.map((work) =>
          work.id === result.workId
            ? { ...work, assignedUserIds: result.assignedUserIds }
            : work,
        ),
      );
      setUsers((prev) =>
        prev.map((item) =>
          item.id === targetUserId
            ? {
                ...item,
                assignedWorkIds: item.assignedWorkIds.filter(
                  (id) => id !== result.workId,
                ),
              }
            : item,
        ),
      );
      const removedTarget = usersById.get(targetUserId);
      setNotice(
        `Asignación de ${removedTarget ? removedTarget.name : targetUserId} retirada.`,
      );
    } catch (caught) {
      setActionError(
        caught instanceof Error
          ? caught.message
          : "No se pudo retirar la asignación.",
      );
    } finally {
      setActionBusyKey("");
    }
  }

  if (!isAdmin) {
    return (
      <section className="admin" aria-labelledby="admin-restricted-title">
        <div className="admin-restricted">
          <span className="admin-eyebrow">ADMINISTRACIÓN</span>
          <h1 id="admin-restricted-title">Acceso restringido</h1>
          <p>
            {user
              ? "Esta sección solo está disponible para cuentas con rol de Administrador."
              : "Inicia sesión con una cuenta de administrador para acceder al panel."}
          </p>
          <a
            className="admin-btn-primary"
            href={user ? "/perfil" : "/ingresar"}
          >
            {user ? "Volver a mi perfil" : "Iniciar sesión"}
          </a>
        </div>
      </section>
    );
  }

  return (
    <section className="admin" aria-labelledby="admin-title">
      <header className="admin-header">
        <div className="admin-header-copy">
          <span className="admin-eyebrow">KORNHWA · ADMINISTRACIÓN</span>
          <h1 id="admin-title">Panel de administración</h1>
          <p className="admin-subtitle">
            Gestiona roles de acceso, asignaciones de obras y registro de
            auditoría.
          </p>
        </div>
        <a className="admin-btn-secondary" href="/perfil">
          Volver al perfil
        </a>
      </header>

      <div
        className="admin-tabs"
        role="tablist"
        aria-label="Secciones de administración"
      >
        {TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`admin-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`admin-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className="admin-tab"
              onClick={() => {
                clearFeedback();
                setActiveTab(tab.id);
              }}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {actionError && (
        <p className="admin-alert" role="alert">
          {actionError}
        </p>
      )}
      {notice && (
        <p className="admin-success" role="status">
          {notice}
        </p>
      )}

      {activeTab === "users" && (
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
                const publisherBusy =
                  actionBusyKey === `role:${item.id}:PUBLISHER`;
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
                          hasPublisher
                            ? "admin-btn-danger"
                            : "admin-btn-secondary"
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
                        onClick={() =>
                          void toggleRole(item, "ADMIN", !hasAdmin)
                        }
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
      )}

      {activeTab === "assignments" && (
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
                Asigna publicadores o usuarios autorizados para gestionar cada
                obra.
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
                    <p className="admin-card-title">{selectedWork.title}</p>
                    <div className="admin-badges">
                      <span className="admin-badge admin-badge-muted">
                        {WORK_TYPE_LABELS[selectedWork.type] ??
                          selectedWork.type}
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
                      {actionBusyKey ===
                      `assign:${selectedWork.id}:${assignUserId}`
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
      )}

      {activeTab === "audit" && (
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
            <div className="admin-table-wrap">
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
      )}
    </section>
  );
}
