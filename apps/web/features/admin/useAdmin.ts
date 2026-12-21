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
import {
  Role,
  AdminTab,
  AdminUser,
  AdminWork,
  AuditEventItem,
  Props,
} from "./types";
import { TABS, formatRole } from "./presentation";
import { adminRequest } from "./api";

export function useAdmin({ user }: Props) {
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

  return {
    isAdmin,
    activeTab,
    setActiveTab,
    tabRefs,
    users,
    usersLoading,
    usersError,
    userSearch,
    setUserSearch,
    works,
    worksLoading,
    worksError,
    selectedWorkId,
    setSelectedWorkId,
    assignUserId,
    setAssignUserId,
    auditEvents,
    auditLoading,
    auditError,
    auditActionFilter,
    setAuditActionFilter,
    actionBusyKey,
    notice,
    actionError,
    usersById,
    loadUsers,
    loadWorks,
    loadAudit,
    filteredUsers,
    selectedWork,
    availableAssignees,
    clearFeedback,
    handleTabKeyDown,
    toggleRole,
    assignUser,
    unassignUser,
    user,
  };
}
export type AdminModel = ReturnType<typeof useAdmin>;
