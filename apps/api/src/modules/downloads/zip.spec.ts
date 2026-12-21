import { crc32 } from "node:zlib";
import {
  ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
  buildCentralHeader,
  buildDataDescriptor,
  buildEndOfCentralDir,
  buildLocalHeader,
  dosTimestamp,
  sanitizeNumber,
  sanitizeSlug,
} from "./zip";

describe("streaming ZIP helpers", () => {
  it("builds UTF-8 data descriptor headers with matching incremental CRC and offsets", () => {
    const { dosTime, dosDate } = dosTimestamp(new Date("2026-12-21T09:00:00Z"));
    const payload = Buffer.concat([
      Buffer.from("RIFF"),
      Buffer.from("WEBPtest"),
    ]);
    const chunkA = payload.subarray(0, 4);
    const chunkB = payload.subarray(4);

    const incrementalCrc = crc32(chunkB, crc32(chunkA, 0)) >>> 0;
    const fullCrc = crc32(payload) >>> 0;
    expect(incrementalCrc).toBe(fullCrc);

    const name = "001.webp";
    const nameBytes = Buffer.from(name, "utf8");
    const local = buildLocalHeader(
      nameBytes,
      0,
      0,
      dosTime,
      dosDate,
      ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
    );
    expect(local.readUInt32LE(0)).toBe(0x04034b50);
    expect(local.readUInt16LE(6)).toBe(ZIP_FLAGS_UTF8_DATA_DESCRIPTOR);
    expect(local.readUInt32LE(14)).toBe(0);
    expect(local.readUInt32LE(18)).toBe(0);
    expect(local.readUInt32LE(22)).toBe(0);

    const descriptor = buildDataDescriptor(incrementalCrc, payload.length);
    expect(descriptor.readUInt32LE(0)).toBe(0x08074b50);
    expect(descriptor.readUInt32LE(4)).toBe(fullCrc);
    expect(descriptor.readUInt32LE(8)).toBe(payload.length);
    expect(descriptor.readUInt32LE(12)).toBe(payload.length);

    const central = buildCentralHeader(
      { name, crc: incrementalCrc, size: payload.length, offset: 0 },
      dosTime,
      dosDate,
      ZIP_FLAGS_UTF8_DATA_DESCRIPTOR,
    );
    expect(central.readUInt32LE(0)).toBe(0x02014b50);
    expect(central.readUInt16LE(8)).toBe(ZIP_FLAGS_UTF8_DATA_DESCRIPTOR);
    expect(central.readUInt32LE(16)).toBe(fullCrc);
    expect(central.readUInt32LE(20)).toBe(payload.length);
    expect(central.readUInt32LE(24)).toBe(payload.length);

    const offset = local.length + payload.length + descriptor.length;
    const eocd = buildEndOfCentralDir(1, central.length, offset);
    expect(eocd.readUInt32LE(0)).toBe(0x06054b50);
    expect(eocd.readUInt16LE(8)).toBe(1);
    expect(eocd.readUInt16LE(10)).toBe(1);
    expect(eocd.readUInt32LE(12)).toBe(central.length);
    expect(eocd.readUInt32LE(16)).toBe(offset);
  });

  it("strips unsafe characters in slugs and chapter numbers", () => {
    expect(sanitizeSlug("Mi Obra: #1!")).toBe("Mi-Obra-1");
    expect(sanitizeSlug("///")).toBe("obra");
    expect(sanitizeNumber("12.5/../../x")).toBe("12.5-..-..-x");
    expect(sanitizeNumber("***")).toBe("-");
  });
});
