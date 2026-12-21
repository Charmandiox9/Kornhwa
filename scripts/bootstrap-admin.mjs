#!/usr/bin/env node
/**
 * Script idempotente para otorgar el rol ADMIN al primer usuario verificado.
 *
 * Uso:
 *   DATABASE_URL="postgresql://..." ADMIN_EMAIL="admin@dominio.com" node scripts/bootstrap-admin.mjs
 *   DATABASE_URL="postgresql://..." node scripts/bootstrap-admin.mjs --email=admin@dominio.com
 */

function parseArgs(argv) {
  let email = process.env.ADMIN_EMAIL ?? "";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      return { help: true, email: "" };
    }
    if (arg.startsWith("--email=")) {
      email = arg.slice("--email=".length);
    } else if (arg === "--email" && i + 1 < argv.length) {
      email = argv[i + 1];
      i += 1;
    }
  }
  return { help: false, email: email.trim() };
}

async function loadPrismaClient() {
  try {
    const mod = await import("@kornhwa/database");
    if (mod?.PrismaClient) return mod.PrismaClient;
  } catch {
    // Fallback al paquete compilado del monorepo cuando se ejecuta desde la raíz.
  }

  try {
    const localUrl = new URL("../packages/database/dist/index.js", import.meta.url);
    const mod = await import(localUrl.href);
    if (mod?.PrismaClient) return mod.PrismaClient;
  } catch (error) {
    throw new Error(
      "No se pudo cargar @kornhwa/database. Ejecuta primero: pnpm --filter @kornhwa/database generate && pnpm --filter @kornhwa/database build",
      { cause: error },
    );
  }

  throw new Error("El módulo @kornhwa/database no exporta PrismaClient.");
}

async function main() {
  const { help, email } = parseArgs(process.argv.slice(2));
  if (help) {
    console.log(
      "Uso: node scripts/bootstrap-admin.mjs --email=usuario@dominio.com (o ADMIN_EMAIL)",
    );
    process.exit(0);
  }

  if (!process.env.DATABASE_URL) {
    console.error("Error: falta la variable de entorno DATABASE_URL.");
    process.exit(1);
  }

  if (!email || !email.includes("@")) {
    console.error(
      "Error: indica un correo válido mediante --email=... o ADMIN_EMAIL.",
    );
    process.exit(1);
  }

  const PrismaClient = await loadPrismaClient();
  const prisma = new PrismaClient();

  try {
    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, email: true, emailVerified: true },
    });

    if (!user) {
      console.error(
        `Error: no existe ningún usuario registrado con el correo "${email}".`,
      );
      process.exit(1);
    }

    const requireVerification =
      Boolean(process.env.SMTP_HOST && process.env.SMTP_PORT) &&
      process.env.REQUIRE_EMAIL_VERIFICATION !== "false";
    if (!user.emailVerified && requireVerification) {
      console.error(
        `Error: el usuario "${user.email}" (${user.id}) aún no ha verificado su correo electrónico.`,
      );
      process.exit(1);
    }

    const result = await prisma.$transaction(async (tx) => {
      const existingRole = await tx.userRole.findUnique({
        where: { userId_role: { userId: user.id, role: "ADMIN" } },
        select: { role: true, grantedAt: true },
      });

      if (existingRole) {
        return { granted: false, grantedAt: existingRole.grantedAt };
      }

      const created = await tx.userRole.create({
        data: {
          userId: user.id,
          role: "ADMIN",
          grantedBy: null,
        },
        select: { grantedAt: true },
      });

      await tx.auditEvent.create({
        data: {
          actorId: null,
          action: "ROLE_GRANTED",
          subjectType: "USER",
          subjectId: user.id,
          metadata: {
            role: "ADMIN",
            bootstrap: true,
          },
        },
      });

      return { granted: true, grantedAt: created.grantedAt };
    });

    if (result.granted) {
      console.log(
        `Rol ADMIN otorgado a "${user.email}" (${user.id}) y evento ROLE_GRANTED registrado (${result.grantedAt.toISOString()}).`,
      );
    } else {
      console.log(
        `Sin cambios: "${user.email}" (${user.id}) ya tenía el rol ADMIN desde ${result.grantedAt.toISOString()}.`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("Error ejecutando bootstrap-admin:", error);
  process.exit(1);
});
