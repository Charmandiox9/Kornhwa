import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  downloadManhwaWebChapter,
  downloadManhwaWebCover,
  fetchManhwaWebChapterImages,
  isAllowedManhwaWebImageUrl,
  SourceImportError,
} from "../src/manhwaweb.js";

const imageUrl = "https://img2mw.xyz/chapter/001.webp";
const imageUrl2 = "https://img1mw.xyz/chapter/002.jpg";

function mockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(handler(String(input), init))) as typeof fetch;
}

test("solo permite hosts de imagen conocidos por https", () => {
  assert.equal(isAllowedManhwaWebImageUrl(imageUrl), true);
  assert.equal(isAllowedManhwaWebImageUrl("http://img2mw.xyz/a.webp"), false);
  assert.equal(
    isAllowedManhwaWebImageUrl("https://evil.example/a.webp"),
    false,
  );
  assert.equal(
    isAllowedManhwaWebImageUrl("https://img2mw.xyz.evil.example/a.webp"),
    false,
  );
  assert.equal(isAllowedManhwaWebImageUrl(null), false);
});

test("obtiene la lista de imágenes del capítulo", async () => {
  const fetchImpl = mockFetch((url) => {
    assert.match(url, /\/chapters\/see_new\/obra_1-1_01$/);
    return new Response(JSON.stringify({ img: [imageUrl, "", imageUrl2] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  assert.deepEqual(
    await fetchManhwaWebChapterImages("obra_1-1_01", fetchImpl),
    [imageUrl, imageUrl2],
  );
});

test("rechaza capítulos sin imágenes o con hosts no permitidos", async () => {
  await assert.rejects(
    fetchManhwaWebChapterImages(
      "obra_1-1_01",
      mockFetch(
        () =>
          new Response(JSON.stringify({ img: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      ),
    ),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "INVALID",
  );
  await assert.rejects(
    fetchManhwaWebChapterImages(
      "obra_1-1_01",
      mockFetch(
        () =>
          new Response(
            JSON.stringify({ img: ["https://evil.example/a.webp"] }),
            {
              status: 200,
              headers: { "content-type": "application/json" },
            },
          ),
      ),
    ),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "INVALID",
  );
});

test("clasifica 404 como terminal y 503 como reintentable", async () => {
  await assert.rejects(
    fetchManhwaWebChapterImages(
      "obra_1-1_01",
      mockFetch(() => new Response("no", { status: 404 })),
    ),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "INVALID",
  );
  await assert.rejects(
    fetchManhwaWebChapterImages(
      "obra_1-1_01",
      mockFetch(() => new Response("no", { status: 503 })),
    ),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "UPSTREAM",
  );
  await assert.rejects(
    fetchManhwaWebChapterImages(
      "slug/invalido",
      mockFetch(() => new Response("no", { status: 200 })),
    ),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "INVALID",
  );
});

test("descarga las imágenes en orden y con las cabeceras de Referer", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-source-"));
  try {
    const requested: string[] = [];
    const fetchImpl = mockFetch((url, init) => {
      requested.push(url);
      if (url.includes("/chapters/see_new/")) {
        return new Response(JSON.stringify({ img: [imageUrl, imageUrl2] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("referer"), "https://manhwaweb.com/");
      assert.ok(headers.get("user-agent"));
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          "content-type": url.endsWith(".webp") ? "image/webp" : "image/jpeg",
        },
      });
    });
    const files = await downloadManhwaWebChapter("obra_1-1_01", dir, fetchImpl);
    assert.deepEqual(
      files.map((file) => file.name),
      ["0001.webp", "0002.jpg"],
    );
    assert.equal(requested.length, 3);
    assert.deepEqual([...(await readFile(files[0]!.path))], [1, 2, 3]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("descarga la portada del capítulo validando formato y host", async () => {
  const fetchImpl = mockFetch((url, init) => {
    assert.equal(url, "https://img2mw.xyz/chapter/preview_1.webp");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("referer"), "https://manhwaweb.com/");
    return new Response(new Uint8Array([9, 8, 7, 6]), {
      status: 200,
      headers: { "content-type": "image/webp" },
    });
  });
  const cover = await downloadManhwaWebCover(
    "https://img2mw.xyz/chapter/preview_1.webp",
    fetchImpl,
  );
  assert.equal(cover.ext, ".webp");
  assert.equal(cover.contentType, "image/webp");
  assert.deepEqual([...cover.bytes], [9, 8, 7, 6]);

  await assert.rejects(
    downloadManhwaWebCover("https://evil.example/preview.webp", fetchImpl),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "INVALID",
  );
  await assert.rejects(
    downloadManhwaWebCover(
      "https://img2mw.xyz/chapter/preview_1.webp",
      mockFetch(
        () =>
          new Response("<html></html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
      ),
    ),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "INVALID",
  );
  await assert.rejects(
    downloadManhwaWebCover(
      "https://img2mw.xyz/chapter/preview_1.webp",
      mockFetch(() => new Response("no", { status: 404 })),
    ),
    (error: unknown) =>
      error instanceof SourceImportError && error.code === "INVALID",
  );
});

test("falla la descarga de imagen con 404 terminal y 503 reintentable", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-source-"));
  try {
    const chapterResponse = () =>
      new Response(JSON.stringify({ img: [imageUrl] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    await assert.rejects(
      downloadManhwaWebChapter(
        "obra_1-1_01",
        dir,
        mockFetch((url) =>
          url.includes("/chapters/")
            ? chapterResponse()
            : new Response("no", { status: 404 }),
        ),
      ),
      (error: unknown) =>
        error instanceof SourceImportError && error.code === "INVALID",
    );
    await assert.rejects(
      downloadManhwaWebChapter(
        "obra_1-1_01",
        dir,
        mockFetch((url) =>
          url.includes("/chapters/")
            ? chapterResponse()
            : new Response("no", { status: 503 }),
        ),
      ),
      (error: unknown) =>
        error instanceof SourceImportError && error.code === "UPSTREAM",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("descarga en paralelo preservando el orden exacto aunque respondan fuera de orden", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-source-par-"));
  try {
    const urls = Array.from(
      { length: 6 },
      (_, i) =>
        `https://img2mw.xyz/chapter/${String(i + 1).padStart(3, "0")}.webp`,
    );
    let inFlight = 0;
    let peak = 0;
    const fetchImpl = mockFetch(async (url) => {
      if (url.includes("/chapters/see_new/")) {
        return new Response(JSON.stringify({ img: urls }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      const idx = urls.indexOf(url);
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      try {
        await new Promise((r) => setTimeout(r, (urls.length - idx) * 10));
        return new Response(new Uint8Array([idx]), {
          status: 200,
          headers: { "content-type": "image/webp" },
        });
      } finally {
        inFlight -= 1;
      }
    });
    const files = await downloadManhwaWebChapter(
      "obra_1-1_01",
      dir,
      fetchImpl,
      3,
    );
    assert.ok(
      peak > 1 && peak <= 3,
      `concurrencia esperada 2..3, obtenida ${peak}`,
    );
    assert.deepEqual(
      files.map((f) => f.name),
      [
        "0001.webp",
        "0002.webp",
        "0003.webp",
        "0004.webp",
        "0005.webp",
        "0006.webp",
      ],
    );
    for (let i = 0; i < files.length; i += 1) {
      assert.deepEqual([...(await readFile(files[i]!.path))], [i]);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
