import type { ServerResponse } from "node:http";
import { Readable } from "node:stream";

export type ZipEntryMeta = {
  name: string;
  crc: number;
  size: number;
  offset: number;
};

export const ZIP_FLAGS_UTF8_DATA_DESCRIPTOR = 0x0808;

export async function consumeStream(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function dosTimestamp(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getUTCFullYear());
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  return { dosTime, dosDate };
}

export function buildLocalHeader(
  nameBytes: Buffer,
  crc: number,
  size: number,
  dosTime: number,
  dosDate: number,
  flags = 0x0800,
): Buffer {
  const localHeader = Buffer.allocUnsafe(30 + nameBytes.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(flags, 6);
  localHeader.writeUInt16LE(0, 8);
  localHeader.writeUInt16LE(dosTime, 10);
  localHeader.writeUInt16LE(dosDate, 12);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(size, 18);
  localHeader.writeUInt32LE(size, 22);
  localHeader.writeUInt16LE(nameBytes.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBytes.copy(localHeader, 30);
  return localHeader;
}

export function buildDataDescriptor(crc: number, size: number): Buffer {
  const descriptor = Buffer.allocUnsafe(16);
  descriptor.writeUInt32LE(0x08074b50, 0);
  descriptor.writeUInt32LE(crc, 4);
  descriptor.writeUInt32LE(size, 8);
  descriptor.writeUInt32LE(size, 12);
  return descriptor;
}

export function buildCentralHeader(
  entry: ZipEntryMeta,
  dosTime: number,
  dosDate: number,
  flags = 0x0800,
): Buffer {
  const nameBytes = Buffer.from(entry.name, "utf8");
  const centralHeader = Buffer.allocUnsafe(46 + nameBytes.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(flags, 8);
  centralHeader.writeUInt16LE(0, 10);
  centralHeader.writeUInt16LE(dosTime, 12);
  centralHeader.writeUInt16LE(dosDate, 14);
  centralHeader.writeUInt32LE(entry.crc, 16);
  centralHeader.writeUInt32LE(entry.size, 20);
  centralHeader.writeUInt32LE(entry.size, 24);
  centralHeader.writeUInt16LE(nameBytes.length, 28);
  centralHeader.writeUInt16LE(0, 30);
  centralHeader.writeUInt16LE(0, 32);
  centralHeader.writeUInt16LE(0, 34);
  centralHeader.writeUInt16LE(0, 36);
  centralHeader.writeUInt32LE(0, 38);
  centralHeader.writeUInt32LE(entry.offset, 42);
  nameBytes.copy(centralHeader, 46);
  return centralHeader;
}

export function buildEndOfCentralDir(
  entryCount: number,
  centralDirSize: number,
  centralDirOffset: number,
): Buffer {
  const endOfCentralDir = Buffer.allocUnsafe(22);
  endOfCentralDir.writeUInt32LE(0x06054b50, 0);
  endOfCentralDir.writeUInt16LE(0, 4);
  endOfCentralDir.writeUInt16LE(0, 6);
  endOfCentralDir.writeUInt16LE(entryCount, 8);
  endOfCentralDir.writeUInt16LE(entryCount, 10);
  endOfCentralDir.writeUInt32LE(centralDirSize, 12);
  endOfCentralDir.writeUInt32LE(centralDirOffset, 16);
  endOfCentralDir.writeUInt16LE(0, 20);
  return endOfCentralDir;
}

export async function writeChunk(
  res: ServerResponse,
  chunk: Buffer,
): Promise<void> {
  if (res.destroyed || res.writableEnded) {
    throw new Error(
      "La respuesta HTTP se cerró antes de completar la descarga.",
    );
  }
  if (res.write(chunk)) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      res.off("drain", onDrain);
      res.off("close", onClose);
      res.off("error", onError);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new Error("El cliente cerró la conexión."));
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    res.once("drain", onDrain);
    res.once("close", onClose);
    res.once("error", onError);
  });
}

export function sanitizeSlug(slug: string): string {
  const cleaned = slug
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || "obra";
}

export function sanitizeNumber(numberText: string): string {
  const cleaned = numberText.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 30);
  return cleaned || "0";
}
