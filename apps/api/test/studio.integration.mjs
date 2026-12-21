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
const email = "studio-" + randomUUID() + "@example.test",
  password = randomUUID();
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: base });
const api = context.request;
let userId, workId;
const genreName = "Género " + randomUUID();
const workIds = [];
const keys = new Set();
async function call(path, method = "GET", body, status = 200) {
  const res = await api.fetch("/api/" + path, {
    method,
    headers: { origin: base, "X-Kornhwa": "studio" },
    ...(body instanceof FormData
      ? { multipart: body }
      : body
        ? { data: body }
        : {}),
  });
  if (res.status() !== status)
    throw Error(
      method +
        " " +
        path +
        " " +
        res.status() +
        " expected " +
        status +
        " " +
        (await res.text()).slice(0, 300),
    );
  if (res.headers()["content-type"]?.includes("image/")) return res.body();
  return res.json();
}
const chapter = (id) => "studio/chapters/" + id;
async function upload(id, files, status = 202) {
  const batch = new FormData();
  for (const [name, data] of files)
    batch.append(
      "files",
      new Blob([data], {
        type: name.endsWith("pdf") ? "application/pdf" : "image/webp",
      }),
      name,
    );
  return call(chapter(id) + "/import", "POST", batch, status);
}
async function wait(id, state = "SUCCEEDED") {
  for (let i = 0; i < 100; i++) {
    const c = await call(chapter(id));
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
function publish(c, status = 201) {
  return call(
    chapter(c.id) + "/publish",
    "POST",
    { revisionId: c.revisionId, version: c.version, confirmed: true },
    status,
  );
}
try {
  await call("auth/sign-up/email", "POST", {
    name: "Prueba Estudio",
    email,
    password,
  });
  const user = await db.user.update({
    where: { email },
    data: { emailVerified: true },
  });
  userId = user.id;
  await call("auth/sign-in/email", "POST", { email, password });
  await call("studio/works", "GET", null, 403);
  await db.userRole.create({ data: { userId, role: "PUBLISHER" } });
  const title = "Prueba " + randomUUID().slice(0, 8);
  const creations = await Promise.allSettled(
    [title, "Paralela " + randomUUID()].map(async (name) => {
      const created = await call(
        "studio/works",
        "POST",
        {
          title: name,
          synopsis: "Obra de prueba",
          author: "Kornhwa",
          type: "MANHWA",
          genres: [genreName],
          downloadsEnabled: false,
        },
        201,
      );
      workIds.push(created.id);
      return created.id;
    }),
  );
  for (const result of creations)
    if (result.status === "rejected") throw result.reason;
  workId = creations[0].value;
  assert.equal(
    await db.workGenre.count({ where: { genre: { name: genreName } } }),
    2,
  );
  const create = (n) =>
    call(
      "studio/works/" + workId + "/chapters",
      "POST",
      { number: String(n), title: "Prueba" },
      201,
    );
  const { id } = await create(1);
  await call(
    "studio/works/" + workId + "/chapters",
    "POST",
    { number: "1.0", title: "" },
    409,
  );
  const samples = await Promise.all(
    [0, 1, 2].map((i) =>
      readFile(new URL("../../web/public/art/" + i + ".webp", import.meta.url)),
    ),
  );
  await upload(
    id,
    [
      ["invalido.pdf", "texto"],
      ["1.webp", samples[0]],
    ],
    400,
  );
  await upload(id, [
    ["10.webp", samples[0]],
    ["2.webp", samples[1]],
    ["1.webp", samples[2]],
    ["11.webp", samples[0]],
  ]);
  let c = await wait(id);
  assert.equal(c.pages.length, 4);
  assert.ok(c.pages[3].warning);
  assert.equal(
    (await call("catalog")).some((w) => w.id === workId),
    false,
  );
  const original = c.pages.map((p) => p.id);
  await call("media/pages/" + original[0], "GET", null, 404);
  assert.ok(
    (await call("studio/pages/" + original[0] + "/thumb")).length > 100,
  );
  const chapterCoverForm = new FormData();
  chapterCoverForm.append(
    "file",
    new Blob([samples[0]], { type: "image/webp" }),
    "portada-capitulo.webp",
  );
  const chapterCover = await call(
    chapter(id) + "/cover",
    "POST",
    chapterCoverForm,
    201,
  );
  assert.equal(chapterCover.coverUrl, "/api/media/chapters/" + id + "/cover");
  c = await call(chapter(id));
  assert.equal(c.coverUrl, chapterCover.coverUrl);
  const ownCover = await db.chapter.findUnique({
    where: { id },
    select: { coverObjectKey: true },
  });
  assert.ok(ownCover.coverObjectKey?.startsWith("covers/chapters/" + id + "/"));
  const ownCoverRes = await api.get(c.coverUrl);
  assert.equal(ownCoverRes.status(), 200);
  assert.equal(ownCoverRes.headers()["content-type"], "image/webp");
  assert.ok((await ownCoverRes.body()).length > 100);
  const privateCoverContext = await browser.newContext({ baseURL: base });
  try {
    assert.equal(
      (await privateCoverContext.request.get(c.coverUrl)).status(),
      404,
    );
  } finally {
    await privateCoverContext.close();
  }
  const order = [original[2], original[0], original[1]];
  const replacement = new FormData();
  replacement.append(
    "files",
    new Blob([samples[2]], { type: "image/webp" }),
    "nueva.webp",
  );
  const target = "studio/pages/" + original[1];
  const previous = await call(target);
  await call(
    target + "/replace?version=" + c.version,
    "POST",
    replacement,
    202,
  );
  c = await wait(id);
  assert.deepEqual(
    c.pages.map((p) => p.id),
    original,
  );
  assert.notDeepEqual(await call(target), previous);
  const body = { revisionId: c.revisionId, version: c.version, pageIds: order };
  await call(chapter(id) + "/pages", "PUT", body);
  await call(chapter(id) + "/pages", "PUT", body, 409);
  c = await call(chapter(id));
  assert.deepEqual(
    c.pages.map((p) => p.id),
    order,
  );
  const studio = await context.newPage();
  await studio.goto("/#estudio");
  const workCard = studio.locator(".pub-work-card").filter({ hasText: title });
  await workCard.getByRole("button", { name: "Gestionar capítulos" }).click();
  await studio
    .locator(".pub-chapter-row")
    .filter({ hasText: /Cap\. 1\b/ })
    .getByRole("button", { name: "Gestionar", exact: true })
    .click();
  await studio.getByAltText("Miniatura de página 1", { exact: true }).waitFor();
  await studio.getByText("Portada del capítulo", { exact: true }).waitFor();
  await studio.getByAltText("Portada del capítulo 1", { exact: true }).waitFor();
  for (const width of [1440, 768, 360]) {
    await studio.setViewportSize({ width, height: 900 });
    await studio.screenshot({ path: "test-results/studio-" + width + ".jpg" });
    assert.ok(
      await studio.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      "Desbordamiento " + width,
    );
  }
  await studio
    .getByRole("button", { name: "Mover página 2 arriba" })
    .press("Enter");
  await studio.getByRole("button", { name: "Deshacer" }).click();
  await studio.getByRole("button", { name: "Guardar orden" }).click();
  await studio.getByText("Orden guardado.").waitFor();
  c = await call(chapter(id));
  await studio.getByRole("button", { name: "Publicar", exact: true }).click();
  await studio.getByRole("button", { name: "Confirmar y publicar" }).click();
  await studio.getByText("Capítulo publicado.").waitFor();
  await publish(c, 409);
  assert.deepEqual(
    (await call("catalog/chapters/" + id)).pages.map((p) => p.id),
    order,
  );
  const reader = await browser.newPage({ baseURL: base });
  await reader.goto("/#publicado/" + id);
  await reader.locator(".lib-reader-pages img").first().waitFor();
  assert.equal(await reader.locator(".lib-reader-pages img").count(), 3);
  await reader
    .locator(".lib-reader-pages img")
    .first()
    .evaluate((img) => img.decode());
  const publicWork = await call("catalog/works/" + workId);
  assert.equal(
    publicWork.chapters.find((chapterItem) => chapterItem.id === id).coverUrl,
    "/api/media/chapters/" + id + "/cover",
  );
  const publicCoverRes = await reader.request.get(
    "/api/media/chapters/" + id + "/cover",
  );
  assert.equal(publicCoverRes.status(), 200);
  assert.equal(publicCoverRes.headers()["content-type"], "image/webp");
  await call(chapter(id) + "/cover", "DELETE", null, 200);
  c = await call(chapter(id));
  assert.equal(c.coverUrl, null);
  assert.equal(
    (
      await db.chapter.findUnique({
        where: { id },
        select: { coverObjectKey: true },
      })
    ).coverObjectKey,
    null,
  );
  const workWithoutChapterCover = await call("catalog/works/" + workId);
  assert.equal(
    workWithoutChapterCover.chapters.find(
      (chapterItem) => chapterItem.id === id,
    ).coverUrl,
    null,
  );
  assert.equal(
    (await api.get("/api/media/chapters/" + id + "/cover")).status(),
    404,
  );
  console.log(
    "OK · autorización, duplicado, carga mixta, portada de capítulo, orden, miniaturas, conflicto, publicación y lectura",
  );
  await call(chapter(id) + "/revisions", "POST", {}, 201);
  await upload(id, [
    ["1.webp", samples[0]],
    ["2.webp", samples[0]],
  ]);
  const corrected = await wait(id);
  assert.equal((await call("catalog/chapters/" + id)).pages.length, 3);
  const before = await db.page.findUnique({ where: { id: order[0] } });
  const after = await db.page.findUnique({
    where: { id: corrected.pages[0].id },
  });
  assert.equal(before.stableId, after.stableId);
  await publish(corrected);
  await call("media/pages/" + order[0], "GET", null, 404);
  await call(chapter(id) + "/withdraw", "POST", {}, 201);
  await call("catalog/chapters/" + id, "GET", null, 404);
  const second = (await create(2)).id;
  await upload(second, [["roto.pdf", "PDF dañado"]]);
  await wait(second, "FAILED");
  await call(chapter(second) + "/retry", "POST", {}, 201);
  await wait(second, "FAILED");
  const pdfPage = await browser.newPage();
  await pdfPage.setContent(
    "<style>section+section{break-before:page}</style><section>Uno</section><section>Dos</section>",
  );
  await upload(second, [["capitulo.pdf", await pdfPage.pdf()]]);
  const pdf = await wait(second);
  assert.equal(pdf.pages.length, 2);
  await publish(pdf);
  assert.equal((await call("catalog/chapters/" + second)).pages.length, 2);
  await call("studio/works/" + workId + "/withdraw", "POST", {}, 201);
  await call("catalog/chapters/" + second, "GET", null, 404);
  console.log(
    "OK · corrección, identidad estable, retiro, PDF inválido, reintento y PDF de dos páginas",
  );
} finally {
  await browser.close();
  if (workId) {
    const jobs = await db.job.findMany({ where: { workId } });
    for (const j of jobs) for (const f of j.payload.files) keys.add(f.key);
    for (const p of await db.page.findMany({
      where: { revision: { chapter: { workId } } },
    })) {
      keys.add(p.objectKey);
      keys.add(p.objectKey + ".thumb.webp");
    }
    for (const chapterCover of await db.chapter.findMany({
      where: { workId },
      select: { coverObjectKey: true },
    })) {
      if (chapterCover.coverObjectKey) keys.add(chapterCover.coverObjectKey);
    }

    for (const Key of keys)
      await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key }));
  }
  await db.work.deleteMany({ where: { id: { in: workIds } } });
  await db.genre.deleteMany({
    where: { name: genreName, works: { none: {} } },
  });
  if (userId) await db.auditEvent.deleteMany({ where: { actorId: userId } });
  await db.user.deleteMany({ where: { email } });
  await db.$disconnect();
  s3.destroy();
}
