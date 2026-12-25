import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { validPayload } from "../src/processors/import-job.processor.js";
import {
  downloadRemoteSourceChapter,
  downloadRemoteSourceCover,
} from "../src/import-sources.js";
import { SourceImportError } from "../src/manhwaweb.js";

function mockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(String(input), init))) as typeof fetch;
}

test("validPayload acepta las cuatro fuentes remotas y rechaza referencias inválidas", () => {
  const uuid = "11111111-1111-1111-1111-111111111111";
  assert.equal(
    validPayload({
      kind: "remote-images",
      source: "manhwaweb",
      chapterSlug: "obra_1-1_01",
    }),
    true,
  );
  assert.equal(
    validPayload({
      kind: "remote-images",
      source: "manhwaweb",
      chapterRef: "obra_1-1_01",
    }),
    true,
  );
  assert.equal(
    validPayload({
      kind: "remote-images",
      source: "mangadex",
      chapterRef: uuid,
      sourceWorkId: uuid,
      chapterNumber: "1",
    }),
    true,
  );
  assert.equal(
    validPayload({
      kind: "remote-images",
      source: "komiwa",
      chapterRef: uuid,
    }),
    true,
  );
  assert.equal(
    validPayload({
      kind: "remote-images",
      source: "somostmo",
      chapterRef: "manhwa/jinx/capitulo/24.5",
      coverUrl: "https://images.somostmo.lat/cover/1/a-lg.webp",
    }),
    true,
  );
  assert.equal(
    validPayload({
      kind: "remote-images",
      source: "mangadex",
      chapterRef: "no-es-uuid",
    }),
    false,
  );
  assert.equal(
    validPayload({
      kind: "remote-images",
      source: "komiwa",
      chapterSlug: uuid,
    }),
    false,
  );
  assert.equal(
    validPayload({
      kind: "remote-images",
      source: "somostmo",
      chapterRef: "manhwa/jinx/capitulo/../../evil",
    }),
    false,
  );
  assert.equal(
    validPayload({
      kind: "remote-images",
      source: "otra",
      chapterRef: uuid,
    }),
    false,
  );
});

