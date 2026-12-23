import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";

export type WorkType = "MANGA" | "MANHWA" | "MANHUA" | "COMIC";
type WorkStatus =
  "ONGOING" | "COMPLETED" | "HIATUS" | "CANCELLED" | "DRAFT" | "WITHDRAWN";

export const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
export const WORK_TYPES = new Set<WorkType>([
  "MANGA",
  "MANHWA",
  "MANHUA",
  "COMIC",
]);
const PUBLIC_WORK_STATUSES = new Set<WorkStatus>([
  "ONGOING",
  "COMPLETED",
  "HIATUS",
  "CANCELLED",
]);
const HIDDEN_WORK_STATUSES = new Set<WorkStatus>(["DRAFT", "WITHDRAWN"]);

export const visible = {
  status: { notIn: ["DRAFT", "WITHDRAWN"] as WorkStatus[] },
};
export const excludeAdultContentFilter: Prisma.WorkWhereInput = {
  OR: [
    { contentRating: null },
    {
      AND: [
        { NOT: { contentRating: { contains: "+18", mode: "insensitive" } } },
        { NOT: { contentRating: { contains: "18+", mode: "insensitive" } } },
        { NOT: { contentRating: { contains: "adulto", mode: "insensitive" } } },
        { NOT: { contentRating: { contains: "nsfw", mode: "insensitive" } } },
      ],
    },
  ],
};
export const published = {
  status: "PUBLISHED" as const,
  currentRevision: {
    is: { status: "PUBLISHED" as const, pageCount: { gt: 0 } },
  },
};
export const normalizeQuery = (
  value: string | undefined,
): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

export function buildWorkFilter(
  q?: string,
  type?: string,
  genre?: string,
  status?: string,
  demography?: string,
  extra?: {
    excludeGenre?: string;
    year?: string;
    author?: string;
    readState?: string;
    userId?: string;
    includeAdult?: boolean;
  },
): Prisma.WorkWhereInput | null {
  const where: Prisma.WorkWhereInput = {
    ...visible,
    chapters: { some: published },
  };
  const andFilters: Prisma.WorkWhereInput[] = [];

  const queryText = normalizeQuery(q);
  if (queryText) {
    const normalizedQuery = queryText
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    where.OR = [
      { title: { contains: queryText, mode: "insensitive" } },
      { author: { contains: queryText, mode: "insensitive" } },
      { artist: { contains: queryText, mode: "insensitive" } },
      { aliases: { some: { normalized: { contains: normalizedQuery } } } },
    ];
  }

  const workType = normalizeQuery(type);
  if (workType) {
    if (!WORK_TYPES.has(workType as WorkType)) {
      throw new BadRequestException("Tipo de obra no válido.");
    }
    where.type = workType as WorkType;
  }

  const workStatus = normalizeQuery(status);
  if (workStatus) {
    if (!PUBLIC_WORK_STATUSES.has(workStatus as WorkStatus)) {
      if (HIDDEN_WORK_STATUSES.has(workStatus as WorkStatus)) {
        return null;
      }
      throw new BadRequestException("Estado de obra no válido.");
    }
    where.status = workStatus as WorkStatus;
  }

  const includedGenres = (genre ?? "")
    .split(",")
    .map((item) => normalizeQuery(item))
    .filter((item): item is string => Boolean(item));
  if (includedGenres.length === 1) {
    where.genres = { some: { genre: { name: includedGenres[0] } } };
  } else if (includedGenres.length > 1) {
    for (const name of Array.from(new Set(includedGenres))) {
      andFilters.push({ genres: { some: { genre: { name } } } });
    }
  }

  const excludedGenres = (extra?.excludeGenre ?? "")
    .split(",")
    .map((item) => normalizeQuery(item))
    .filter((item): item is string => Boolean(item));
  if (excludedGenres.length > 0) {
    andFilters.push({
      NOT: {
        genres: {
          some: {
            genre: { name: { in: Array.from(new Set(excludedGenres)) } },
          },
        },
      },
    });
  }

  const workDemography = normalizeQuery(demography);
  if (workDemography) {
    where.demography = { equals: workDemography, mode: "insensitive" };
  }

  const rawYear = normalizeQuery(extra?.year);
  if (rawYear) {
    if (!/^\d{4}$/.test(rawYear)) {
      throw new BadRequestException("Año de publicación no válido.");
    }
    const parsedYear = Number(rawYear);
    if (parsedYear < 1900 || parsedYear > 2100) {
      throw new BadRequestException("Año de publicación no válido.");
    }
    where.releaseYear = parsedYear;
  }

  const authorQuery = normalizeQuery(extra?.author);
  if (authorQuery) {
    andFilters.push({
      OR: [
        { author: { contains: authorQuery, mode: "insensitive" } },
        { artist: { contains: authorQuery, mode: "insensitive" } },
      ],
    });
  }

  if (extra?.readState) {
    if (extra.readState !== "read" && extra.readState !== "unread") {
      throw new BadRequestException("Estado de lectura no válido.");
    }
    if (extra.userId) {
      const readClause: Prisma.WorkWhereInput = {
        chapters: {
          some: { ...published, readBy: { some: { userId: extra.userId } } },
        },
      };
      andFilters.push(
        extra.readState === "read" ? readClause : { NOT: readClause },
      );
    }
  }

  if (!extra?.includeAdult) {
    andFilters.push(excludeAdultContentFilter);
  }

  if (andFilters.length > 0) {
    where.AND = andFilters;
  }

  return where;
}
