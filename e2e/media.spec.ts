import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { statSync } from "node:fs";

test("Procesar un PDF ilustrado y las seis portadas en el trabajador", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  await page.setContent(
    '<base href="http://localhost:3000/"><style>@page{size:720px 1080px;margin:0}body{margin:0}img{display:block;width:100%;height:1070px;object-fit:cover}img+img{break-before:page}</style>' +
      Array.from(
        { length: 6 },
        (_, i) => '<img src="/media/demo/' + i + '.webp">',
      ).join(""),
  );
  await page.evaluate(() =>
    Promise.all(Array.from(document.images, (img) => img.decode())),
  );
  const pdf = info.outputPath("muestra.pdf");
  await page.pdf({ path: pdf, preferCSSPageSize: true });
  const run = execFileSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `
 import {processPdf, processImages} from './src/index.ts'
 import {resolve} from 'node:path'
 const start=performance.now()
 const pdf=await processPdf(process.argv[1],process.argv[2])
 const mid=performance.now()
 const images=await processImages(Array.from({length:6},(_,i)=>resolve('../web/public/art',i+'.webp')),process.argv[3])
 const total=(r)=>r.pages.reduce((sum,p)=>sum+p.bytes,0)
 console.log(JSON.stringify({pdfPages:pdf.pages.length,pdfMs:Math.round(mid-start),pdfBytes:total(pdf),imagePages:images.pages.length,imageMs:Math.round(performance.now()-mid),imageBytes:total(images),maxRSSKiB:process.resourceUsage().maxRSS}))
 `,
      pdf,
      info.outputPath("pdf"),
      info.outputPath("images"),
    ],
    { cwd: resolve("apps/worker"), encoding: "utf8" },
  );
  const result = JSON.parse(run.trim().split("\n").pop()!);
  console.log({ pdfInput: statSync(pdf).size, ...result });
  expect(result.pdfPages).toBe(6);
  expect(result.imagePages).toBe(6);
});
