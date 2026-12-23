import {
  AdminAssignableRole,
  RoleName,
  AdminUserDto,
  AdminWorkDto,
  AdminAuditDto,
  AdminNoteDto,
  AdminNoteEffectiveStatus,
  AdminNoteKind,
  AdminNoteStatus,
  GrantRoleDto,
  AssignWorkDto,
  CreateAdminNoteDto,
  UpdateAdminNoteDto,
  AdminStorageOrphanSampleDto,
  AdminStorageOrphansReportDto,
  CleanupStorageOrphansDto,
} from "./admin.dto";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import Redis from "ioredis";
import {
  Bucket,
  checkBucket,
  storage,
} from "../../infrastructure/storage/object-storage";
import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { CacheService } from "../../infrastructure/cache/cache.service";

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const ASSIGNABLE_ROLES = new Set<AdminAssignableRole>(["PUBLISHER", "ADMIN"]);
const NOTE_KINDS = new Set<AdminNoteKind>(["NOTE", "PENDING_IMPORT"]);
const NOTE_STATUSES = new Set<AdminNoteStatus>(["PENDING", "DONE"]);
const NOTE_EFFECTIVE_STATUSES = new Set<AdminNoteEffectiveStatus>([
  "PENDING",
  "DONE",
  "IMPORTED",
]);
const ALLOWED_ORPHAN_PREFIXES = new Set([
  "",
  "originals/",
  "revisions/",
  "covers/",
]);
const ORPHAN_SAMPLE_LIMIT = 30;
const DELETE_ORPHANS_BATCH_SIZE = 1000;
const DELETE_ORPHANS_FALLBACK_CONCURRENCY = 12;
const REFERENCED_KEYS_CACHE_TTL_MS = 60_000;
const DEFAULT_ORPHAN_MAX_PAGES = 12;
const MIN_ORPHAN_MAX_PAGES = 1;
const MAX_ORPHAN_MAX_PAGES = 50;

function normalizeMaxPages(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "") {
    return DEFAULT_ORPHAN_MAX_PAGES;
  }
  if (typeof raw === "string" && raw.trim() === "") {
    return DEFAULT_ORPHAN_MAX_PAGES;
  }
  const parsed = typeof raw === "string" ? Number(raw.trim()) : Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new BadRequestException(
      "maxPages debe ser un número entero entre 1 y 50.",
    );
  }
  return Math.max(
    MIN_ORPHAN_MAX_PAGES,
    Math.min(MAX_ORPHAN_MAX_PAGES, Math.trunc(parsed)),
  );
}

function normalizeGraceHours(value: unknown): number {
  if (value === undefined || value === null || value === "") {
    return 24;
  }
  const parsed =
    typeof value === "string" ? Number(value.trim()) : Number(value);
  if (
    (typeof value === "string" && value.trim() === "") ||
    !Number.isFinite(parsed) ||
    parsed < 0 ||
    parsed > 720
  ) {
    throw new BadRequestException(
      "graceHours debe ser un número entre 0 y 720.",
    );
  }
  return parsed;
}

function normalizeOrphanPrefix(value: unknown): string {
  if (value === undefined || value === null || value === "") {
    return "";
  }
  if (typeof value !== "string" || !ALLOWED_ORPHAN_PREFIXES.has(value)) {
    throw new BadRequestException("Prefijo no permitido.");
  }
  return value;
}

function normalizeNoteUrl(
  value: unknown,
  field: "linkUrl" | "coverUrl",
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new BadRequestException("El enlace no es válido.");
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > 2000) {
    throw new BadRequestException(
      "El enlace no puede superar los 2000 caracteres.",
    );
  }
  if (
    field === "coverUrl" &&
    trimmed.startsWith("/api/") &&
    !trimmed.startsWith("//")
  ) {
    return trimmed;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestException(
      "El enlace debe comenzar por http:// o https://.",
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new BadRequestException(
      "El enlace debe comenzar por http:// o https://.",
    );
  }
  return trimmed;
}

function normalizeNoteKind(value: unknown): AdminNoteKind {
  if (value === undefined || value === null || value === "") {
    return "NOTE";
  }
  if (typeof value !== "string" || !NOTE_KINDS.has(value as AdminNoteKind)) {
    throw new BadRequestException(
      "Tipo de nota no válido. Usa NOTE o PENDING_IMPORT.",
    );
  }
  return value as AdminNoteKind;
}

function normalizeNoteStatus(value: unknown): AdminNoteStatus {
  if (
    typeof value !== "string" ||
    !NOTE_STATUSES.has(value as AdminNoteStatus)
  ) {
    throw new BadRequestException("Estado no válido. Usa PENDING o DONE.");
  }
  return value as AdminNoteStatus;
}

function normalizeNoteTitle(value: unknown): string {
  if (typeof value !== "string") {
    throw new BadRequestException("El título es obligatorio.");
  }
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 200) {
    throw new BadRequestException(
      "El título debe tener entre 1 y 200 caracteres.",
    );
  }
  return trimmed;
}

