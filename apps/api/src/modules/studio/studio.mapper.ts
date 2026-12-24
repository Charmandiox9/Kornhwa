import type { Prisma } from "@kornhwa/database";

export type StudioWorkDto = {
  id: string;
  title: string;
  synopsis: string;
  author: string | null;
  artist: string | null;
  demography: string | null;
  category: string | null;
  contentRating: string | null;
  releaseYear: number | null;
  coverUrl: string | null;
  type: string;
  status: string;
  source: string | null;
  sourceId: string | null;
  downloadsEnabled: boolean;
  aliases: string[];
  genres: string[];
  chapters: ReturnType<typeof chapterDto>[];
};

export const workInclude = {
  aliases: { orderBy: { value: "asc" as const }, select: { value: true } },
  genres: { include: { genre: true } },
  chapters: {
    orderBy: { editorialOrder: "asc" as const },
    include: {
      revisions: {
        orderBy: { revision: "desc" as const },
        take: 1,
        include: { pages: { orderBy: { position: "asc" as const } } },
      },
    },
  },
} satisfies Prisma.WorkInclude;

export const workLightInclude = {
  aliases: { orderBy: { value: "asc" as const }, select: { value: true } },
  genres: { include: { genre: true } },
  chapters: {
    orderBy: { editorialOrder: "asc" as const },
    include: {
      revisions: {
        orderBy: { revision: "desc" as const },
        take: 1,
        select: {
          id: true,
          status: true,
          version: true,
          pageCount: true,
          scheduledAt: true,
          scheduledTimezone: true,
          _count: { select: { pages: true } },
          pages: {
            where: { warning: { not: null } },
            orderBy: { position: "asc" as const },
            select: { id: true, position: true, warning: true },
          },
        },
      },
    },
  },
} satisfies Prisma.WorkInclude;

export type StudioWorkRow = Prisma.WorkGetPayload<{
  include: typeof workInclude;
}>;

export type StudioLightWorkRow = Prisma.WorkGetPayload<{
  include: typeof workLightInclude;
}>;

export type StudioPageWarningDto = {
  id: string;
  position: number;
  warning: string;
};

export type StudioJobDto = {
  id: string;
  status: string;
  errorCode: string | null;
  errorMessage?: string | null;
  progress?: { done: number; total: number } | null;
};

export function extractJobErrorMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const raw = (payload as { lastError?: unknown }).lastError;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().slice(0, 300);
  return trimmed.length > 0 ? trimmed : null;
}

export function extractJobProgress(
  payload: unknown,
): { done: number; total: number } | null {
  if (!payload || typeof payload !== "object") return null;
  const p = (payload as { progress?: unknown }).progress;
  if (!p || typeof p !== "object") return null;
  const { done, total } = p as { done?: unknown; total?: unknown };
  if (
    typeof done === "number" &&
    typeof total === "number" &&
    Number.isFinite(done) &&
    Number.isFinite(total) &&
    total > 0
  ) {
    return { done, total };
  }
  return null;
}

export function chapterDto(
  c: Prisma.ChapterGetPayload<{
    include: { revisions: { include: { pages: true } } };
  }>,
  job: StudioJobDto | null = null,
) {
  const r = c.revisions?.[0];
  return {
    id: c.id,
    number: c.number.toString(),
    title: c.title,
    coverUrl: c.coverObjectKey ? `/api/media/chapters/${c.id}/cover` : null,
    status: String(c.status),
    currentRevisionId: c.currentRevisionId,
    revisionId: r?.id ?? null,
    revisionStatus: r ? String(r.status) : null,
    version: r?.version ?? 0,
    pageCount: r?.pages?.length ?? r?.pageCount ?? 0,
    scheduledAt: r?.scheduledAt ? r.scheduledAt.toISOString() : null,
    scheduledTimezone: r?.scheduledTimezone ?? null,
    pages: (r?.pages ?? []).map(
      (p: {
        id: string;
        position: number;
        warning: string | null;
        originalName?: string | null;
      }) => ({
        id: p.id,
        position: p.position,
        ...(p.originalName ? { originalName: p.originalName } : {}),
        ...(p.warning ? { warning: p.warning } : {}),
      }),
    ),
    pageWarnings: (r?.pages ?? [])
      .filter(
        (p: {
          id: string;
          position: number;
          warning: string | null;
        }): p is StudioPageWarningDto =>
          typeof p.warning === "string" && p.warning.length > 0,
      )
      .map((p) => ({
        id: p.id,
        position: p.position,
        warning: p.warning,
      })),
    job,
  };
}

export function lightChapterDto(
  c: StudioLightWorkRow["chapters"][number],
  job: StudioJobDto | null = null,
): ReturnType<typeof chapterDto> {
  const r = c.revisions?.[0];
  return {
    id: c.id,
    number: c.number.toString(),
    title: c.title,
    coverUrl: c.coverObjectKey ? `/api/media/chapters/${c.id}/cover` : null,
    status: String(c.status),
    currentRevisionId: c.currentRevisionId,
    revisionId: r?.id ?? null,
    revisionStatus: r ? String(r.status) : null,
    version: r?.version ?? 0,
    pageCount: r?._count?.pages ?? r?.pageCount ?? 0,
    scheduledAt: r?.scheduledAt ? r.scheduledAt.toISOString() : null,
    scheduledTimezone: r?.scheduledTimezone ?? null,
    pages: [],
    pageWarnings: (r?.pages ?? [])
      .filter(
        (p: {
          id: string;
          position: number;
          warning: string | null;
        }): p is StudioPageWarningDto =>
          typeof p.warning === "string" && p.warning.length > 0,
      )
      .map((p) => ({
        id: p.id,
        position: p.position,
        warning: p.warning,
      })),
    job,
  };
}

export function formatLightWork(
  w: StudioLightWorkRow,
  latest: Map<string, StudioJobDto>,
): StudioWorkDto {
  return {
    id: w.id,
    title: w.title,
    synopsis: w.synopsis,
    author: w.author,
    artist: w.artist,
    demography: w.demography,
    category: w.category,
    contentRating: w.contentRating,
    releaseYear: w.releaseYear,
    coverUrl: w.coverObjectKey ? `/api/media/covers/${w.id}` : null,
    type: String(w.type),
    status: String(w.status),
    source: w.source,
    sourceId: w.sourceId,
    downloadsEnabled: w.downloadsEnabled,
    aliases: w.aliases.map((a) => a.value),
    genres: w.genres.map((g) => g.genre.name),
    chapters: w.chapters.map((c) =>
      lightChapterDto(c, latest.get(c.revisions[0]?.id) ?? null),
    ),
  };
}

export function formatWork(
  w: StudioWorkRow,
  latest: Map<string, StudioJobDto>,
): StudioWorkDto {
  return {
    id: w.id,
    title: w.title,
    synopsis: w.synopsis,
    author: w.author,
    artist: w.artist,
    demography: w.demography,
    category: w.category,
    contentRating: w.contentRating,
    releaseYear: w.releaseYear,
    coverUrl: w.coverObjectKey ? `/api/media/covers/${w.id}` : null,
    type: String(w.type),
    status: String(w.status),
    source: w.source,
    sourceId: w.sourceId,
    downloadsEnabled: w.downloadsEnabled,
    aliases: w.aliases.map((a) => a.value),
    genres: w.genres.map((g) => g.genre.name),
    chapters: w.chapters.map((c) =>
      chapterDto(c, latest.get(c.revisions[0]?.id) ?? null),
    ),
  };
}
