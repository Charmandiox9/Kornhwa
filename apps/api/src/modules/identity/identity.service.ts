import { UpdateMeDto } from "./identity.dto";
import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
} from "@nestjs/common";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";

function assertValidAccountOrigin(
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
    (origin !== undefined || headers["x-kornhwa"] !== "account")
  ) {
    throw new ForbiddenException("Origen de solicitud no permitido.");
  }
}

@Injectable()
export class IdentityService {
  constructor(
    private readonly database: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  private async currentUser(
    headers: Record<string, string | string[] | undefined>,
  ) {
    const session = await this.auth.getSession(headers);
    if (!session) throw new UnauthorizedException();
    const [roles, record] = await Promise.all([
      this.database.userRole.findMany({
        where: { userId: session.user.id },
        select: { role: true },
      }),
      this.database.user.findUnique({
        where: { id: session.user.id },
        select: { showAdultContent: true },
      }),
    ]);
    return {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      roles: roles.map(({ role }) => role),
      showAdultContent: Boolean(record?.showAdultContent),
    };
  }

  accountConfig(): { requireEmailVerification: boolean } {
    return {
      requireEmailVerification: this.auth.requireEmailVerification,
    };
  }

  async me(headers: Record<string, string | string[] | undefined>) {
    const user = await this.currentUser(headers);
    return { ...user, roles: user.roles.length ? user.roles : ["READER"] };
  }

  async updateMe(
    headers: Record<string, string | string[] | undefined>,
    body: UpdateMeDto,
  ): Promise<{
    id: string;
    email: string;
    name: string | null;
    roles: string[];
    showAdultContent: boolean;
  }> {
    const session = await this.auth.getSession(headers);
    if (!session) {
      throw new UnauthorizedException("Inicia sesión para continuar.");
    }
    assertValidAccountOrigin(headers);

    if (!body || typeof body !== "object") {
      throw new BadRequestException(
        "Indica al menos un campo para actualizar.",
      );
    }

    const data: { name?: string; showAdultContent?: boolean } = {};

    if (body.name !== undefined) {
      if (typeof body.name !== "string") {
        throw new BadRequestException(
          "Escribe un nombre entre 1 y 80 caracteres.",
        );
      }
      const name = body.name.trim();
      if (name.length < 1 || name.length > 80) {
        throw new BadRequestException(
          "Escribe un nombre entre 1 y 80 caracteres.",
        );
      }
      data.name = name;
    }

    if (body.showAdultContent !== undefined) {
      if (typeof body.showAdultContent !== "boolean") {
        throw new BadRequestException(
          "La preferencia de contenido adulto no es válida.",
        );
      }
      data.showAdultContent = body.showAdultContent;
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException(
        "Indica al menos un campo para actualizar.",
      );
    }

    const [updated, roleRows] = await this.database.$transaction([
      this.database.user.update({
        where: { id: session.user.id },
        data,
        select: {
          id: true,
          email: true,
          name: true,
          showAdultContent: true,
        },
      }),
      this.database.userRole.findMany({
        where: { userId: session.user.id },
        orderBy: { role: "asc" },
        select: { role: true },
      }),
      this.database.auditEvent.create({
        data: {
          actorId: session.user.id,
          action: "PROFILE_UPDATED",
          subjectType: "USER",
          subjectId: session.user.id,
          metadata: data,
        },
      }),
    ]);

    const roles = roleRows.map(({ role }) => String(role));
    return {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      roles: roles.length ? roles : ["READER"],
      showAdultContent: updated.showAdultContent,
    };
  }

  async studioAccess(headers: Record<string, string | string[] | undefined>) {
    const user = await this.currentUser(headers);
    if (!user.roles.includes("PUBLISHER") && !user.roles.includes("ADMIN"))
      throw new ForbiddenException();
    return { allowed: true };
  }

  async adminAccess(headers: Record<string, string | string[] | undefined>) {
    const user = await this.currentUser(headers);
    if (!user.roles.includes("ADMIN")) throw new ForbiddenException();
    return { allowed: true };
  }
}
