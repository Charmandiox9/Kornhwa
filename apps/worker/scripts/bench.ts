import { mkdtemp, rm, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { performance } from "node:perf_hooks";
import { processImages, processPdf } from "../src/index.js";
const dir = await mkdtemp(path.join(os.tmpdir(), "kornhwa-bench-"));
let peak = process.memoryUsage().rss;
const timer = setInterval(() => {
  peak = Math.max(peak, process.memoryUsage().rss);
}, 10);
try {
  const inputs: string[] = [];
  for (let i = 1; i <= 12; i++) {
    const f = path.join(dir, `${String(i).padStart(2, "0")}.png`);
    await sharp({
      create: {
        width: 900,
        height: 1400,
        channels: 3,
        background: { r: i * 13, g: 80, b: 130 },
      },
    })
      .png()
      .toFile(f);
    inputs.push(f);
  }
  const pdf = path.join(dir, "sample.pdf");
  const content = "BT /F1 24 Tf 60 700 Td (Kornhwa bench page) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let body = "%PDF-1.4\n",
    offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(body));
    body += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((n) => `${String(n).padStart(10, "0")} 00000 n \n`)
    .join(
      "",
    )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  await writeFile(pdf, body);
  for (const [kind, run] of [
    ["images", () => processImages(inputs, path.join(dir, "image-out"))],
    ["pdf", () => processPdf(pdf, path.join(dir, "pdf-out"))],
  ] as const) {
    const before = process.memoryUsage().rss;
    const start = performance.now();
    const result = await run();
    const ms = performance.now() - start;
    const outputBytes = (
      await Promise.all(
        result.pages.flatMap((p) => [stat(p.image), stat(p.thumbnail)]),
      )
    ).reduce((s, x) => s + x.size, 0);
    console.log(
      JSON.stringify({
        kind,
        pages: result.pages.length,
        timeMs: +ms.toFixed(1),
        rssDeltaBytes: process.memoryUsage().rss - before,
        peakRssBytes: peak,
        outputBytes,
      }),
    );
  }
} finally {
  clearInterval(timer);
  await rm(dir, { recursive: true, force: true });
}
