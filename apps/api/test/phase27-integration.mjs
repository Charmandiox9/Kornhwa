import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PrismaClient } from "@kornhwa/database";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const ALLOWED_LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const API_BASE = "http://127.0.0.1:4000";
const APP_ORIGIN = (() => {
  const configured = process.env.BETTER_AUTH_URL;
  if (!configured) return "http://localhost:3000";
  try {
    return new URL(configured).origin;
  } catch {
    return "http://localhost:3000";
  }
})();

function assertLocalUrl(envName, value) {
  assert.ok(value, `Falta configurar ${envName}.`);
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${envName} no es una URL válida: ${value}`);
  }
  assert.ok(
    ALLOWED_LOCAL_HOSTS.has(parsed.hostname),
    `${envName} debe apuntar a 127.0.0.1 o localhost por seguridad (recibido: ${parsed.hostname}).`,
  );
  return parsed;
}

const { DATABASE_URL, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY } =
  process.env;

assertLocalUrl("DATABASE_URL", DATABASE_URL);
assertLocalUrl("S3_ENDPOINT", S3_ENDPOINT);
assert.ok(S3_BUCKET, "Falta configurar S3_BUCKET.");
assert.ok(S3_ACCESS_KEY, "Falta configurar S3_ACCESS_KEY.");
assert.ok(S3_SECRET_KEY, "Falta configurar S3_SECRET_KEY.");

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

async function assertApiReady() {
  const readinessUrl = `${API_BASE}/api/health/ready`;
  const fallbackUrl = `${API_BASE}/api/health`;
  let lastDetail = "";

  for (const url of [readinessUrl, fallbackUrl]) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (response.ok) return;
      lastDetail = `${url} respondió HTTP ${response.status}`;
    } catch (error) {
      lastDetail = `${url} no accesible (${error instanceof Error ? error.message : String(error)})`;
    }
  }

  throw new Error(
    `La API no está disponible en ${API_BASE}. Levanta PostgreSQL, Redis, SeaweedFS y la API antes de ejecutar esta suite. Último detalle: ${lastDetail}`,
  );
}

function mergeCookies(headers) {
  const setCookies =
    typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  if (setCookies.length === 0) {
    const single = headers.get("set-cookie");
    return single ? single.split(";")[0].trim() : "";
  }
  return setCookies
    .map((entry) => entry.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
}

async function createAuthenticatedCookie(db, runId, cleanup) {
  const email = `phase27-${runId}-${randomUUID().slice(0, 8)}@example.test`;
  const password = `Pw-${randomUUID()}`;
  cleanup.emails.push(email);

  const signUpRes = await fetch(`${API_BASE}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: APP_ORIGIN,
    },
    body: JSON.stringify({
      name: `Prueba Fase 27 ${runId}`,
      email,
      password,
    }),
  });
  assert.ok(
    signUpRes.ok,
    `No se pudo registrar usuario de prueba (HTTP ${signUpRes.status}): ${(await signUpRes.text()).slice(0, 200)}`,
  );

  const user = await db.user.update({
    where: { email },
    data: { emailVerified: true },
    select: { id: true },
  });
  cleanup.userIds.push(user.id);

  const signInRes = await fetch(`${API_BASE}/api/auth/sign-in/email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: APP_ORIGIN,
    },
    body: JSON.stringify({ email, password }),
  });
  assert.ok(
    signInRes.ok,
    `No se pudo iniciar sesión con usuario de prueba (HTTP ${signInRes.status}): ${(await signInRes.text()).slice(0, 200)}`,
  );

  const cookie = mergeCookies(signInRes.headers);
  assert.ok(cookie, "La respuesta de sign-in no devolvió cookies de sesión.");
  return cookie;
}

await assertApiReady();

const db = new PrismaClient();
const s3 = new S3Client({
  region: process.env.S3_REGION ?? "us-east-1",
  endpoint: S3_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: S3_ACCESS_KEY,
    secretAccessKey: S3_SECRET_KEY,
  },
});

const runId = randomUUID().slice(0, 8);
const prefix = `test-phase27-${runId}/`;
const cleanup = {
  workIds: [],
  genreIds: [],
  userIds: [],
  emails: [],
  uploadedKeys: new Set(),
};

const putObject = async (key, body) => {
  await s3.send(
    new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: key,
      Body: body,
      ContentType: "image/webp",
    }),
  );
  cleanup.uploadedKeys.add(key);
};

try {
  try {
    await s3.send(new CreateBucketCommand({ Bucket: S3_BUCKET }));
  } catch (err) {
    if (
      !["BucketAlreadyOwnedByYou", "BucketAlreadyExists"].includes(err.name)
    ) {
      throw err;
    }
  }

  const bytes = await readFile(
    new URL("../../web/public/art/0.webp", import.meta.url),
  );

  const pageKey = `${prefix}page-1.webp`;
  const thumbKey = `${pageKey}.thumb.webp`;
  const workCoverKey = `${prefix}work-cover.webp`;
  const chapterCoverKey = `${prefix}chapter-cover.webp`;
  const orphanKey = `${prefix}orphan.webp`;
  const work2PageKey = `${prefix}work2-page-1.webp`;

  await Promise.all([
    putObject(pageKey, bytes),
    putObject(thumbKey, bytes),
    putObject(workCoverKey, bytes),
    putObject(chapterCoverKey, bytes),
    putObject(work2PageKey, bytes),
  ]);

  const sharedGenreName = `Fase27-${runId}`;
  const genre = await db.genre.create({
    data: { name: sharedGenreName },
    select: { id: true, name: true },
  });
  cleanup.genreIds.push(genre.id);

  const work1Id = `p27-w1-${runId}`;
  const chapter1Id = `p27-c1-${runId}`;
  const revision1Id = `p27-r1-${runId}`;
  const page1Id = `p27-p1-${runId}`;
  const page1StableId = `p27-s1-${runId}`;

  await db.work.create({
    data: {
      id: work1Id,
      slug: work1Id,
      title: `Obra Fase 27 A ${runId}`,
      type: "MANHWA",
      synopsis: "Obra de prueba para suite integrada de fase 27.",
      status: "ONGOING",
      coverObjectKey: workCoverKey,
      genres: { create: { genreId: genre.id } },
      chapters: {
        create: {
          id: chapter1Id,
          number: 1,
          editorialOrder: 1,
          status: "DRAFT",
          coverObjectKey: chapterCoverKey,
          revisions: {
            create: {
              id: revision1Id,
              revision: 1,
              pageCount: 1,
              pages: {
                create: {
                  id: page1Id,
                  stableId: page1StableId,
                  position: 1,
                  width: 500,
                  height: 720,
                  mimeType: "image/webp",
                  objectKey: pageKey,
                  bytes: bytes.length,
                },
              },
            },
          },
        },
      },
    },
  });
  cleanup.workIds.push(work1Id);

  await db.chapter.update({
    where: { id: chapter1Id },
    data: {
      currentRevisionId: revision1Id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });

  const work2Id = `p27-w2-${runId}`;
  const chapter2Id = `p27-c2-${runId}`;
  const revision2Id = `p27-r2-${runId}`;
  const page2Id = `p27-p2-${runId}`;

  await db.work.create({
    data: {
      id: work2Id,
      slug: work2Id,
      title: `Obra Fase 27 B ${runId}`,
      type: "MANHWA",
      synopsis: "Obra hermana para validar recomendaciones similares.",
      status: "ONGOING",
      genres: { create: { genreId: genre.id } },
      chapters: {
        create: {
          id: chapter2Id,
          number: 1,
          editorialOrder: 1,
          status: "DRAFT",
          revisions: {
            create: {
              id: revision2Id,
              revision: 1,
              pageCount: 1,
              pages: {
                create: {
                  id: page2Id,
                  position: 1,
                  width: 500,
                  height: 720,
                  mimeType: "image/webp",
                  objectKey: work2PageKey,
                  bytes: bytes.length,
                },
              },
            },
          },
        },
      },
    },
  });
  cleanup.workIds.push(work2Id);

  await db.chapter.update({
    where: { id: chapter2Id },
    data: {
      currentRevisionId: revision2Id,
      status: "PUBLISHED",
      publishedAt: new Date(),
    },
  });

  // Escenario 1: Caché condicional multimedia (ETag/304), miniatura y retirada inmediata
  const pageUrl = `${API_BASE}/api/media/pages/${page1Id}`;
  const pageRes = await fetch(pageUrl);
  assert.equal(pageRes.status, 200, "GET página publicada debe devolver 200.");
  const pageEtag = pageRes.headers.get("etag");
  assert.ok(pageEtag, "GET página debe incluir cabecera ETag.");
  await pageRes.arrayBuffer();

  const page304 = await fetch(pageUrl, {
    headers: { "If-None-Match": pageEtag },
  });
  assert.equal(
    page304.status,
    304,
    "GET página con If-None-Match coincidente debe devolver 304.",
  );

  const thumbUrl = `${API_BASE}/api/media/pages/${page1Id}/thumbnail`;
  const thumbRes = await fetch(thumbUrl);
  assert.equal(
    thumbRes.status,
    200,
    "GET miniatura publicada debe devolver 200.",
  );
  const thumbEtag = thumbRes.headers.get("etag");
  assert.ok(thumbEtag, "GET miniatura debe incluir cabecera ETag.");
  await thumbRes.arrayBuffer();

  const thumb304 = await fetch(thumbUrl, {
    headers: { "If-None-Match": thumbEtag },
  });
  assert.equal(
    thumb304.status,
    304,
    "GET miniatura con If-None-Match coincidente debe devolver 304.",
  );

  const workCoverUrl = `${API_BASE}/api/media/covers/${work1Id}`;
  const workCoverRes = await fetch(workCoverUrl);
  assert.equal(
    workCoverRes.status,
    200,
    "GET portada de obra debe devolver 200.",
  );
  const workCoverEtag = workCoverRes.headers.get("etag");
  const workCoverCacheControl = workCoverRes.headers.get("cache-control") ?? "";
  assert.ok(workCoverEtag, "GET portada de obra debe incluir ETag.");
  assert.match(
    workCoverCacheControl,
    /stale-while-revalidate/,
    "GET portada de obra debe incluir stale-while-revalidate en Cache-Control.",
  );
  await workCoverRes.arrayBuffer();

  const workCover304 = await fetch(workCoverUrl, {
    headers: { "If-None-Match": workCoverEtag },
  });
  assert.equal(
    workCover304.status,
    304,
    "GET portada de obra con If-None-Match coincidente debe devolver 304.",
  );

  const chapterCoverUrl = `${API_BASE}/api/media/chapters/${chapter1Id}/cover`;
  const chapterCoverRes = await fetch(chapterCoverUrl);
  assert.equal(
    chapterCoverRes.status,
    200,
    "GET portada de capítulo debe devolver 200.",
  );
  const chapterCoverEtag = chapterCoverRes.headers.get("etag");
  const chapterCoverCacheControl =
    chapterCoverRes.headers.get("cache-control") ?? "";
  assert.ok(chapterCoverEtag, "GET portada de capítulo debe incluir ETag.");
  assert.match(
    chapterCoverCacheControl,
    /stale-while-revalidate/,
    "GET portada de capítulo debe incluir stale-while-revalidate en Cache-Control.",
  );
  await chapterCoverRes.arrayBuffer();

  const chapterCover304 = await fetch(chapterCoverUrl, {
    headers: { "If-None-Match": chapterCoverEtag },
  });
  assert.equal(
    chapterCover304.status,
    304,
    "GET portada de capítulo con If-None-Match coincidente debe devolver 304.",
  );

  await db.work.update({
    where: { id: work1Id },
    data: { status: "WITHDRAWN" },
  });

  for (const [label, url, etag] of [
    ["página sin ETag", pageUrl, null],
    ["página con If-None-Match", pageUrl, pageEtag],
    ["miniatura sin ETag", thumbUrl, null],
    ["miniatura con If-None-Match", thumbUrl, thumbEtag],
  ]) {
    const res = await fetch(
      url,
      etag ? { headers: { "If-None-Match": etag } } : undefined,
    );
    assert.equal(
      res.status,
      404,
      `Obra WITHDRAWN: ${label} debe devolver 404.`,
    );
  }

  // Restaurar obra 1 a ONGOING para escenarios de catálogo y progreso.
  await db.work.update({
    where: { id: work1Id },
    data: { status: "ONGOING" },
  });

  console.log("OK · Escenario 1: ETag/304, miniaturas y retirada inmediata");

  // Escenario 2: Descubrimiento y obras similares reales (Fase 25)
  const relatedRes = await fetch(
    `${API_BASE}/api/catalog/works/${work1Id}/related?limit=4`,
  );
  assert.equal(relatedRes.status, 200, "GET /related debe devolver 200.");
  const relatedBody = await relatedRes.json();
  assert.ok(
    Array.isArray(relatedBody.items),
    "GET /related debe devolver un arreglo items.",
  );
  const sibling = relatedBody.items.find((item) => item.id === work2Id);
  assert.ok(
    sibling,
    "GET /related debe incluir la obra hermana que comparte género.",
  );
  assert.ok(
    Array.isArray(sibling.sharedGenres) &&
      sibling.sharedGenres.includes(sharedGenreName),
    "La obra hermana en /related debe incluir el género compartido en sharedGenres.",
  );

  const trendingOk = await fetch(
    `${API_BASE}/api/catalog/stats/trending?period=week&type=MANHWA`,
  );
  assert.equal(
    trendingOk.status,
    200,
    "GET /stats/trending válido debe devolver 200.",
  );
  const trendingBody = await trendingOk.json();
  assert.equal(trendingBody.period, "week");
  assert.ok(Array.isArray(trendingBody.items));

  const trendingInvalid = await fetch(
    `${API_BASE}/api/catalog/stats/trending?period=week&type=INVALIDO`,
  );
  assert.equal(
    trendingInvalid.status,
    400,
    "GET /stats/trending con tipo inválido debe devolver 400.",
  );

  console.log("OK · Escenario 2: obras similares y trending por tipo");

  // Escenario 3: Concurrencia optimista en progreso de lectura (409)
  const cookie = await createAuthenticatedCookie(db, runId, cleanup);
  const progressPayload = JSON.stringify({
    chapterId: chapter1Id,
    pageId: page1StableId,
    position: 0.25,
    version: 0,
  });

  const [firstProgress, secondProgress] = await Promise.all([
    fetch(`${API_BASE}/api/library/progress/${work1Id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_ORIGIN,
        Cookie: cookie,
      },
      body: progressPayload,
    }),
    fetch(`${API_BASE}/api/library/progress/${work1Id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Origin: APP_ORIGIN,
        Cookie: cookie,
      },
      body: progressPayload,
    }),
  ]);

  const statuses = [firstProgress.status, secondProgress.status].sort(
    (a, b) => a - b,
  );
  assert.deepEqual(
    statuses,
    [200, 409],
    `Dos PUT paralelos con version=0 deben resolver en [200, 409], recibido: ${JSON.stringify(statuses)}`,
  );

  console.log("OK · Escenario 3: concurrencia optimista 200/409 en progreso");

  // Escenario 4: Inventario de huérfanos real en modo dry-run
  await putObject(orphanKey, bytes);

  const inventoryStdout = execFileSync(
    process.execPath,
    [
      "--env-file-if-exists=.env",
      "scripts/inventory-orphans.mjs",
      "--grace-hours",
      "0",
      "--prefix",
      prefix,
    ],
    {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const report = JSON.parse(inventoryStdout);
  assert.equal(report.mode, "dry-run");
  const orphanKeys = new Set((report.orphans ?? []).map((item) => item.key));
  assert.ok(
    orphanKeys.has(orphanKey),
    `El objeto huérfano ${orphanKey} debe aparecer en el inventario.`,
  );
  for (const protectedKey of [
    chapterCoverKey,
    workCoverKey,
    pageKey,
    thumbKey,
  ]) {
    assert.ok(
      !orphanKeys.has(protectedKey),
      `El objeto referenciado ${protectedKey} no debe aparecer como huérfano.`,
    );
  }

  console.log("OK · Escenario 4: inventario de huérfanos real (dry-run)");
  console.log("OK · Suite integrada fase 27 completada");
} finally {
  if (cleanup.workIds.length > 0) {
    await db.workGenre.deleteMany({
      where: { workId: { in: cleanup.workIds } },
    });
    await db.work.deleteMany({ where: { id: { in: cleanup.workIds } } });
  }
  if (cleanup.userIds.length > 0 || cleanup.emails.length > 0) {
    await db.user.deleteMany({
      where: {
        OR: [
          ...(cleanup.userIds.length > 0
            ? [{ id: { in: cleanup.userIds } }]
            : []),
          ...(cleanup.emails.length > 0
            ? [{ email: { in: cleanup.emails } }]
            : []),
        ],
      },
    });
  }
  if (cleanup.genreIds.length > 0) {
    await db.genre.deleteMany({ where: { id: { in: cleanup.genreIds } } });
  }
  await db.$disconnect();

  for (const key of cleanup.uploadedKeys) {
    try {
      await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key: key }));
    } catch {
      // Mejor esfuerzo al limpiar objetos S3 de prueba.
    }
  }
  s3.destroy();
}
