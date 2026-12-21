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

export type StudioWorkRow = Prisma.WorkGetPayload<{
  include: typeof workInclude;
}>;

export function chapterDto(
  c: Prisma.ChapterGetPayload<{
    include: { revisions: { include: { pages: true } } };
  }>,
  job: { id: string; status: string; errorCode: string | null } | null = null,
) {
  const r = c.revisions?.[0];
  return {
    id: c.id,
    number: c.number.toString(),
    title: c.title,
    status: String(c.status),
    currentRevisionId: c.currentRevisionId,
    revisionId: r?.id ?? null,
    revisionStatus: r ? String(r.status) : null,
    version: r?.version ?? 0,
    pages: (r?.pages ?? []).map(
      (p: { id: string; position: number; warning: string | null }) => ({
        id: p.id,
        position: p.position,
        ...(p.warning ? { warning: p.warning } : {}),
      }),
    ),
    job,
  };
}

export function formatWork(
  w: StudioWorkRow,
  latest: Map<string, { id: string; status: string; errorCode: string | null }>,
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
    downloadsEnabled: w.downloadsEnabled,
    aliases: w.aliases.map((a) => a.value),
    genres: w.genres.map((g) => g.genre.name),
    chapters: w.chapters.map((c) =>
      chapterDto(c, latest.get(c.revisions[0]?.id) ?? null),
    ),
  };
}
