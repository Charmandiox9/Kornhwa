import { PrismaClient } from "@kornhwa/database";
import { S3Client, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { chromium } from "@playwright/test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// Prueba de integración con servicios locales + API pública real de ManhwaWeb.
// Requiere: Docker Compose activo, API, worker y web en marcha, y acceso a internet.
const base = "http://localhost:3000";
const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY } = process.env;
for (const url of [S3_ENDPOINT, process.env.DATABASE_URL]) {
  assert.equal(new URL(url).hostname, "127.0.0.1");
}
const db = new PrismaClient();
const s3 = new S3Client({
  region: "us-east-1",
  endpoint: S3_ENDPOINT,
  forcePathStyle: true,
  credentials: { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY },
});
const email = "manhwaweb-" + randomUUID() + "@example.test";
const password = randomUUID();
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: base });
const api = context.request;
const headers = { origin: base, "X-Kornhwa": "studio" };
const workIds = [];
let userId;
const SOURCE_BY_SOURCE = "es-dificil-enamorarse-en-el-campo_1786849749749";
const SOURCE_BY_TITLE = "puedo-besarte_1795652400938";

async function call(path, method = "GET", body, status = 200) {
  const res = await api.fetch("/api/" + path, {
    method,
    headers,
    ...(body !== undefined && body !== null ? { data: body } : {}),
  });
  if (res.status() !== status) {
    throw Error(
      `${method} ${path} -> ${res.status()} (esperado ${status}): ${(await res.text()).slice(0, 500)}`,
    );
  }
  const contentType = res.headers()["content-type"] || "";
  if (contentType.startsWith("image/")) {
    return { body: await res.body(), contentType };
  }
  return res.json().catch(() => null);
}

async function waitChapter(id, expected = "SUCCEEDED", timeoutMs = 180000) {
  const start = Date.now();
  for (;;) {
    const chapter = await call("studio/chapters/" + id);
    if (["SUCCEEDED", "FAILED", "CANCELLED"].includes(chapter.job?.status)) {
      assert.equal(chapter.job.status, expected, JSON.stringify(chapter.job));
      return chapter;
    }
    if (Date.now() - start > timeoutMs) {
      throw Error(
        `El worker no terminó el capítulo ${id}: ${JSON.stringify(chapter.job)}`,
      );
    }
    await delay(1000);
  }
}

