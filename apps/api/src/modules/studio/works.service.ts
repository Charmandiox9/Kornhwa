import {
  WORK_TYPES,
  WORK_EDITABLE_STATUSES,
  CreateWorkDto,
  UpdateWorkDto,
} from "./studio.dto";
import {
  text,
  optionalText,
  parseReleaseYear,
  parseGenres,
  parseAliases,
} from "./work.validation";
import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { CacheService } from "../../infrastructure/cache/cache.service";
import { saveCover } from "../../infrastructure/storage/covers";
import { discardFiles } from "../../infrastructure/storage/object-storage";
import { StudioAccessService } from "./studio-access.service";
import {
  workInclude,
  workLightInclude,
  StudioWorkDto,
  StudioJobDto,
  extractJobErrorMessage,
  extractJobProgress,
  formatWork,
  formatLightWork,
} from "./studio.mapper";

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;

export interface StudioSummaryDto {
  totalWorks: number;
  publishedWorks: number;
  totalChapters: number;
  publishedChapters: number;
  draftReviewChapters: number;
  queuedJobs: number;
  failedJobs: number;
  chaptersWithImageWarnings: number;
}

export interface StudioWorksPageDto {
  items: StudioWorkDto[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface StudioWorksPageOptions {
  page?: string | number;
  pageSize?: string | number;
  q?: string;
}

@Injectable()
export class WorksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: StudioAccessService,
    @Optional() private readonly cache?: CacheService,
  ) {}
  private async latestImportJobs(
    db: Prisma.TransactionClient | DatabaseService,
    rows: { chapters: { revisions: { id: string }[] }[] }[],
  ) {
    const revisionIds = rows.flatMap((w) =>
      w.chapters.flatMap((c) => c.revisions.map((r) => r.id)),
    );
    if (!revisionIds.length) {
      return new Map<string, StudioJobDto>();
    }
    const jobs = await db.job.findMany({
      where: { type: "IMPORT_PROCESSING", revisionId: { in: revisionIds } },
      orderBy: { createdAt: "desc" },
      distinct: ["revisionId"],
      select: {
        id: true,
        revisionId: true,
        status: true,
        errorCode: true,
        payload: true,
      },
    });
    return new Map(
      jobs
        .filter((j): j is typeof j & { revisionId: string } => !!j.revisionId)
        .map(({ revisionId, payload, ...job }) => [
          revisionId,
          {
            ...job,
            errorMessage: extractJobErrorMessage(payload),
            progress: extractJobProgress(payload),
          },
        ]),
    );
  }

  async summary(req: IncomingMessage): Promise<StudioSummaryDto> {
    const u = await this.access.user(req);
    return this.db.$transaction(
      async (tx) => {
        const workWhere: Prisma.WorkWhereInput = u.admin
          ? {}
          : { assignments: { some: { userId: u.id } } };
        const chapterWhere: Prisma.ChapterWhereInput = u.admin
          ? {}
          : { work: { assignments: { some: { userId: u.id } } } };

        const totalWorks = await tx.work.count({ where: workWhere });
        const publishedWorks = await tx.work.count({
          where: {
            ...workWhere,
            status: { in: ["ONGOING", "COMPLETED", "HIATUS", "CANCELLED"] },
          },
        });
        const chapterGroups = await tx.chapter.groupBy({
          by: ["status"],
          where: chapterWhere,
          _count: { _all: true },
        });
        let totalChapters = 0;
        let publishedChapters = 0;
        let draftReviewChapters = 0;
        for (const row of chapterGroups) {
          const count = row._count._all;
          totalChapters += count;
          if (row.status === "PUBLISHED") {
            publishedChapters += count;
          } else if (row.status !== "WITHDRAWN") {
            draftReviewChapters += count;
          }
        }
        const jobGroups = await tx.job.groupBy({
          by: ["status"],
          where: {
            type: "IMPORT_PROCESSING",
            status: { in: ["QUEUED", "RUNNING", "FAILED"] },
            ...(u.admin ? {} : { ownerId: u.id }),
          },
          _count: { _all: true },
        });
        let queuedJobs = 0;
        let failedJobs = 0;
        for (const row of jobGroups) {
          const count = row._count._all;
          if (row.status === "QUEUED" || row.status === "RUNNING") {
            queuedJobs += count;
          } else if (row.status === "FAILED") {
            failedJobs += count;
          }
        }
        const chaptersWithImageWarnings = await tx.chapter.count({
          where: {
            ...chapterWhere,
            revisions: {
              some: {
                pages: {
                  some: {
                    AND: [{ warning: { not: null } }, { warning: { not: "" } }],
                  },
                },
              },
            },
          },
        });

        return {
          totalWorks,
          publishedWorks,
          totalChapters,
          publishedChapters,
          draftReviewChapters,
          queuedJobs,
          failedJobs,
          chaptersWithImageWarnings,
        };
      },
      { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 25_000 },
    );
  }

