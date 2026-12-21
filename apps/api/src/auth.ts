import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { toNodeHandler } from "better-auth/node";
import * as nodemailer from "nodemailer";
import { PrismaClient } from "@kornhwa/database";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable requerida ${name}`);
  return value;
};

const database = new PrismaClient();
const smtpHost = process.env.SMTP_HOST?.trim();
const smtpPort = process.env.SMTP_PORT?.trim();
const smtpEnabled = Boolean(smtpHost && smtpPort);
const requireEmailVerification =
  smtpEnabled && process.env.REQUIRE_EMAIL_VERIFICATION !== "false";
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

export const auth = betterAuth({
  appName: "Kornhwa",
  baseURL: required("BETTER_AUTH_URL"),
  secret: required("BETTER_AUTH_SECRET"),
  database: prismaAdapter(database, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      if (!mailer) {
        console.warn("SMTP no configurado: se omitió correo de recuperación.");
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
        console.warn("SMTP no configurado: se omitió correo de verificación.");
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

export const authHandler = toNodeHandler(auth);
