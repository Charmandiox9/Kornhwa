import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
const { PrismaClient } = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
)("@kornhwa/database");
assert.equal(new URL(process.env.DATABASE_URL).hostname, "127.0.0.1");
const db = new PrismaClient();

const baseUrl = process.env.AUTH_BASE_URL ?? "http://localhost:3000";
assert.equal(baseUrl, "http://localhost:3000");
const mailpitUrl = process.env.MAILPIT_URL ?? "http://localhost:8025";
const timeoutMs = Number(process.env.AUTH_E2E_TIMEOUT_MS ?? 30_000);
const pollMs = 400;
const email = `qa-${randomUUID()}@example.test`;
const oldPassword = `Old-${randomUUID()}-aA9!`;
const newPassword = `New-${randomUUID()}-bB8!`;
const redirectTo = `${baseUrl}/restablecer`;
let cookie = "";

function url(base, path) {
  return new URL(path, `${base}/`).toString();
}

async function request(
  base,
  path,
  { method = "GET", body, headers = {}, redirect = "manual" } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url(base, path), {
      method,
      redirect,
      signal: controller.signal,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(base === baseUrl
          ? { origin: baseUrl, ...(cookie ? { cookie } : {}) }
          : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const setCookies = base === baseUrl ? response.headers.getSetCookie() : [];
    for (const value of setCookies) {
      const pair = value.split(";", 1)[0];
      const name = pair.slice(0, pair.indexOf("="));
      const existing = cookie
        .split("; ")
        .filter((item) => item && !item.startsWith(`${name}=`));
      if (pair.endsWith("=")) cookie = existing.join("; ");
      else cookie = [...existing, pair].join("; ");
    }
    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { response, data, text };
  } catch (error) {
    if (error?.name === "AbortError")
      throw new Error(`Tiempo agotado (${timeoutMs} ms): ${method} ${path}`);
    throw new Error(`No se pudo completar ${method} ${path}: ${error.message}`);
  } finally {
    clearTimeout(timer);
  }
}

function expectStatus(result, expected, context) {
  assert.equal(
    result.response.status,
    expected,
    `${context}: esperado HTTP ${expected}, recibido ${result.response.status}; respuesta: ${JSON.stringify(result.data)}`,
  );
}

async function waitForMail(subjectPart) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await request(mailpitUrl, "/api/v1/messages");
      assert.equal(
        result.response.ok,
        true,
        `Mailpit respondió HTTP ${result.response.status}`,
      );
      const messages = result.data?.messages ?? [];
      const match = messages.find((message) => {
        const recipients = (message.To ?? message.to ?? []).map((item) =>
          typeof item === "string"
            ? item
            : (item.Address ?? item.address ?? ""),
        );
        return (
          recipients.some(
            (recipient) => recipient.toLowerCase() === email.toLowerCase(),
          ) &&
          String(message.Subject ?? message.subject ?? "")
            .toLowerCase()
            .includes(subjectPart.toLowerCase())
        );
      });
      if (match) {
        const detail = await request(
          mailpitUrl,
          `/api/v1/message/${encodeURIComponent(match.ID ?? match.id)}`,
        );
        assert.equal(
          detail.response.ok,
          true,
          `No se pudo leer mensaje de Mailpit: HTTP ${detail.response.status}`,
        );
        const message = detail.data;
        return [
          message?.Text,
          message?.HTML,
          message?.text,
          message?.html,
          JSON.stringify(message),
        ]
          .filter(Boolean)
          .join("\n");
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  throw new Error(
    `No llegó a Mailpit el correo «${subjectPart}» para ${email} en ${timeoutMs} ms${lastError ? `: ${lastError.message}` : ""}`,
  );
}

function extractUrl(content, pattern, label) {
  const candidates = [...content.matchAll(/https?:\/\/[^\s"'<>\\]+/g)].map(
    ([value]) => value.replace(/&amp;/g, "&").replace(/[),.;]+$/, ""),
  );
  const found = candidates.find((candidate) => pattern.test(candidate));
  assert.ok(
    found,
    `No se encontró enlace de ${label} en el correo de Mailpit.`,
  );
  assert.equal(new URL(found).origin, baseUrl);
  return found;
}

async function main() {
  console.log(`Probando flujo de auth para ${email} contra ${baseUrl}`);

  const signup = await request(baseUrl, "/api/auth/sign-up/email", {
    method: "POST",
    body: {
      name: "QA lector",
      email,
      password: oldPassword,
      callbackURL: baseUrl + "/#ingresar",
    },
  });
  assert.ok(
    [200, 201].includes(signup.response.status),
    `Registro falló: HTTP ${signup.response.status}; ${JSON.stringify(signup.data)}`,
  );

  const verificationMail = await waitForMail("Verifica");
  const verificationLink = extractUrl(
    verificationMail,
    /verify-email|verification/i,
    "verificación",
  );
  const verified = await request(
    baseUrl,
    verificationLink.replace(baseUrl, ""),
    { redirect: "manual" },
  );
  assert.ok(
    [200, 302, 303].includes(verified.response.status),
    `Verificación falló: HTTP ${verified.response.status}; ${JSON.stringify(verified.data)}`,
  );

  const login = await request(baseUrl, "/api/auth/sign-in/email", {
    method: "POST",
    body: { email, password: oldPassword },
  });
  assert.equal(
    login.response.ok,
    true,
    `Login falló: HTTP ${login.response.status}; ${JSON.stringify(login.data)}`,
  );
  const me = await request(baseUrl, "/api/me");
  expectStatus(me, 200, "Sesión autenticada");
  assert.deepEqual(
    me.data?.roles,
    ["READER"],
    '/api/me debe devolver roles: ["READER"]',
  );
  assert.equal(
    me.data?.email,
    email,
    "/api/me debe identificar la cuenta recién registrada",
  );
  assert.ok(me.data?.id && me.data?.name, "/api/me debe devolver id y name");

  expectStatus(
    await request(baseUrl, "/api/admin/access"),
    403,
    "Lector en acceso admin",
  );
  expectStatus(
    await request(baseUrl, "/api/studio/access"),
    403,
    "Lector en acceso estudio",
  );
  const userId = me.data.id;
  for (const role of ["PUBLISHER", "ADMIN"]) {
    await db.userRole.create({ data: { role, userId } });
    try {
      expectStatus(await request(baseUrl, "/api/studio/access"), 200, role);
      expectStatus(
        await request(baseUrl, "/api/admin/access"),
        role === "ADMIN" ? 200 : 403,
        role,
      );
    } finally {
      await db.userRole.delete({ where: { userId_role: { userId, role } } });
    }
    expectStatus(
      await request(baseUrl, "/api/studio/access"),
      403,
      "Revocación inmediata",
    );
  }

  const resetRequest = await request(
    baseUrl,
    "/api/auth/request-password-reset",
    {
      method: "POST",
      body: { email, redirectTo },
    },
  );
  assert.equal(
    resetRequest.response.ok,
    true,
    `Solicitud de recuperación falló: HTTP ${resetRequest.response.status}; ${JSON.stringify(resetRequest.data)}`,
  );
  const resetMail = await waitForMail("Restablecer");
  const resetLink = extractUrl(
    resetMail,
    /reset-password/i,
    "restablecimiento",
  );
  assert.equal(
    new URL(resetLink).searchParams.get("callbackURL"),
    redirectTo,
    `El enlace de recuperación debe conservar redirectTo=${redirectTo}`,
  );
  const parsedResetLink = new URL(resetLink);
  const resetToken =
    parsedResetLink.searchParams.get("token") ??
    parsedResetLink.pathname.match(/\/reset-password\/([^/]+)/i)?.[1];
  assert.ok(resetToken, "El enlace de recuperación no contiene token.");
  const reset = await request(baseUrl, "/api/auth/reset-password", {
    method: "POST",
    body: { token: resetToken, newPassword },
  });
  assert.equal(
    reset.response.ok,
    true,
    `Restablecer contraseña falló: HTTP ${reset.response.status}; ${JSON.stringify(reset.data)}`,
  );

  expectStatus(
    await request(baseUrl, "/api/me"),
    401,
    "Revocación al cambiar la contraseña",
  );
  const logout = await request(baseUrl, "/api/auth/sign-out", {
    method: "POST",
    body: {},
  });
  assert.equal(
    logout.response.ok,
    true,
    `Cerrar sesión falló: HTTP ${logout.response.status}; ${JSON.stringify(logout.data)}`,
  );
  cookie = "";
  expectStatus(await request(baseUrl, "/api/me"), 401, "Sesión cerrada");

  const oldLogin = await request(baseUrl, "/api/auth/sign-in/email", {
    method: "POST",
    body: { email, password: oldPassword },
  });
  assert.ok(
    oldLogin.response.status >= 400,
    "La contraseña anterior no fue rechazada tras el restablecimiento.",
  );
  const newLogin = await request(baseUrl, "/api/auth/sign-in/email", {
    method: "POST",
    body: { email, password: newPassword },
  });
  assert.equal(
    newLogin.response.ok,
    true,
    `Login con contraseña nueva falló: HTTP ${newLogin.response.status}; ${JSON.stringify(newLogin.data)}`,
  );
  expectStatus(
    await request(baseUrl, "/api/me"),
    200,
    "Login con contraseña nueva",
  );
  expectStatus(
    await request(baseUrl, "/api/auth/sign-out", { method: "POST", body: {} }),
    200,
    "Cierre real",
  );
  expectStatus(await request(baseUrl, "/api/me"), 401, "Sesión cerrada");
  console.log(
    "OK: registro, verificación, permisos, recuperación, cierre de sesión y nueva contraseña.",
  );
}

main()
  .catch((error) => {
    console.error(`FALLO auth.integration: ${error.stack ?? error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.user.deleteMany({ where: { email } });
    await db.$disconnect();
  });
