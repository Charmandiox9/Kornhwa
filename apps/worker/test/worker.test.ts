import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { test } from "node:test";
import assert from "node:assert/strict";
import { processImages, ProcessingError } from "../src/index.js";

test("ordena naturalmente y genera webp y miniaturas", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-"));
  try {
    for (const name of ["10.png", "2.png", "1.png"])
      await sharp({
        create: { width: 30, height: 40, channels: 3, background: "#8050a0" },
      })
        .png()
        .toFile(path.join(dir, name));
    const out = path.join(dir, "out");
    const result = await processImages(
      ["10.png", "2.png", "1.png"].map((n) => path.join(dir, n)),
      out,
    );
    assert.equal(result.pages.length, 3);
    assert.deepEqual(
      result.pages.map((p) => path.basename(p.image)),
      ["0001.webp", "0002.webp", "0003.webp"],
    );
    for (const page of result.pages)
      assert.ok(
        (await sharp(await readFile(page.image)).metadata()).format === "webp",
      );
  } finally {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rm(dir, { recursive: true, force: true });
  }
});
test("rechaza lote vacío y archivo excedido", async () => {
  await assert.rejects(processImages([], os.tmpdir()), ProcessingError);
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-"));
  try {
    const f = path.join(dir, "x.png");
    await writeFile(f, Buffer.alloc(20));
    await assert.rejects(
      processImages([f], path.join(dir, "o"), {
        maxBatchBytes: 10,
        maxImageBytes: 10,
        maxPages: 2,
        maxPixels: 100,
        thumbnailWidth: 20,
      }),
      (e: unknown) => e instanceof ProcessingError && e.code === "LIMIT",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("rechaza imagen malformada", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-"));
  try {
    const f = path.join(dir, "bad.png");
    await writeFile(f, "not image");
    await assert.rejects(
      processImages([f], path.join(dir, "o")),
      (e: unknown) => e instanceof ProcessingError && e.code === "INVALID",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("rechaza SVG aunque Sharp pueda decodificarlo", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-"));
  try {
    const file = path.join(dir, "vector.svg");
    await writeFile(
      file,
      '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="red"/></svg>',
    );
    await assert.rejects(
      processImages([file], path.join(dir, "out")),
      (error: unknown) =>
        error instanceof ProcessingError && error.code === "UNSUPPORTED",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
import { processPdf } from "../src/index.js";

test("rechaza PDF dañado", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-"));
  try {
    const f = path.join(dir, "bad.pdf");
    await writeFile(f, "no es pdf");
    await assert.rejects(
      processPdf(f, path.join(dir, "o")),
      (e: unknown) => e instanceof ProcessingError && e.code === "INVALID",
    );
  } finally {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rm(dir, { recursive: true, force: true });
  }
});
