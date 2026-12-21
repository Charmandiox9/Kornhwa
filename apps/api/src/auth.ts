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
const mailer = nodemailer.createTransport({
  host: required("SMTP_HOST"),
  port: Number(required("SMTP_PORT")),
  secure: Number(process.env.SMTP_PORT) === 465,
  auth:
    process.env.SMTP_USER && process.env.SMTP_PASSWORD
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
});

export const auth = betterAuth({
  appName: "Kornhwa",
  baseURL: required("BETTER_AUTH_URL"),
  secret: required("BETTER_AUTH_SECRET"),
  database: prismaAdapter(database, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await mailer.sendMail({
        from: process.env.SMTP_FROM ?? "Kornhwa <noreply@localhost>",
        to: user.email,
        subject: "Restablecer contraseña de Kornhwa",
        text: `Para restablecer tu contraseña, abre este enlace: ${url}`,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => {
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
