import { mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export type Limits = {
  maxBatchBytes: number;
  maxImageBytes: number;
  maxPages: number;
  maxPixels: number;
  thumbnailWidth: number;
  maxWidth?: number;
  webpQuality?: number;
  thumbnailQuality?: number;
  webpEffort?: number;
  concurrency?: number;
  onInvalidPage?: (pageNumber: number, reason: string) => Promise<Buffer>;
};
export const DEFAULT_LIMITS: Limits = {
  maxBatchBytes: 150 * 1024 * 1024,
  maxImageBytes: 25 * 1024 * 1024,
  maxPages: 450,
  maxPixels: 100_000_000,
  thumbnailWidth: 240,
  maxWidth: 2000,
  webpQuality: 82,
  thumbnailQuality: 72,
  webpEffort: 2,
  concurrency: 6,
};
export type ProcessResult = {
  pages: Array<{
    index: number;
    image: string;
    thumbnail: string;
    bytes: number;
    width?: number;
    height?: number;
    warning?: string;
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

type RawRgbaInput = {
  data: Buffer | Uint8Array;
  width: number;
  height: number;
  channels: 4;
};

function clampInt(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

const WEBP_MAX_DIMENSION = 16_383;

async function outputPair(
  input: Buffer | RawRgbaInput | Sharp,
  outputDir: string,
  index: number,
  limits: Limits,
): Promise<ProcessResult["pages"][number]> {
  const image = path.join(outputDir, `${String(index).padStart(4, "0")}.webp`);
  const thumbnail = path.join(
    outputDir,
    `${String(index).padStart(4, "0")}.thumb.webp`,
  );
  const rawMaxWidth = limits.maxWidth ?? DEFAULT_LIMITS.maxWidth ?? 2000;
  const maxWidth =
    Number.isFinite(rawMaxWidth) && rawMaxWidth > 0
      ? Math.round(rawMaxWidth)
      : 0;
  const webpQuality = clampInt(
    limits.webpQuality,
    DEFAULT_LIMITS.webpQuality ?? 82,
    50,
    95,
  );
  const thumbnailQuality = clampInt(
    limits.thumbnailQuality,
    DEFAULT_LIMITS.thumbnailQuality ?? 72,
    40,
    90,
  );
  const webpEffort = clampInt(
    limits.webpEffort,
    DEFAULT_LIMITS.webpEffort ?? 2,
    0,
    6,
  );
  const source = Buffer.isBuffer(input)
    ? sharp(input, {
        limitInputPixels: limits.maxPixels,
        failOn: "none",
      }).rotate()
    : "data" in input
      ? sharp(input.data, {
          raw: {
            width: input.width,
            height: input.height,
            channels: input.channels,
          },
          limitInputPixels: limits.maxPixels,
          failOn: "none",
        })
      : input;
  const maxAllowedWidth =
    maxWidth > 0 ? Math.min(maxWidth, WEBP_MAX_DIMENSION) : WEBP_MAX_DIMENSION;
  const mainPipeline = source.clone().resize({
    width: maxAllowedWidth,
    height: WEBP_MAX_DIMENSION,
    fit: "inside",
    withoutEnlargement: true,
  });
  const thumbPipeline = source.clone().resize({
    width: Math.min(limits.thumbnailWidth, WEBP_MAX_DIMENSION),
    height: WEBP_MAX_DIMENSION,
    fit: "inside",
    withoutEnlargement: true,
  });
  const [info] = await Promise.all([
    mainPipeline
      .webp({ quality: webpQuality, effort: webpEffort })
      .toFile(image),
    thumbPipeline
      .webp({ quality: thumbnailQuality, effort: webpEffort })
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
  const concurrency = clampInt(
    limits.concurrency,
    DEFAULT_LIMITS.concurrency ?? 6,
    1,
    8,
  );
  const failures = new Map<number, ProcessingError>();
  let validCount = 0;
  const pages = await mapWithConcurrency(
    ordered,
    concurrency,
    async (file, i) => {
      try {
        const bytes = await readFile(file);
        const source = sharp(bytes, {
          limitInputPixels: limits.maxPixels,
          failOn: "none",
        });
        const format = (await source.metadata()).format;
        if (format !== "jpeg" && format !== "png" && format !== "webp") {
          throw new ProcessingError(
            "UNSUPPORTED",
            `Formato no admitido: ${checkedName(file)}. Usa JPEG, PNG o WebP.`,
          );
        }
        const page = await outputPair(
          source.rotate(),
          outputDir,
          i + 1,
          limits,
        );
        validCount += 1;
        return page;
      } catch (error) {
        const detail =
          error instanceof Error && error.message
            ? ` (${error.message.slice(0, 120)})`
            : "";
        const procError =
          error instanceof ProcessingError
            ? error
            : new ProcessingError(
                "INVALID",
                `Imagen ilegible: ${checkedName(file)}${detail}`,
              );
        if (
          limits.onInvalidPage &&
          (procError.code === "INVALID" || procError.code === "UNSUPPORTED")
        ) {
          failures.set(i, procError);
          const placeholder = await limits.onInvalidPage(
            i + 1,
            procError.message,
          );
          const page = await outputPair(
            sharp(placeholder),
            outputDir,
            i + 1,
            limits,
          );
          return {
            ...page,
            warning: `Falta imagen original (${procError.message}). Reemplázala desde el Estudio antes de publicar.`,
          };
        }
        throw procError;
      }
    },
  );
  if (limits.onInvalidPage && validCount === 0 && failures.size > 0) {
    for (let i = 0; i < ordered.length; i += 1) {
      if (failures.has(i)) {
        throw failures.get(i)!;
      }
    }
  }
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
        "El PDF debe tener entre 1 y 450 páginas.",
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
      const canvasWidth = Math.ceil(viewport.width);
      const canvasHeight = Math.ceil(viewport.height);
      const canvas = createCanvas(canvasWidth, canvasHeight);
      const context = canvas.getContext("2d");
      await page.render({
        canvas: canvas as never,
        canvasContext: context as never,
        viewport,
      }).promise;
      const expectedBytes = canvasWidth * canvasHeight * 4;
      let rawData: Buffer | Uint8Array | undefined;
      if (typeof (canvas as { data?: unknown }).data === "function") {
        const candidate = (canvas as { data(): Buffer | Uint8Array }).data();
        if (candidate && candidate.byteLength === expectedBytes) {
          rawData = candidate;
        }
      }
      const input: Buffer | RawRgbaInput = rawData
        ? {
            data: rawData,
            width: canvasWidth,
            height: canvasHeight,
            channels: 4,
          }
        : canvas.toBuffer("image/png");
      pages.push(await outputPair(input, outputDir, i, limits));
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
