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
let workId;

async function call(api, path, method = "GET", body, status = 200) {
  const res = await api.fetch("/api/" + path, {
    method,
    headers: {
      origin: base,
      "X-Kornhwa": path.startsWith("studio") ? "studio" : "library",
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
  if (res.headers()["content-type"]?.includes("image/")) return res.body();
  return res.json();
}

async function createAccount(label, role) {
  const ctx = await browser.newContext({ baseURL: base });
  const api = ctx.request;
  const email = "library-" + label + "-" + randomUUID() + "@example.test";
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
  await call(anonCtx.request, "library/collection", "GET", null, 401);

  const publisher = await createAccount("publisher", "PUBLISHER");
  const readerA = await createAccount("reader-a");
  const readerB = await createAccount("reader-b");

  const title = "Biblioteca " + randomUUID().slice(0, 8);
  const author = "Autor " + randomUUID().slice(0, 8);
  workId = (
    await publisher.req(
      "studio/works",
      "POST",
      {
        title,
        synopsis: "Obra de prueba para catálogo y biblioteca",
        author,
        type: "MANHWA",
        genres: ["Acción"],
        downloadsEnabled: false,
      },
      201,
    )
  ).id;

  const createChapter = (n) =>
    publisher.req(
      "studio/works/" + workId + "/chapters",
      "POST",
      { number: String(n), title: "Capítulo " + n },
      201,
    );

  const cap1Id = (await createChapter(1)).id;
  const cap2Id = (await createChapter(2)).id;

  const samples = await Promise.all(
    [0, 1, 2].map((i) =>
      readFile(new URL("../../web/public/art/" + i + ".webp", import.meta.url)),
    ),
  );

  await upload(publisher.req, cap1Id, [
    ["1.webp", samples[0]],
    ["2.webp", samples[1]],
    ["3.webp", samples[2]],
  ]);
  const cap1Ready = await wait(publisher.req, cap1Id);
  assert.equal(cap1Ready.pages.length, 3);
  await publish(publisher.req, cap1Ready);

  await upload(publisher.req, cap2Id, [
    ["1.webp", samples[0]],
    ["2.webp", samples[1]],
  ]);
  const cap2Ready = await wait(publisher.req, cap2Id);
  assert.equal(cap2Ready.pages.length, 2);
  await publish(publisher.req, cap2Ready);

  // Catálogo público
  const byQuery = await call(
    anonCtx.request,
    "catalog?q=" + encodeURIComponent(title),
  );
  assert.ok(byQuery.some((w) => w.id === workId));
  const byMissingQuery = await call(
    anonCtx.request,
    "catalog?q=" + encodeURIComponent("SinResultados-" + randomUUID()),
  );
  assert.equal(
    byMissingQuery.some((w) => w.id === workId),
    false,
  );

  const byType = await call(anonCtx.request, "catalog?type=MANHWA");
  assert.ok(byType.some((w) => w.id === workId));
  const byOtherType = await call(anonCtx.request, "catalog?type=MANGA");
  assert.equal(
    byOtherType.some((w) => w.id === workId),
    false,
  );

  const byGenre = await call(
    anonCtx.request,
    "catalog?genre=" + encodeURIComponent("Acción"),
  );
  assert.ok(byGenre.some((w) => w.id === workId));
  const byOtherGenre = await call(
    anonCtx.request,
    "catalog?genre=" + encodeURIComponent("Inexistente-" + randomUUID()),
  );
  assert.equal(
    byOtherGenre.some((w) => w.id === workId),
    false,
  );

  const byStatus = await call(anonCtx.request, "catalog?status=ONGOING");
  assert.ok(byStatus.some((w) => w.id === workId));
  const byOtherStatus = await call(anonCtx.request, "catalog?status=COMPLETED");
  assert.equal(
    byOtherStatus.some((w) => w.id === workId),
    false,
  );

  const alias = "Éter " + randomUUID().slice(0, 8);
  const combined = new URLSearchParams({
    q: alias.replace("É", "e"),
    genre: "Acción",
    type: "MANHWA",
    status: "CANCELLED",
  });
  const matches = () => call(anonCtx.request, "catalog?" + combined);
  await publisher.req("studio/works/" + workId, "PATCH", { aliases: [alias] });
  assert.deepEqual(await matches(), []);
  await publisher.req("studio/works/" + workId, "PATCH", {
    status: "CANCELLED",
  });
  assert.deepEqual(
    (await matches()).map((work) => work.id),
    [workId],
  );
  await publisher.req("studio/works/" + workId, "PATCH", { status: "ONGOING" });

  const genres = await call(anonCtx.request, "catalog/genres");
  assert.ok(Array.isArray(genres) && genres.includes("Acción"));

  const workDetail = await call(anonCtx.request, "catalog/works/" + workId);
  assert.equal(workDetail.id, workId);
  assert.equal(workDetail.chapterCount, 2);
  assert.deepEqual(
    workDetail.chapters.map((c) => c.id),
    [cap1Id],
  );
  const chapters = await call(
    anonCtx.request,
    "catalog/works/" + workId + "/chapters?order=asc",
  );
  assert.deepEqual(
    chapters.items.map((c) => c.id),
    [cap1Id, cap2Id],
  );

  const ch1 = await call(anonCtx.request, "catalog/chapters/" + cap1Id);
  assert.equal(ch1.prevChapterId, null);
  assert.equal(ch1.nextChapterId, cap2Id);
  assert.equal(ch1.pages.length, 3);
  for (const p of ch1.pages) {
    assert.ok(typeof p.id === "string" && p.id.length > 0);
    assert.ok(typeof p.stableId === "string" && p.stableId.length > 0);
  }

  const ch2 = await call(anonCtx.request, "catalog/chapters/" + cap2Id);
  assert.equal(ch2.prevChapterId, cap1Id);
  assert.equal(ch2.nextChapterId, null);
  assert.equal(ch2.pages.length, 2);
  for (const p of ch2.pages) {
    assert.ok(typeof p.id === "string" && p.id.length > 0);
    assert.ok(typeof p.stableId === "string" && p.stableId.length > 0);
  }
  console.log(
    "OK · catálogo público, filtros, géneros y navegación de capítulos",
  );

  // Biblioteca personal y aislamiento entre lectores
  const pending = await readerA.req("library/collection/" + workId, "PUT", {
    status: "PENDING",
  });
  assert.equal(pending.status, "PENDING");

  const following = await readerA.req("library/collection/" + workId, "PUT", {
    status: "FOLLOWING",
  });
  assert.equal(following.status, "FOLLOWING");

  const page2 = ch1.pages[1];
  const savedProgress = await readerA.req("library/progress/" + workId, "PUT", {
    chapterId: cap1Id,
    pageId: page2.stableId,
    position: 0.5,
    pageOffset: 0.375,
    version: 0,
  });
  assert.equal(Number(savedProgress.pageOffset), 0.375);
  assert.equal(savedProgress.version, 1);
  assert.equal(savedProgress.chapterId, cap1Id);
  assert.equal(savedProgress.pageId, page2.stableId);

  await readerA.req(
    "library/progress/" + workId,
    "PUT",
    {
      chapterId: cap1Id,
      pageId: page2.stableId,
      position: 0.6,
      version: 0,
    },
    409,
  );

  const readRes = await readerA.req(
    "library/read/" + cap1Id,
    "POST",
    {},
    [200, 201],
  );
  assert.equal(readRes.read, true);

  // Aislamiento de Lector B
  const colB = await readerB.req("library/collection");
  assert.equal(
    colB.some((e) => e.workId === workId),
    false,
  );
  const workStateB = await readerB.req("library/works/" + workId);
  assert.equal(workStateB.collection, null);
  assert.equal(workStateB.progress, null);
  assert.deepEqual(workStateB.readChapterIds, []);
  assert.equal(workStateB.savedChapter, null);
  assert.equal(workStateB.nextUnreadChapter.id, cap1Id);

  // Lector A marca COMPLETED y elimina de la colección conservando progreso y leídos
  const completed = await readerA.req("library/collection/" + workId, "PUT", {
    status: "COMPLETED",
  });
  assert.equal(completed.status, "COMPLETED");

  const deleted = await readerA.req("library/collection/" + workId, "DELETE");
  assert.equal(deleted.removed, true);

  const colAAfterDelete = await readerA.req("library/collection");
  assert.equal(
    colAAfterDelete.some((e) => e.workId === workId),
    false,
  );

  const workStateA = await readerA.req("library/works/" + workId);
  assert.equal(workStateA.collection, null);
  assert.ok(workStateA.progress);
  assert.equal(Number(workStateA.progress.pageOffset), 0.375);
  assert.equal(workStateA.progress.version, 1);
  assert.equal(workStateA.progress.chapterId, cap1Id);
  assert.equal(workStateA.progress.pageId, page2.stableId);
  assert.ok(workStateA.readChapterIds.includes(cap1Id));
  assert.equal(workStateA.savedChapter.id, cap1Id);
  assert.equal(workStateA.nextUnreadChapter.id, cap2Id);
  console.log(
    "OK · colección, progreso optimista 409, capítulos leídos, aislamiento y conservación tras quitar de lista",
  );

  // Re-guardar obra para verificar UI en otro dispositivo con Lector A
  await readerA.req("library/collection/" + workId, "PUT", {
    status: "FOLLOWING",
  });

  const device2 = await browser.newContext({ baseURL: base });
  const page = await device2.newPage();
  await page.goto("/#ingresar");
  await page.locator('input[name="email"]').fill(readerA.email);
  await page.locator('input[name="password"]').fill(readerA.password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.getByRole("heading", { name: "Datos de la cuenta" }).waitFor();

  await page.goto("/#mis-manhwas");
  await page.getByText(title).first().waitFor();
  for (const width of [1440, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: "test-results/library-" + width + ".jpg" });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      "Desbordamiento " + width,
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await page
    .locator('a[href="/obra/' + workId + '"]')
    .first()
    .click();
  await page.getByRole("heading", { name: title }).waitFor();
  await page.getByRole("link", { name: "Continuar Cap. 2" }).waitFor();
  await page.getByText(/Leído/i).first().waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    "Desbordamiento ficha",
  );

  await page.goto("/leer/" + cap1Id);
  await page.locator(".lib-reader-pages img").first().waitFor();
  await page
    .locator(".lib-reader-pages img")
    .first()
    .evaluate((img) => img.decode());
  assert.equal(await page.locator(".lib-reader-pages img").count(), 3);
  await page
    .getByText(/Leído|Reanud|Pág(ina)?\s*2/i)
    .first()
    .waitFor();

  await page.getByRole("button", { name: "Por páginas" }).click();
  assert.equal(await page.locator(".lib-reader-pages img").count(), 1);
  await page.getByRole("button", { name: "Continuo" }).waitFor();
  const nextPageBtn = page.getByRole("button", { name: "Siguiente" });
  if (await nextPageBtn.isEnabled()) await nextPageBtn.click();

  await page.getByRole("button", { name: "Continuo" }).click();
  assert.equal(await page.locator(".lib-reader-pages img").count(), 3);

  await page
    .locator('a[href="/leer/' + cap2Id + '"]')
    .first()
    .click();
  await page.waitForFunction((id) => location.pathname.includes(id), cap2Id);
  await page
    .locator(".lib-reader-title")
    .filter({ hasText: /Cap\.\s*2\b/ })
    .waitFor();
  await page.locator(".lib-reader-pages img").first().waitFor();
  assert.equal(await page.locator(".lib-reader-pages img").count(), 2);
  await page
    .locator(".lib-reader-pages img")
    .first()
    .evaluate((img) => img.decode());
  console.log(
    "OK · inicio de sesión en nuevo dispositivo, Mis manhwas, ficha de serie y lector con reanudación",
  );
} finally {
  await browser.close();
  if (workId) {
    const jobs = await db.job.findMany({ where: { workId } });
    for (const j of jobs)
      for (const f of j.payload?.files ?? []) keys.add(f.key);
    for (const p of await db.page.findMany({
      where: { revision: { chapter: { workId } } },
    })) {
      keys.add(p.objectKey);
      keys.add(p.objectKey + ".thumb.webp");
    }
    await db.work.deleteMany({ where: { id: workId } });
    for (const Key of keys)
      await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key }));
  }
  if (userIds.length)
    await db.auditEvent.deleteMany({ where: { actorId: { in: userIds } } });
  if (emails.length)
    await db.user.deleteMany({ where: { email: { in: emails } } });
  await db.$disconnect();
  s3.destroy();
}
