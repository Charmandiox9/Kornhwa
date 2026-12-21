import { mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export type Limits = {
  maxBatchBytes: number;
  maxImageBytes: number;
  maxPages: number;
  maxPixels: number;
  thumbnailWidth: number;
};
export const DEFAULT_LIMITS: Limits = {
  maxBatchBytes: 150 * 1024 * 1024,
  maxImageBytes: 15 * 1024 * 1024,
  maxPages: 200,
  maxPixels: 40_000_000,
  thumbnailWidth: 240,
};
export type ProcessResult = {
  pages: Array<{
    index: number;
    image: string;
    thumbnail: string;
    bytes: number;
    width?: number;
    height?: number;
  }>;
};
export class ProcessingError extends Error {
  constructor(
    public readonly code: "LIMIT" | "INVALID" | "UNSUPPORTED",
    message: string,
  ) {
    super(message);
    this.name = "ProcessingError";
  }
}
const natural = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
function checkedName(file: string): string {
  return path.basename(file).replace(/[^\p{L}\p{N}._-]/gu, "_");
}
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const current = nextIndex;
        nextIndex += 1;
        if (current >= items.length) break;
        results[current] = await fn(items[current]!, current);
      }
    }),
  );
  return results;
}

async function outputPair(
  bytes: Buffer,
  outputDir: string,
  index: number,
  limits: Limits,
): Promise<ProcessResult["pages"][number]> {
  const image = path.join(outputDir, `${String(index).padStart(4, "0")}.webp`);
  const thumbnail = path.join(
    outputDir,
    `${String(index).padStart(4, "0")}.thumb.webp`,
  );
  const rotated = sharp(bytes, {
    limitInputPixels: limits.maxPixels,
    failOn: "error",
  }).rotate();
  const [info] = await Promise.all([
    rotated.clone().webp({ quality: 82 }).toFile(image),
    rotated
      .clone()
      .resize({ width: limits.thumbnailWidth, withoutEnlargement: true })
      .webp({ quality: 72 })
      .toFile(thumbnail),
  ]);
  return {
    index,
    image,
    thumbnail,
    bytes: info.size,
    width: info.width,
    height: info.height,
  };
}
export async function processImages(
  files: string[],
  outputDir: string,
  limits: Limits = DEFAULT_LIMITS,
): Promise<ProcessResult> {
  if (!files.length)
    throw new ProcessingError("INVALID", "El lote no contiene imágenes.");
  const ordered = [...files].sort((a, b) =>
    natural.compare(path.basename(a), path.basename(b)),
  );
  if (ordered.length > limits.maxPages)
    throw new ProcessingError("LIMIT", "El lote supera el límite de páginas.");
  await mkdir(outputDir, { recursive: true });
  let total = 0;
  for (let i = 0; i < ordered.length; i++) {
    const file = ordered[i]!;
    const size = (await stat(file)).size;
    total += size;
    if (size > limits.maxImageBytes || total > limits.maxBatchBytes)
      throw new ProcessingError(
        "LIMIT",
        `Archivo fuera del límite: ${checkedName(file)}`,
      );
  }
  const pages = await mapWithConcurrency(ordered, 4, async (file, i) => {
    try {
      const bytes = await readFile(file);
      const format = (
        await sharp(bytes, {
          limitInputPixels: limits.maxPixels,
          failOn: "error",
        }).metadata()
      ).format;
      if (format !== "jpeg" && format !== "png" && format !== "webp") {
        throw new ProcessingError(
          "UNSUPPORTED",
          `Formato no admitido: ${checkedName(file)}. Usa JPEG, PNG o WebP.`,
        );
      }
      return await outputPair(bytes, outputDir, i + 1, limits);
    } catch (error) {
      if (error instanceof ProcessingError) throw error;
      throw new ProcessingError(
        "INVALID",
        `Imagen ilegible: ${checkedName(file)}`,
      );
    }
  });
  return { pages };
}
export async function processPdf(
  file: string,
  outputDir: string,
  limits: Limits = DEFAULT_LIMITS,
): Promise<ProcessResult> {
  const size = (await stat(file)).size;
  if (size > limits.maxBatchBytes)
    throw new ProcessingError("LIMIT", "El PDF supera 150 MB.");
  await mkdir(outputDir, { recursive: true });
  const data = new Uint8Array(await readFile(file));
  const loadingTask = getDocument({ data, useSystemFonts: false });
  let doc: Awaited<typeof loadingTask.promise> | undefined;
  try {
    doc = await loadingTask.promise;
    if (doc.numPages < 1 || doc.numPages > limits.maxPages)
      throw new ProcessingError(
        "LIMIT",
        "El PDF debe tener entre 1 y 200 páginas.",
      );
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: 1 });
      if (viewport.width * viewport.height > limits.maxPixels)
        throw new ProcessingError(
          "LIMIT",
          `Página ${i} supera 40 megapíxeles.`,
        );
      const canvas = createCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      const context = canvas.getContext("2d");
      await page.render({
        canvas: canvas as never,
        canvasContext: context as never,
        viewport,
      }).promise;
      pages.push(
        await outputPair(canvas.toBuffer("image/png"), outputDir, i, limits),
      );
      page.cleanup();
    }
    return { pages };
  } catch (error) {
    if (error instanceof ProcessingError) throw error;
    throw new ProcessingError(
      "INVALID",
      "PDF dañado, cifrado o no compatible.",
    );
  } finally {
    await loadingTask.destroy();
  }
}
