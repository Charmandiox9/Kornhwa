import {
  BadRequestException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Query,
} from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import { DatabaseService } from "./database.service";

type WorkType = "MANGA" | "MANHWA" | "MANHUA" | "COMIC";
type WorkStatus =
  "ONGOING" | "COMPLETED" | "HIATUS" | "CANCELLED" | "DRAFT" | "WITHDRAWN";

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const WORK_TYPES = new Set<WorkType>(["MANGA", "MANHWA", "MANHUA", "COMIC"]);
const PUBLIC_WORK_STATUSES = new Set<WorkStatus>([
  "ONGOING",
  "COMPLETED",
  "HIATUS",
  "CANCELLED",
]);
const HIDDEN_WORK_STATUSES = new Set<WorkStatus>(["DRAFT", "WITHDRAWN"]);

const visible = {
  status: { notIn: ["DRAFT", "WITHDRAWN"] as WorkStatus[] },
};
const published = {
  status: "PUBLISHED" as const,
  currentRevision: {
    is: { status: "PUBLISHED" as const, pageCount: { gt: 0 } },
  },
};
const chapterFields = {
  id: true,
  title: true,
  number: true,
  publishedAt: true,
  editorialOrder: true,
};
const workSummarySelect = {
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
  aliases: { orderBy: { value: "asc" as const }, select: { value: true } },
  genres: { select: { genre: { select: { name: true } } } },
  chapters: {
    where: published,
    orderBy: { editorialOrder: "asc" as const },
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

const normalizeQuery = (value: string | undefined): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const toWorkSummary = ({
  genres,
  aliases,
  chapters,
  coverObjectKey,
  ...work
}: WorkSummaryRow) => {
  const live = chapters.filter(
    (c) =>
      c.currentRevision?.chapterId === c.id && c.currentRevision.pages.length,
  );
  if (!live.length) return null;
  const firstPublishedPageId = live[0].currentRevision!.pages[0].id;
  return {
    ...work,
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
    })),
  };
};

@Controller("catalog")
export class CatalogController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Query("q") q?: string,
    @Query("type") type?: string,
    @Query("genre") genre?: string,
    @Query("status") status?: string,
    @Query("demography") demography?: string,
  ) {
    const where: Prisma.WorkWhereInput = {
      ...visible,
      chapters: { some: published },
    };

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
          return [];
        }
        throw new BadRequestException("Estado de obra no válido.");
      }
      where.status = workStatus as WorkStatus;
    }

    const workGenre = normalizeQuery(genre);
    if (workGenre) {
      where.genres = { some: { genre: { name: workGenre } } };
    }

    const workDemography = normalizeQuery(demography);
    if (workDemography) {
      where.demography = { equals: workDemography, mode: "insensitive" };
    }

    const rows = await this.db.work.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      select: workSummarySelect,
    });
    return rows.flatMap((row) => {
      const summary = toWorkSummary(row);
      return summary ? [summary] : [];
    });
  }

  @Get("genres")
  @Header("Cache-Control", "no-store")
  async genres() {
    const rows = await this.db.genre.findMany({
      where: {
        works: {
          some: {
            work: {
              ...visible,
              chapters: { some: published },
            },
          },
        },
      },
      select: { name: true },
      orderBy: { name: "asc" },
    });
    return rows.map((g) => g.name).sort((a, b) => a.localeCompare(b, "es"));
  }

  @Get("works/:id")
  @Header("Cache-Control", "no-store")
  async work(@Param("id") id: string) {
    if (!idPattern.test(id)) {
      throw new NotFoundException("Esta obra no está disponible.");
    }
    const row = await this.db.work.findFirst({
      where: { id, ...visible, chapters: { some: published } },
      select: workSummarySelect,
    });
    const summary = row ? toWorkSummary(row) : null;
    if (!summary) {
      throw new NotFoundException("Esta obra no está disponible.");
    }
    return summary;
  }

  @Get("chapters/:id")
  @Header("Cache-Control", "no-store")
  async chapter(@Param("id") id: string) {
    if (!idPattern.test(id)) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }
    const chapter = await this.db.chapter.findFirst({
      where: { id, ...published, work: visible },
      select: {
        ...chapterFields,
        work: { select: { id: true, title: true, type: true } },
        currentRevision: {
          select: {
            chapterId: true,
            pages: {
              orderBy: { position: "asc" },
              select: { id: true, stableId: true, width: true, height: true },
            },
          },
        },
      },
    });
    if (
      !chapter?.currentRevision?.pages.length ||
      chapter.currentRevision.chapterId !== id
    ) {
      throw new NotFoundException("Este capítulo no está disponible.");
    }

    const siblings = await this.db.chapter.findMany({
      where: { workId: chapter.work.id, ...published },
      orderBy: { editorialOrder: "asc" },
      select: {
        id: true,
        currentRevision: {
          select: {
            chapterId: true,
            pages: { take: 1, select: { id: true } },
          },
        },
      },
    });
    const liveSiblings = siblings.filter(
      (c) =>
        c.currentRevision?.chapterId === c.id && c.currentRevision.pages.length,
    );
    const index = liveSiblings.findIndex((c) => c.id === chapter.id);
    const prevChapterId = index > 0 ? liveSiblings[index - 1].id : null;
    const nextChapterId =
      index >= 0 && index < liveSiblings.length - 1
        ? liveSiblings[index + 1].id
        : null;

    const { currentRevision, ...info } = chapter;
    return {
      ...info,
      number: chapter.number.toString(),
      publishedAt: chapter.publishedAt
        ? chapter.publishedAt.toISOString()
        : null,
      work: {
        id: chapter.work.id,
        title: chapter.work.title,
        type: String(chapter.work.type),
      },
      prevChapterId,
      nextChapterId,
      pages: currentRevision.pages,
    };
  }
}
