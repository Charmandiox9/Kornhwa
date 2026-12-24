import { BadRequestException, PayloadTooLargeException } from "@nestjs/common";
import { detectImageFormat } from "../../infrastructure/storage/image-format";
import { inflateRawSync } from "node:zlib";

const MB = 1024 * 1024;
const MAX_ZIP_PAGES = 450;
const MAX_ZIP_IMAGE_BYTES = 15 * MB;
const MAX_ZIP_TOTAL_BYTES = 150 * MB;
const naturalCollator = new Intl.Collator("es", {
  numeric: true,
  sensitivity: "base",
});

type ZipImageEntry = {
  sortKey: string;
  baseName: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

function decodeZipEntryName(nameBytes: Buffer, flags: number): string {
  if ((flags & 0x0800) !== 0) {
    return nameBytes.toString("utf8");
  }
  const utf8Candidate = nameBytes.toString("utf8");
  return Buffer.from(utf8Candidate, "utf8").equals(nameBytes)
    ? utf8Candidate
    : nameBytes.toString("latin1");
}

function findZipEocdOffset(buffer: Buffer): number {
  if (buffer.length < 22) {
    throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
  }
  const minOffset = Math.max(0, buffer.length - 22 - 0xffff);
  for (let pos = buffer.length - 22; pos >= minOffset; pos--) {
    if (buffer.readUInt32LE(pos) !== 0x06054b50) continue;
    const commentLen = buffer.readUInt16LE(pos + 20);
    if (pos + 22 + commentLen === buffer.length) {
      return pos;
    }
  }
  throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
}

export function extractZipImages(
  archiveBuffer: Buffer,
): Array<{ name: string; data: Buffer }> {
  const limitError = () =>
    new PayloadTooLargeException(
      "Máximo 150 MB, 450 páginas y 15 MB por imagen.",
    );
  const eocdOffset = findZipEocdOffset(archiveBuffer);
  const diskNumber = archiveBuffer.readUInt16LE(eocdOffset + 4);
  const cdDisk = archiveBuffer.readUInt16LE(eocdOffset + 6);
  const diskEntries = archiveBuffer.readUInt16LE(eocdOffset + 8);
  const totalEntries = archiveBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = archiveBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = archiveBuffer.readUInt32LE(eocdOffset + 16);

  if (diskNumber !== 0 || cdDisk !== 0 || diskEntries !== totalEntries) {
    throw new BadRequestException(
      "No se admiten archivos ZIP/CBZ multivolumen.",
    );
  }
  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new BadRequestException("El formato ZIP64 no está soportado.");
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
  }

  const entries: ZipImageEntry[] = [];
  let cursor = cdOffset;
  let declaredTotalBytes = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (
      cursor + 46 > cdOffset + cdSize ||
      archiveBuffer.readUInt32LE(cursor) !== 0x02014b50
    ) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }
    const versionMadeBy = archiveBuffer.readUInt16LE(cursor + 4);
    const flags = archiveBuffer.readUInt16LE(cursor + 8);
    const compressionMethod = archiveBuffer.readUInt16LE(cursor + 10);
    const compressedSize = archiveBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = archiveBuffer.readUInt32LE(cursor + 24);
    const fileNameLen = archiveBuffer.readUInt16LE(cursor + 28);
    const extraLen = archiveBuffer.readUInt16LE(cursor + 30);
    const commentLen = archiveBuffer.readUInt16LE(cursor + 32);
    const externalAttrs = archiveBuffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = archiveBuffer.readUInt32LE(cursor + 42);
    const recordEnd = cursor + 46 + fileNameLen + extraLen + commentLen;
    if (recordEnd > cdOffset + cdSize) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }

    const nameBytes = archiveBuffer.subarray(
      cursor + 46,
      cursor + 46 + fileNameLen,
    );
    const normalizedPath = decodeZipEntryName(nameBytes, flags).replace(
      /\\/g,
      "/",
    );
    cursor = recordEnd;

    if (
      normalizedPath.includes("\0") ||
      normalizedPath.startsWith("/") ||
      /^[a-zA-Z]:/.test(normalizedPath) ||
      normalizedPath.split("/").includes("..")
    ) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ contiene rutas no permitidas.",
      );
    }

    if (!normalizedPath || normalizedPath.endsWith("/")) {
      continue;
    }

    const cleanPath = normalizedPath.replace(/^(\.\/)+/, "");
    const segments = cleanPath
      .split("/")
      .filter((segment) => segment.length > 0 && segment !== ".");
    if (!segments.length) {
      continue;
    }
    if (
      segments.some(
        (segment) => segment === "__MACOSX" || segment.startsWith("."),
      )
    ) {
      continue;
    }

    const hostOs = versionMadeBy >> 8;
    if (
      (hostOs === 3 || hostOs === 19) &&
      ((externalAttrs >>> 16) & 0o170000) === 0o120000
    ) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ contiene enlaces no permitidos.",
      );
    }

    const baseName = segments[segments.length - 1]!.normalize("NFC");
    if (!/\.(jpe?g|png|webp)$/i.test(baseName)) {
      continue;
    }

    if ((flags & 0x0041) !== 0) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ está encriptado y no se puede procesar.",
      );
    }
    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ usa un método de compresión no soportado.",
      );
    }
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new BadRequestException("El formato ZIP64 no está soportado.");
    }

    if (entries.length >= MAX_ZIP_PAGES) {
      throw limitError();
    }
    if (uncompressedSize === 0) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ contiene una imagen vacía.",
      );
    }
    if (uncompressedSize > MAX_ZIP_IMAGE_BYTES) {
      throw limitError();
    }
    declaredTotalBytes += uncompressedSize;
    if (declaredTotalBytes > MAX_ZIP_TOTAL_BYTES) {
      throw limitError();
    }

    entries.push({
      sortKey: segments.join("/").normalize("NFC"),
      baseName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  if (!entries.length) {
    throw new BadRequestException(
      "El archivo ZIP/CBZ no contiene imágenes válidas.",
    );
  }

  entries.sort((a, b) => naturalCollator.compare(a.sortKey, b.sortKey));

  let actualTotalBytes = 0;
  const extracted: Array<{ name: string; data: Buffer }> = [];

  for (const entry of entries) {
    if (
      entry.localHeaderOffset + 30 > cdOffset ||
      archiveBuffer.readUInt32LE(entry.localHeaderOffset) !== 0x04034b50
    ) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }
    const lfhFlags = archiveBuffer.readUInt16LE(entry.localHeaderOffset + 6);
    const lfhMethod = archiveBuffer.readUInt16LE(entry.localHeaderOffset + 8);
    if ((lfhFlags & 0x0041) !== 0) {
      throw new BadRequestException(
        "El archivo ZIP/CBZ está encriptado y no se puede procesar.",
      );
    }
    if (lfhMethod !== entry.compressionMethod) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }
    const lfhNameLen = archiveBuffer.readUInt16LE(entry.localHeaderOffset + 26);
    const lfhExtraLen = archiveBuffer.readUInt16LE(
      entry.localHeaderOffset + 28,
    );
    const dataStart = entry.localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataStart > dataEnd || dataEnd > cdOffset) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }

    const compressedSlice = archiveBuffer.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (entry.compressionMethod === 0) {
      if (entry.compressedSize !== entry.uncompressedSize) {
        throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
      }
      data = Buffer.from(compressedSlice);
    } else {
      try {
        data = inflateRawSync(compressedSlice, {
          maxOutputLength: MAX_ZIP_IMAGE_BYTES,
        });
      } catch (error) {
        if ((error as { code?: string })?.code === "ERR_BUFFER_TOO_LARGE") {
          throw limitError();
        }
        throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
      }
    }

    if (data.length === 0 || data.length !== entry.uncompressedSize) {
      throw new BadRequestException("El archivo ZIP/CBZ está dañado.");
    }
    if (data.length > MAX_ZIP_IMAGE_BYTES) {
      throw limitError();
    }
    actualTotalBytes += data.length;
    if (actualTotalBytes > MAX_ZIP_TOTAL_BYTES) {
      throw limitError();
    }
    if (!detectImageFormat(data)) {
      throw new BadRequestException(
        `La imagen "${entry.baseName}" del archivo ZIP/CBZ no es válida.`,
      );
    }

    extracted.push({ name: entry.sortKey, data });
  }

  return extracted;
}

