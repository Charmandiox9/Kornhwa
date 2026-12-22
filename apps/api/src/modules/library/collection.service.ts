import {
  BatchCollectionDto,
  ImportLibraryDto,
  UpsertCollectionDto,
} from "./library.dto";
import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { CacheService } from "../../infrastructure/cache/cache.service";
import {
  CollectionStatus,
  idPattern,
  COLLECTION_STATUSES,
  visible,
  published,
  progressSelect,
  formatProgress,
} from "./library.shared";
import { LibraryAccessService } from "./library-access.service";
@Injectable()
export class CollectionService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: LibraryAccessService,
    private readonly cache: CacheService,
  ) {}

  async listCollection(req: IncomingMessage) {
    const userId = await this.access.requireUser(req);
    const collections = await this.db.collection.findMany({
      where: { userId, work: visible },
      orderBy: [{ updatedAt: "desc" }, { workId: "asc" }],
      select: {
        workId: true,
        status: true,
        note: true,
        updatedAt: true,
        work: {
          select: {
            id: true,
            title: true,
            type: true,
            status: true,
            coverObjectKey: true,
            chapters: {
              where: published,
              orderBy: { editorialOrder: "asc" },
              select: {
                id: true,
                number: true,
                title: true,
                publishedAt: true,
                editorialOrder: true,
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
            },
          },
        },
      },
    });

    if (!collections.length) return [];

    const progresses = await this.db.readingProgress.findMany({
      where: {
        userId,
        workId: { in: collections.map((c) => c.workId) },
      },
      select: progressSelect,
    });
    const progressByWork = new Map(progresses.map((p) => [p.workId, p]));

    const allChapterIds = collections.flatMap((c) =>
      c.work.chapters.map((ch) => ch.id),
    );
    const readRows = allChapterIds.length
      ? await this.db.readChapter.findMany({
          where: { userId, chapterId: { in: allChapterIds } },
          select: { chapterId: true },
        })
      : [];
    const readSet = new Set(readRows.map((r) => r.chapterId));

    return collections.map((entry) => {
      const liveChapters = entry.work.chapters.filter(
        (c) =>
          c.currentRevision?.chapterId === c.id &&
          c.currentRevision.pages.length,
      );
      const cover = liveChapters[0]?.currentRevision?.pages[0]?.id ?? null;
      const coverUrl = entry.work.coverObjectKey
        ? "/api/media/covers/" + entry.work.id
        : null;
      const latest = liveChapters.length
        ? liveChapters[liveChapters.length - 1]
        : null;
      const progress = progressByWork.get(entry.workId);
      const readCount = liveChapters.filter((c) => readSet.has(c.id)).length;
      const nextUnread = liveChapters.find((c) => !readSet.has(c.id)) ?? null;

      return {
        workId: entry.workId,
        status: String(entry.status),
        note: entry.note ?? null,
        updatedAt: entry.updatedAt.toISOString(),
        chapterCount: liveChapters.length,
        readCount,
        nextUnreadChapter: nextUnread
          ? {
              id: nextUnread.id,
              number: nextUnread.number.toString(),
              title: nextUnread.title,
            }
          : null,
        work: {
          id: entry.work.id,
          title: entry.work.title,
          type: String(entry.work.type),
          status: String(entry.work.status),
          cover,
          coverUrl,
          latestChapter: latest
            ? {
                id: latest.id,
                number: latest.number.toString(),
                title: latest.title,
                publishedAt: latest.publishedAt
                  ? latest.publishedAt.toISOString()
                  : null,
              }
            : null,
        },
        progress: progress ? formatProgress(progress) : null,
      };
    });
  }

  async upsertCollection(
    req: IncomingMessage,
    workId: string,
    body: UpsertCollectionDto,
  ) {
    const userId = await this.access.requireUser(req, true);
    if (
      typeof body?.status !== "string" ||
      !COLLECTION_STATUSES.has(body.status as CollectionStatus)
    ) {
      throw new BadRequestException("Estado de colección no válido.");
    }
    if (!idPattern.test(workId)) {
      throw new NotFoundException("Esta obra no está disponible.");
    }

    const work = await this.db.work.findFirst({
      where: { id: workId, ...visible },
      select: { id: true },
    });
    if (!work) {
      throw new NotFoundException("Esta obra no está disponible.");
    }

    const status = body.status as CollectionStatus;
    let noteUpdate: string | null | undefined = undefined;
    if (body.note !== undefined) {
      if (body.note === null || body.note === "") {
        noteUpdate = null;
      } else if (typeof body.note === "string") {
        const clean = body.note.trim();
        if (clean.length > 1000) {
          throw new BadRequestException(
            "La nota privada no puede superar los 1000 caracteres.",
          );
        }
        noteUpdate = clean || null;
      } else {
        throw new BadRequestException("Nota privada no válida.");
      }
    }
    const saved = await this.db.collection.upsert({
      where: { userId_workId: { userId, workId } },
      create: {
        userId,
        workId,
        status,
        ...(noteUpdate !== undefined ? { note: noteUpdate } : {}),
      },
      update: {
        status,
        ...(noteUpdate !== undefined ? { note: noteUpdate } : {}),
      },
      select: { workId: true, status: true, note: true, updatedAt: true },
    });

    await this.cache.bumpNamespace("catalog");
    return {
      workId: saved.workId,
      status: String(saved.status),
      note: saved.note ?? null,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  async batchCollection(req: IncomingMessage, body: BatchCollectionDto) {
    const userId = await this.access.requireUser(req, true);
    if (!Array.isArray(body?.workIds)) {
      throw new BadRequestException("Selecciona al menos una obra.");
    }
    const workIds = Array.from(
      new Set(
        body.workIds.filter(
          (id): id is string => typeof id === "string" && idPattern.test(id),
        ),
      ),
    ).slice(0, 100);
    if (workIds.length === 0) {
      throw new BadRequestException("Selecciona al menos una obra.");
    }
    if (body.action === "remove") {
      const deleted = await this.db.collection.deleteMany({
        where: { userId, workId: { in: workIds } },
      });
      if (deleted.count) await this.cache.bumpNamespace("catalog");
      return { updatedCount: deleted.count };
    }
    if (body.action === "status") {
      if (
        typeof body.status !== "string" ||
        !COLLECTION_STATUSES.has(body.status as CollectionStatus)
      ) {
        throw new BadRequestException("Estado de colección no válido.");
      }
      const updated = await this.db.collection.updateMany({
        where: { userId, workId: { in: workIds } },
        data: { status: body.status as CollectionStatus },
      });
      if (updated.count) await this.cache.bumpNamespace("catalog");
      return { updatedCount: updated.count };
    }
    throw new BadRequestException("Acción de edición múltiple no válida.");
  }

  async removeCollection(req: IncomingMessage, workId: string) {
    const userId = await this.access.requireUser(req, true);
    if (idPattern.test(workId)) {
      await this.db.collection.deleteMany({
        where: { userId, workId },
      });
      await this.cache.bumpNamespace("catalog");
    }
    return { removed: true };
  }

  async exportLibrary(req: IncomingMessage) {
    const userId = await this.access.requireUser(req);
    const [collection, favorites] = await Promise.all([
      this.db.collection.findMany({
        where: { userId, work: visible },
        orderBy: [{ updatedAt: "desc" }, { workId: "asc" }],
        select: { workId: true, status: true, note: true, updatedAt: true },
      }),
      this.db.favorite.findMany({
        where: { userId, work: visible },
        orderBy: [{ createdAt: "desc" }, { workId: "asc" }],
        select: { workId: true },
      }),
    ]);
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      collection: collection.map((c) => ({
        workId: c.workId,
        status: String(c.status),
        note: c.note ?? null,
      })),
      favorites: favorites.map((f) => f.workId),
    };
  }

  async importLibrary(req: IncomingMessage, body: ImportLibraryDto) {
    const userId = await this.access.requireUser(req, true);
    const rawCollection = body?.collection ?? [];
    const rawFavorites = body?.favorites ?? [];
    if (
      !Array.isArray(rawCollection) ||
      !Array.isArray(rawFavorites) ||
      (body?.collection == null && body?.favorites == null)
    ) {
      throw new BadRequestException("El archivo de biblioteca no es válido.");
    }

    const validEntries: {
      workId: string;
      status: CollectionStatus;
      note: string | null;
    }[] = [];
    for (const item of rawCollection) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      if (
        typeof rec.workId !== "string" ||
        !idPattern.test(rec.workId) ||
        typeof rec.status !== "string" ||
        !COLLECTION_STATUSES.has(rec.status as CollectionStatus)
      ) {
        continue;
      }
      if (
        rec.note != null &&
        (typeof rec.note !== "string" || rec.note.trim().length > 1000)
      )
        continue;
      const note =
        typeof rec.note === "string" ? rec.note.trim() || null : null;
      validEntries.push({
        workId: rec.workId,
        status: rec.status as CollectionStatus,
        note,
      });
    }
    const favoriteIds = Array.from(
      new Set(
        rawFavorites.filter(
          (id): id is string => typeof id === "string" && idPattern.test(id),
        ),
      ),
    );

    let importedCollection = 0;
    for (let offset = 0; offset < validEntries.length; offset += 100) {
      const batch = validEntries.slice(offset, offset + 100);
      const works = await this.db.work.findMany({
        where: { id: { in: batch.map((entry) => entry.workId) }, ...visible },
        select: { id: true },
      });
      const visibleSet = new Set(works.map((work) => work.id));
      for (const entry of batch) {
        if (!visibleSet.has(entry.workId)) continue;
        await this.db.collection.upsert({
          where: { userId_workId: { userId, workId: entry.workId } },
          create: {
            userId,
            workId: entry.workId,
            status: entry.status,
            note: entry.note,
          },
          update: { status: entry.status, note: entry.note },
        });
        importedCollection += 1;
      }
    }

    if (importedCollection) await this.cache.bumpNamespace("catalog");
    let importedFavorites = 0;
    for (let offset = 0; offset < favoriteIds.length; offset += 100) {
      const batch = favoriteIds.slice(offset, offset + 100);
      const works = await this.db.work.findMany({
        where: { id: { in: batch }, ...visible },
        select: { id: true },
      });
      const visibleSet = new Set(works.map((work) => work.id));
      for (const workId of batch) {
        if (!visibleSet.has(workId)) continue;
        await this.db.favorite.upsert({
          where: { userId_workId: { userId, workId } },
          create: { userId, workId },
          update: {},
        });
        importedFavorites += 1;
      }
    }

    return {
      importedCollection,
      importedFavorites,
      omittedCollection: rawCollection.length - importedCollection,
      omittedFavorites: rawFavorites.length - importedFavorites,
    };
  }
}
