import { PrismaClient } from "@kornhwa/database";
import { S3Client, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const base = "http://localhost:3000";
const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY } = process.env;
for (const url of [S3_ENDPOINT, process.env.DATABASE_URL])
  assert.equal(new URL(url).hostname, "127.0.0.1");

const db = new PrismaClient();
const s3 = new S3Client({
  region: "us-east-1",
  endpoint: S3_ENDPOINT,
  forcePathStyle: true,
  credentials: { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY },
});

const browser = await chromium.launch();
const keys = new Set();
const userIds = [];
const emails = [];
const workIds = [];
const chapterIds = [];

function kornhwaHeader(path) {
  if (path.startsWith("studio")) return "studio";
  if (path.startsWith("admin")) return "admin";
  if (path === "me" || path.startsWith("me/")) return "account";
  return "library";
}

async function call(api, path, method = "GET", body, status = 200) {
  const res = await api.fetch("/api/" + path, {
    method,
    headers: {
      origin: base,
      "X-Kornhwa": kornhwaHeader(path),
    },
    ...(body instanceof FormData
      ? { multipart: body }
      : body !== undefined && body !== null
        ? { data: body }
        : {}),
  });
  const allowed = Array.isArray(status) ? status : [status];
  if (!allowed.includes(res.status()))
    throw Error(
      method +
        " " +
        path +
        " " +
        res.status() +
        " expected " +
        allowed.join("/") +
        " " +
        (await res.text()).slice(0, 300),
    );
  const contentType = res.headers()["content-type"] ?? "";
  if (contentType.includes("image/") || contentType.includes("application/zip"))
    return res.body();
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function createAccount(label, role) {
  const ctx = await browser.newContext({ baseURL: base });
  const api = ctx.request;
  const email = "phase5-" + label + "-" + randomUUID() + "@example.test";
  const password = randomUUID();
  emails.push(email);
  await call(api, "auth/sign-up/email", "POST", {
    name: "Prueba " + label,
    email,
    password,
  });
  const user = await db.user.update({
    where: { email },
    data: { emailVerified: true },
  });
  userIds.push(user.id);
  if (role) {
    await db.userRole.create({ data: { userId: user.id, role } });
  }
  await call(api, "auth/sign-in/email", "POST", { email, password });
  return {
    id: user.id,
    email,
    password,
    ctx,
    req: (path, method = "GET", body, status = 200) =>
      call(api, path, method, body, status),
  };
}

const chapter = (id) => "studio/chapters/" + id;

async function upload(req, id, files, status = 202) {
  const batch = new FormData();
  for (const [name, data] of files)
    batch.append(
      "files",
      new Blob([data], {
        type: name.endsWith("pdf") ? "application/pdf" : "image/webp",
      }),
      name,
    );
  return req(chapter(id) + "/import", "POST", batch, status);
}

async function wait(req, id, state = "SUCCEEDED") {
  for (let i = 0; i < 100; i++) {
    const c = await req(chapter(id));
    if (["SUCCEEDED", "FAILED", "CANCELLED"].includes(c.job?.status)) {
      assert.equal(c.job.status, state, JSON.stringify(c.job));
      for (const p of await db.page.findMany({
        where: { revisionId: c.revisionId },
      })) {
        keys.add(p.objectKey);
        keys.add(p.objectKey + ".thumb.webp");
      }
      return c;
    }
    await delay(500);
  }
  throw Error("El trabajador no terminó " + id);
}

function publish(req, c, status = 201) {
  return req(
    chapter(c.id) + "/publish",
    "POST",
    { revisionId: c.revisionId, version: c.version, confirmed: true },
    status,
  );
}

try {
  const anonCtx = await browser.newContext({ baseURL: base });
  const admin = await createAccount("admin", "ADMIN");
  const publisher = await createAccount("publisher", "PUBLISHER");
  const reader = await createAccount("reader");
  await reader.req("admin/dependencies", "GET", null, 403);
  assert.deepEqual(await admin.req("admin/dependencies"), {
    queue: "ok",
    storage: "ok",
  });

  const samples = await Promise.all(
    [0, 1, 2].map((i) =>
      readFile(new URL("../../web/public/art/" + i + ".webp", import.meta.url)),
    ),
  );

  // Obra A: descargas habilitadas, 2 páginas en Cap. 1
  const titleA = "Descargas Sí " + randomUUID().slice(0, 8);
  const workAId = (
    await publisher.req(
      "studio/works",
      "POST",
      {
        title: titleA,
        synopsis: "Obra de prueba con descargas habilitadas",
        author: "Autor A",
        type: "MANHWA",
        genres: ["Acción"],
        downloadsEnabled: true,
      },
      201,
    )
  ).id;
  workIds.push(workAId);

  const capA1Id = (
    await publisher.req(
      "studio/works/" + workAId + "/chapters",
      "POST",
      { number: "1", title: "Capítulo 1" },
      201,
    )
  ).id;
  chapterIds.push(capA1Id);

  await upload(publisher.req, capA1Id, [
    ["1.webp", samples[0]],
    ["2.webp", samples[1]],
  ]);
  const capA1Ready = await wait(publisher.req, capA1Id);
  assert.equal(capA1Ready.pages.length, 2);
  await publish(publisher.req, capA1Ready);

  // Obra B: descargas deshabilitadas, 1 página en Cap. 1
  const titleB = "Descargas No " + randomUUID().slice(0, 8);
  const workBId = (
    await publisher.req(
      "studio/works",
      "POST",
      {
        title: titleB,
        synopsis: "Obra de prueba con descargas deshabilitadas",
        author: "Autor B",
        type: "MANHWA",
        genres: ["Acción"],
        downloadsEnabled: false,
      },
      201,
    )
  ).id;
  workIds.push(workBId);

  const capB1Id = (
    await publisher.req(
      "studio/works/" + workBId + "/chapters",
      "POST",
      { number: "1", title: "Capítulo 1" },
      201,
    )
  ).id;
  chapterIds.push(capB1Id);

  await upload(publisher.req, capB1Id, [["1.webp", samples[2]]]);
  const capB1Ready = await wait(publisher.req, capB1Id);
  assert.equal(capB1Ready.pages.length, 1);
  await publish(publisher.req, capB1Ready);

  // Pruebas de descarga ZIP (/api/downloads/chapters/:chapterId)
  await call(
    anonCtx.request,
    "downloads/chapters/" + capA1Id,
    "GET",
    null,
    401,
  );
  await reader.req("downloads/chapters/" + capB1Id, "GET", null, 403);

  const zipRes = await reader.ctx.request.fetch(
    "/api/downloads/chapters/" + capA1Id,
  );
  assert.equal(zipRes.status(), 200);
  const zipContentType = zipRes.headers()["content-type"] ?? "";
  assert.ok(
    zipContentType.includes("application/zip"),
    "Content-Type inesperado: " + zipContentType,
  );
  const zipBuffer = await zipRes.body();
  assert.equal(
    zipBuffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
    true,
    "El archivo descargado no comienza con firma ZIP PK\\x03\\x04",
  );
  assert.ok(
    zipBuffer.includes(Buffer.from("001.webp", "utf8")),
    "El ZIP no contiene 001.webp",
  );
  assert.ok(
    zipBuffer.includes(Buffer.from("002.webp", "utf8")),
    "El ZIP no contiene 002.webp",
  );

  // Retirar obra A y verificar 404 al intentar descargar
  await publisher.req("studio/works/" + workAId + "/withdraw", "POST", {}, 201);
  await reader.req("downloads/chapters/" + capA1Id, "GET", null, 404);
  console.log("OK · descargas ZIP (401, 403, 200 STORE y 404 tras retirar)");

  // Edición de perfil via API (X-Kornhwa: account)
  const apiName = "Lector API " + randomUUID().slice(0, 6);
  const patchedMeRes = await reader.ctx.request.fetch("/api/me", {
    method: "PATCH",
    headers: { "X-Kornhwa": "account" },
    data: { name: apiName },
  });
  assert.equal(patchedMeRes.status(), 200);
  const patchedMe = await patchedMeRes.json();
  assert.equal(patchedMe.id, reader.id);
  assert.equal(patchedMe.name, apiName);

  const meAfterApi = await reader.req("me");
  assert.equal(meAfterApi.name, apiName);

  // Edición de perfil en Chromium (#perfil)
  const uiName = "Lector Web " + randomUUID().slice(0, 6);
  const readerUiCtx = await browser.newContext({ baseURL: base });
  const readerPage = await readerUiCtx.newPage();
  await readerPage.goto("/#ingresar");
  await readerPage.locator('input[name="email"]').fill(reader.email);
  await readerPage.locator('input[name="password"]').fill(reader.password);
  await readerPage.getByRole("button", { name: "Iniciar sesión" }).click();
  await readerPage
    .getByRole("heading", { name: "Datos de la cuenta" })
    .waitFor();

  await readerPage.goto("/#perfil");
  await readerPage
    .getByRole("heading", { name: "Datos de la cuenta" })
    .waitFor();
  const nameInput = readerPage
    .getByRole("textbox", { name: /nombre/i })
    .or(readerPage.locator('input[name="name"]'))
    .first();
  await nameInput.waitFor();
  await nameInput.fill(uiName);
  const profileForm = readerPage.locator("form").filter({ has: nameInput });
  await Promise.all([
    readerPage.waitForResponse(
      (res) =>
        res.url().includes("/api/me") &&
        res.request().method() === "PATCH" &&
        res.status() === 200,
    ),
    profileForm.getByRole("button", { name: /guardar|actualizar/i }).click(),
  ]);

  await readerPage.reload();
  await readerPage
    .getByRole("heading", { name: "Datos de la cuenta" })
    .waitFor();
  await readerPage.waitForFunction(
    (expected) =>
      document.body.innerText.includes(expected) ||
      Array.from(document.querySelectorAll("input")).some(
        (el) => el.value === expected,
      ),
    uiName,
  );
  const meAfterUi = await reader.req("me");
  assert.equal(meAfterUi.name, uiName);
  console.log("OK · edición de perfil via API y Chromium (#perfil)");

  // Administración API (/api/admin/*)
  await reader.req("admin/users", "GET", null, 403);
  await reader.req("admin/audit", "GET", null, 403);

  const granted = await admin.req(
    "admin/users/" + reader.id + "/roles",
    "POST",
    { role: "PUBLISHER" },
    201,
  );
  assert.equal(granted.userId, reader.id);
  assert.ok(granted.roles.includes("PUBLISHER"));

  await admin.req(
    "admin/users/" + admin.id + "/roles/ADMIN",
    "DELETE",
    null,
    409,
  );

  const revoked = await admin.req(
    "admin/users/" + reader.id + "/roles/PUBLISHER",
    "DELETE",
    null,
    200,
  );
  assert.equal(revoked.userId, reader.id);
  assert.equal(revoked.roles.includes("PUBLISHER"), false);

  const assigned = await admin.req(
    "admin/works/" + workBId + "/assignments",
    "POST",
    { userId: publisher.id },
    201,
  );
  assert.equal(assigned.workId, workBId);
  assert.ok(assigned.assignedUserIds.includes(publisher.id));

  const unassigned = await admin.req(
    "admin/works/" + workBId + "/assignments/" + publisher.id,
    "DELETE",
    null,
    200,
  );
  assert.equal(unassigned.workId, workBId);
  assert.equal(unassigned.assignedUserIds.includes(publisher.id), false);

  const audit = await admin.req("admin/audit?limit=50");
  assert.ok(Array.isArray(audit));
  for (const [action, subjectId] of [
    ["ROLE_GRANTED", reader.id],
    ["ROLE_REVOKED", reader.id],
    ["WORK_ASSIGNED", workBId],
    ["WORK_UNASSIGNED", workBId],
    ["CHAPTER_DOWNLOADED", capA1Id],
    ["PROFILE_UPDATED", reader.id],
  ]) {
    assert.ok(
      audit.some((e) => e.action === action && e.subjectId === subjectId),
      "Falta evento de auditoría " + action + " para " + subjectId,
    );
  }
  console.log("OK · administración API y auditoría de eventos");

  // Administración UI (#admin) en Chromium
  const adminUiCtx = await browser.newContext({ baseURL: base });
  const adminPage = await adminUiCtx.newPage();
  await adminPage.goto("/#ingresar");
  await adminPage.locator('input[name="email"]').fill(admin.email);
  await adminPage.locator('input[name="password"]').fill(admin.password);
  await adminPage.getByRole("button", { name: "Iniciar sesión" }).click();
  await adminPage
    .getByRole("heading", { name: "Datos de la cuenta" })
    .waitFor();

  await adminPage.goto("/#admin");
  const tabUsers = adminPage
    .getByRole("tab", { name: "Usuarios y roles" })
    .or(adminPage.getByRole("button", { name: "Usuarios y roles" }))
    .first();
  const tabAssignments = adminPage
    .getByRole("tab", { name: "Asignaciones" })
    .or(adminPage.getByRole("button", { name: "Asignaciones" }))
    .first();
  const tabAudit = adminPage
    .getByRole("tab", { name: "Auditoría" })
    .or(adminPage.getByRole("button", { name: "Auditoría" }))
    .first();

  await tabUsers.waitFor();
  await tabAssignments.waitFor();
  await tabAudit.waitFor();

  await tabUsers.click();
  await adminPage.getByText(reader.email).first().waitFor();

  await tabAssignments.click();
  await adminPage
    .locator("option", { hasText: titleB })
    .first()
    .waitFor({ state: "attached" });

  await tabAudit.click();
  await adminPage
    .getByText(
      /ROLE_GRANTED|PROFILE_UPDATED|CHAPTER_DOWNLOADED|Rol|Perfil|Descarga/i,
    )
    .first()
    .waitFor();

  await tabUsers.click();
  for (const width of [1440, 768, 360]) {
    await adminPage.setViewportSize({ width, height: 900 });
    await adminPage.screenshot({
      path: "test-results/admin-" + width + ".jpg",
    });
    assert.ok(
      await adminPage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      "Desbordamiento " + width,
    );
  }
  console.log("OK · panel #admin, 3 pestañas y capturas sin desbordamiento");
} finally {
  await browser.close();
  if (workIds.length) {
    const chapters = await db.chapter.findMany({
      where: { workId: { in: workIds } },
      select: { id: true },
    });
    for (const c of chapters) {
      if (!chapterIds.includes(c.id)) chapterIds.push(c.id);
    }
    const jobs = await db.job.findMany({ where: { workId: { in: workIds } } });
    for (const j of jobs)
      for (const f of j.payload?.files ?? []) keys.add(f.key);
    for (const p of await db.page.findMany({
      where: { revision: { chapter: { workId: { in: workIds } } } },
    })) {
      keys.add(p.objectKey);
      keys.add(p.objectKey + ".thumb.webp");
    }
    await db.work.deleteMany({ where: { id: { in: workIds } } });
    for (const Key of keys)
      await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key }));
  }
  const subjectIds = [...userIds, ...workIds, ...chapterIds];
  if (userIds.length || subjectIds.length) {
    await db.auditEvent.deleteMany({
      where: {
        OR: [
          ...(userIds.length ? [{ actorId: { in: userIds } }] : []),
          ...(subjectIds.length ? [{ subjectId: { in: subjectIds } }] : []),
        ],
      },
    });
  }
  if (emails.length)
    await db.user.deleteMany({ where: { email: { in: emails } } });
  await db.$disconnect();
  s3.destroy();
}
