import { BadRequestException } from "@nestjs/common";
export const text = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max;
export const optionalText = (v: unknown, max: number): string | null => {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || v.length > max) {
    throw new BadRequestException("Revisa los datos de la obra.");
  }
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
};
const normalizeAlias = (value: string): string =>
  value
    .trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export function parseReleaseYear(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1900 ||
    value > 2100
  ) {
    throw new BadRequestException(
      "El año de publicación debe ser un entero entre 1900 y 2100.",
    );
  }
  return value;
}

export function parseGenres(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length > 30 ||
    value.some((g: unknown) => !text(g, 60))
  ) {
    throw new BadRequestException("Revisa los datos de la obra.");
  }
  return [...new Set<string>(value.map((g: string) => g.trim()))].sort();
}

export function parseAliases(value: unknown): Map<string, string> {
  const aliasMap = new Map<string, string>();
  if (value === undefined) return aliasMap;
  if (
    !Array.isArray(value) ||
    value.length > 50 ||
    value.some((a: unknown) => typeof a !== "string" || a.length > 200)
  ) {
    throw new BadRequestException("Revisa los nombres asociados.");
  }
  for (const raw of value) {
    const trimmed = raw.trim();
    const normalized = normalizeAlias(trimmed);
    if (normalized && !aliasMap.has(normalized)) {
      aliasMap.set(normalized, trimmed);
    }
  }
  return aliasMap;
}
