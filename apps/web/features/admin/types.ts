import { type AccountUser } from "@/features/account/Account";

export type Role = "READER" | "PUBLISHER" | "ADMIN";
export type AdminTab = "users" | "assignments" | "audit" | "overview" | "notes";

export type AdminNoteKind = "NOTE" | "PENDING_IMPORT";
export type AdminNoteStatus = "PENDING" | "DONE";
export type AdminNoteEffectiveStatus = "PENDING" | "DONE" | "IMPORTED";

export type AdminNote = {
  id: string;
  kind: AdminNoteKind;
  status: AdminNoteStatus;
  effectiveStatus: AdminNoteEffectiveStatus;
  title: string;
  content: string | null;
  linkUrl: string | null;
  source: string | null;
  sourceId: string | null;
  coverUrl: string | null;
  workType: string | null;
  importedWork: { id: string; title: string } | null;
  authorName: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  createdAt: string;
  roles: Role[];
  assignedWorkIds: string[];
};

export type AdminWork = {
  id: string;
  title: string;
  type: string;
  status: string;
  downloadsEnabled: boolean;
  featured?: boolean;
  assignedUserIds: string[];
};

export type AuditActor = {
  id: string;
  email: string;
  name: string;
};

export type AuditEventItem = {
  id: string;
  action: string;
  subjectType: string;
  subjectId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: AuditActor | null;
};

export type Props = {
  user: AccountUser | null;
};
