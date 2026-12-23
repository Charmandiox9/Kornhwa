import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import { DatabaseService } from "../../infrastructure/database/database.service";
import {
  WorkType,
  WORK_TYPES,
  visible,
  published,
  normalizeQuery,
  excludeAdultContentFilter,
} from "./catalog-criteria";
import { chapterFields } from "./catalog-projections";
import { encodeCursor, decodeCursor, parseLimit } from "./catalog-pagination";

export type LatestParams = {
  type?: string;
  limit?: string;
  cursor?: string;
  includeAdult?: boolean;
};
export async function runLatest(
  db: DatabaseService,
  params: LatestParams,
  followingUserId?: string,
) {
  const limit = parseLimit(params.limit, 24, 100);
  const cursorId = decodeCursor(params.cursor);
  if (params.cursor && !cursorId) {
    throw new BadRequestException("Cursor de paginación no válido.");
  }

  const workWhere: Prisma.WorkWhereInput = {
    ...visible,
    ...(!params.includeAdult ? excludeAdultContentFilter : {}),
  };
  if (followingUserId)
    workWhere.collections = {
      some: { userId: followingUserId, status: "FOLLOWING" },
    };
  const workType = normalizeQuery(params.type);
  if (workType) {
    if (!WORK_TYPES.has(workType as WorkType)) {
      throw new BadRequestException("Tipo de obra no válido.");
    }
    workWhere.type = workType as WorkType;
  }

  const rows = await db.chapter.findMany({
    where: { ...published, work: workWhere },
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    select: {
      ...chapterFields,
      work: {
        select: {
          id: true,
          slug: true,
          synopsis: true,
          _count: { select: { chapters: { where: published } } },
          title: true,
          type: true,
          status: true,
          coverObjectKey: true,
        },
      },
      currentRevision: {
        select: {
          chapterId: true,
          pages: {
            orderBy: { position: "asc" },
            take: 1,
            select: { id: true },
          },
        },
      },
    },
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor =
    hasMore && page.length > 0 ? encodeCursor(page[page.length - 1].id) : null;

  return {
    items: page.map(({ currentRevision, work, ...chapter }) => {
      const fallbackPageId = currentRevision?.pages[0]?.id ?? null;
      return {
        id: chapter.id,
        title: chapter.title,
        number: chapter.number.toString(),
        publishedAt: chapter.publishedAt
          ? chapter.publishedAt.toISOString()
          : null,
        editorialOrder: chapter.editorialOrder,
        coverUrl: chapter.coverObjectKey
          ? `/api/media/chapters/${chapter.id}/cover`
          : null,
        work: {
          id: work.id,
          slug: work.slug,
          synopsis: work.synopsis,
          chapterCount: work._count.chapters,
          title: work.title,
          type: String(work.type),
          status: String(work.status),
          cover: fallbackPageId,
          coverUrl: work.coverObjectKey
            ? `/api/media/covers/${work.id}`
            : fallbackPageId
              ? `/media/pages/${fallbackPageId}`
              : null,
        },
      };
    }),
    nextCursor,
    hasMore,
  };
}
