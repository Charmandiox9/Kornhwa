import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Patch,
  UnauthorizedException,
  ForbiddenException,
} from "@nestjs/common";
import { auth } from "./auth";
import { DatabaseService } from "./database.service";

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

@Controller()
export class IdentityController {
  constructor(private readonly database: DatabaseService) {}

  private async currentUser(
    headers: Record<string, string | string[] | undefined>,
  ) {
    const requestHeaders = new globalThis.Headers();
    for (const [key, value] of Object.entries(headers)) {
      if (value !== undefined)
        requestHeaders.set(
          key,
          Array.isArray(value) ? value.join(", ") : value,
        );
    }
    const session = await auth.api.getSession({ headers: requestHeaders });
    if (!session) throw new UnauthorizedException();
    const roles = await this.database.userRole.findMany({
      where: { userId: session.user.id },
      select: { role: true },
    });
    return {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      roles: roles.map(({ role }) => role),
    };
  }

  @Get("me")
  @Header("Cache-Control", "no-store")
  async me(@Headers() headers: Record<string, string | string[] | undefined>) {
    const user = await this.currentUser(headers);
    return { ...user, roles: user.roles.length ? user.roles : ["READER"] };
  }

  @Patch("me")
  @Header("Cache-Control", "no-store")
  async updateMe(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: { name?: unknown } | undefined,
  ): Promise<{
    id: string;
    email: string;
    name: string | null;
    roles: string[];
  }> {
    const requestHeaders = new globalThis.Headers();
    for (const [key, value] of Object.entries(headers)) {
      if (value !== undefined)
        requestHeaders.set(
          key,
          Array.isArray(value) ? value.join(", ") : value,
        );
    }
    const session = await auth.api.getSession({ headers: requestHeaders });
    if (!session) {
      throw new UnauthorizedException("Inicia sesión para continuar.");
    }
    assertValidAccountOrigin(headers);

    if (!body || typeof body !== "object" || typeof body.name !== "string") {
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

    const [updated, roleRows] = await this.database.$transaction([
      this.database.user.update({
        where: { id: session.user.id },
        data: { name },
        select: { id: true, email: true, name: true },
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
          metadata: { name },
        },
      }),
    ]);

    const roles = roleRows.map(({ role }) => String(role));
    return {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      roles: roles.length ? roles : ["READER"],
    };
  }

  @Get("studio/access")
  @Header("Cache-Control", "no-store")
  async studioAccess(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    const user = await this.currentUser(headers);
    if (!user.roles.includes("PUBLISHER") && !user.roles.includes("ADMIN"))
      throw new ForbiddenException();
    return { allowed: true };
  }

  @Get("admin/access")
  @Header("Cache-Control", "no-store")
  async adminAccess(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    const user = await this.currentUser(headers);
    if (!user.roles.includes("ADMIN")) throw new ForbiddenException();
    return { allowed: true };
  }
}
