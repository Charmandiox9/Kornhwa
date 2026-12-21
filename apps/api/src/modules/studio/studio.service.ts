import {
  WORK_TYPES,
  WORK_EDITABLE_STATUSES,
  CreateWorkDto,
  UpdateWorkDto,
  CreateChapterDto,
  ReorderDto,
  PublishDto,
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
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Prisma } from "@kornhwa/database";
import type { IncomingMessage } from "node:http";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { receiveFiles } from "./uploads";
import { saveCover } from "../../infrastructure/storage/covers";
import {
  openPage,
  discardFiles,
} from "../../infrastructure/storage/object-storage";

export type ReqWithHeaders = IncomingMessage & {
  headers: Record<string, string | string[] | undefined>;
};
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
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
  chapters: ReturnType<StudioService["dto"]>[];
};

const workInclude = {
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

type StudioWorkRow = Prisma.WorkGetPayload<{ include: typeof workInclude }>;

function matchesExpectedOrigin(
  origin: unknown,
  expected: string | undefined,
): boolean {
  if (typeof origin !== "string" || !expected) return false;
  try {
    return origin === new URL(expected).origin;
  } catch {
    return false;
  }
}

@Injectable()
export class StudioService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  private async authorizeWrite(
    tx: Prisma.TransactionClient,
    workId: string,
    userId: string,
  ) {
    const work = await tx.work.findUnique({
      where: { id: workId },
      select: {
        status: true,
        assignments: { where: { userId }, select: { userId: true } },
      },
    });
    const roles = await tx.userRole.findMany({ where: { userId } });
    if (
      !work ||
      !roles.some(
        (r) =>
          r.role === "ADMIN" ||
          (r.role === "PUBLISHER" && work.assignments.length),
      )
    )
      throw new ForbiddenException(
        "Ya no tienes permiso para publicar esta obra.",
      );
    if (work.status === "WITHDRAWN")
      throw new ConflictException("Esta obra está retirada.");
  }

  private async user(req: ReqWithHeaders, mutation = false) {
    const session = await this.auth.getSession(req.headers);
    if (!session)
      throw new UnauthorizedException("Inicia sesión para continuar.");
    if (mutation) {
      const origin = req.headers.origin;
      const validOrigin = matchesExpectedOrigin(
        origin,
        process.env.BETTER_AUTH_URL,
      );
      if (
        !validOrigin &&
        (origin !== undefined || req.headers["x-kornhwa"] !== "studio")
      )
        throw new ForbiddenException("Origen de solicitud no permitido.");
    }
    const roles = await this.db.userRole.findMany({
      where: { userId: session.user.id },
      select: { role: true },
    });
    if (!roles.some((x) => x.role === "ADMIN" || x.role === "PUBLISHER"))
      throw new ForbiddenException(
        "No tienes permiso para acceder al estudio.",
      );
    return {
      id: session.user.id,
      admin: roles.some((x) => x.role === "ADMIN"),
    };
  }

  private async assigned(workId: string, userId: string, admin: boolean) {
    const work = await this.db.work.findUnique({
      where: { id: workId },
      select: { id: true },
    });
    if (!work) throw new NotFoundException("No se encontró la obra.");
    if (
      !admin &&
      !(await this.db.workAssignment.findUnique({
        where: { workId_userId: { workId, userId } },
      }))
    )
      throw new ForbiddenException("No tienes esta obra asignada.");
  }
  private async chapter(id: string, userId: string, admin: boolean) {
    if (!idPattern.test(id))
      throw new NotFoundException("No se encontró el capítulo.");
    const c = await this.db.chapter.findUnique({
      where: { id },
      include: {
        work: true,
        revisions: {
          orderBy: { revision: "desc" },
          take: 1,
          include: { pages: { orderBy: { position: "asc" } } },
        },
      },
    });
    if (!c) throw new NotFoundException("No se encontró el capítulo.");
    await this.assigned(c.workId, userId, admin);
    return c;
  }
  private dto(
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

  private formatWork(
    w: StudioWorkRow,
    latest: Map<
      string,
      { id: string; status: string; errorCode: string | null }
    >,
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
        this.dto(c, latest.get(c.revisions[0]?.id) ?? null),
      ),
    };
  }

  private async latestImportJobs(
    db: Prisma.TransactionClient | DatabaseService,
    rows: StudioWorkRow[],
  ) {
    const revisionIds = rows.flatMap((w) =>
      w.chapters.flatMap((c) => c.revisions.map((r) => r.id)),
    );
    if (!revisionIds.length) {
      return new Map<
        string,
        { id: string; status: string; errorCode: string | null }
      >();
    }
    const jobs = await db.job.findMany({
      where: { type: "IMPORT_PROCESSING", revisionId: { in: revisionIds } },
      orderBy: { createdAt: "desc" },
      distinct: ["revisionId"],
      select: { id: true, revisionId: true, status: true, errorCode: true },
    });
    return new Map(
      jobs
        .filter((j): j is typeof j & { revisionId: string } => !!j.revisionId)
        .map(({ revisionId, ...job }) => [revisionId, job]),
    );
  }

  async works(req: ReqWithHeaders): Promise<unknown> {
    const u = await this.user(req);
    const rows = await this.db.work.findMany({
      where: u.admin ? {} : { assignments: { some: { userId: u.id } } },
      include: workInclude,
      orderBy: { updatedAt: "desc" },
    });
    const latest = await this.latestImportJobs(this.db, rows);
    return rows.map((w) => this.formatWork(w, latest));
  }
  async createWork(
    req: ReqWithHeaders,

    b: CreateWorkDto,
  ) {
    const u = await this.user(req, true);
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
    req: ReqWithHeaders,
    id: string,

    b: UpdateWorkDto,
  ): Promise<StudioWorkDto> {
    const u = await this.user(req, true);
    if (!idPattern.test(id)) {
      throw new NotFoundException("No se encontró la obra.");
    }
    await this.assigned(id, u.id, u.admin);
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

    return this.db.$transaction(async (tx) => {
      await this.authorizeWrite(tx, id, u.id);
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
      return this.formatWork(updated, latest);
    });
  }

  async uploadCover(req: ReqWithHeaders, id: string) {
    const u = await this.user(req, true);
    if (!idPattern.test(id)) {
      throw new NotFoundException("No se encontró la obra.");
    }
    await this.assigned(id, u.id, u.admin);
    await this.db.$transaction((tx) => this.authorizeWrite(tx, id, u.id));
    const saved = await saveCover(id, req);
    let previousKey: string | null = null;
    try {
      previousKey = await this.db.$transaction(async (tx) => {
        await this.authorizeWrite(tx, id, u.id);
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
    return { id, coverUrl: `/api/media/covers/${id}` };
  }

  async getChapter(req: ReqWithHeaders, id: string) {
    const u = await this.user(req);
    const c = await this.chapter(id, u.id, u.admin);
    const job = await this.db.job.findFirst({
      where: {
        revisionId: c.revisions[0]?.id || "",
        type: "IMPORT_PROCESSING",
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, errorCode: true },
    });
    return this.dto(c, job);
  }
  async createChapter(
    req: ReqWithHeaders,
    workId: string,
    b: CreateChapterDto,
  ) {
    const u = await this.user(req, true);
    await this.assigned(workId, u.id, u.admin);
    if (
      typeof b?.number !== "string" ||
      !/^\d{1,7}(\.\d{1,3})?$/.test(b.number) ||
      !(
        b.title === null ||
        (typeof b.title === "string" && b.title.length <= 200)
      )
    )
      throw new BadRequestException("Número o título de capítulo no válido.");
    const number = Number(b.number);
    if (!Number.isFinite(number) || number < 0)
      throw new BadRequestException("Número de capítulo no válido.");
    try {
      return await this.db.$transaction(async (tx) => {
        await this.authorizeWrite(tx, workId, u.id);
        const last = await tx.chapter.findFirst({
          where: { workId },
          orderBy: { editorialOrder: "desc" },
          select: { editorialOrder: true },
        });
        const c = await tx.chapter.create({
          data: {
            workId,
            number,
            title: b.title?.trim() || null,
            editorialOrder: (last?.editorialOrder ?? 0) + 1,
            revisions: { create: { revision: 1, createdById: u.id } },
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "CHAPTER_CREATED",
            subjectType: "Chapter",
            subjectId: c.id,
          },
        });
        return { id: c.id };
      });
    } catch (e) {
      if ((e as { code?: string })?.code === "P2002")
        throw new ConflictException("Ya existe ese número de capítulo.");
      throw e;
    }
  }
  async revision(req: ReqWithHeaders, id: string) {
    const u = await this.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    if (!["PUBLISHED", "WITHDRAWN"].includes(c.status))
      throw new ConflictException(
        "Solo puedes corregir un capítulo publicado o retirado.",
      );
    const open = await this.db.chapterRevision.findFirst({
      where: {
        chapterId: id,
        status: { in: ["DRAFT", "PROCESSING", "READY", "FAILED"] },
      },
    });
    if (open)
      throw new ConflictException(
        "Ya existe una revisión de corrección activa.",
      );
    return this.db.$transaction(async (tx) => {
      await this.authorizeWrite(tx, c.workId, u.id);
      const n = c.revisions[0]?.revision ?? 0;
      const r = await tx.chapterRevision.create({
        data: { chapterId: id, revision: n + 1, createdById: u.id },
      });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "REVISION_CREATED",
          subjectType: "Chapter",
          subjectId: id,
          metadata: { revisionId: r.id },
        },
      });
      return { id: r.id };
    });
  }

  async importFiles(req: ReqWithHeaders, id: string) {
    const u = await this.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    const r = c.revisions[0];
    if (!r || r.pages.length || !["DRAFT", "FAILED"].includes(r.status))
      throw new ConflictException(
        "La última revisión no está vacía y disponible para importar.",
      );
    const active = await this.db.job.findFirst({
      where: { revisionId: r.id, status: { in: ["QUEUED", "RUNNING"] } },
    });
    if (active) throw new ConflictException("Ya hay una importación en curso.");
    const accepted = await receiveFiles(req);
    if (!accepted.files.length)
      throw new BadRequestException("Selecciona archivos para importar.");
    try {
      return await this.db.$transaction(async (tx) => {
        await this.authorizeWrite(tx, c.workId, u.id);
        const changed = await tx.chapterRevision.updateMany({
          where: { id: r.id, status: r.status, version: r.version },
          data: { status: "PROCESSING" },
        });
        if (changed.count !== 1)
          throw new ConflictException(
            "La revisión cambió. Recarga e inténtalo otra vez.",
          );
        const job = await tx.job.create({
          data: {
            type: "IMPORT_PROCESSING",
            idempotencyKey: `${r.id}:${Date.now()}`,
            ownerId: u.id,
            workId: c.workId,
            chapterId: id,
            revisionId: r.id,
            payload: { files: accepted.files, kind: accepted.kind },
          },
        });
        if (!c.currentRevisionId)
          await tx.chapter.update({
            where: { id },
            data: { status: "PROCESSING" },
          });
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "IMPORT_QUEUED",
            subjectType: "Chapter",
            subjectId: id,
            metadata: { jobId: job.id },
          },
        });
        return { id: job.id };
      });
    } catch (e) {
      await discardFiles(accepted.files);
      throw e;
    }
  }

  async replacePage(req: ReqWithHeaders, id: string, version: string) {
    const u = await this.user(req, true);
    const page = await this.db.page.findUnique({
      where: { id },
      select: { revision: { select: { id: true, chapterId: true } } },
    });
    if (!page) throw new NotFoundException();
    const c = await this.chapter(page.revision.chapterId, u.id, u.admin);
    const r = c.revisions[0];
    if (
      !r ||
      r.id !== page.revision.id ||
      r.status !== "READY" ||
      String(r.version) !== version
    )
      throw new ConflictException(
        "Recarga el borrador antes de reemplazar la página.",
      );
    const source = await receiveFiles(req);
    try {
      if (source.kind !== "images" || source.files.length !== 1)
        throw new BadRequestException(
          "Selecciona una sola imagen para reemplazar la página.",
        );
      return await this.db.$transaction(async (tx) => {
        await this.authorizeWrite(tx, c.workId, u.id);
        const changed = await tx.chapterRevision.updateMany({
          where: { id: r.id, version: r.version, status: "READY" },
          data: { status: "PROCESSING" },
        });
        if (!changed.count) throw new ConflictException("La revisión cambió.");
        return tx.job.create({
          data: {
            ownerId: u.id,
            workId: c.workId,
            chapterId: c.id,
            revisionId: r.id,
            type: "IMPORT_PROCESSING",
            payload: { ...source, replacePageId: id },
            idempotencyKey: r.id + ":replace:" + r.version,
          },
          select: { id: true },
        });
      });
    } catch (error) {
      await discardFiles(source.files);
      throw error;
    }
  }
  async retry(req: ReqWithHeaders, id: string) {
    const u = await this.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    const r = c.revisions[0];
    if (!r) throw new ConflictException("No hay una revisión para reintentar.");
    const old = await this.db.job.findFirst({
      where: { revisionId: r.id },
      orderBy: { createdAt: "desc" },
    });
    if (!old || old.status !== "FAILED")
      throw new ConflictException(
        "Solo se puede reintentar una importación fallida.",
      );
    const payload = old.payload as {
      files?: { key: string; name: string }[];
      kind?: "pdf" | "images";
    };
    if (!payload.files?.length || !payload.kind)
      throw new ConflictException("No se puede recuperar el lote fallido.");
    return this.db.$transaction(async (tx) => {
      const changed = await tx.chapterRevision.updateMany({
        where: { id: r.id, status: "FAILED" },
        data: { status: "PROCESSING" },
      });
      if (changed.count !== 1)
        throw new ConflictException("La revisión cambió.");
      const job = await tx.job.create({
        data: {
          type: "IMPORT_PROCESSING",
          idempotencyKey: `${r.id}:retry:${Date.now()}`,
          ownerId: u.id,
          workId: c.workId,
          chapterId: id,
          revisionId: r.id,
          payload,
        },
      });
      if (!c.currentRevisionId)
        await tx.chapter.update({
          where: { id },
          data: { status: "PROCESSING" },
        });
      return { id: job.id };
    });
  }
  async page(req: ReqWithHeaders, id: string) {
    const u = await this.user(req);
    if (!idPattern.test(id)) throw new NotFoundException();
    const p = await this.db.page.findUnique({
      where: { id },
      include: { revision: { include: { chapter: true } } },
    });
    if (!p) throw new NotFoundException();
    await this.assigned(p.revision.chapter.workId, u.id, u.admin);
    return openPage(p.objectKey);
  }

  async thumb(req: ReqWithHeaders, id: string) {
    const u = await this.user(req);
    if (!idPattern.test(id)) throw new NotFoundException();
    const p = await this.db.page.findUnique({
      where: { id },
      include: { revision: { include: { chapter: true } } },
    });
    if (!p) throw new NotFoundException();
    await this.assigned(p.revision.chapter.workId, u.id, u.admin);
    return openPage(`${p.objectKey}.thumb.webp`);
  }
  async reorder(req: ReqWithHeaders, id: string, b: ReorderDto) {
    const u = await this.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    const r = c.revisions[0];
    if (
      !r ||
      b?.revisionId !== r.id ||
      !Number.isInteger(b?.version) ||
      b.version !== r.version
    )
      throw new ConflictException(
        "La revisión cambió. Recarga antes de ordenar.",
      );
    if (r.status !== "READY")
      throw new ConflictException(
        "Solo puedes ordenar una revisión lista para revisar.",
      );
    if (
      !Array.isArray(b.pageIds) ||
      !b.pageIds.length ||
      b.pageIds.some((x: unknown) => typeof x !== "string") ||
      new Set(b.pageIds).size !== b.pageIds.length
    )
      throw new BadRequestException("El orden debe contener páginas únicas.");
    const ids = r.pages.map((p: { id: string }) => p.id);
    if (b.pageIds.some((x: string) => !ids.includes(x)))
      throw new BadRequestException("Hay páginas fuera de esta revisión.");
    return this.db.$transaction(async (tx) => {
      const result = await tx.chapterRevision.updateMany({
        where: { id: r.id, version: b.version, status: "READY" },
        data: { version: { increment: 1 } },
      });
      if (result.count !== 1)
        throw new ConflictException("La revisión cambió.");
      await tx.page.updateMany({
        where: { revisionId: r.id },
        data: { position: { increment: 1000 } },
      });
      await tx.page.deleteMany({
        where: { revisionId: r.id, id: { notIn: b.pageIds } },
      });
      for (let i = 0; i < b.pageIds.length; i++)
        await tx.page.update({
          where: { id: b.pageIds[i] },
          data: { position: i + 1 },
        });
      await tx.chapterRevision.update({
        where: { id: r.id },
        data: { pageCount: b.pageIds.length },
      });
      return { version: b.version + 1 };
    });
  }
  async publish(req: ReqWithHeaders, id: string, b: PublishDto) {
    const u = await this.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    const r = c.revisions[0];
    if (
      b?.confirmed !== true ||
      !r ||
      b.revisionId !== r.id ||
      b.version !== r.version
    )
      throw new ConflictException(
        "La revisión cambió o falta confirmar la publicación.",
      );
    if (
      r.status !== "READY" ||
      !r.pages.length ||
      r.pageCount !== r.pages.length ||
      r.pages.some((p, i) => p.position !== i + 1)
    )
      throw new ConflictException(
        "La revisión debe estar lista y tener páginas.",
      );
    return this.db.$transaction(async (tx) => {
      await this.authorizeWrite(tx, c.workId, u.id);
      const cas = await tx.chapterRevision.updateMany({
        where: { id: r.id, version: b.version, status: "READY" },
        data: { status: "PUBLISHED", version: { increment: 1 } },
      });
      if (cas.count !== 1) throw new ConflictException("La revisión cambió.");
      const first = r.pages[0];
      await tx.chapter.update({
        where: { id },
        data: {
          status: "PUBLISHED",
          currentRevisionId: r.id,
          publishedAt: c.publishedAt ?? new Date(),
        },
      });
      const updated = await tx.work.updateMany({
        where: { id: c.workId, status: { not: "WITHDRAWN" } },
        data: {
          updatedAt: new Date(),
          ...(c.work.status === "DRAFT" ? { status: "ONGOING" as const } : {}),
          ...(!c.work.coverObjectKey
            ? { coverObjectKey: first.objectKey }
            : {}),
        },
      });
      if (!updated.count)
        throw new ConflictException("Esta obra está retirada.");
      if (c.currentRevisionId)
        await tx.chapterRevision.updateMany({
          where: { id: c.currentRevisionId, status: "PUBLISHED" },
          data: { status: "WITHDRAWN" },
        });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "CHAPTER_PUBLISHED",
          subjectType: "Chapter",
          subjectId: id,
          metadata: { revisionId: r.id },
        },
      });
      return { published: true };
    });
  }
  async withdrawChapter(req: ReqWithHeaders, id: string) {
    const u = await this.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    if (c.status !== "PUBLISHED")
      throw new ConflictException("El capítulo no está publicado.");
    await this.db.$transaction(async (tx) => {
      await tx.chapter.update({ where: { id }, data: { status: "WITHDRAWN" } });
      await tx.chapterRevision.update({
        where: { id: c.currentRevisionId! },
        data: { status: "WITHDRAWN" },
      });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "CHAPTER_WITHDRAWN",
          subjectType: "Chapter",
          subjectId: id,
        },
      });
    });
    return { withdrawn: true };
  }
  async withdrawWork(req: ReqWithHeaders, id: string) {
    const u = await this.user(req, true);
    await this.assigned(id, u.id, u.admin);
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
    return { withdrawn: true };
  }
}