function normalizeNoteContent(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }
  if (typeof value !== "string") {
    throw new BadRequestException("El contenido debe ser texto.");
  }
  const trimmed = value.trim();
  if (trimmed.length > 2000) {
    throw new BadRequestException(
      "El contenido no puede superar los 2000 caracteres.",
    );
  }
  return trimmed;
}

function normalizeOptionalNoteField(
  value: unknown,
  maxLength: number,
  label: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new BadRequestException(`${label} no es válido.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > maxLength) {
    throw new BadRequestException(
      `${label} no puede superar los ${maxLength} caracteres.`,
    );
  }
  return trimmed;
}

function mapAdminNote(
  note: {
    id: string;
    kind: AdminNoteKind;
    status: AdminNoteStatus;
    title: string;
    content: string;
    linkUrl: string | null;
    source: string | null;
    sourceId: string | null;
    coverUrl: string | null;
    workType: string | null;
    author: { name: string | null; email: string } | null;
    createdAt: Date;
    updatedAt: Date;
  },
  importedWork: { id: string; title: string } | null,
  statusOverride?: AdminNoteStatus,
): AdminNoteDto {
  const status = statusOverride ?? note.status;
  const effectiveStatus: AdminNoteEffectiveStatus =
    note.kind === "PENDING_IMPORT" && importedWork ? "IMPORTED" : status;
  return {
    id: note.id,
    kind: note.kind,
    status,
    effectiveStatus,
    title: note.title,
    content: note.content,
    linkUrl: note.linkUrl,
    source: note.source,
    sourceId: note.sourceId,
    coverUrl: note.coverUrl,
    workType: note.workType,
    importedWork,
    authorName: note.author?.name ?? note.author?.email ?? null,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

function assertValidOrigin(
  headers: Record<string, string | string[] | undefined>,
): void {
  const origin = headers.origin;
  const expected = process.env.BETTER_AUTH_URL;
  let expectedOrigin: string | null = null;
  if (expected) {
    try {
      expectedOrigin = new URL(expected).origin;
    } catch {
      expectedOrigin = null;
    }
  }
  const validOrigin =
    typeof origin === "string" &&
    expectedOrigin !== null &&
    origin === expectedOrigin;
  if (
    !validOrigin &&
    (origin !== undefined || headers["x-kornhwa"] !== "admin")
  ) {
    throw new ForbiddenException("Origen de solicitud no permitido.");
  }
}

function assertAssignableRole(value: unknown): AdminAssignableRole {
  if (
    typeof value !== "string" ||
    !ASSIGNABLE_ROLES.has(value as AdminAssignableRole)
  ) {
    throw new BadRequestException("Rol no válido. Usa PUBLISHER o ADMIN.");
  }
  return value as AdminAssignableRole;
}

@Injectable()
export class AdminService {
  private referencedCache: { set: Set<string>; expiresAt: number } | null =
    null;

  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private async requireAdmin(
    headers: Record<string, string | string[] | undefined>,
    mutation = false,
  ): Promise<string> {
    const session = await this.auth.getSession(headers);
    if (!session) {
      throw new UnauthorizedException("Inicia sesión para continuar.");
    }
    if (mutation) {
      assertValidOrigin(headers);
    }
    const adminRole = await this.db.userRole.findUnique({
      where: {
        userId_role: { userId: session.user.id, role: "ADMIN" },
      },
      select: { role: true },
    });
    if (!adminRole) {
      throw new ForbiddenException("Se requiere permiso de administrador.");
    }
    return session.user.id;
  }

  async dependencies(headers: Record<string, string | string[] | undefined>) {
    await this.requireAdmin(headers);
    const redis = new Redis({
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
      password: process.env.REDIS_PASSWORD || undefined,
      connectTimeout: 1500,
      commandTimeout: 2000,
      retryStrategy: () => null,
      lazyConnect: true,
    });
    try {
      const [queue, storage] = await Promise.allSettled([
        redis.ping(),
        checkBucket(),
      ]);
      return {
        queue:
          queue.status === "fulfilled" && queue.value === "PONG"
            ? "ok"
            : "degraded",
        storage: storage.status === "fulfilled" ? "ok" : "degraded",
      };
    } finally {
      redis.disconnect();
    }
  }

  async overview(headers: Record<string, string | string[] | undefined>) {
    await this.requireAdmin(headers);
    const dayAgo = new Date(Date.now() - 86_400_000);
    const weekAgo = new Date(Date.now() - 7 * 86_400_000);
    const monthAgo = new Date(Date.now() - 30 * 86_400_000);

    const [
      users,
      activeSessions24h,
      works,
      publishedWorks,
      chapters,
      publishedChapters,
      pageAgg,
      jobGroups,
      oldestQueued,
      recentSucceededJobs,
      reads24h,
      reads7d,
      reads30d,
      downloads24h,
      downloads7d,
      downloads30d,
      audits24h,
      topChapterGroups,
    ] = await Promise.all([
      this.db.user.count(),
      this.db.session.findMany({
        where: { updatedAt: { gte: dayAgo } },
        distinct: ["userId"],
        select: { userId: true },
      }),
      this.db.work.count(),
      this.db.work.count({
        where: { status: { notIn: ["DRAFT", "WITHDRAWN"] } },
      }),
      this.db.chapter.count(),
      this.db.chapter.count({ where: { status: "PUBLISHED" } }),
      this.db.page.aggregate({
        _count: { _all: true },
        _sum: { bytes: true },
      }),
      this.db.job.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      this.db.job.findFirst({
        where: { status: "QUEUED" },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      }),
      this.db.job.findMany({
        where: { type: "IMPORT_PROCESSING", status: "SUCCEEDED" },
        orderBy: { updatedAt: "desc" },
        take: 100,
        select: { createdAt: true, updatedAt: true },
      }),
      this.db.readChapter.count({ where: { readAt: { gte: dayAgo } } }),
      this.db.readChapter.count({ where: { readAt: { gte: weekAgo } } }),
      this.db.readChapter.count({ where: { readAt: { gte: monthAgo } } }),
      this.db.auditEvent.count({
        where: { action: "CHAPTER_DOWNLOADED", createdAt: { gte: dayAgo } },
      }),
      this.db.auditEvent.count({
        where: { action: "CHAPTER_DOWNLOADED", createdAt: { gte: weekAgo } },
      }),
      this.db.auditEvent.count({
        where: { action: "CHAPTER_DOWNLOADED", createdAt: { gte: monthAgo } },
      }),
      this.db.auditEvent.count({ where: { createdAt: { gte: dayAgo } } }),
      typeof this.db.readChapter.groupBy === "function"
        ? this.db.readChapter.groupBy({
            by: ["chapterId"],
            where: { readAt: { gte: monthAgo } },
            _count: { _all: true },
            orderBy: { _count: { chapterId: "desc" } },
            take: 50,
          })
        : Promise.resolve([]),
    ]);

    const chapterIds = topChapterGroups.map((group) => group.chapterId);
    const chapterRows =
      chapterIds.length > 0
        ? await this.db.chapter.findMany({
            where: { id: { in: chapterIds } },
            select: {
              id: true,
              number: true,
              title: true,
              workId: true,
              work: { select: { id: true, title: true, coverObjectKey: true } },
            },
          })
        : [];
    const chapterById = new Map(chapterRows.map((row) => [row.id, row]));

    const topChapters: Array<{
      id: string;
      number: string;
      title: string | null;
      workId: string;
      workTitle: string;
      reads30d: number;
    }> = [];
    const workTotals = new Map<
      string,
      { id: string; title: string; coverUrl: string | null; reads30d: number }
    >();

    for (const group of topChapterGroups) {
      const chapter = chapterById.get(group.chapterId);
      if (!chapter) continue;
      const count = group._count._all;
      if (topChapters.length < 5) {
        topChapters.push({
          id: chapter.id,
          number: String(chapter.number),
          title: chapter.title,
          workId: chapter.workId,
          workTitle: chapter.work.title,
          reads30d: count,
        });
      }
      const existingWork = workTotals.get(chapter.work.id);
      if (existingWork) {
        existingWork.reads30d += count;
      } else {
        workTotals.set(chapter.work.id, {
          id: chapter.work.id,
          title: chapter.work.title,
          coverUrl: chapter.work.coverObjectKey
            ? `/api/media/covers/${chapter.work.id}`
            : null,
          reads30d: count,
        });
      }
    }

    const topWorks = [...workTotals.values()]
      .sort((a, b) => b.reads30d - a.reads30d)
      .slice(0, 5);

    const jobs: Record<string, number> = {
      QUEUED: 0,
      RUNNING: 0,
      SUCCEEDED: 0,
      FAILED: 0,
      CANCELLED: 0,
    };
    for (const group of jobGroups) {
      jobs[String(group.status)] = group._count._all;
    }

    const avgProcessingMs =
      recentSucceededJobs.length > 0
        ? Math.round(
            recentSucceededJobs.reduce(
              (acc, job) =>
                acc +
                Math.max(0, job.updatedAt.getTime() - job.createdAt.getTime()),
              0,
            ) / recentSucceededJobs.length,
          )
        : null;

    return {
      counts: {
        users,
        activeUsers24h: activeSessions24h.length,
        works,
        publishedWorks,
        chapters,
        publishedChapters,
      },
      storage: {
        pageCount: pageAgg._count._all,
        totalBytes: (pageAgg._sum.bytes ?? BigInt(0)).toString(),
      },
      jobs: {
        ...jobs,
        oldestQueuedAt: oldestQueued?.createdAt.toISOString() ?? null,
        avgProcessingMs,
      },
      activity: {
        reads24h,
        reads7d,
        reads30d,
        downloads24h,
        downloads7d,
        downloads30d,
        audits24h,
      },
      reading: {
        topWorks,
        topChapters,
      },
    };
  }

  async listJobs(
    headers: Record<string, string | string[] | undefined>,
    status?: string,
    limitRaw?: string,
    pageRaw?: string,
  ) {
    await this.requireAdmin(headers);
    const limitParsed = Number.parseInt(limitRaw ?? "30", 10);
    const limit = Number.isFinite(limitParsed)
      ? Math.max(1, Math.min(100, limitParsed))
      : 30;
    const validStatuses = new Set([
      "QUEUED",
      "RUNNING",
      "SUCCEEDED",
      "FAILED",
      "CANCELLED",
    ]);
    const where =
      status && validStatuses.has(status)
        ? {
            status: status as
              "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED",
          }
        : undefined;

    const paginated = pageRaw !== undefined && pageRaw !== "";
    const pageParsed = Number.parseInt(pageRaw ?? "1", 10);
    const page = Number.isFinite(pageParsed) ? Math.max(1, pageParsed) : 1;
    const skip = paginated ? (page - 1) * limit : 0;

    const [rows, total] = await Promise.all([
      this.db.job.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: limit,
        select: {
          id: true,
          type: true,
          status: true,
          attempts: true,
          errorCode: true,
          workId: true,
          chapterId: true,
          revisionId: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      paginated ? this.db.job.count({ where }) : Promise.resolve(0),
    ]);

    const items = rows.map((row) => ({
      ...row,
      type: String(row.type),
      status: String(row.status),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));

    if (!paginated) {
      return items;
    }

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      items,
      page: Math.min(page, totalPages),
      pageSize: limit,
      total,
      totalPages,
    };
  }

  async retryJob(
    headers: Record<string, string | string[] | undefined>,
    id: string,
  ) {
    const adminId = await this.requireAdmin(headers, true);
    if (!idPattern.test(id)) {
      throw new NotFoundException("No se encontró el trabajo.");
    }
    return this.db.$transaction(async (tx) => {
      const updated = await tx.job.updateMany({
        where: { id, type: "IMPORT_PROCESSING", status: "FAILED" },
        data: { status: "QUEUED", errorCode: null },
      });
      if (updated.count !== 1) {
        throw new ConflictException(
          "Solo se pueden reintentar trabajos fallidos de importación.",
        );
      }
      await tx.auditEvent.create({
        data: {
          actorId: adminId,
          action: "JOB_RETRIED",
          subjectType: "JOB",
          subjectId: id,
        },
      });
      return { id, status: "QUEUED" };
    });
  }

  async listUsers(
    headers: Record<string, string | string[] | undefined>,
  ): Promise<AdminUserDto[]> {
    await this.requireAdmin(headers);
    const users = await this.db.user.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        email: true,
        name: true,
        emailVerified: true,
        createdAt: true,
        roles: {
          orderBy: { role: "asc" },
          select: { role: true },
        },
        assignments: {
          orderBy: { assignedAt: "asc" },
          select: { workId: true },
        },
      },
    });
    return users.map((user) => ({
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt.toISOString(),
      roles: user.roles.map((r) => String(r.role) as RoleName),
      assignedWorkIds: user.assignments.map((a) => a.workId),
    }));
  }

  async grantRole(
    headers: Record<string, string | string[] | undefined>,
    id: string,
    body: GrantRoleDto,
  ): Promise<{ userId: string; roles: RoleName[] }> {
    const adminId = await this.requireAdmin(headers, true);
    if (!idPattern.test(id)) {
      throw new NotFoundException("No se encontró el usuario.");
    }
    const role = assertAssignableRole(
      body && typeof body === "object" ? body.role : undefined,
    );

    const user = await this.db.user.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException("No se encontró el usuario.");
    }

    const roles = await this.db.$transaction(async (tx) => {
      await tx.userRole.upsert({
        where: { userId_role: { userId: id, role } },
        create: { userId: id, role, grantedBy: adminId },
        update: {},
      });
      await tx.auditEvent.create({
        data: {
          actorId: adminId,
          action: "ROLE_GRANTED",
          subjectType: "USER",
          subjectId: id,
          metadata: { role },
        },
      });
      const roleRows = await tx.userRole.findMany({
        where: { userId: id },
        orderBy: { role: "asc" },
        select: { role: true },
      });
      return roleRows.map((r) => String(r.role) as RoleName);
    });

    return { userId: id, roles };
  }

  async revokeRole(
    headers: Record<string, string | string[] | undefined>,
    id: string,
    roleParam: string,
  ): Promise<{ userId: string; roles: RoleName[] }> {
    const adminId = await this.requireAdmin(headers, true);
    const role = assertAssignableRole(roleParam);
    if (!idPattern.test(id)) {
      throw new NotFoundException("No se encontró el usuario.");
    }
    if (id === adminId && role === "ADMIN") {
      throw new ConflictException(
        "No puedes quitarte tu propio rol de administrador.",
      );
    }

    const user = await this.db.user.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException("No se encontró el usuario.");
    }

    const roles = await this.db.$transaction(async (tx) => {
      await tx.userRole.deleteMany({
        where: { userId: id, role },
      });
      await tx.auditEvent.create({
        data: {
          actorId: adminId,
          action: "ROLE_REVOKED",
          subjectType: "USER",
          subjectId: id,
          metadata: { role },
        },
      });
      const roleRows = await tx.userRole.findMany({
        where: { userId: id },
        orderBy: { role: "asc" },
        select: { role: true },
      });
      return roleRows.map((r) => String(r.role) as RoleName);
    });

    return { userId: id, roles };
  }

  async listWorks(
    headers: Record<string, string | string[] | undefined>,
  ): Promise<AdminWorkDto[]> {
    await this.requireAdmin(headers);
    const works = await this.db.work.findMany({
      orderBy: [{ featured: "desc" }, { updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        title: true,
        type: true,
        status: true,
        downloadsEnabled: true,
        featured: true,
        assignments: {
          orderBy: { assignedAt: "asc" },
          select: { userId: true },
        },
      },
    });
    return works.map((work) => ({
      id: work.id,
      title: work.title,
      type: String(work.type),
      status: String(work.status),
      downloadsEnabled: work.downloadsEnabled,
      featured: work.featured,
      assignedUserIds: work.assignments.map((a) => a.userId),
    }));
  }

  async setWorkFeatured(
    headers: Record<string, string | string[] | undefined>,
    workId: string,
    body: { featured?: unknown } | undefined,
  ) {
    const adminId = await this.requireAdmin(headers, true);
    if (!idPattern.test(workId)) {
      throw new NotFoundException("No se encontró la obra.");
    }
    if (typeof body?.featured !== "boolean") {
      throw new BadRequestException("Indica featured como booleano.");
    }
    const existing = await this.db.work.findUnique({
      where: { id: workId },
      select: { id: true, status: true },
    });
    if (!existing) {
      throw new NotFoundException("No se encontró la obra.");
    }
    const featured = body.featured;
    await this.db.$transaction(async (tx) => {
      await tx.work.update({
        where: { id: workId },
        data: { featured },
      });
      await tx.auditEvent.create({
        data: {
          actorId: adminId,
          action: featured ? "WORK_FEATURED" : "WORK_UNFEATURED",
          subjectType: "WORK",
          subjectId: workId,
        },
      });
    });
    await this.cache?.bumpNamespace("catalog");
    return { id: workId, featured };
  }

  async assignWork(
    headers: Record<string, string | string[] | undefined>,
    workId: string,
    body: AssignWorkDto,
  ) {
    const adminId = await this.requireAdmin(headers, true);
    if (!idPattern.test(workId)) {
      throw new NotFoundException("No se encontró la obra.");
    }
    if (
      !body ||
      typeof body !== "object" ||
      typeof body.userId !== "string" ||
      !body.userId.trim()
    ) {
      throw new BadRequestException("Indica un usuario válido.");
    }
    const userId = body.userId.trim();
    if (!idPattern.test(userId)) {
      throw new NotFoundException("No se encontró el usuario.");
    }

    const [work, user] = await Promise.all([
      this.db.work.findUnique({ where: { id: workId }, select: { id: true } }),
      this.db.user.findUnique({ where: { id: userId }, select: { id: true } }),
    ]);
    if (!work) {
      throw new NotFoundException("No se encontró la obra.");
    }
    if (!user) {
      throw new NotFoundException("No se encontró el usuario.");
    }

    const assignedUserIds = await this.db.$transaction(async (tx) => {
      await tx.workAssignment.upsert({
        where: { workId_userId: { workId, userId } },
        create: { workId, userId, assignedBy: adminId },
        update: {},
      });
      await tx.auditEvent.create({
        data: {
          actorId: adminId,
          action: "WORK_ASSIGNED",
          subjectType: "WORK",
          subjectId: workId,
          metadata: { userId },
        },
      });
      const rows = await tx.workAssignment.findMany({
        where: { workId },
        orderBy: { assignedAt: "asc" },
        select: { userId: true },
      });
      return rows.map((r) => r.userId);
    });

    return { workId, assignedUserIds };
  }

  async unassignWork(
    headers: Record<string, string | string[] | undefined>,
    workId: string,
    userId: string,
  ) {
    const adminId = await this.requireAdmin(headers, true);
    if (!idPattern.test(workId)) {
      throw new NotFoundException("No se encontró la obra.");
    }
    if (!idPattern.test(userId)) {
      throw new NotFoundException("No se encontró el usuario.");
    }

    const work = await this.db.work.findUnique({
      where: { id: workId },
      select: { id: true },
    });
    if (!work) {
      throw new NotFoundException("No se encontró la obra.");
    }

    const assignedUserIds = await this.db.$transaction(async (tx) => {
      await tx.workAssignment.deleteMany({
        where: { workId, userId },
      });
      await tx.auditEvent.create({
        data: {
          actorId: adminId,
          action: "WORK_UNASSIGNED",
          subjectType: "WORK",
          subjectId: workId,
          metadata: { userId },
        },
      });
      const rows = await tx.workAssignment.findMany({
        where: { workId },
        orderBy: { assignedAt: "asc" },
        select: { userId: true },
      });
      return rows.map((r) => r.userId);
    });

    return { workId, assignedUserIds };
  }

  async listAudit(
    headers: Record<string, string | string[] | undefined>,
    action?: string,
    limit?: string,
  ): Promise<AdminAuditDto[]> {
    await this.requireAdmin(headers);

    let take = 50;
    if (limit !== undefined && limit !== "") {
      if (!/^\d+$/.test(limit)) {
        throw new BadRequestException(
          "El límite debe ser un número entero positivo.",
        );
      }
      const parsed = Number(limit);
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        throw new BadRequestException(
          "El límite debe ser un número entero positivo.",
        );
      }
      take = Math.min(parsed, 100);
    }

    const trimmedAction =
      typeof action === "string" && action.trim().length > 0
        ? action.trim()
        : undefined;
    if (trimmedAction && trimmedAction.length > 100) {
      throw new BadRequestException("Acción de auditoría no válida.");
    }

    const events = await this.db.auditEvent.findMany({
      where: trimmedAction ? { action: trimmedAction } : undefined,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      select: {
        id: true,
        action: true,
        subjectType: true,
        subjectId: true,
        metadata: true,
        createdAt: true,
        actor: {
          select: {
            id: true,
            email: true,
            name: true,
          },
        },
      },
    });

    return events.map((event) => ({
      id: event.id,
      action: event.action,
      subjectType: event.subjectType,
      subjectId: event.subjectId,
      metadata: event.metadata,
      createdAt: event.createdAt.toISOString(),
      actor: event.actor
        ? {
            id: event.actor.id,
            email: event.actor.email,
            name: event.actor.name,
          }
        : null,
    }));
  }

  async listNotes(
    headers: Record<string, string | string[] | undefined>,
    kind?: string,
    status?: string,
  ): Promise<AdminNoteDto[]> {
    await this.requireAdmin(headers);

    let filterKind: AdminNoteKind | undefined;
    if (kind !== undefined && kind !== "") {
      if (!NOTE_KINDS.has(kind as AdminNoteKind)) {
        throw new BadRequestException(
          "Tipo de nota no válido. Usa NOTE o PENDING_IMPORT.",
        );
      }
      filterKind = kind as AdminNoteKind;
    }

    let filterStatus: AdminNoteEffectiveStatus | undefined;
    if (status !== undefined && status !== "") {
      if (!NOTE_EFFECTIVE_STATUSES.has(status as AdminNoteEffectiveStatus)) {
        throw new BadRequestException(
          "Estado no válido. Usa PENDING, DONE o IMPORTED.",
        );
      }
      filterStatus = status as AdminNoteEffectiveStatus;
    }

    const notes = await this.db.adminNote.findMany({
      where: filterKind ? { kind: filterKind } : undefined,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: {
        author: {
          select: {
            name: true,
            email: true,
          },
        },
      },
    });

    const sourceIds = Array.from(
      new Set(
        notes
          .filter(
            (note) =>
              note.source === "manhwaweb" &&
              typeof note.sourceId === "string" &&
              note.sourceId.length > 0,
          )
          .map((note) => note.sourceId as string),
      ),
    );

    const importedBySourceId = new Map<string, { id: string; title: string }>();
    if (sourceIds.length > 0) {
      const works = await this.db.work.findMany({
        where: {
          source: "manhwaweb",
          sourceId: { in: sourceIds },
        },
        select: {
          id: true,
          title: true,
          sourceId: true,
        },
      });
      for (const work of works) {
        if (work.sourceId) {
          importedBySourceId.set(work.sourceId, {
            id: work.id,
            title: work.title,
          });
        }
      }
    }

    const idsToSync = notes
      .filter(
        (note) =>
          note.kind === "PENDING_IMPORT" &&
          note.status === "PENDING" &&
          note.source === "manhwaweb" &&
          note.sourceId !== null &&
          importedBySourceId.has(note.sourceId),
      )
      .map((note) => note.id);

    if (idsToSync.length > 0) {
      await this.db.adminNote.updateMany({
        where: { id: { in: idsToSync } },
        data: { status: "DONE" },
      });
    }
    const idsToSyncSet = new Set(idsToSync);

    const mapped = notes.map((note) => {
      const importedWork =
        note.source === "manhwaweb" && note.sourceId
          ? (importedBySourceId.get(note.sourceId) ?? null)
          : null;
      return mapAdminNote(
        note,
        importedWork,
        idsToSyncSet.has(note.id) ? "DONE" : undefined,
      );
    });

    if (filterStatus) {
      return mapped.filter((item) => item.effectiveStatus === filterStatus);
    }
    return mapped;
  }

  async createNote(
    headers: Record<string, string | string[] | undefined>,
    body: CreateAdminNoteDto,
  ): Promise<AdminNoteDto> {
    const actorId = await this.requireAdmin(headers, true);
    const kind = normalizeNoteKind(body?.kind);
    const title = normalizeNoteTitle(body?.title);
    const content = normalizeNoteContent(body?.content);
    const linkUrl = normalizeNoteUrl(body?.linkUrl, "linkUrl");
    const source = normalizeOptionalNoteField(body?.source, 64, "La fuente");
    const sourceId = normalizeOptionalNoteField(
      body?.sourceId,
      200,
      "El identificador de origen",
    );
    const coverUrl = normalizeNoteUrl(body?.coverUrl, "coverUrl");
    const workType = normalizeOptionalNoteField(
      body?.workType,
      64,
      "El tipo de obra",
    );

    if (kind === "PENDING_IMPORT" && source && sourceId) {
      const existingWork = await this.db.work.findFirst({
        where: { source, sourceId },
        select: { id: true },
      });
      if (existingWork) {
        throw new ConflictException(
          "Esta obra ya fue importada en el catálogo.",
        );
      }

      const existingNote = await this.db.adminNote.findFirst({
        where: {
          kind: "PENDING_IMPORT",
          status: "PENDING",
          source,
          sourceId,
        },
        select: { id: true },
      });
      if (existingNote) {
        throw new ConflictException(
          "Esta obra ya está en la lista de pendientes por importar.",
        );
      }
    }

    const created = await this.db.adminNote.create({
      data: {
        kind,
        status: "PENDING",
        title,
        content,
        linkUrl,
        source,
        sourceId,
        coverUrl,
        workType,
        authorId: actorId,
      },
      include: {
        author: {
          select: {
            name: true,
            email: true,
          },
        },
      },
    });

    return mapAdminNote(created, null);
  }

  async updateNote(
    headers: Record<string, string | string[] | undefined>,
    id: string,
    body: UpdateAdminNoteDto,
  ): Promise<AdminNoteDto> {
    await this.requireAdmin(headers, true);
    if (!idPattern.test(id)) {
      throw new BadRequestException("Identificador de nota no válido.");
    }

    const existing = await this.db.adminNote.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException("Nota no encontrada.");
    }

    const data: {
      title?: string;
      content?: string;
      linkUrl?: string | null;
      status?: AdminNoteStatus;
    } = {};

    if (body?.title !== undefined) {
      data.title = normalizeNoteTitle(body.title);
    }
    if (body?.content !== undefined) {
      data.content = normalizeNoteContent(body.content);
    }
    if (body?.linkUrl !== undefined) {
      data.linkUrl = normalizeNoteUrl(body.linkUrl, "linkUrl");
    }
    if (body?.status !== undefined) {
      data.status = normalizeNoteStatus(body.status);
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException("No hay campos para actualizar.");
    }

    const updated = await this.db.adminNote.update({
      where: { id },
      data,
      include: {
        author: {
          select: {
            name: true,
            email: true,
          },
        },
      },
    });

    let importedWork: { id: string; title: string } | null = null;
    if (updated.source === "manhwaweb" && updated.sourceId) {
      const work = await this.db.work.findFirst({
        where: { source: "manhwaweb", sourceId: updated.sourceId },
        select: { id: true, title: true },
      });
      if (work) {
        importedWork = { id: work.id, title: work.title };
      }
    }

    return mapAdminNote(updated, importedWork);
  }

  async deleteNote(
    headers: Record<string, string | string[] | undefined>,
    id: string,
  ): Promise<{ deleted: true; id: string }> {
    await this.requireAdmin(headers, true);
    if (!idPattern.test(id)) {
      throw new BadRequestException("Identificador de nota no válido.");
    }

    const existing = await this.db.adminNote.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException("Nota no encontrada.");
    }

    await this.db.adminNote.delete({ where: { id } });
    return { deleted: true, id };
  }

  private async getReferencedKeys(forceRefresh: boolean): Promise<Set<string>> {
    if (
      !forceRefresh &&
      this.referencedCache &&
      this.referencedCache.expiresAt > Date.now()
    ) {
      return this.referencedCache.set;
    }

    const [works, chapters, pages, activeJobs] = await Promise.all([
      this.db.work.findMany({
        where: { coverObjectKey: { not: null } },
        select: { coverObjectKey: true },
      }),
      this.db.chapter.findMany({
        where: { coverObjectKey: { not: null } },
        select: { coverObjectKey: true },
      }),
      this.db.page.findMany({
        select: { objectKey: true },
      }),
      this.db.job.findMany({
        where: { status: { in: ["QUEUED", "RUNNING"] } },
        select: { payload: true },
      }),
    ]);

    const referenced = new Set<string>();
    for (const work of works) {
      if (work.coverObjectKey) {
        referenced.add(work.coverObjectKey);
      }
    }
    for (const chapter of chapters) {
      if (chapter.coverObjectKey) {
        referenced.add(chapter.coverObjectKey);
      }
    }
    for (const page of pages) {
      if (page.objectKey) {
        referenced.add(page.objectKey);
        referenced.add(`${page.objectKey}.thumb.webp`);
      }
    }
    for (const job of activeJobs) {
      const payload = job.payload as { files?: unknown } | null;
      if (Array.isArray(payload?.files)) {
        for (const file of payload.files) {
          const key = (file as { key?: unknown } | null)?.key;
          if (typeof key === "string" && key) {
            referenced.add(key);
          }
        }
      }
    }

    this.referencedCache = {
      set: referenced,
      expiresAt: Date.now() + REFERENCED_KEYS_CACHE_TTL_MS,
    };
    return referenced;
  }

  private async scanStorageOrphans(
    graceHours: number,
    prefix: string,
    cursor?: string,
    maxPages = DEFAULT_ORPHAN_MAX_PAGES,
  ) {
    const graceCutoff = new Date(Date.now() - graceHours * 3_600_000);
    const s3 = storage();
    const bucketName = Bucket ?? "";
    const initialToken = cursor?.trim() || undefined;
    const referenced = await this.getReferencedKeys(!initialToken);

    const orphans: AdminStorageOrphanSampleDto[] = [];
    let totalObjects = 0;
    let totalBytes = 0;
    let orphanBytes = 0;
    let continuationToken = initialToken;
    let scannedPages = 0;

    do {
      let response;
      try {
        response = await s3.send(
          new ListObjectsV2Command({
            Bucket: bucketName,
            Prefix: prefix || undefined,
            ContinuationToken: continuationToken,
          }),
        );
      } catch (error) {
        const detail =
          error instanceof Error ? error.message : "Error desconocido de S3.";
        throw new ServiceUnavailableException(
          `No se pudo listar el almacenamiento (${bucketName}): ${detail}`,
        );
      }
      scannedPages += 1;

      for (const obj of response.Contents ?? []) {
        const key = obj.Key;
        const size = Number(obj.Size ?? 0);
        totalObjects += 1;
        totalBytes += size;

        if (!key || referenced.has(key)) continue;
        if (prefix && !key.startsWith(prefix)) continue;

        const lastModified =
          obj.LastModified instanceof Date
            ? obj.LastModified
            : obj.LastModified
              ? new Date(obj.LastModified)
              : new Date();

        if (lastModified > graceCutoff) continue;

        orphanBytes += size;
        orphans.push({
          key,
          size,
          lastModified: lastModified.toISOString(),
        });
      }

      continuationToken = response.IsTruncated
        ? response.NextContinuationToken
        : undefined;
    } while (continuationToken && scannedPages < maxPages);

    orphans.sort((a, b) => b.size - a.size);

    const nextCursor = continuationToken ?? null;
    const report: AdminStorageOrphansReportDto = {
      bucket: bucketName,
      graceHours,
      graceCutoff: graceCutoff.toISOString(),
      prefix,
      totalObjects,
      totalBytes,
      referencedCount: referenced.size,
      orphanCount: orphans.length,
      orphanBytes,
      sample: orphans.slice(0, ORPHAN_SAMPLE_LIMIT),
      nextCursor,
      hasMore: Boolean(nextCursor),
      scannedPages,
    };

    return { s3, orphans, report };
  }

  async auditStorageOrphans(
    headers: Record<string, string | string[] | undefined>,
    graceHoursRaw?: string,
    prefixRaw?: string,
    cursorRaw?: string,
    maxPagesRaw?: string,
  ): Promise<AdminStorageOrphansReportDto> {
    await this.requireAdmin(headers, false);
    const graceHours = normalizeGraceHours(graceHoursRaw);
    const prefix = normalizeOrphanPrefix(prefixRaw);
    const cursor = typeof cursorRaw === "string" ? cursorRaw : undefined;
    const maxPages = normalizeMaxPages(maxPagesRaw);
    const { report } = await this.scanStorageOrphans(
      graceHours,
      prefix,
      cursor,
      maxPages,
    );
    return report;
  }

  async cleanupStorageOrphans(
    headers: Record<string, string | string[] | undefined>,
    body?: CleanupStorageOrphansDto,
  ): Promise<AdminStorageOrphansReportDto> {
    const adminId = await this.requireAdmin(headers, true);
    if (body?.confirm !== "DELETE_ORPHANS") {
      throw new BadRequestException("Confirmación inválida.");
    }
    const graceHours = normalizeGraceHours(body.graceHours);
    const prefix = normalizeOrphanPrefix(body.prefix);
    const cursor = typeof body.cursor === "string" ? body.cursor : undefined;
    const maxPages = normalizeMaxPages(body.maxPages);
    const { s3, orphans, report } = await this.scanStorageOrphans(
      graceHours,
      prefix,
      cursor,
      maxPages,
    );

    let deletedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < orphans.length; i += DELETE_ORPHANS_BATCH_SIZE) {
      const batch = orphans.slice(i, i + DELETE_ORPHANS_BATCH_SIZE);
      try {
        const response = await s3.send(
          new DeleteObjectsCommand({
            Bucket: report.bucket,
            Delete: {
              Objects: batch.map((item) => ({ Key: item.key })),
              Quiet: true,
            },
          }),
        );
        const errors = response?.Errors?.length ?? 0;
        failedCount += errors;
        deletedCount += batch.length - errors;
      } catch {
        for (
          let j = 0;
          j < batch.length;
          j += DELETE_ORPHANS_FALLBACK_CONCURRENCY
        ) {
          const chunk = batch.slice(j, j + DELETE_ORPHANS_FALLBACK_CONCURRENCY);
          const results = await Promise.allSettled(
            chunk.map((item) =>
              s3.send(
                new DeleteObjectCommand({
                  Bucket: report.bucket,
                  Key: item.key,
                }),
              ),
            ),
          );
          for (const result of results) {
            if (result.status === "fulfilled") {
              deletedCount += 1;
            } else {
              failedCount += 1;
            }
          }
        }
      }
    }

    if (deletedCount > 0) {
      await this.db.auditEvent.create({
        data: {
          actorId: adminId,
          action: "STORAGE_ORPHANS_CLEANED",
          subjectType: "Storage",
          subjectId: report.bucket,
          metadata: {
            graceHours,
            prefix,
            orphanCount: report.orphanCount,
            orphanBytes: report.orphanBytes,
            deletedCount,
            failedCount,
          },
        },
      });
    }

    return {
      ...report,
      deletedCount,
      failedCount,
    };
  }
}