try {
  await call("auth/sign-up/email", "POST", {
    name: "Prueba ManhwaWeb",
    email,
    password,
  });
  const user = await db.user.update({
    where: { email },
    data: { emailVerified: true },
  });
  userId = user.id;
  await call("auth/sign-in/email", "POST", { email, password });

  // Un lector sin rol de publicador no puede usar la importación.
  await call(
    "studio/imports/manhwaweb/search?q=puedo%20besarte&page=0",
    "GET",
    null,
    403,
  );
  await db.userRole.create({ data: { userId, role: "PUBLISHER" } });

  // Búsqueda y proxy de portada.
  const search = await call(
    "studio/imports/manhwaweb/search?q=" +
      encodeURIComponent("puedo besarte") +
      "&page=0",
  );
  assert.ok(Array.isArray(search.items) && search.items.length > 0);
  const searchItem = search.items.find(
    (item) => item.sourceId === SOURCE_BY_TITLE,
  );
  assert.ok(searchItem, "No apareció la obra de búsqueda esperada");
  assert.equal(searchItem.alreadyImported, false);
  assert.match(
    searchItem.coverUrl,
    /^\/api\/studio\/imports\/manhwaweb\/image\?url=/,
  );
  const coverRes = await api.get(searchItem.coverUrl);
  assert.equal(coverRes.status(), 200);
  assert.ok((await coverRes.body()).length > 100);
  assert.match(coverRes.headers()["content-type"], /^image\//);
  await call(
    "studio/imports/manhwaweb/image?url=" +
      encodeURIComponent("https://evil.example/a.webp"),
    "GET",
    null,
    400,
  );

  // Vista previa de la obra que se vinculará por título.
  const titlePreview = await call(
    "studio/imports/manhwaweb/works/" + encodeURIComponent(SOURCE_BY_TITLE),
  );
  assert.equal(titlePreview.alreadyImported, false);
  assert.equal(titlePreview.chapters.length, 1);
  assert.equal(titlePreview.chapters[0].number, "1");
  assert.match(
    titlePreview.coverUrl,
    /^\/api\/studio\/imports\/manhwaweb\/image\?url=/,
  );

  // Obra creada a mano con el mismo título que en ManhwaWeb.
  const manual = await call(
    "studio/works",
    "POST",
    {
      title: titlePreview.title,
      synopsis: "Obra manual de prueba para vincular por título.",
      author: "Prueba",
      type: titlePreview.type,
      genres: titlePreview.genres,
      aliases: [],
      downloadsEnabled: false,
    },
    201,
  );
  workIds.push(manual.id);

  // Capítulo inexistente rechazado antes de importar.
  await call(
    "studio/imports/manhwaweb",
    "POST",
    { sourceId: SOURCE_BY_TITLE, chapterNumbers: ["99"] },
    400,
  );

  // Vista previa e importación de una obra con 2 capítulos (solo el 1).
  const preview = await call(
    "studio/imports/manhwaweb/works/" + encodeURIComponent(SOURCE_BY_SOURCE),
  );
  assert.deepEqual(
    preview.chapters.map((chapter) => chapter.number),
    ["1", "2"],
  );
  assert.equal(preview.alreadyImported, false);
  const imported = await call(
    "studio/imports/manhwaweb",
    "POST",
    { sourceId: SOURCE_BY_SOURCE, chapterNumbers: ["1"] },
    201,
  );
  workIds.push(imported.workId);
  assert.equal(imported.chaptersQueued, 1);
  assert.deepEqual(imported.chapterNumbers, ["1"]);
  assert.equal(imported.coverImported, true, JSON.stringify(imported.warnings));
  assert.deepEqual(imported.warnings, []);
  await call(
    "studio/imports/manhwaweb",
    "POST",
    { sourceId: SOURCE_BY_SOURCE, chapterNumbers: ["2"] },
    409,
  );
  const importedPreview = await call(
    "studio/imports/manhwaweb/works/" + encodeURIComponent(SOURCE_BY_SOURCE),
  );
  assert.equal(importedPreview.alreadyImported, true);
  assert.equal(importedPreview.existingWorkId, imported.workId);
  const duplicateSearch = await call(
    "studio/imports/manhwaweb/search?q=" +
      encodeURIComponent(preview.title) +
      "&page=0",
  );
  assert.equal(
    duplicateSearch.items.find((item) => item.sourceId === SOURCE_BY_SOURCE)
      ?.alreadyImported,
    true,
  );

  // Estado persistido de la obra importada y su primer trabajo remoto.
  const stored = await db.work.findUnique({
    where: { id: imported.workId },
    include: {
      chapters: { include: { revisions: true } },
      aliases: true,
      genres: true,
    },
  });
  assert.equal(stored.source, "manhwaweb");
  assert.equal(stored.sourceId, SOURCE_BY_SOURCE);
  assert.equal(stored.status, "DRAFT");
  assert.ok(stored.coverObjectKey);
  assert.equal(stored.chapters.length, 1);
  assert.equal(stored.chapters[0].status, "PROCESSING");
  const job = await db.job.findFirst({
    where: { revisionId: stored.chapters[0].revisions[0].id },
  });
  assert.equal(job.payload.kind, "remote-images");
  assert.equal(job.payload.source, "manhwaweb");
  assert.match(job.payload.chapterSlug, /-1_01$/);
  assert.equal(
    job.payload.coverUrl,
    undefined,
    "La obra sin previews no debe enviar coverUrl",
  );

  // El worker descarga las imágenes, las procesa y publica páginas privadas.
  const firstChapter = await waitChapter(stored.chapters[0].id);
  assert.equal(firstChapter.revisionStatus, "READY");
  assert.ok(firstChapter.pages.length > 0, "El capítulo no generó páginas");
  assert.equal(
    firstChapter.coverUrl,
    `/api/media/chapters/${firstChapter.id}/cover`,
  );
  const firstStoredChapter = await db.chapter.findUnique({
    where: { id: firstChapter.id },
    select: { coverObjectKey: true },
  });
  assert.match(
    firstStoredChapter.coverObjectKey ?? "",
    new RegExp(`^covers/chapters/${firstChapter.id}/.+\\.webp$`),
  );
  const firstCoverRes = await api.get(firstChapter.coverUrl);
  assert.equal(firstCoverRes.status(), 200);
  assert.match(firstCoverRes.headers()["content-type"], /^image\//);
  assert.ok((await firstCoverRes.body()).length > 100);
  const anon = await browser.newContext({ baseURL: base });
  try {
    const anonRes = await anon.request.get(firstChapter.coverUrl);
    assert.equal(anonRes.status(), 404);
  } finally {
    await anon.close();
  }
  console.log(
    `OK · importación, portada de obra y de capítulo (primera página), deduplicación y capítulo 1 procesado (${firstChapter.pages.length} páginas)`,
  );

  // Obra manual sin coincidencia en ManhwaWeb.
  const unknown = await call(
    "studio/works",
    "POST",
    {
      title: "Obra inexistente " + randomUUID().slice(0, 8),
      synopsis: "No existe en ManhwaWeb.",
      author: "Prueba",
      type: "MANHWA",
      genres: [],
      aliases: [],
      downloadsEnabled: false,
    },
    201,
  );
  workIds.push(unknown.id);

  // Actualizar obras: agrega el cap. 2 por source y el cap. 1 por título.
  const report = await call("studio/imports/manhwaweb/refresh", "POST", {});
  assert.equal(report.checked, 3);
  assert.equal(report.matched, 2);
  assert.equal(report.upToDate, 0);
  assert.equal(report.chaptersQueued, 2);
  assert.equal(report.errors.length, 0);
  const updatedBySource = report.updated.find(
    (item) => item.workId === imported.workId,
  );
  assert.ok(updatedBySource);
  assert.equal(updatedBySource.matchedBy, "source");
  assert.deepEqual(updatedBySource.addedChapters, ["2"]);
  const updatedByTitle = report.updated.find(
    (item) => item.workId === manual.id,
  );
  assert.ok(updatedByTitle);
  assert.equal(updatedByTitle.matchedBy, "title");
  assert.deepEqual(updatedByTitle.addedChapters, ["1"]);
  assert.equal(report.skipped.length, 1);
  assert.equal(report.skipped[0].workId, unknown.id);
  assert.match(
    report.skipped[0].reason,
    /No se encontró una obra con el mismo título/,
  );

  // La obra manual quedó vinculada a su fuente y ambas tienen capítulos nuevos.
  const linkedManual = await db.work.findUnique({
    where: { id: manual.id },
    include: { chapters: { include: { revisions: true } } },
  });
  assert.equal(linkedManual.source, "manhwaweb");
  assert.equal(linkedManual.sourceId, SOURCE_BY_TITLE);
  assert.equal(linkedManual.chapters.length, 1);
  const sourceChapters = await db.chapter.findMany({
    where: { workId: imported.workId },
    include: { revisions: true },
    orderBy: { editorialOrder: "asc" },
  });
  assert.deepEqual(
    sourceChapters.map((chapter) => Number(chapter.number)),
    [1, 2],
  );
  const secondChapter = await waitChapter(sourceChapters[1].id);
  const manualChapter = await waitChapter(linkedManual.chapters[0].id);
  assert.ok(secondChapter.pages.length > 0);
  assert.ok(manualChapter.pages.length > 0);
  assert.equal(
    secondChapter.coverUrl,
    `/api/media/chapters/${secondChapter.id}/cover`,
  );
  assert.equal(
    manualChapter.coverUrl,
    `/api/media/chapters/${manualChapter.id}/cover`,
  );
  const manualJob = await db.job.findFirst({
    where: { revisionId: linkedManual.chapters[0].revisions[0].id },
  });
  assert.match(
    manualJob?.payload?.coverUrl ?? "",
    /puedo-besarte_1795652400938\/chapter_1\/preview_1\.webp$/,
  );
  const manualStoredChapter = await db.chapter.findUnique({
    where: { id: manualChapter.id },
    select: { coverObjectKey: true },
  });
  assert.match(
    manualStoredChapter.coverObjectKey ?? "",
    new RegExp(`^covers/chapters/${manualChapter.id}/.+\\.webp$`),
  );
  const manualCoverRes = await api.get(manualChapter.coverUrl);
  assert.equal(manualCoverRes.status(), 200);
  assert.match(manualCoverRes.headers()["content-type"], /^image\//);
  console.log(
    `OK · actualización por source y por título (${secondChapter.pages.length} y ${manualChapter.pages.length} páginas) con portadas de capítulo (preview de ManhwaWeb)`,
  );

  // Segunda actualización: todo al día e idempotente.
  const secondReport = await call(
    "studio/imports/manhwaweb/refresh",
    "POST",
    {},
  );
  assert.equal(secondReport.checked, 3);
  assert.equal(secondReport.matched, 2);
  assert.equal(secondReport.upToDate, 2);
  assert.equal(secondReport.chaptersQueued, 0);
  assert.equal(secondReport.updated.length, 0);
  assert.equal(secondReport.skipped.length, 1);
  assert.equal(secondReport.errors.length, 0);

  // Las obras importadas siguen en borrador y fuera del catálogo público.
  const catalog = await api.get("/api/catalog");
  assert.equal(catalog.status(), 200);
  const publicWorks = await catalog.json();
  assert.equal(
    publicWorks.some((work) => work.id === imported.workId),
    false,
  );
  console.log(
    "OK · segunda actualización sin cambios y obra fuera del catálogo público",
  );
} finally {
  await browser.close();
  const coverKeys = workIds.length
    ? await db.work.findMany({
        where: { id: { in: workIds } },
        select: { coverObjectKey: true },
      })
    : [];
  const chapterCovers = workIds.length
    ? await db.chapter.findMany({
        where: { workId: { in: workIds } },
        select: { coverObjectKey: true },
      })
    : [];
  const pages = workIds.length
    ? await db.page.findMany({
        where: { revision: { chapter: { workId: { in: workIds } } } },
        select: { objectKey: true },
      })
    : [];
  const keys = new Set();
  for (const work of coverKeys)
    if (work.coverObjectKey) keys.add(work.coverObjectKey);
  for (const chapter of chapterCovers)
    if (chapter.coverObjectKey) keys.add(chapter.coverObjectKey);
  for (const page of pages) {
    keys.add(page.objectKey);
    keys.add(page.objectKey + ".thumb.webp");
  }
  for (const Key of keys) {
    await s3
      .send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key }))
      .catch(() => undefined);
  }
  await db.work.deleteMany({ where: { id: { in: workIds } } });
  if (userId) {
    await db.auditEvent.deleteMany({ where: { actorId: userId } });
    await db.user.deleteMany({ where: { email } });
  }
  await db.$disconnect();
  s3.destroy();
}
