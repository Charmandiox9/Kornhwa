import type { Prisma } from "@kornhwa/database";
import { CreateChapterDto, ReorderDto, PublishDto } from "./studio.dto";
import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { receiveFiles } from "./uploads";
import {
  openPage,
  discardFiles,
} from "../../infrastructure/storage/object-storage";
import { StudioAccessService } from "./studio-access.service";
import { chapterDto } from "./studio.mapper";

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
@Injectable()
export class ChaptersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: StudioAccessService,
  ) {}
  private async chapter(
    id: string,
    userId: string,
    admin: boolean,
    db: Prisma.TransactionClient = this.db,
  ) {
    if (!idPattern.test(id))
      throw new NotFoundException("No se encontró el capítulo.");
    const c = await db.chapter.findUnique({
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
    await this.access.assigned(c.workId, userId, admin, db);
    return c;
  }
  async getChapter(req: IncomingMessage, id: string) {
    const u = await this.access.user(req);
    // The worker can commit pages and finish the job between these reads.
    return this.db.$transaction(
      async (tx) => {
        const c = await this.chapter(id, u.id, u.admin, tx);
        const job = await tx.job.findFirst({
          where: {
            revisionId: c.revisions[0]?.id || "",
            type: "IMPORT_PROCESSING",
          },
          orderBy: { createdAt: "desc" },
          select: { id: true, status: true, errorCode: true },
        });
        return chapterDto(c, job);
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  async createChapter(
    req: IncomingMessage,
    workId: string,
    b: CreateChapterDto,
  ) {
    const u = await this.access.user(req, true);
    await this.access.assigned(workId, u.id, u.admin);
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
        await this.access.authorizeWrite(tx, workId, u.id);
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
  async revision(req: IncomingMessage, id: string) {
    const u = await this.access.user(req, true);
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
      await this.access.authorizeWrite(tx, c.workId, u.id);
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

  async importFiles(req: IncomingMessage, id: string) {
    const u = await this.access.user(req, true);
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
        await this.access.authorizeWrite(tx, c.workId, u.id);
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

  async replacePage(req: IncomingMessage, id: string, version: string) {
    const u = await this.access.user(req, true);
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
        await this.access.authorizeWrite(tx, c.workId, u.id);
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
  async retry(req: IncomingMessage, id: string) {
    const u = await this.access.user(req, true);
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
  async page(req: IncomingMessage, id: string) {
    const u = await this.access.user(req);
    if (!idPattern.test(id)) throw new NotFoundException();
    const p = await this.db.page.findUnique({
      where: { id },
      include: { revision: { include: { chapter: true } } },
    });
    if (!p) throw new NotFoundException();
    await this.access.assigned(p.revision.chapter.workId, u.id, u.admin);
    return openPage(p.objectKey);
  }

  async thumb(req: IncomingMessage, id: string) {
    const u = await this.access.user(req);
    if (!idPattern.test(id)) throw new NotFoundException();
    const p = await this.db.page.findUnique({
      where: { id },
      include: { revision: { include: { chapter: true } } },
    });
    if (!p) throw new NotFoundException();
    await this.access.assigned(p.revision.chapter.workId, u.id, u.admin);
    return openPage(`${p.objectKey}.thumb.webp`);
  }
  async reorder(req: IncomingMessage, id: string, b: ReorderDto) {
    const u = await this.access.user(req, true);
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
  async publish(req: IncomingMessage, id: string, b: PublishDto) {
    const u = await this.access.user(req, true);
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
      await this.access.authorizeWrite(tx, c.workId, u.id);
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
  async withdrawChapter(req: IncomingMessage, id: string) {
    const u = await this.access.user(req, true);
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
}
