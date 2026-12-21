export type AdminAssignableRole = "PUBLISHER" | "ADMIN";
export type RoleName = "READER" | AdminAssignableRole;

export type AdminUserDto = {
  id: string;
  email: string;
  name: string | null;
  emailVerified: boolean;
  createdAt: string;
  roles: RoleName[];
  assignedWorkIds: string[];
};

export type AdminWorkDto = {
  id: string;
  title: string;
  type: string;
  status: string;
  downloadsEnabled: boolean;
  featured: boolean;
  assignedUserIds: string[];
};

export type AdminAuditDto = {
  id: string;
  action: string;
  subjectType: string;
  subjectId: string | null;
  metadata: unknown;
  createdAt: string;
  actor: { id: string; email: string; name: string | null } | null;
};

export type GrantRoleDto = { role?: unknown } | undefined;

export type AssignWorkDto = { userId?: unknown } | undefined;
