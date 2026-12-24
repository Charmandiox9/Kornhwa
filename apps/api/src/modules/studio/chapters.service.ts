import type { Prisma } from "@kornhwa/database";
import {
  CreateChapterDto,
  CreateChaptersBatchDto,
  ReorderDto,
  PublishDto,
  SchedulePublishDto,
  BatchPublishDto,
} from "./studio.dto";
import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { CacheService } from "../../infrastructure/cache/cache.service";
import { receiveFiles, receiveWorkZip } from "./uploads";
import { randomUUID } from "node:crypto";
import {
  copyObject,
  openPage,
  discardFiles,
} from "../../infrastructure/storage/object-storage";
import { saveChapterCover } from "../../infrastructure/storage/covers";
import { StudioAccessService } from "./studio-access.service";
import {
  chapterDto,
  extractJobErrorMessage,
  extractJobProgress,
} from "./studio.mapper";

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
@Injectable()
export class ChaptersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: StudioAccessService,
    @Optional() private readonly cache?: CacheService,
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
          select: { id: true, status: true, errorCode: true, payload: true },
        });
        return chapterDto(
          c,
          job
            ? {
                id: job.id,
                status: job.status,
                errorCode: job.errorCode,
                errorMessage: extractJobErrorMessage(job.payload),
                progress: extractJobProgress(job.payload),
              }
            : null,
        );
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
  async createChaptersBatch(
    req: IncomingMessage,
    workId: string,
    b: CreateChaptersBatchDto,
  ) {
    const u = await this.access.user(req, true);
    await this.access.assigned(workId, u.id, u.admin);
    if (
      !Array.isArray(b?.chapters) ||
      b.chapters.length === 0 ||
      b.chapters.length > 50
    ) {
      throw new BadRequestException(
        "Indica entre 1 y 50 capítulos para crear en lote.",
      );
    }
    const normalized: Array<{
      numberText: string;
      number: number;
      title: string | null;
    }> = [];
    const seen = new Set<number>();
    for (const item of b.chapters) {
      if (
        typeof item?.number !== "string" ||
        !/^\d{1,7}(\.\d{1,3})?$/.test(item.number) ||
        !(
          item.title === null ||
          item.title === undefined ||
          (typeof item.title === "string" && item.title.length <= 200)
        )
      ) {
        throw new BadRequestException("Número o título de capítulo no válido.");
      }
      const num = Number(item.number);
      if (!Number.isFinite(num) || num < 0) {
        throw new BadRequestException("Número de capítulo no válido.");
      }
      if (seen.has(num)) {
        throw new BadRequestException(
          `El capítulo ${item.number} está repetido en el lote.`,
        );
      }
      seen.add(num);
      normalized.push({
        numberText: item.number,
        number: num,
        title: item.title?.trim() || null,
      });
    }

    return this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, workId, u.id);
      const existing = await tx.chapter.findMany({
        where: { workId, number: { in: normalized.map((n) => n.number) } },
        select: { number: true },
      });
      const existingSet = new Set(existing.map((e) => Number(e.number)));
      const last = await tx.chapter.findFirst({
        where: { workId },
        orderBy: { editorialOrder: "desc" },
        select: { editorialOrder: true },
      });
      let nextOrder = (last?.editorialOrder ?? 0) + 1;

      const created: Array<{
        id: string;
        number: string;
        title: string | null;
      }> = [];
      const skipped: Array<{ number: string; reason: string }> = [];

      for (const item of normalized) {
        if (existingSet.has(item.number)) {
          skipped.push({
            number: item.numberText,
            reason: "Ya existe ese número de capítulo.",
          });
          continue;
        }
        const c = await tx.chapter.create({
          data: {
            workId,
            number: item.number,
            title: item.title,
            editorialOrder: nextOrder,
            revisions: { create: { revision: 1, createdById: u.id } },
          },
        });
        nextOrder += 1;
        created.push({
          id: c.id,
          number: item.numberText,
          title: item.title,
        });
      }

      if (created.length > 0) {
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "CHAPTERS_BATCH_CREATED",
            subjectType: "Work",
            subjectId: workId,
            metadata: { count: created.length, skipped: skipped.length },
          },
        });
      }

      return { created, skipped };
    });
  }
  async listRevisions(req: IncomingMessage, id: string) {
    const u = await this.access.user(req);
    const c = await this.chapter(id, u.id, u.admin);
    const revisions = await this.db.chapterRevision.findMany({
      where: { chapterId: id },
      orderBy: [{ revision: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        revision: true,
        status: true,
        version: true,
        pageCount: true,
        createdById: true,
        createdAt: true,
      },
    });
    const authorIds = Array.from(
      new Set(
        revisions
          .map((r) => r.createdById)
          .filter((v): v is string => Boolean(v)),
      ),
    );
    const authors = authorIds.length
      ? await this.db.user.findMany({
          where: { id: { in: authorIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const authorMap = new Map(authors.map((a) => [a.id, a]));
    return revisions.map((r) => {
      const author = r.createdById ? authorMap.get(r.createdById) : null;
      return {
        id: r.id,
        revision: r.revision,
        status: String(r.status),
        version: r.version,
        pageCount: r.pageCount,
        isCurrent: c.currentRevisionId === r.id,
        createdAt: r.createdAt.toISOString(),
        createdBy: author
          ? { id: author.id, name: author.name || author.email }
          : null,
      };
    });
  }
  async restoreRevision(req: IncomingMessage, id: string, revisionId: string) {
    if (!idPattern.test(revisionId)) {
      throw new NotFoundException("No se encontró la revisión indicada.");
    }
    const u = await this.access.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    const open = await this.db.chapterRevision.findFirst({
      where: {
        chapterId: id,
        status: { in: ["DRAFT", "PROCESSING", "READY", "FAILED"] },
      },
    });
    if (open) {
      throw new ConflictException(
        "Ya existe una revisión de borrador o corrección activa.",
      );
    }
    const source = await this.db.chapterRevision.findFirst({
      where: { id: revisionId, chapterId: id },
      include: { pages: { orderBy: { position: "asc" } } },
    });
    if (!source || source.pages.length === 0) {
      throw new NotFoundException(
        "La revisión no existe o no contiene páginas para restaurar.",
      );
    }

    const nextRevNumber = (c.revisions[0]?.revision ?? 0) + 1;
    const createdRevision = await this.db.chapterRevision.create({
      data: {
        chapterId: id,
        revision: nextRevNumber,
        createdById: u.id,
        status: "DRAFT",
        pageCount: 0,
      },
    });

    const copiedKeys: string[] = [];
    try {
      const clonedPages: Array<{
        stableId: string;
        revisionId: string;
        position: number;
        objectKey: string;
        width: number;
        height: number;
        bytes: bigint;
        mimeType: string;
        warning: string | null;
      }> = [];
      for (const page of source.pages) {
        const destKey = `revisions/${createdRevision.id}/pages/${page.position}.webp`;
        await copyObject(page.objectKey, destKey);
        copiedKeys.push(destKey);
        await copyObject(
          `${page.objectKey}.thumb.webp`,
          `${destKey}.thumb.webp`,
        ).catch(() => {
          // La miniatura puede regenerarse si faltara en origen.
        });
        clonedPages.push({
          stableId: page.stableId,
          revisionId: createdRevision.id,
          position: page.position,
          objectKey: destKey,
          width: page.width,
          height: page.height,
          bytes: page.bytes,
          mimeType: page.mimeType,
          warning: page.warning,
        });
      }

      await this.db.$transaction(async (tx) => {
        await this.access.authorizeWrite(tx, c.workId, u.id);
        await tx.page.createMany({ data: clonedPages });
        await tx.chapterRevision.update({
          where: { id: createdRevision.id },
          data: { status: "READY", pageCount: clonedPages.length },
        });
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "REVISION_RESTORED",
            subjectType: "Chapter",
            subjectId: id,
            metadata: {
              sourceRevisionId: source.id,
              restoredRevisionId: createdRevision.id,
              pageCount: clonedPages.length,
            },
          },
        });
      });

      return {
        id: createdRevision.id,
        revision: nextRevNumber,
        status: "READY",
      };
    } catch (error) {
      await discardFiles(copiedKeys.map((key) => ({ key })));
      await this.db.chapterRevision
        .delete({ where: { id: createdRevision.id } })
        .catch(() => undefined);
      throw error;
    }
  }
  async copyCurrentIntoRevision(
    req: IncomingMessage,
    id: string,
    revisionId: string,
  ) {
    if (!idPattern.test(revisionId)) {
      throw new NotFoundException("No se encontró la revisión indicada.");
    }
    const u = await this.access.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    if (!c.currentRevisionId) {
      throw new ConflictException(
        "El capítulo no tiene una versión publicada para copiar.",
      );
    }
    const target = await this.db.chapterRevision.findFirst({
      where: { id: revisionId, chapterId: id },
      include: { pages: { select: { id: true } } },
    });
    if (
      !target ||
      target.id === c.currentRevisionId ||
      !["DRAFT", "FAILED"].includes(target.status) ||
      target.pages.length > 0
    ) {
      throw new ConflictException(
        "Solo puedes copiar páginas a un borrador de corrección vacío.",
      );
    }
    const source = await this.db.chapterRevision.findFirst({
      where: { id: c.currentRevisionId, chapterId: id },
      include: { pages: { orderBy: { position: "asc" } } },
    });
    if (!source || source.pages.length === 0) {
      throw new NotFoundException(
        "La versión publicada no tiene páginas para copiar.",
      );
    }
    const copiedKeys: string[] = [];
    try {
      const clonedPages: Array<{
        stableId: string;
        revisionId: string;
        position: number;
        objectKey: string;
        width: number;
        height: number;
        bytes: bigint;
        mimeType: string;
        warning: string | null;
        originalName: string | null;
      }> = [];
      for (const page of source.pages) {
        const destKey = `revisions/${target.id}/pages/${page.position}.webp`;
        await copyObject(page.objectKey, destKey);
        copiedKeys.push(destKey);
        await copyObject(
          `${page.objectKey}.thumb.webp`,
          `${destKey}.thumb.webp`,
        ).catch(() => undefined);
        clonedPages.push({
          stableId: page.stableId,
          revisionId: target.id,
          position: page.position,
          objectKey: destKey,
          width: page.width,
          height: page.height,
          bytes: page.bytes,
          mimeType: page.mimeType,
          warning: page.warning,
          originalName: page.originalName,
        });
      }
      await this.db.$transaction(async (tx) => {
        await this.access.authorizeWrite(tx, c.workId, u.id);
        await tx.page.createMany({ data: clonedPages });
        await tx.chapterRevision.update({
          where: { id: target.id },
          data: {
            status: "READY",
            pageCount: clonedPages.length,
            version: { increment: 1 },
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "REVISION_PAGES_COPIED",
            subjectType: "Chapter",
            subjectId: id,
            metadata: {
              sourceRevisionId: source.id,
              targetRevisionId: target.id,
              pageCount: clonedPages.length,
            },
          },
        });
      });
      return { id: target.id, status: "READY", pageCount: clonedPages.length };
    } catch (error) {
      await discardFiles(copiedKeys.map((key) => ({ key })));
      throw error;
    }
  }
  async discardRevision(req: IncomingMessage, id: string, revisionId: string) {
    if (!idPattern.test(revisionId)) {
      throw new NotFoundException("No se encontró la revisión indicada.");
    }
    const u = await this.access.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    if (c.currentRevisionId === revisionId) {
      throw new ConflictException(
        "No puedes descartar la versión actualmente publicada.",
      );
    }
    const target = await this.db.chapterRevision.findFirst({
      where: { id: revisionId, chapterId: id },
      include: { pages: { select: { objectKey: true } } },
    });
    if (!target || !["DRAFT", "READY", "FAILED"].includes(target.status)) {
      throw new ConflictException(
        "Solo puedes descartar borradores o correcciones sin publicar.",
      );
    }
    const activeJob = await this.db.job.findFirst({
      where: {
        revisionId: target.id,
        status: { in: ["QUEUED", "RUNNING"] },
      },
      select: { id: true },
    });
    if (activeJob) {
      throw new ConflictException(
        "Espera a que termine la importación en curso antes de descartar este borrador.",
      );
    }
    const revisionCount = await this.db.chapterRevision.count({
      where: { chapterId: id },
    });
    if (revisionCount <= 1) {
      throw new ConflictException(
        "No puedes descartar la única revisión del capítulo.",
      );
    }
    await this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, c.workId, u.id);
      await tx.chapterRevision.delete({ where: { id: target.id } });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "REVISION_DISCARDED",
          subjectType: "Chapter",
          subjectId: id,
          metadata: { revisionId: target.id, revision: target.revision },
        },
      });
    });
    const keysToDelete = target.pages.flatMap((p) => [
      { key: p.objectKey },
      { key: `${p.objectKey}.thumb.webp` },
    ]);
    if (keysToDelete.length > 0) {
      await discardFiles(keysToDelete);
    }
    return { discarded: true, id: target.id };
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
    if (r && r.status === "PROCESSING") {
      throw new ConflictException("Ya hay una importación en curso.");
    }
    const active = await this.db.job.findFirst({
      where: { chapterId: id, status: { in: ["QUEUED", "RUNNING"] } },
    });
    if (active) throw new ConflictException("Ya hay una importación en curso.");
    const reuseLatest = Boolean(
      r && !r.pages.length && ["DRAFT", "FAILED"].includes(r.status),
    );
    const accepted = await receiveFiles(req);
    if (!accepted.files.length)
      throw new BadRequestException("Selecciona archivos para importar.");
    try {
      return await this.db.$transaction(async (tx) => {
        await this.access.authorizeWrite(tx, c.workId, u.id);
        let targetRevisionId: string;
        if (reuseLatest && r) {
          const changed = await tx.chapterRevision.updateMany({
            where: { id: r.id, status: r.status, version: r.version },
            data: { status: "PROCESSING" },
          });
          if (changed.count !== 1)
            throw new ConflictException(
              "La revisión cambió. Recarga e inténtalo otra vez.",
            );
          targetRevisionId = r.id;
        } else {
          const latest = await tx.chapterRevision.findFirst({
            where: { chapterId: id },
            orderBy: { revision: "desc" },
            select: { revision: true },
          });
          const created = await tx.chapterRevision.create({
            data: {
              chapterId: id,
              revision: (latest?.revision ?? 0) + 1,
              status: "PROCESSING",
              createdById: u.id,
            },
          });
          targetRevisionId = created.id;
        }
        const job = await tx.job.create({
          data: {
            type: "IMPORT_PROCESSING",
            idempotencyKey: `${targetRevisionId}:${Date.now()}`,
            ownerId: u.id,
            workId: c.workId,
            chapterId: id,
            revisionId: targetRevisionId,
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
            metadata: { jobId: job.id, revisionId: targetRevisionId },
          },
        });
        return { id: job.id };
      });
    } catch (e) {
      await discardFiles(accepted.files);
      throw e;
    }
  }

  async uploadCover(req: IncomingMessage, id: string) {
    const u = await this.access.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    await this.db.$transaction((tx) =>
      this.access.authorizeWrite(tx, c.workId, u.id),
    );
    const saved = await saveChapterCover(id, req);
    let previousKey: string | null = null;
    try {
      previousKey = await this.db.$transaction(async (tx) => {
        await this.access.authorizeWrite(tx, c.workId, u.id);
        const current = await tx.chapter.findUnique({
          where: { id },
          select: { coverObjectKey: true },
        });
        await tx.chapter.update({
          where: { id },
          data: { coverObjectKey: saved.key },
        });
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "CHAPTER_COVER_UPDATED",
            subjectType: "Chapter",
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
    return { id, coverUrl: `/api/media/chapters/${id}/cover` };
  }

  async removeCover(req: IncomingMessage, id: string) {
    const u = await this.access.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    const previousKey = await this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, c.workId, u.id);
      const current = await tx.chapter.findUnique({
        where: { id },
        select: { coverObjectKey: true },
      });
      await tx.chapter.update({
        where: { id },
        data: { coverObjectKey: null },
      });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "CHAPTER_COVER_REMOVED",
          subjectType: "Chapter",
          subjectId: id,
          metadata: { key: current?.coverObjectKey ?? null },
        },
      });
      return current?.coverObjectKey ?? null;
    });
    if (previousKey && previousKey.startsWith("covers/")) {
      await discardFiles([{ key: previousKey }]);
    }
    await this.cache?.bumpNamespace("catalog");
    return { id, coverUrl: null };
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
      kind?: string;
      source?: string;
      chapterRef?: string;
      chapterSlug?: string;
    } | null;
    const remoteChapterRef =
      payload?.source === "manhwaweb"
        ? (payload.chapterRef ?? payload.chapterSlug)
        : payload?.chapterRef;
    const remoteImport = Boolean(
      payload?.kind === "remote-images" &&
      (payload.source === "manhwaweb" ||
        payload.source === "mangadex" ||
        payload.source === "komiwa" ||
        payload.source === "somostmo") &&
      typeof remoteChapterRef === "string" &&
      remoteChapterRef.length > 0 &&
      remoteChapterRef.length <= 300,
    );
    const uploadedBatch = Boolean(
      payload?.files?.length &&
      (payload.kind === "pdf" || payload.kind === "images"),
    );
    if (!remoteImport && !uploadedBatch)
      throw new ConflictException("No se puede recuperar el lote fallido.");
    return this.db.$transaction(async (tx) => {
      const changed = await tx.chapterRevision.updateMany({
        where: { id: r.id, status: "FAILED" },
        data: { status: "PROCESSING" },
      });
      if (changed.count !== 1)
        throw new ConflictException("La revisión cambió.");
      const retryPayload =
        old.payload &&
        typeof old.payload === "object" &&
        !Array.isArray(old.payload)
          ? (() => {
              const { lastError: _lastError, ...rest } = old.payload as Record<
                string,
                unknown
              >;
              return rest;
            })()
          : old.payload;
      const job = await tx.job.create({
        data: {
          type: "IMPORT_PROCESSING",
          idempotencyKey: `${r.id}:retry:${Date.now()}`,
          ownerId: u.id,
          workId: c.workId,
          chapterId: id,
          revisionId: r.id,
          payload: retryPayload as Prisma.InputJsonValue,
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
    await this.db.$transaction(async (tx) => {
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
    });
    await this.cache?.bumpNamespace("catalog");
    return { published: true };
  }
  async publishBatch(req: IncomingMessage, workId: string, b: BatchPublishDto) {
    const u = await this.access.user(req, true);
    if (!idPattern.test(workId))
      throw new NotFoundException("No se encontró la obra.");
    if (b?.confirmed !== true)
      throw new BadRequestException("Debes confirmar la publicación en masa.");
    if (
      !Array.isArray(b?.chapters) ||
      b.chapters.length < 1 ||
      b.chapters.length > 200
    )
      throw new BadRequestException(
        "Debes enviar entre 1 y 200 capítulos para publicar en masa.",
      );
    const seen = new Set<string>();
    const items = [];
    for (const item of b.chapters) {
      if (
        !item ||
        typeof item.chapterId !== "string" ||
        !item.chapterId.trim() ||
        seen.has(item.chapterId)
      )
        continue;
      seen.add(item.chapterId);
      items.push(item);
    }
    if (!items.length)
      throw new BadRequestException(
        "Debes enviar entre 1 y 200 capítulos válidos para publicar en masa.",
      );
    const work = await this.db.work.findUnique({ where: { id: workId } });
    if (!work) throw new NotFoundException("No se encontró la obra.");
    if (work.status === "WITHDRAWN")
      throw new ConflictException("Esta obra está retirada.");
    await this.access.authorizeWrite(this.db, workId, u.id);

    const ids = items.map((item) => item.chapterId);
    const chapters = await this.db.chapter.findMany({
      where: { id: { in: ids }, workId },
      include: {
        revisions: {
          orderBy: { revision: "desc" },
          take: 1,
          include: { pages: { orderBy: { position: "asc" } } },
        },
      },
    });
    const chapterMap = new Map(chapters.map((c) => [c.id, c]));

    const publishedIds: string[] = [];
    const skipped: Array<{ chapterId: string; reason: string }> = [];
    let firstPageObjectKey: string | undefined;

    for (const item of items) {
      const c = chapterMap.get(item.chapterId);
      if (!c) {
        skipped.push({
          chapterId: item.chapterId,
          reason: "Capítulo no encontrado en esta obra.",
        });
        continue;
      }
      const r = c.revisions[0];
      if (!r || r.id !== item.revisionId || r.version !== item.version) {
        skipped.push({
          chapterId: item.chapterId,
          reason: "La revisión cambió antes de publicar.",
        });
        continue;
      }
      if (
        r.status !== "READY" ||
        !r.pages.length ||
        r.pageCount !== r.pages.length ||
        r.pages.some((p, i) => p.position !== i + 1)
      ) {
        skipped.push({
          chapterId: item.chapterId,
          reason: "La revisión debe estar lista y con páginas válidas.",
        });
        continue;
      }
      const result = await this.db.$transaction(async (tx) => {
        await this.access.authorizeWrite(tx, workId, u.id);
        const cas = await tx.chapterRevision.updateMany({
          where: { id: r.id, version: item.version, status: "READY" },
          data: { status: "PUBLISHED", version: { increment: 1 } },
        });
        if (cas.count !== 1) return { published: false as const };
        const now = new Date();
        await tx.chapter.update({
          where: { id: c.id },
          data: {
            status: "PUBLISHED",
            currentRevisionId: r.id,
            publishedAt: c.publishedAt ?? now,
          },
        });
        if (c.currentRevisionId && c.currentRevisionId !== r.id)
          await tx.chapterRevision.updateMany({
            where: { id: c.currentRevisionId, status: "PUBLISHED" },
            data: { status: "WITHDRAWN" },
          });
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "CHAPTER_PUBLISHED",
            subjectType: "Chapter",
            subjectId: c.id,
            metadata: { revisionId: r.id, batch: true },
          },
        });
        return {
          published: true as const,
          firstPageObjectKey: r.pages[0].objectKey,
        };
      });
      if (!result.published) {
        skipped.push({
          chapterId: item.chapterId,
          reason: "La revisión cambió durante la publicación.",
        });
        continue;
      }
      publishedIds.push(c.id);
      if (!firstPageObjectKey && result.firstPageObjectKey) {
        firstPageObjectKey = result.firstPageObjectKey;
      }
    }

    if (publishedIds.length > 0) {
      const updated = await this.db.work.updateMany({
        where: { id: workId, status: { not: "WITHDRAWN" } },
        data: {
          updatedAt: new Date(),
          ...(work.status === "DRAFT" ? { status: "ONGOING" as const } : {}),
          ...(!work.coverObjectKey && firstPageObjectKey
            ? { coverObjectKey: firstPageObjectKey }
            : {}),
        },
      });
      if (!updated.count)
        throw new ConflictException("Esta obra está retirada.");
      await this.cache?.bumpNamespace("catalog");
    }

    return {
      publishedCount: publishedIds.length,
      publishedIds,
      skipped,
    };
  }
  async schedulePublish(
    req: IncomingMessage,
    id: string,
    b: SchedulePublishDto,
  ) {
    const u = await this.access.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    const r = c.revisions[0];
    if (
      !r ||
      r.id !== b?.revisionId ||
      r.version !== b?.version ||
      r.status !== "READY" ||
      r.pages.length === 0
    ) {
      throw new ConflictException(
        "Solo puedes programar una revisión lista para revisar y actualizada.",
      );
    }
    if (c.work.status === "WITHDRAWN") {
      throw new ConflictException("La obra está retirada.");
    }
    const parsedDate =
      typeof b?.scheduledAt === "string" ? new Date(b.scheduledAt) : null;
    if (
      !parsedDate ||
      !Number.isFinite(parsedDate.getTime()) ||
      parsedDate.getTime() <= Date.now()
    ) {
      throw new BadRequestException(
        "La fecha de publicación programada debe ser futura en UTC.",
      );
    }
    const timezone =
      typeof b?.timezone === "string" && b.timezone.trim().length <= 64
        ? b.timezone.trim()
        : "UTC";

    return this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, c.workId, u.id);
      const cas = await tx.chapterRevision.updateMany({
        where: { id: r.id, status: "READY", version: r.version },
        data: {
          scheduledAt: parsedDate,
          scheduledById: u.id,
          scheduledTimezone: timezone,
          version: { increment: 1 },
        },
      });
      if (cas.count !== 1) {
        throw new ConflictException(
          "La revisión cambió. Recarga e inténtalo otra vez.",
        );
      }
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "CHAPTER_SCHEDULED",
          subjectType: "Chapter",
          subjectId: id,
          metadata: {
            revisionId: r.id,
            scheduledAt: parsedDate.toISOString(),
            timezone,
          },
        },
      });
      return {
        revisionId: r.id,
        scheduledAt: parsedDate.toISOString(),
        timezone,
      };
    });
  }

  async cancelSchedule(req: IncomingMessage, id: string, revisionId?: string) {
    const u = await this.access.user(req, true);
    const c = await this.chapter(id, u.id, u.admin);
    const r = revisionId
      ? await this.db.chapterRevision.findFirst({
          where: { id: revisionId, chapterId: id },
        })
      : c.revisions[0];
    if (!r) {
      throw new NotFoundException("No se encontró la revisión indicada.");
    }
    return this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, c.workId, u.id);
      await tx.chapterRevision.updateMany({
        where: { id: r.id, status: "READY" },
        data: {
          scheduledAt: null,
          scheduledById: null,
          scheduledTimezone: null,
          version: { increment: 1 },
        },
      });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "CHAPTER_SCHEDULE_CANCELLED",
          subjectType: "Chapter",
          subjectId: id,
          metadata: { revisionId: r.id },
        },
      });
      return { revisionId: r.id, scheduledAt: null };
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
    await this.cache?.bumpNamespace("catalog");
    return { withdrawn: true };
  }

  async importWorkZip(req: IncomingMessage, workId: string) {
    const u = await this.access.user(req, true);
    await this.access.assigned(workId, u.id, u.admin);
    const batches = await receiveWorkZip(req);

    const createdChapters: string[] = [];
    const updatedChapters: string[] = [];
    const skippedChapters: Array<{ number: string; reason: string }> = [];
    const unusedKeys: Array<{ key: string }> = [];
    let totalImages = 0;

    await this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, workId, u.id);
      const last = await tx.chapter.findFirst({
        where: { workId },
        orderBy: { editorialOrder: "desc" },
        select: { editorialOrder: true },
      });
      let nextOrder = (last?.editorialOrder ?? 0) + 1;

      for (const batch of batches) {
        const chapterNum = Number(batch.number);
        const existing = await tx.chapter.findUnique({
          where: { workId_number: { workId, number: chapterNum } },
          include: {
            revisions: { orderBy: { revision: "desc" }, take: 1 },
          },
        });

        let chapterId: string;
        let revisionId: string;

        if (!existing) {
          const created = await tx.chapter.create({
            data: {
              workId,
              number: chapterNum,
              editorialOrder: nextOrder,
              status: "PROCESSING",
              revisions: {
                create: {
                  revision: 1,
                  status: "PROCESSING",
                  createdById: u.id,
                },
              },
            },
            include: { revisions: true },
          });
          nextOrder += 1;
          chapterId = created.id;
          revisionId = created.revisions[0]!.id;
          createdChapters.push(batch.number);
        } else {
          const activeJob = await tx.job.findFirst({
            where: {
              chapterId: existing.id,
              type: "IMPORT_PROCESSING",
              status: { in: ["QUEUED", "PAUSED", "RUNNING"] },
            },
            select: { id: true },
          });
          if (activeJob) {
            skippedChapters.push({
              number: batch.number,
              reason: "Ya tiene un procesamiento pendiente o en curso.",
            });
            for (const f of batch.files) unusedKeys.push({ key: f.key });
            continue;
          }
          const latestRev = existing.revisions[0];
          const nextRevNumber = (latestRev?.revision ?? 0) + 1;
          const createdRev = await tx.chapterRevision.create({
            data: {
              chapterId: existing.id,
              revision: nextRevNumber,
              status: "PROCESSING",
              createdById: u.id,
            },
          });
          chapterId = existing.id;
          revisionId = createdRev.id;
          updatedChapters.push(batch.number);
        }

        await tx.job.create({
          data: {
            type: "IMPORT_PROCESSING",
            status: "QUEUED",
            idempotencyKey: `work-zip:${workId}:${chapterId}:${revisionId}:${randomUUID()}`,
            ownerId: u.id,
            workId,
            chapterId,
            revisionId,
            payload: {
              files: batch.files,
              kind: "images",
              source: "work-zip",
              folder: batch.folder,
            },
          },
        });
        totalImages += batch.files.length;
      }

      if (createdChapters.length > 0 || updatedChapters.length > 0) {
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "WORK_ZIP_IMPORTED",
            subjectType: "Work",
            subjectId: workId,
            metadata: {
              createdCount: createdChapters.length,
              updatedCount: updatedChapters.length,
              skippedCount: skippedChapters.length,
              totalImages,
            },
          },
        });
      }
    });

    if (unusedKeys.length > 0) {
      await discardFiles(unusedKeys).catch(() => undefined);
    }

    return {
      createdChapters,
      updatedChapters,
      skippedChapters,
      totalChapters: createdChapters.length + updatedChapters.length,
      totalImages,
    };
  }

  async pauseJob(req: IncomingMessage, chapterId: string) {
    const u = await this.access.user(req, true);
    const c = await this.chapter(chapterId, u.id, u.admin);
    return this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, c.workId, u.id);
      const job = await tx.job.findFirst({
        where: { chapterId, type: "IMPORT_PROCESSING", status: "QUEUED" },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (!job) {
        throw new ConflictException(
          "Solo se pueden pausar trabajos que están en cola.",
        );
      }
      const updated = await tx.job.updateMany({
        where: { id: job.id, status: "QUEUED" },
        data: { status: "PAUSED" },
      });
      if (!updated.count) {
        throw new ConflictException(
          "El trabajo ya empezó a procesarse y no se pudo pausar.",
        );
      }
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "JOB_PAUSED",
          subjectType: "Chapter",
          subjectId: chapterId,
          metadata: { jobId: job.id },
        },
      });
      return { id: job.id, status: "PAUSED" };
    });
  }

  async resumeJob(req: IncomingMessage, chapterId: string) {
    const u = await this.access.user(req, true);
    const c = await this.chapter(chapterId, u.id, u.admin);
    return this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, c.workId, u.id);
      const job = await tx.job.findFirst({
        where: { chapterId, type: "IMPORT_PROCESSING", status: "PAUSED" },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (!job) {
        throw new ConflictException("No hay un trabajo pausado en este capítulo.");
      }
      await tx.job.update({
        where: { id: job.id },
        data: { status: "QUEUED" },
      });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "JOB_RESUMED",
          subjectType: "Chapter",
          subjectId: chapterId,
          metadata: { jobId: job.id },
        },
      });
      return { id: job.id, status: "QUEUED" };
    });
  }

  async pauseWorkJobs(req: IncomingMessage, workId: string) {
    const u = await this.access.user(req, true);
    await this.access.assigned(workId, u.id, u.admin);
    const result = await this.db.job.updateMany({
      where: { workId, type: "IMPORT_PROCESSING", status: "QUEUED" },
      data: { status: "PAUSED" },
    });
    if (result.count > 0) {
      await this.db.auditEvent.create({
        data: {
          actorId: u.id,
          action: "WORK_JOBS_PAUSED",
          subjectType: "Work",
          subjectId: workId,
          metadata: { count: result.count },
        },
      });
    }
    return { workId, paused: result.count };
  }

  async resumeWorkJobs(req: IncomingMessage, workId: string) {
    const u = await this.access.user(req, true);
    await this.access.assigned(workId, u.id, u.admin);
    const result = await this.db.job.updateMany({
      where: { workId, type: "IMPORT_PROCESSING", status: "PAUSED" },
      data: { status: "QUEUED" },
    });
    if (result.count > 0) {
      await this.db.auditEvent.create({
        data: {
          actorId: u.id,
          action: "WORK_JOBS_RESUMED",
          subjectType: "Work",
          subjectId: workId,
          metadata: { count: result.count },
        },
      });
    }
    return { workId, resumed: result.count };
  }

  async pauseQueuedJobs(req: IncomingMessage) {
    const u = await this.access.user(req, true);
    const where: Prisma.JobWhereInput = u.admin
      ? { type: "IMPORT_PROCESSING", status: "QUEUED" }
      : {
          type: "IMPORT_PROCESSING",
          status: "QUEUED",
          ownerId: u.id,
        };
    const result = await this.db.job.updateMany({
      where,
      data: { status: "PAUSED" },
    });
    if (result.count > 0) {
      await this.db.auditEvent.create({
        data: {
          actorId: u.id,
          action: "JOBS_BATCH_PAUSED",
          subjectType: "Job",
          metadata: { count: result.count },
        },
      });
    }
    return { paused: result.count };
  }

  async resumePausedJobs(req: IncomingMessage) {
    const u = await this.access.user(req, true);
    const where: Prisma.JobWhereInput = u.admin
      ? { type: "IMPORT_PROCESSING", status: "PAUSED" }
      : {
          type: "IMPORT_PROCESSING",
          status: "PAUSED",
          ownerId: u.id,
        };
    const result = await this.db.job.updateMany({
      where,
      data: { status: "QUEUED" },
    });
    if (result.count > 0) {
      await this.db.auditEvent.create({
        data: {
          actorId: u.id,
          action: "JOBS_BATCH_RESUMED",
          subjectType: "Job",
          metadata: { count: result.count },
        },
      });
    }
    return { resumed: result.count };
  }

  async dismissPageWarning(req: IncomingMessage, pageId: string) {
    const u = await this.access.user(req, true);
    if (!idPattern.test(pageId)) {
      throw new NotFoundException("No se encontró la página.");
    }
    const page = await this.db.page.findUnique({
      where: { id: pageId },
      select: {
        id: true,
        warning: true,
        revision: {
          select: {
            id: true,
            chapterId: true,
            chapter: { select: { workId: true } },
          },
        },
      },
    });
    if (!page) {
      throw new NotFoundException("No se encontró la página.");
    }
    await this.access.assigned(page.revision.chapter.workId, u.id, u.admin);
    await this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, page.revision.chapter.workId, u.id);
      await tx.page.update({
        where: { id: pageId },
        data: { warning: null },
      });
      await tx.auditEvent.create({
        data: {
          actorId: u.id,
          action: "PAGE_WARNING_DISMISSED",
          subjectType: "Page",
          subjectId: pageId,
          metadata: {
            chapterId: page.revision.chapterId,
            revisionId: page.revision.id,
            previousWarning: page.warning,
          },
        },
      });
    });
    return { id: pageId, chapterId: page.revision.chapterId, warning: null };
  }

  async dismissChapterWarnings(req: IncomingMessage, chapterId: string) {
    const u = await this.access.user(req, true);
    const c = await this.chapter(chapterId, u.id, u.admin);
    const revisionIds = c.revisions.map((r) => r.id);
    if (c.currentRevisionId && !revisionIds.includes(c.currentRevisionId)) {
      revisionIds.push(c.currentRevisionId);
    }
    const result = await this.db.$transaction(async (tx) => {
      await this.access.authorizeWrite(tx, c.workId, u.id);
      const updated = await tx.page.updateMany({
        where: {
          revisionId: { in: revisionIds },
          warning: { not: null },
        },
        data: { warning: null },
      });
      if (updated.count > 0) {
        await tx.auditEvent.create({
          data: {
            actorId: u.id,
            action: "CHAPTER_WARNINGS_DISMISSED",
            subjectType: "Chapter",
            subjectId: chapterId,
            metadata: { count: updated.count },
          },
        });
      }
      return updated.count;
    });
    return { chapterId, dismissed: result };
  }
}
