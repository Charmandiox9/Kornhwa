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

export type AdminNoteKind = "NOTE" | "PENDING_IMPORT";
export type AdminNoteStatus = "PENDING" | "DONE";
export type AdminNoteEffectiveStatus = AdminNoteStatus | "IMPORTED";

export type AdminNoteDto = {
  id: string;
  kind: AdminNoteKind;
  status: AdminNoteStatus;
  effectiveStatus: AdminNoteEffectiveStatus;
  title: string;
  content: string;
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

export type CreateAdminNoteDto =
  | {
      kind?: unknown;
      title?: unknown;
      content?: unknown;
      linkUrl?: unknown;
      source?: unknown;
      sourceId?: unknown;
      coverUrl?: unknown;
      workType?: unknown;
    }
  | undefined;

export type UpdateAdminNoteDto =
  | {
      title?: unknown;
      content?: unknown;
      linkUrl?: unknown;
      status?: unknown;
    }
  | undefined;

export type AdminStorageOrphanSampleDto = {
  key: string;
  size: number;
  lastModified: string;
};

export type AdminStorageOrphansReportDto = {
  bucket: string;
  graceHours: number;
  graceCutoff: string;
  prefix: string;
  totalObjects: number;
  totalBytes: number;
  referencedCount: number;
  orphanCount: number;
  orphanBytes: number;
  sample: AdminStorageOrphanSampleDto[];
  nextCursor: string | null;
  hasMore: boolean;
  scannedPages: number;
  deletedCount?: number;
  failedCount?: number;
};

export type CleanupStorageOrphansDto = {
  confirm?: unknown;
  graceHours?: unknown;
  prefix?: unknown;
  cursor?: unknown;
  maxPages?: unknown;
};