test("MangaDex: obtiene páginas desde at-home y las descarga en orden", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-md-"));
  const chapterId = "11111111-1111-1111-1111-111111111111";
  const requested: string[] = [];
  const fetchImpl = mockFetch((url, init) => {
    requested.push(url);
    if (url.startsWith("https://api.mangadex.org/at-home/server/")) {
      assert.match(url, new RegExp(`/at-home/server/${chapterId}$`));
      const headers = new Headers(init?.headers);
      assert.match(headers.get("user-agent") ?? "", /^Kornhwa\//);
      return new Response(
        JSON.stringify({
          baseUrl: "https://uploads.mangadex.org",
          chapter: { hash: "hash123", data: ["001.png", "002.png"] },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    const index = url.endsWith("001.png") ? 1 : 2;
    assert.equal(
      url,
      `https://uploads.mangadex.org/data/hash123/${index === 1 ? "001.png" : "002.png"}`,
    );
    return new Response(new Uint8Array([index, index + 10]), {
      status: 200,
      headers: { "content-type": "image/png" },
    });
  });
  try {
    const files = await downloadRemoteSourceChapter(
      { source: "mangadex", chapterRef: chapterId },
      dir,
      fetchImpl,
      2,
    );
    assert.deepEqual(
      files.map((file) => file.name),
      ["0001.png", "0002.png"],
    );
    assert.deepEqual([...(await readFile(files[0]!.path))], [1, 11]);
    assert.deepEqual([...(await readFile(files[1]!.path))], [2, 12]);
    assert.equal(requested.length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("MangaDex: rechaza servidores de imágenes no permitidos", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-md-bad-"));
  const fetchImpl = mockFetch(
    () =>
      new Response(
        JSON.stringify({
          baseUrl: "https://evil.example",
          chapter: { hash: "hash123", data: ["001.png"] },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  );
  try {
    await assert.rejects(
      downloadRemoteSourceChapter(
        {
          source: "mangadex",
          chapterRef: "11111111-1111-1111-1111-111111111111",
        },
        dir,
        fetchImpl,
      ),
      (error: unknown) =>
        error instanceof SourceImportError && error.code === "INVALID",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Komiwa: extrae y deduplica imágenes del lector", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-kw-"));
  const chapterId = "22222222-2222-2222-2222-222222222222";
  const downloaded: string[] = [];
  const fetchImpl = mockFetch((url, init) => {
    if (url === `https://www.komiwa.net/chapter/${chapterId}`) {
      return new Response(
        `<html><body><img src="https://a.komiwa.net/v/abc?s=1" alt="página 1"><img src="https://a.komiwa.net/v/abc?s=1"><img src="https://images.komiwa.net/logo.png"><img src="https://b.komiwa.net/v/def?s=2" alt="página 2"></body></html>`,
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }
    assert.equal(new Headers(init?.headers).get("referer"), null);
    downloaded.push(url);
    const marker = url.includes("abc") ? 7 : 8;
    return new Response(new Uint8Array([marker]), {
      status: 200,
      headers: { "content-type": "image/webp" },
    });
  });
  try {
    const files = await downloadRemoteSourceChapter(
      { source: "komiwa", chapterRef: chapterId },
      dir,
      fetchImpl,
      2,
    );
    assert.deepEqual(downloaded.sort(), [
      "https://a.komiwa.net/v/abc?s=1",
      "https://b.komiwa.net/v/def?s=2",
    ]);
    assert.equal(files.length, 2);
    assert.deepEqual([...(await readFile(files[0]!.path))], [7]);
    assert.deepEqual([...(await readFile(files[1]!.path))], [8]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("SomosTMO: extrae imágenes del lector ignorando el sitio", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-st-"));
  const fetchImpl = mockFetch((url, init) => {
    if (url === "https://www.somostmo.lat/manhwa/jinx/capitulo/1") {
      assert.equal(
        new Headers(init?.headers).get("referer"),
        "https://www.somostmo.lat/",
      );
      return new Response(
        `<html><body><img src="https://storage.zonatmo.org/chapters/9/a.webp"><img src="https://www.somostmo.lat/logo.png"><img src="https://storage.zonatmo.org/chapters/9/b.webp"></body></html>`,
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }
    // El CDN de SomosTMO responde 403 si recibe Referer.
    assert.equal(new Headers(init?.headers).get("referer"), null);
    assert.match(url, /^https:\/\/storage\.zonatmo\.org\/chapters\/9\//);
    return new Response(new Uint8Array([url.endsWith("a.webp") ? 3 : 4]), {
      status: 200,
      headers: { "content-type": "image/webp" },
    });
  });
  try {
    const files = await downloadRemoteSourceChapter(
      { source: "somostmo", chapterRef: "manhwa/jinx/capitulo/1" },
      dir,
      fetchImpl,
      2,
    );
    assert.equal(files.length, 2);
    assert.deepEqual([...(await readFile(files[0]!.path))], [3]);
    assert.deepEqual([...(await readFile(files[1]!.path))], [4]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Komiwa: sigue redirecciones permitidas de su CDN externo sin Referer", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-kw-ext-"));
  const chapterId = "33333333-3333-3333-3333-333333333333";
  const fetchImpl = mockFetch((url, init) => {
    if (url === `https://www.komiwa.net/chapter/${chapterId}`) {
      return new Response(
        `<html><body><img src="https://img.manhwashot.lat/img/WP-manga/data/m/1.jpg" referrerPolicy="no-referrer"><img src="https://img.manhwashot.lat/img/WP-manga/data/m/1.jpg"></body></html>`,
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }
    assert.equal(new Headers(init?.headers).get("referer"), null);
    if (url === "https://img.manhwashot.lat/img/WP-manga/data/m/1.jpg") {
      return new Response(null, {
        status: 301,
        headers: {
          location: "https://img.manhwashox.org/img/WP-manga/data/m/1.jpg",
        },
      });
    }
    assert.equal(url, "https://img.manhwashox.org/img/WP-manga/data/m/1.jpg");
    return new Response(new Uint8Array([9, 10]), {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    });
  });
  try {
    const files = await downloadRemoteSourceChapter(
      { source: "komiwa", chapterRef: chapterId },
      dir,
      fetchImpl,
    );
    assert.equal(files.length, 1);
    assert.equal(files[0]?.name, "0001.jpg");
    assert.deepEqual([...(await readFile(files[0]!.path))], [9, 10]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Komiwa: rechaza redirecciones a hosts no permitidos", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-kw-redir-"));
  const chapterId = "44444444-4444-4444-4444-444444444444";
  const fetchImpl = mockFetch((url) => {
    if (url === `https://www.komiwa.net/chapter/${chapterId}`) {
      return new Response(
        `<img src="https://img.manhwashot.lat/img/WP-manga/data/m/1.jpg">`,
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }
    return new Response(null, {
      status: 302,
      headers: { location: "https://evil.example/secret.jpg" },
    });
  });
  try {
    await assert.rejects(
      downloadRemoteSourceChapter(
        { source: "komiwa", chapterRef: chapterId },
        dir,
        fetchImpl,
      ),
      (error: unknown) =>
        error instanceof SourceImportError && error.code === "INVALID",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("portadas remotas: valida hosts por fuente", async () => {
  const fetchImpl = mockFetch(
    () =>
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "image/webp" },
      }),
  );
  const cover = await downloadRemoteSourceCover(
    "mangadex",
    "https://uploads.mangadex.org/covers/1/c.jpg.512.jpg",
    fetchImpl,
  );
  assert.equal(cover.ext, ".webp");
  await assert.rejects(
    downloadRemoteSourceCover(
      "komiwa",
      "https://evil.example/cover.webp",
      fetchImpl,
    ),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "INVALID",
  );
  await assert.rejects(
    downloadRemoteSourceCover(
      "somostmo",
      "https://images.somostmo.lat.attacker.example/cover.webp",
      fetchImpl,
    ),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "INVALID",
  );
});