  async worksPage(
    req: IncomingMessage,
    light = false,
    options: StudioWorksPageOptions = {},
  ): Promise<StudioWorksPageDto> {
    const u = await this.access.user(req);
    const parsedPage = Number.parseInt(String(options.page ?? "1"), 10);
    const page =
      Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
    const parsedSize = Number.parseInt(String(options.pageSize ?? "24"), 10);
    const pageSize = Number.isFinite(parsedSize)
      ? Math.min(100, Math.max(1, parsedSize))
      : 24;
    const query = typeof options.q === "string" ? options.q.trim() : "";

    const baseWhere: Prisma.WorkWhereInput = u.admin
      ? {}
      : { assignments: { some: { userId: u.id } } };
    const where: Prisma.WorkWhereInput = query
      ? {
          AND: [
            baseWhere,
            {
              OR: [
                { title: { contains: query, mode: "insensitive" } },
                {
                  aliases: {
                    some: { value: { contains: query, mode: "insensitive" } },
                  },
                },
              ],
            },
          ],
        }
      : baseWhere;
    const skip = (page - 1) * pageSize;

    return this.db.$transaction(
      async (tx) => {
        const total = await tx.work.count({ where });
        if (light) {
          const rows = await tx.work.findMany({
            where,
            include: workLightInclude,
            orderBy: { updatedAt: "desc" },
            skip,
            take: pageSize,
          });
          const latest = await this.latestImportJobs(tx, rows);
          const items = rows.map((w) => formatLightWork(w, latest));
          return {
            items,
            total,
            page,
            pageSize,
            hasMore: skip + items.length < total,
          };
        }
        const rows = await tx.work.findMany({
          where,
          include: workInclude,
          orderBy: { updatedAt: "desc" },
          skip,
          take: pageSize,
        });
        const latest = await this.latestImportJobs(tx, rows);
        const items = rows.map((w) => formatWork(w, latest));
        return {
          items,
          total,
          page,
          pageSize,
          hasMore: skip + items.length < total,
        };
      },
      { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 25_000 },
    );
  }

