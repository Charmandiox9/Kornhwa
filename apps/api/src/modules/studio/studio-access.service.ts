import {
  Injectable,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import type { IncomingMessage } from "node:http";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";

function matchesExpectedOrigin(
  origin: unknown,
  expected: string | undefined,
): boolean {
  if (typeof origin !== "string" || !expected) return false;
  try {
    return origin === new URL(expected).origin;
  } catch {
    return false;
  }
}

@Injectable()
export class StudioAccessService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  async authorizeWrite(
    tx: Prisma.TransactionClient,
    workId: string,
    userId: string,
  ) {
    const work = await tx.work.findUnique({
      where: { id: workId },
      select: {
        status: true,
        assignments: { where: { userId }, select: { userId: true } },
      },
    });
    const roles = await tx.userRole.findMany({ where: { userId } });
    if (
      !work ||
      !roles.some(
        (r) =>
          r.role === "ADMIN" ||
          (r.role === "PUBLISHER" && work.assignments.length),
      )
    )
      throw new ForbiddenException(
        "Ya no tienes permiso para publicar esta obra.",
      );
    if (work.status === "WITHDRAWN")
      throw new ConflictException("Esta obra está retirada.");
  }

  async user(req: IncomingMessage, mutation = false) {
    const session = await this.auth.getSession(req.headers);
    if (!session)
      throw new UnauthorizedException("Inicia sesión para continuar.");
    if (mutation) {
      const origin = req.headers.origin;
      const validOrigin = matchesExpectedOrigin(
        origin,
        process.env.BETTER_AUTH_URL,
      );
      if (
        !validOrigin &&
        (origin !== undefined || req.headers["x-kornhwa"] !== "studio")
      )
        throw new ForbiddenException("Origen de solicitud no permitido.");
    }
    const roles = await this.db.userRole.findMany({
      where: { userId: session.user.id },
      select: { role: true },
    });
    if (!roles.some((x) => x.role === "ADMIN" || x.role === "PUBLISHER"))
      throw new ForbiddenException(
        "No tienes permiso para acceder al estudio.",
      );
    return {
      id: session.user.id,
      admin: roles.some((x) => x.role === "ADMIN"),
    };
  }

  async assigned(
    workId: string,
    userId: string,
    admin: boolean,
    db: Prisma.TransactionClient = this.db,
  ) {
    const work = await db.work.findUnique({
      where: { id: workId },
      select: { id: true },
    });
    if (!work) throw new NotFoundException("No se encontró la obra.");
    if (
      !admin &&
      !(await db.workAssignment.findUnique({
        where: { workId_userId: { workId, userId } },
      }))
    )
      throw new ForbiddenException("No tienes esta obra asignada.");
  }
}
