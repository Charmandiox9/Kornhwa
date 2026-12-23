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
