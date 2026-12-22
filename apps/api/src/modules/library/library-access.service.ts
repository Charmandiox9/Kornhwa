import {
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { AuthService } from "../auth/auth.service";
@Injectable()
export class LibraryAccessService {
  constructor(private readonly auth: AuthService) {}
  async requireUser(req: IncomingMessage, mutation = false): Promise<string> {
    const session = await this.auth.getSession(req.headers);
    if (!session) {
      throw new UnauthorizedException("Inicia sesión para continuar.");
    }

    if (mutation) {
      const origin = req.headers.origin;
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
        (origin !== undefined || req.headers["x-kornhwa"] !== "library")
      ) {
        throw new ForbiddenException("Origen de solicitud no permitido.");
      }
    }

    return session.user.id;
  }
}
