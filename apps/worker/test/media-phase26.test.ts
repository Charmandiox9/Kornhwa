import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { DEFAULT_LIMITS, processImages, processPdf } from "../src/index.js";
import { loadWorkerLimits } from "../src/storage-stream.js";

function createMinimalPdf(): Buffer {
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Contents 4 0 R >>\nendobj\n",
    "4 0 obj\n<< /Length 36 >>\nstream\n0.2 0.4 0.8 rg\n20 20 160 260 re f\nendstream\nendobj\n",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

function createGradientBuffer(width: number, height: number): Buffer {
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      const noise = ((x * 37 + y * 17) ^ (x * y)) & 0x3f;
      data[idx] = Math.min(255, Math.floor((x / width) * 200) + noise);
      data[idx + 1] = Math.min(
        255,
        Math.floor((y / height) * 200) + (noise >> 1),
      );
      data[idx + 2] = Math.min(
        255,
        Math.floor(((x + y) / (width + height)) * 180) + noise,
      );
    }
  }
  return data;
}

test("processImages redimensiona imágenes anchas a maxWidth y no agranda las pequeñas", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-p26-resize-"));
  try {
    const wide = path.join(dir, "1.png");
    const small = path.join(dir, "2.png");
    await sharp({
      create: { width: 2600, height: 1000, channels: 3, background: "#336699" },
    })
      .png()
      .toFile(wide);
    await sharp({
      create: { width: 600, height: 400, channels: 3, background: "#996633" },
    })
      .png()
      .toFile(small);

    const out = path.join(dir, "out");
    const result = await processImages([wide, small], out, {
      ...DEFAULT_LIMITS,
      maxWidth: 1200,
    });

    assert.equal(result.pages.length, 2);
    const meta1 = await sharp(
      await readFile(result.pages[0]!.image),
    ).metadata();
    const meta2 = await sharp(
      await readFile(result.pages[1]!.image),
    ).metadata();
    assert.ok((meta1.width ?? 0) <= 1200);
    assert.equal(meta1.width, 1200);
    assert.equal(meta2.width, 600);
    assert.equal(meta2.height, 400);
  } finally {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rm(dir, { recursive: true, force: true });
  }
});

test("webpQuality más baja genera un archivo más ligero que una calidad alta", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-p26-quality-"));
  try {
    const src = path.join(dir, "gradient.png");
    const raw = createGradientBuffer(800, 600);
    await sharp(raw, { raw: { width: 800, height: 600, channels: 3 } })
      .png()
      .toFile(src);

    const lowOut = path.join(dir, "low");
    const highOut = path.join(dir, "high");
    const [lowRes, highRes] = await Promise.all([
      processImages([src], lowOut, { ...DEFAULT_LIMITS, webpQuality: 55 }),
      processImages([src], highOut, { ...DEFAULT_LIMITS, webpQuality: 92 }),
    ]);

    assert.ok(
      lowRes.pages[0]!.bytes < highRes.pages[0]!.bytes,
      `Se esperaba calidad baja (${lowRes.pages[0]!.bytes}) < alta (${highRes.pages[0]!.bytes})`,
    );
  } finally {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rm(dir, { recursive: true, force: true });
  }
});

test("loadWorkerLimits parsea y acota WORKER_MAX_IMAGE_WIDTH y WORKER_WEBP_QUALITY", () => {
  const defaults = loadWorkerLimits({});
  assert.equal(defaults.maxImageWidth, 2000);
  assert.equal(defaults.webpQuality, 82);

  const disabled = loadWorkerLimits({ WORKER_MAX_IMAGE_WIDTH: "0" });
  assert.equal(disabled.maxImageWidth, 0);

  const valid = loadWorkerLimits({
    WORKER_MAX_IMAGE_WIDTH: "1600",
    WORKER_WEBP_QUALITY: "78",
  });
  assert.equal(valid.maxImageWidth, 1600);
  assert.equal(valid.webpQuality, 78);

  const clampedLow = loadWorkerLimits({
    WORKER_MAX_IMAGE_WIDTH: "100",
    WORKER_WEBP_QUALITY: "20",
  });
  assert.equal(clampedLow.maxImageWidth, 400);
  assert.equal(clampedLow.webpQuality, 50);

  const clampedHigh = loadWorkerLimits({
    WORKER_MAX_IMAGE_WIDTH: "12000",
    WORKER_WEBP_QUALITY: "99",
  });
  assert.equal(clampedHigh.maxImageWidth, 8000);
  assert.equal(clampedHigh.webpQuality, 95);
});

test("processPdf genera webp y miniatura correctamente por la ruta optimizada", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-p26-pdf-"));
  try {
    const pdfPath = path.join(dir, "sample.pdf");
    await writeFile(pdfPath, createMinimalPdf());
    const out = path.join(dir, "out");
    const result = await processPdf(pdfPath, out, {
      ...DEFAULT_LIMITS,
      maxWidth: 1200,
      webpQuality: 80,
    });

    assert.equal(result.pages.length, 1);
    const page = result.pages[0]!;
    const mainMeta = await sharp(await readFile(page.image)).metadata();
    const thumbMeta = await sharp(await readFile(page.thumbnail)).metadata();
    assert.equal(mainMeta.format, "webp");
    assert.equal(thumbMeta.format, "webp");
    assert.equal(mainMeta.width, 200);
    assert.equal(mainMeta.height, 300);
    assert.ok((thumbMeta.width ?? 0) <= DEFAULT_LIMITS.thumbnailWidth);
  } finally {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rm(dir, { recursive: true, force: true });
  }
});