  async works(req: IncomingMessage, light = false): Promise<StudioWorkDto[]> {
    const u = await this.access.user(req);
    return this.db.$transaction(
      async (tx) => {
        const where = u.admin
          ? {}
          : { assignments: { some: { userId: u.id } } };
        if (light) {
          const rows = await tx.work.findMany({
            where,
            include: workLightInclude,
            orderBy: { updatedAt: "desc" },
          });
          const latest = await this.latestImportJobs(tx, rows);
          return rows.map((w) => formatLightWork(w, latest));
        }
        const rows = await tx.work.findMany({
          where,
          include: workInclude,
          orderBy: { updatedAt: "desc" },
        });
        const latest = await this.latestImportJobs(tx, rows);
        return rows.map((w) => formatWork(w, latest));
      },
      { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 25_000 },
    );
  }
  async work(
    req: IncomingMessage,
    id: string,
    light = true,
  ): Promise<StudioWorkDto> {
    if (!idPattern.test(id)) throw new NotFoundException("Obra no encontrada.");
    const u = await this.access.user(req);
    return this.db.$transaction(
      async (tx) => {
        const where = u.admin
          ? { id }
          : { id, assignments: { some: { userId: u.id } } };
        if (light) {
          const row = await tx.work.findFirst({
            where,
            include: workLightInclude,
          });
          if (!row) throw new NotFoundException("Obra no encontrada.");
          const latest = await this.latestImportJobs(tx, [row]);
          return formatLightWork(row, latest);
        }
        const row = await tx.work.findFirst({
          where,
          include: workInclude,
        });
        if (!row) throw new NotFoundException("Obra no encontrada.");
        const latest = await this.latestImportJobs(tx, [row]);
        return formatWork(row, latest);
      },
      { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 25_000 },
    );
  }
  async createWork(
    req: IncomingMessage,

    b: CreateWorkDto,
  ) {
    const u = await this.access.user(req, true);
    if (
      !text(b?.title, 200) ||
      typeof b.synopsis !== "string" ||
      b.synopsis.length > 10000 ||
      !text(b.author, 200) ||
      !WORK_TYPES.includes(b.type) ||
      typeof b.downloadsEnabled !== "boolean"
    )
      throw new BadRequestException("Revisa los datos de la obra.");
    const genres = parseGenres(b.genres);
    const artist = optionalText(b.artist, 200);
    const demography = optionalText(b.demography, 60);
    const category = optionalText(b.category, 60);
    const contentRating = optionalText(b.contentRating, 60);
    const releaseYear = parseReleaseYear(b.releaseYear);
    const aliasMap = parseAliases(b.aliases);
    const slug = `${b.title
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80)}-${Date.now().toString(36)}`;
    const result = await this.db.$transaction(async (tx) => {
      const w = await tx.work.create({
        data: {
          slug,
          title: b.title.trim(),
          synopsis: b.synopsis,
          author: b.author.trim(),
          artist,
          demography,
          category,
          contentRating,
          releaseYear,
          type: b.type,
          downloadsEnabled: b.downloadsEnabled,
          assignments: { create: { userId: u.id } },
          ...(aliasMap.size
            ? {
                aliases: {
                  create: [...aliasMap.entries()].map(
                    ([normalized, value]) => ({
                      value,
                      normalized,
                    }),
                  ),
                },
              }
            : {}),
        },
      });
      for (const raw of genres) {
        const genre = await tx.genre.upsert({
          where: { name: raw },
          create: { name: raw },
          update: { name: raw },
        });
        await tx.workGenre.create({
          data: { workId: w.id, genreId: genre.id },
        });
      }
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "WORK_CREATED",
          subjectType: "Work",
          subjectId: w.id,
        },
      });
      return w;
    });
    return { id: result.id };
  }

  async updateWork(
    req: IncomingMessage,
    id: string,

    b: UpdateWorkDto,
  ): Promise<StudioWorkDto> {
    const u = await this.access.user(req, true);
    if (!idPattern.test(id)) {
      throw new NotFoundException("No se encontró la obra.");
    }
    await this.access.assigned(id, u.id, u.admin);
    if (!b || typeof b !== "object" || Array.isArray(b)) {
      throw new BadRequestException("Revisa los datos de la obra.");
    }

    const data: Prisma.WorkUpdateInput = {};
    if (b.title !== undefined) {
      if (!text(b.title, 200)) {
        throw new BadRequestException("Revisa los datos de la obra.");
      }
      data.title = b.title.trim();
    }
    if (b.synopsis !== undefined) {
      if (typeof b.synopsis !== "string" || b.synopsis.length > 10000) {
        throw new BadRequestException("Revisa los datos de la obra.");
      }
      data.synopsis = b.synopsis;
    }
    if (b.author !== undefined) {
      data.author = optionalText(b.author, 200);
    }
    if (b.artist !== undefined) {
      data.artist = optionalText(b.artist, 200);
    }
    if (b.demography !== undefined) {
      data.demography = optionalText(b.demography, 60);
    }
    if (b.category !== undefined) {
      data.category = optionalText(b.category, 60);
    }
    if (b.contentRating !== undefined) {
      data.contentRating = optionalText(b.contentRating, 60);
    }
    if (b.type !== undefined) {
      if (typeof b.type !== "string" || !WORK_TYPES.includes(b.type)) {
        throw new BadRequestException("Revisa los datos de la obra.");
      }
      data.type = b.type;
    }
    if (b.status !== undefined) {
      if (
        typeof b.status !== "string" ||
        !WORK_EDITABLE_STATUSES.includes(b.status)
      ) {
        throw new BadRequestException("Revisa los datos de la obra.");
      }
      data.status = b.status;
    }
    if (b.releaseYear !== undefined) {
      data.releaseYear = parseReleaseYear(b.releaseYear);
    }
    if (b.downloadsEnabled !== undefined) {
      if (typeof b.downloadsEnabled !== "boolean") {
        throw new BadRequestException("Revisa los datos de la obra.");
      }
      data.downloadsEnabled = b.downloadsEnabled;
    }
    const genres = b.genres !== undefined ? parseGenres(b.genres) : undefined;
    const aliasMap =
      b.aliases !== undefined ? parseAliases(b.aliases) : undefined;

    const result = await this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, id, u.id);
      if (genres !== undefined) {
        await tx.workGenre.deleteMany({ where: { workId: id } });
        for (const raw of genres) {
          const genre = await tx.genre.upsert({
            where: { name: raw },
            create: { name: raw },
            update: { name: raw },
          });
          await tx.workGenre.create({
            data: { workId: id, genreId: genre.id },
          });
        }
      }
      if (aliasMap !== undefined) {
        await tx.workAlias.deleteMany({ where: { workId: id } });
        if (aliasMap.size) {
          await tx.workAlias.createMany({
            data: [...aliasMap.entries()].map(([normalized, value]) => ({
              workId: id,
              value,
              normalized,
            })),
          });
        }
      }
      const updated = await tx.work.update({
        where: { id },
        data: { ...data, updatedAt: new Date() },
        include: workInclude,
      });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "WORK_UPDATED",
          subjectType: "WORK",
          subjectId: id,
        },
      });
      const latest = await this.latestImportJobs(tx, [updated]);
      return formatWork(updated, latest);
    });
    await this.cache?.bumpNamespace("catalog");
    return result;
  }

  async uploadCover(req: IncomingMessage, id: string) {
    const u = await this.access.user(req, true);
    if (!idPattern.test(id)) {
      throw new NotFoundException("No se encontró la obra.");
    }
    await this.access.assigned(id, u.id, u.admin);
    await this.db.$transaction((tx) =>
      this.access.authorizeWrite(tx, id, u.id),
    );
    const saved = await saveCover(id, req);
    let previousKey: string | null = null;
    try {
      previousKey = await this.db.$transaction(async (tx) => {
        await this.access.authorizeWrite(tx, id, u.id);
        const current = await tx.work.findUnique({
          where: { id },
          select: { coverObjectKey: true },
        });
        await tx.work.update({
          where: { id },
          data: { coverObjectKey: saved.key },
        });
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "WORK_COVER_UPDATED",
            subjectType: "Work",
            subjectId: id,
            metadata: { key: saved.key },
          },
        });
        return current?.coverObjectKey ?? null;
      });
    } catch (error) {
      await discardFiles([{ key: saved.key }]);
      throw error;
    }
    if (
      previousKey &&
      previousKey !== saved.key &&
      previousKey.startsWith("covers/")
    ) {
      await discardFiles([{ key: previousKey }]);
    }
    await this.cache?.bumpNamespace("catalog");
    return { id, coverUrl: `/api/media/covers/${id}` };
  }

  async withdrawWork(req: IncomingMessage, id: string) {
    const u = await this.access.user(req, true);
    await this.access.assigned(id, u.id, u.admin);
    await this.db.$transaction(async (tx) => {
      await tx.work.update({ where: { id }, data: { status: "WITHDRAWN" } });
      await tx.chapter.updateMany({
        where: { workId: id, status: "PUBLISHED" },
        data: { status: "WITHDRAWN" },
      });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "WORK_WITHDRAWN",
          subjectType: "Work",
          subjectId: id,
        },
      });
    });
    await this.cache?.bumpNamespace("catalog");
    return { withdrawn: true };
  }

  async deleteWork(req: IncomingMessage, id: string) {
    const u = await this.access.user(req, true);
    if (!idPattern.test(id)) {
      throw new NotFoundException("No se encontró la obra.");
    }
    await this.access.assigned(id, u.id, u.admin);

    const work = await this.db.work.findUnique({
      where: { id },
      select: {
        id: true,
        slug: true,
        title: true,
        coverObjectKey: true,
        chapters: {
          select: {
            id: true,
            coverObjectKey: true,
            revisions: {
              select: {
                pages: {
                  select: { objectKey: true },
                },
              },
            },
          },
        },
      },
    });
    if (!work) {
      throw new NotFoundException("No se encontró la obra.");
    }

    const jobs = await this.db.job.findMany({
      where: { workId: id },
      select: { payload: true },
    });

    const keys = new Set<string>();
    if (work.coverObjectKey) keys.add(work.coverObjectKey);
    for (const ch of work.chapters) {
      if (ch.coverObjectKey) keys.add(ch.coverObjectKey);
      for (const rev of ch.revisions) {
        for (const page of rev.pages) {
          if (page.objectKey) {
            keys.add(page.objectKey);
            if (/\.webp$/i.test(page.objectKey)) {
              keys.add(page.objectKey.replace(/\.webp$/i, ".thumb.webp"));
            }
          }
        }
      }
    }
    for (const job of jobs) {
      const payload = job.payload as { files?: Array<{ key?: unknown }> } | null;
      if (payload && Array.isArray(payload.files)) {
        for (const file of payload.files) {
          if (typeof file?.key === "string" && file.key) {
            keys.add(file.key);
          }
        }
      }
    }

    const deletedChapters = work.chapters.length;
    await this.db.$transaction(async (tx) => {
      await tx.job.deleteMany({ where: { workId: id } });
      await tx.work.delete({ where: { id } });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "WORK_DELETED",
          subjectType: "Work",
          subjectId: id,
          metadata: {
            title: work.title,
            slug: work.slug,
            deletedChapters,
            deletedObjects: keys.size,
          },
        },
      });
    });

    if (keys.size > 0) {
      const files = [...keys].map((key) => ({ key }));
      await discardFiles(files).catch(() => undefined);
    }

    await this.cache?.bumpNamespace("catalog");
    return {
      deleted: true,
      id,
      deletedChapters,
      deletedObjects: keys.size,
    };
  }
}
