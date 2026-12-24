import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { toNodeHandler } from "better-auth/node";
import { bearer } from "better-auth/plugins";
import * as nodemailer from "nodemailer";
import { Injectable } from "@nestjs/common";
import { DatabaseService } from "../../infrastructure/database/database.service";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable requerida ${name}`);
  return value;
};

function isEmailVerificationRequired(): boolean {
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpPort = process.env.SMTP_PORT?.trim();
  const smtpEnabled = Boolean(smtpHost && smtpPort);
  return smtpEnabled && process.env.REQUIRE_EMAIL_VERIFICATION !== "false";
}

function createAuth(database: DatabaseService) {
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpPort = process.env.SMTP_PORT?.trim();
  const smtpEnabled = Boolean(smtpHost && smtpPort);
  const requireEmailVerification = isEmailVerificationRequired();
  const mailer = smtpEnabled
    ? nodemailer.createTransport({
        host: smtpHost,
        port: Number(smtpPort),
        secure: Number(smtpPort) === 465,
        auth:
          process.env.SMTP_USER && process.env.SMTP_PASSWORD
            ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
            : undefined,
      })
    : null;

  return betterAuth({
    appName: "Kornhwa",
    baseURL: required("BETTER_AUTH_URL"),
    secret: required("BETTER_AUTH_SECRET"),
    database: prismaAdapter(database, { provider: "postgresql" }),
    plugins: [bearer()],
    emailAndPassword: {
      enabled: true,
      requireEmailVerification,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        if (!mailer) {
          console.warn(
            "SMTP no configurado: se omitió correo de recuperación.",
          );
          return;
        }
        await mailer.sendMail({
          from: process.env.SMTP_FROM ?? "Kornhwa <noreply@localhost>",
          to: user.email,
          subject: "Restablecer contraseña de Kornhwa",
          text: `Para restablecer tu contraseña, abre este enlace: ${url}`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: requireEmailVerification,
      sendVerificationEmail: async ({ user, url }) => {
        if (!mailer) {
          console.warn(
            "SMTP no configurado: se omitió correo de verificación.",
          );
          return;
        }
        await mailer.sendMail({
          from: process.env.SMTP_FROM ?? "Kornhwa <noreply@localhost>",
          to: user.email,
          subject: "Verifica tu correo de Kornhwa",
          text: `Para verificar tu correo, abre este enlace: ${url}`,
        });
      },
    },
  });
}
@Injectable()
export class AuthService {
  private readonly auth: ReturnType<typeof createAuth>;
  readonly handler: ReturnType<typeof toNodeHandler>;
  readonly requireEmailVerification: boolean;
  constructor(database: DatabaseService) {
    this.requireEmailVerification = isEmailVerificationRequired();
    this.auth = createAuth(database);
    this.handler = toNodeHandler(this.auth);
  }
  getSession(values: Record<string, string | string[] | undefined>) {
    const headers = new Headers();
    for (const [name, value] of Object.entries(values)) {
      if (value !== undefined)
        headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    }
    return this.auth.api.getSession({ headers });
  }
}
