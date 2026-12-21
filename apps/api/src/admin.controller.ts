import Redis from "ioredis";
import { checkBucket } from "./studio-storage";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  NotFoundException,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from "@nestjs/common";
import { auth } from "./auth";
import { DatabaseService } from "./database.service";

type AdminAssignableRole = "PUBLISHER" | "ADMIN";
type RoleName = "READER" | AdminAssignableRole;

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

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const ASSIGNABLE_ROLES = new Set<AdminAssignableRole>(["PUBLISHER", "ADMIN"]);

function toRequestHeaders(
  headers: Record<string, string | string[] | undefined>,
): globalThis.Headers {
  const result = new globalThis.Headers();
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) {
      result.set(key, Array.isArray(value) ? value.join(", ") : value);
    }
  }
  return result;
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

@Controller("admin")
export class AdminController {
  constructor(private readonly db: DatabaseService) {}

  private async requireAdmin(
    headers: Record<string, string | string[] | undefined>,
    mutation = false,
  ): Promise<string> {
    const session = await auth.api.getSession({
      headers: toRequestHeaders(headers),
    });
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

  @Get("dependencies")
  @Header("Cache-Control", "no-store")
  async dependencies(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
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

  @Get("users")
  @Header("Cache-Control", "no-store")
  async listUsers(
    @Headers() headers: Record<string, string | string[] | undefined>,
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

  @Post("users/:id/roles")
  @Header("Cache-Control", "no-store")
  async grantRole(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("id") id: string,
    @Body() body: { role?: unknown } | undefined,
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

  @Delete("users/:id/roles/:role")
  @Header("Cache-Control", "no-store")
  async revokeRole(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("id") id: string,
    @Param("role") roleParam: string,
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

  @Get("works")
  @Header("Cache-Control", "no-store")
  async listWorks(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<AdminWorkDto[]> {
    await this.requireAdmin(headers);
    const works = await this.db.work.findMany({
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        title: true,
        type: true,
        status: true,
        downloadsEnabled: true,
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
      assignedUserIds: work.assignments.map((a) => a.userId),
    }));
  }

  @Post("works/:workId/assignments")
  @Header("Cache-Control", "no-store")
  async assignWork(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("workId") workId: string,
    @Body() body: { userId?: unknown } | undefined,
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

  @Delete("works/:workId/assignments/:userId")
  @Header("Cache-Control", "no-store")
  async unassignWork(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("workId") workId: string,
    @Param("userId") userId: string,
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

  @Get("audit")
  @Header("Cache-Control", "no-store")
  async listAudit(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Query("action") action?: string,
    @Query("limit") limit?: string,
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
}
