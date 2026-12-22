import { BadRequestException } from "@nestjs/common";
import { idPattern } from "./catalog-criteria";

export const encodeCursor = (value: string): string =>
  Buffer.from(value, "utf8").toString("base64url");

export const decodeCursor = (cursor: string | undefined): string | null => {
  if (typeof cursor !== "string" || !cursor.trim()) return null;
  try {
    const decoded = Buffer.from(cursor.trim(), "base64url").toString("utf8");
    return idPattern.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
};

export const parseLimit = (
  raw: string | undefined,
  fallback: number,
  max: number,
): number => {
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    throw new BadRequestException("Límite de paginación no válido.");
  }
  return Math.min(parsed, max);
};
