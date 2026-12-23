import { AdminTab, AdminUser } from "./types";

export const TABS: { id: AdminTab; label: string }[] = [
  { id: "users", label: "Usuarios y roles" },
  { id: "assignments", label: "Asignaciones" },
  { id: "audit", label: "Auditoría" },
  { id: "overview", label: "Métricas y cola" },
  { id: "notes", label: "Notas y pendientes" },
];

export const ROLE_LABELS: Record<string, string> = {
  READER: "Lector",
  PUBLISHER: "Publicador",
  ADMIN: "Administrador",
};

export const WORK_TYPE_LABELS: Record<string, string> = {
  MANGA: "Manga",
  MANHWA: "Manhwa",
  MANHUA: "Manhua",
  COMIC: "Cómic",
};

export const WORK_STATUS_LABELS: Record<string, string> = {
  ONGOING: "En curso",
  COMPLETED: "Terminada",
  HIATUS: "En pausa",
  CANCELLED: "Cancelada",
  DRAFT: "Borrador",
  PUBLISHED: "Publicada",
  WITHDRAWN: "Retirada",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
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
  WORK_FEATURED: "Obra destacada",
  WORK_UNFEATURED: "Obra quitada de destacados",
};

export const SUBJECT_TYPE_LABELS: Record<string, string> = {
  USER: "Usuario",
  WORK: "Obra",
  CHAPTER: "Capítulo",
  REVISION: "Revisión",
};

export const AUDIT_FILTER_OPTIONS = Object.entries(AUDIT_ACTION_LABELS);

export const dateFormatter = new Intl.DateTimeFormat("es", {
  dateStyle: "short",
  timeStyle: "medium",
});

export function formatRole(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

export function formatDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : dateFormatter.format(parsed);
}

export function formatMetadata(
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
