import type { Prisma } from "@kornhwa/database";
import { published } from "./catalog-criteria";

export const chapterFields = {
  id: true,
  title: true,
  number: true,
  publishedAt: true,
  editorialOrder: true,
  coverObjectKey: true,
};
export const workSummarySelect = {
  id: true,
  title: true,
  author: true,
  artist: true,
  demography: true,
  category: true,
  contentRating: true,
  releaseYear: true,
  synopsis: true,
  type: true,
  status: true,
  coverObjectKey: true,
  downloadsEnabled: true,
  featured: true,
  aliases: { orderBy: { value: "asc" as const }, select: { value: true } },
  genres: { select: { genre: { select: { name: true } } } },
  _count: { select: { chapters: { where: published } } },
  chapters: {
    where: published,
    orderBy: [{ editorialOrder: "asc" as const }, { id: "asc" as const }],
    take: 1,
    select: {
      ...chapterFields,
      currentRevision: {
        select: {
          chapterId: true,
          pages: {
            orderBy: { position: "asc" as const },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  },
};

type WorkSummaryRow = Prisma.WorkGetPayload<{
  select: typeof workSummarySelect;
}>;

export const toWorkSummary = ({
  genres,
  aliases,
  chapters,
  coverObjectKey,
  ...work
}: WorkSummaryRow) => {
  const { _count, ...metadata } = work;
  const live = chapters.filter(
    (c) =>
      c.currentRevision?.chapterId === c.id && c.currentRevision.pages.length,
  );
  if (!live.length) return null;
  const firstPublishedPageId = live[0].currentRevision!.pages[0].id;
  return {
    ...metadata,
    chapterCount: _count.chapters,
    type: String(work.type),
    status: String(work.status),
    genres: genres.map((g) => g.genre.name),
    aliases: aliases.map((a) => a.value),
    cover: firstPublishedPageId,
    coverUrl: coverObjectKey
      ? `/api/media/covers/${work.id}`
      : `/media/pages/${firstPublishedPageId}`,
    chapters: live.map(({ currentRevision, ...c }) => ({
      id: c.id,
      title: c.title,
      number: c.number.toString(),
      publishedAt: c.publishedAt ? c.publishedAt.toISOString() : null,
      editorialOrder: c.editorialOrder,
      coverUrl: c.coverObjectKey ? `/api/media/chapters/${c.id}/cover` : null,
    })),
  };
};

export const workCardSelect = {
  id: true,
  slug: true,
  title: true,
  author: true,
  artist: true,
  demography: true,
  category: true,
  contentRating: true,
  releaseYear: true,
  synopsis: true,
  type: true,
  status: true,
  coverObjectKey: true,
  downloadsEnabled: true,
  featured: true,
  updatedAt: true,
  aliases: { orderBy: { value: "asc" as const }, select: { value: true } },
  genres: { select: { genre: { select: { name: true } } } },
  _count: {
    select: {
      chapters: { where: published },
      collections: { where: { status: "FOLLOWING" as const } },
    },
  },
  chapters: {
    where: published,
    orderBy: [{ publishedAt: "desc" as const }, { id: "desc" as const }],
    take: 1,
    select: {
      ...chapterFields,
      currentRevision: {
        select: {
          chapterId: true,
          pages: {
            orderBy: { position: "asc" as const },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  },
};

export type WorkCardRow = Prisma.WorkGetPayload<{
  select: typeof workCardSelect;
}>;

export const toWorkCard = (
  {
    genres,
    aliases,
    chapters,
    _count,
    coverObjectKey,
    updatedAt,
    ...work
  }: WorkCardRow,
  rating?: { average: number | null; count: number },
) => {
  const latest = chapters[0] ?? null;
  const fallbackPageId = latest?.currentRevision?.pages[0]?.id ?? null;
  return {
    ...work,
    type: String(work.type),
    status: String(work.status),
    genres: genres.map((g) => g.genre.name),
    aliases: aliases.map((a) => a.value),
    cover: fallbackPageId,
    coverUrl: coverObjectKey
      ? `/api/media/covers/${work.id}`
      : fallbackPageId
        ? `/media/pages/${fallbackPageId}`
        : null,
    chapterCount: _count.chapters,
    followers: _count.collections ?? 0,
    ratingAverage: rating?.average ?? null,
    ratingCount: rating?.count ?? 0,
    latestChapter: latest
      ? {
          id: latest.id,
          coverUrl: latest.coverObjectKey
            ? "/api/media/chapters/" + latest.id + "/cover"
            : null,
          title: latest.title,
          number: latest.number.toString(),
          publishedAt: latest.publishedAt
            ? latest.publishedAt.toISOString()
            : null,
          editorialOrder: latest.editorialOrder,
        }
      : null,
    updatedAt: updatedAt.toISOString(),
  };
};
