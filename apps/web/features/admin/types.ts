import { type AccountUser } from "@/features/account/Account";

export type Role = "READER" | "PUBLISHER" | "ADMIN";
export type AdminTab = "users" | "assignments" | "audit" | "overview";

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