export type ExtractedZipChapter = {
  folder: string;
  number: string;
  images: Array<{ name: string; data: Buffer }>;
};

const MAX_WORK_ZIP_PAGES = 15000;
const MAX_WORK_ZIP_TOTAL_BYTES = 2048 * MB;

function parseChapterNumberFromFolder(folder: string): string | null {
  const cleaned = folder.trim().normalize("NFC");
  const prefixed = cleaned.match(
    /^(?:cap(?:[íi]tulo)?|chapter|ch|ep(?:isodio)?)[\s._-]*(\d{1,7}(?:[.,]\d{1,3})?)\b/i,
  );
  if (prefixed) {
    return prefixed[1]!.replace(",", ".");
  }
  const plain = cleaned.match(/^(\d{1,7}(?:[.,]\d{1,3})?)(?:[\s._-]|$)/);
  if (plain) {
    return plain[1]!.replace(",", ".");
  }
  return null;
}

function normalizeChapterNumber(raw: string): string {
  const [intPart, decPart] = raw.split(".");
  const normInt = String(Number(intPart ?? "0"));
  if (!decPart) return normInt;
  const trimmedDec = decPart.replace(/0+$/, "");
  return trimmedDec ? `${normInt}.${trimmedDec}` : normInt;
}

export function extractWorkZipChapters(
  archiveBuffer: Buffer,
): ExtractedZipChapter[] {
  const limitError = () =>
    new PayloadTooLargeException(
      "Máximo 2 GB, 15000 imágenes en total y 15 MB por imagen.",
    );
  const eocdOffset = findZipEocdOffset(archiveBuffer);
  const diskNumber = archiveBuffer.readUInt16LE(eocdOffset + 4);
  const cdDisk = archiveBuffer.readUInt16LE(eocdOffset + 6);
  const diskEntries = archiveBuffer.readUInt16LE(eocdOffset + 8);
  const totalEntries = archiveBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = archiveBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = archiveBuffer.readUInt32LE(eocdOffset + 16);

  if (diskNumber !== 0 || cdDisk !== 0 || diskEntries !== totalEntries) {
    throw new BadRequestException("No se admiten archivos ZIP multivolumen.");
  }
  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new BadRequestException("El formato ZIP64 no está soportado.");
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new BadRequestException("El archivo ZIP está dañado.");
  }

  type WorkZipEntry = ZipImageEntry & { segments: string[] };
  const entries: WorkZipEntry[] = [];
  let cursor = cdOffset;
  let declaredTotalBytes = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (
      cursor + 46 > cdOffset + cdSize ||
      archiveBuffer.readUInt32LE(cursor) !== 0x02014b50
    ) {
      throw new BadRequestException("El archivo ZIP está dañado.");
    }
    const versionMadeBy = archiveBuffer.readUInt16LE(cursor + 4);
    const flags = archiveBuffer.readUInt16LE(cursor + 8);
    const compressionMethod = archiveBuffer.readUInt16LE(cursor + 10);
    const compressedSize = archiveBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = archiveBuffer.readUInt32LE(cursor + 24);
    const fileNameLen = archiveBuffer.readUInt16LE(cursor + 28);
    const extraLen = archiveBuffer.readUInt16LE(cursor + 30);
    const commentLen = archiveBuffer.readUInt16LE(cursor + 32);
    const externalAttrs = archiveBuffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = archiveBuffer.readUInt32LE(cursor + 42);
    const recordEnd = cursor + 46 + fileNameLen + extraLen + commentLen;
    if (recordEnd > cdOffset + cdSize) {
      throw new BadRequestException("El archivo ZIP está dañado.");
    }

    const nameBytes = archiveBuffer.subarray(
      cursor + 46,
      cursor + 46 + fileNameLen,
    );
    const normalizedPath = decodeZipEntryName(nameBytes, flags).replace(
      /\\/g,
      "/",
    );
    cursor = recordEnd;

    if (
      normalizedPath.includes("\0") ||
      normalizedPath.startsWith("/") ||
      /^[a-zA-Z]:/.test(normalizedPath) ||
      normalizedPath.split("/").includes("..")
    ) {
      throw new BadRequestException(
        "El archivo ZIP contiene rutas no permitidas.",
      );
    }
    if (!normalizedPath || normalizedPath.endsWith("/")) {
      continue;
    }

    const cleanPath = normalizedPath.replace(/^(\.\/)+/, "");
    const segments = cleanPath
      .split("/")
      .filter((segment) => segment.length > 0 && segment !== ".");
    if (segments.length < 2) {
      continue;
    }
    if (
      segments.some(
        (segment) => segment === "__MACOSX" || segment.startsWith("."),
      )
    ) {
      continue;
    }

    const hostOs = versionMadeBy >> 8;
    if (
      (hostOs === 3 || hostOs === 19) &&
      ((externalAttrs >>> 16) & 0o170000) === 0o120000
    ) {
      throw new BadRequestException(
        "El archivo ZIP contiene enlaces no permitidos.",
      );
    }

    const baseName = segments[segments.length - 1]!.normalize("NFC");
    if (!/\.(jpe?g|png|webp)$/i.test(baseName)) {
      continue;
    }
    if ((flags & 0x0041) !== 0) {
      throw new BadRequestException(
        "El archivo ZIP está encriptado y no se puede procesar.",
      );
    }
    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new BadRequestException(
        "El archivo ZIP usa un método de compresión no soportado.",
      );
    }
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new BadRequestException("El formato ZIP64 no está soportado.");
    }
    if (entries.length >= MAX_WORK_ZIP_PAGES) {
      throw limitError();
    }
    if (uncompressedSize === 0) {
      throw new BadRequestException("El archivo ZIP contiene una imagen vacía.");
    }
    if (uncompressedSize > MAX_ZIP_IMAGE_BYTES) {
      throw limitError();
    }
    declaredTotalBytes += uncompressedSize;
    if (declaredTotalBytes > MAX_WORK_ZIP_TOTAL_BYTES) {
      throw limitError();
    }

    entries.push({
      segments: segments.map((s) => s.normalize("NFC")),
      sortKey: segments.join("/").normalize("NFC"),
      baseName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  if (!entries.length) {
    throw new BadRequestException(
      "El archivo ZIP no contiene carpetas de capítulos con imágenes válidas.",
    );
  }

  // Si todas las imágenes viven dentro de una única carpeta raíz (p. ej. "obra/cap-1/001.webp"),
  // omitir esa carpeta envolvente para agrupar por capítulo.
  const firstLevel = new Set(entries.map((e) => e.segments[0]!));
  const hasSingleWrapper =
    firstLevel.size === 1 && entries.every((e) => e.segments.length >= 3);
  const grouped = new Map<string, WorkZipEntry[]>();
  for (const entry of entries) {
    const rel = hasSingleWrapper ? entry.segments.slice(1) : entry.segments;
    const folder = rel[0]!;
    const list = grouped.get(folder) ?? [];
    list.push({
      ...entry,
      sortKey: rel.slice(1).join("/") || entry.baseName,
    });
    grouped.set(folder, list);
  }

  const orderedFolders = [...grouped.keys()].sort((a, b) =>
    naturalCollator.compare(a, b),
  );
  const usedNumbers = new Set<string>();
  let fallbackNumber = 1;
  let actualTotalBytes = 0;
  const chapters: ExtractedZipChapter[] = [];

  for (const folder of orderedFolders) {
    let number = parseChapterNumberFromFolder(folder);
    if (number) {
      number = normalizeChapterNumber(number);
    } else {
      while (usedNumbers.has(String(fallbackNumber))) fallbackNumber += 1;
      number = String(fallbackNumber);
      fallbackNumber += 1;
    }
    if (usedNumbers.has(number)) {
      throw new BadRequestException(
        `El capítulo "${number}" aparece repetido en varias carpetas del ZIP.`,
      );
    }
    usedNumbers.add(number);

    const folderEntries = grouped.get(folder)!;
    folderEntries.sort((a, b) => naturalCollator.compare(a.sortKey, b.sortKey));

    const images: Array<{ name: string; data: Buffer }> = [];
    for (const entry of folderEntries) {
      if (
        entry.localHeaderOffset + 30 > cdOffset ||
        archiveBuffer.readUInt32LE(entry.localHeaderOffset) !== 0x04034b50
      ) {
        throw new BadRequestException("El archivo ZIP está dañado.");
      }
      const lfhFlags = archiveBuffer.readUInt16LE(entry.localHeaderOffset + 6);
      const lfhMethod = archiveBuffer.readUInt16LE(entry.localHeaderOffset + 8);
      if ((lfhFlags & 0x0041) !== 0) {
        throw new BadRequestException(
          "El archivo ZIP está encriptado y no se puede procesar.",
        );
      }
      if (lfhMethod !== entry.compressionMethod) {
        throw new BadRequestException("El archivo ZIP está dañado.");
      }
      const lfhNameLen = archiveBuffer.readUInt16LE(
        entry.localHeaderOffset + 26,
      );
      const lfhExtraLen = archiveBuffer.readUInt16LE(
        entry.localHeaderOffset + 28,
      );
      const dataStart = entry.localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const dataEnd = dataStart + entry.compressedSize;
      if (dataStart > dataEnd || dataEnd > cdOffset) {
        throw new BadRequestException("El archivo ZIP está dañado.");
      }

      const compressedSlice = archiveBuffer.subarray(dataStart, dataEnd);
      let data: Buffer;
      if (entry.compressionMethod === 0) {
        if (entry.compressedSize !== entry.uncompressedSize) {
          throw new BadRequestException("El archivo ZIP está dañado.");
        }
        data = Buffer.from(compressedSlice);
      } else {
        try {
          data = inflateRawSync(compressedSlice, {
            maxOutputLength: MAX_ZIP_IMAGE_BYTES,
          });
        } catch (error) {
          if ((error as { code?: string })?.code === "ERR_BUFFER_TOO_LARGE") {
            throw limitError();
          }
          throw new BadRequestException("El archivo ZIP está dañado.");
        }
      }

      if (data.length === 0 || data.length !== entry.uncompressedSize) {
        throw new BadRequestException("El archivo ZIP está dañado.");
      }
      if (data.length > MAX_ZIP_IMAGE_BYTES) {
        throw limitError();
      }
      actualTotalBytes += data.length;
      if (actualTotalBytes > MAX_WORK_ZIP_TOTAL_BYTES) {
        throw limitError();
      }
      if (!detectImageFormat(data)) {
        throw new BadRequestException(
          `La imagen "${entry.baseName}" del capítulo "${folder}" no es válida.`,
        );
      }

      images.push({ name: entry.baseName, data });
    }

    chapters.push({ folder, number, images });
  }

  return chapters;
}

export type WorkBundleManifest = {
  format: "kornhwa-work-bundle";
  version: number;
  exportedAt: string;
  work: {
    title: string;
    synopsis: string;
    author: string | null;
    artist: string | null;
    demography: string | null;
    category: string | null;
    contentRating: string | null;
    releaseYear: number | null;
    language: string;
    type: string;
    status: string;
    downloadsEnabled: boolean;
    source: string | null;
    sourceId: string | null;
    genres: string[];
    aliases: string[];
    coverFile: string | null;
  };
  chapters: Array<{
    number: string;
    title: string | null;
    editorialOrder: number;
    status: string;
    publishedAt: string | null;
    folder: string;
    coverFile: string | null;
    pageCount: number;
  }>;
};

export type ExtractedWorkBundle = {
  manifest: WorkBundleManifest;
  cover: Buffer | null;
  chapters: Array<{
    number: string;
    title: string | null;
    editorialOrder: number;
    cover: Buffer | null;
    images: Array<{ name: string; data: Buffer }>;
  }>;
};

export function extractWorkBundleZip(archiveBuffer: Buffer): ExtractedWorkBundle {
  const limitError = () =>
    new PayloadTooLargeException(
      "Máximo 2 GB, 15000 imágenes en total y 15 MB por imagen.",
    );
  const eocdOffset = findZipEocdOffset(archiveBuffer);
  const diskNumber = archiveBuffer.readUInt16LE(eocdOffset + 4);
  const cdDisk = archiveBuffer.readUInt16LE(eocdOffset + 6);
  const diskEntries = archiveBuffer.readUInt16LE(eocdOffset + 8);
  const totalEntries = archiveBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = archiveBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = archiveBuffer.readUInt32LE(eocdOffset + 16);

  if (diskNumber !== 0 || cdDisk !== 0 || diskEntries !== totalEntries) {
    throw new BadRequestException("No se admiten archivos ZIP multivolumen.");
  }
  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff ||
    cdOffset + cdSize > eocdOffset
  ) {
    throw new BadRequestException("El archivo ZIP está dañado o es ZIP64.");
  }

  const byPath = new Map<string, ZipImageEntry>();
  let cursor = cdOffset;
  let declaredBytes = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (
      cursor + 46 > cdOffset + cdSize ||
      archiveBuffer.readUInt32LE(cursor) !== 0x02014b50
    ) {
      throw new BadRequestException("El archivo ZIP está dañado.");
    }
    const flags = archiveBuffer.readUInt16LE(cursor + 8);
    const compressionMethod = archiveBuffer.readUInt16LE(cursor + 10);
    const compressedSize = archiveBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = archiveBuffer.readUInt32LE(cursor + 24);
    const fileNameLen = archiveBuffer.readUInt16LE(cursor + 28);
    const extraLen = archiveBuffer.readUInt16LE(cursor + 30);
    const commentLen = archiveBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = archiveBuffer.readUInt32LE(cursor + 42);
    const recordEnd = cursor + 46 + fileNameLen + extraLen + commentLen;
    if (recordEnd > cdOffset + cdSize) {
      throw new BadRequestException("El archivo ZIP está dañado.");
    }
    const nameBytes = archiveBuffer.subarray(
      cursor + 46,
      cursor + 46 + fileNameLen,
    );
    const normalizedPath = decodeZipEntryName(nameBytes, flags)
      .replace(/\\/g, "/")
      .replace(/^(\.\/)+/, "");
    cursor = recordEnd;
    if (
      !normalizedPath ||
      normalizedPath.endsWith("/") ||
      normalizedPath.includes("\0") ||
      normalizedPath.startsWith("/") ||
      normalizedPath.split("/").includes("..")
    ) {
      continue;
    }
    if ((flags & 0x0041) !== 0) {
      throw new BadRequestException("El archivo ZIP está encriptado.");
    }
    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new BadRequestException(
        "El archivo ZIP usa un método de compresión no soportado.",
      );
    }
    declaredBytes += uncompressedSize;
    if (declaredBytes > MAX_WORK_ZIP_TOTAL_BYTES) {
      throw limitError();
    }
    byPath.set(normalizedPath, {
      sortKey: normalizedPath,
      baseName: normalizedPath.split("/").pop() ?? normalizedPath,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  const readEntry = (entry: ZipImageEntry, maxOut: number): Buffer => {
    if (
      entry.localHeaderOffset + 30 > cdOffset ||
      archiveBuffer.readUInt32LE(entry.localHeaderOffset) !== 0x04034b50
    ) {
      throw new BadRequestException("El archivo ZIP está dañado.");
    }
    const lfhNameLen = archiveBuffer.readUInt16LE(entry.localHeaderOffset + 26);
    const lfhExtraLen = archiveBuffer.readUInt16LE(
      entry.localHeaderOffset + 28,
    );
    const dataStart = entry.localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataStart > dataEnd || dataEnd > cdOffset) {
      throw new BadRequestException("El archivo ZIP está dañado.");
    }
    const slice = archiveBuffer.subarray(dataStart, dataEnd);
    return entry.compressionMethod === 0
      ? Buffer.from(slice)
      : inflateRawSync(slice, { maxOutputLength: maxOut });
  };

  const manifestEntry = byPath.get("kornhwa-work.json");
  if (!manifestEntry) {
    throw new BadRequestException(
      "El ZIP no contiene kornhwa-work.json. Usa un archivo exportado desde Kornhwa.",
    );
  }
  let manifest: WorkBundleManifest;
  try {
    manifest = JSON.parse(
      readEntry(manifestEntry, 5 * MB).toString("utf8"),
    ) as WorkBundleManifest;
  } catch {
    throw new BadRequestException("El archivo kornhwa-work.json no es válido.");
  }
  if (
    !manifest ||
    manifest.format !== "kornhwa-work-bundle" ||
    !manifest.work?.title
  ) {
    throw new BadRequestException(
      "El formato del archivo exportado no es compatible.",
    );
  }

  let cover: Buffer | null = null;
  if (manifest.work.coverFile) {
    const coverEntry = byPath.get(manifest.work.coverFile);
    if (coverEntry) {
      cover = readEntry(coverEntry, 10 * MB);
    }
  }

  let totalImages = 0;
  const chapters: ExtractedWorkBundle["chapters"] = [];
  for (const ch of manifest.chapters ?? []) {
    const prefix = ch.folder.replace(/\/+$/, "") + "/";
    let chapterCover: Buffer | null = null;
    if (ch.coverFile) {
      const chCoverEntry = byPath.get(ch.coverFile);
      if (chCoverEntry) {
        chapterCover = readEntry(chCoverEntry, 10 * MB);
      }
    }
    const pageEntries = [...byPath.entries()]
      .filter(
        ([pathKey]) =>
          pathKey.startsWith(prefix) &&
          pathKey !== ch.coverFile &&
          /\.(jpe?g|png|webp)$/i.test(pathKey),
      )
      .sort(([a], [b]) => naturalCollator.compare(a, b));

    const images: Array<{ name: string; data: Buffer }> = [];
    for (const [, entry] of pageEntries) {
      totalImages += 1;
      if (totalImages > MAX_WORK_ZIP_PAGES) {
        throw limitError();
      }
      const data = readEntry(entry, MAX_ZIP_IMAGE_BYTES);
      if (!detectImageFormat(data)) {
        throw new BadRequestException(
          `La imagen "${entry.baseName}" del capítulo "${ch.number}" no es válida.`,
        );
      }
      images.push({ name: entry.baseName, data });
    }
    chapters.push({
      number: ch.number,
      title: ch.title ?? null,
      editorialOrder: ch.editorialOrder,
      cover: chapterCover,
      images,
    });
  }

  return { manifest, cover, chapters };
}

