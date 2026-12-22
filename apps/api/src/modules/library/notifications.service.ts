import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@kornhwa/database";
import type { IncomingMessage } from "node:http";
import { DatabaseService } from "../../infrastructure/database/database.service";
import {
  idPattern,
  visible,
  published,
  parsePagination,
} from "./library.shared";
import { LibraryAccessService } from "./library-access.service";
@Injectable()
export class NotificationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: LibraryAccessService,
  ) {}

  private async notificationWhere(
    userId: string,
  ): Promise<Prisma.ChapterWhereInput | null> {
    const followed = await this.db.collection.findMany({
      where: { userId, status: "FOLLOWING", work: visible },
      select: { workId: true, createdAt: true },
    });
    if (!followed.length) return null;
    return {
      ...published,
      publishedAt: { not: null },
      work: visible,
      OR: followed.map((entry) => ({
        workId: entry.workId,
        publishedAt: { gte: entry.createdAt },
      })),
    };
  }

  async listNotifications(req: IncomingMessage) {
    const userId = await this.access.requireUser(req);
    const { limit, offset } = parsePagination(req, 20);
    const where = await this.notificationWhere(userId);
    if (!where) {
      return { unread: 0, total: 0, items: [] };
    }
    const [chapters, total, unread] = await Promise.all([
      this.db.chapter.findMany({
        where,
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        skip: offset,
        take: limit,
        select: {
          id: true,
          number: true,
          title: true,
          publishedAt: true,
          work: { select: { title: true } },
          readNotifications: {
            where: { userId },
            select: { chapterId: true },
            take: 1,
          },
        },
      }),
      this.db.chapter.count({ where }),
      this.db.chapter.count({
        where: {
          ...where,
          NOT: { readNotifications: { some: { userId } } },
        },
      }),
    ]);
    return {
      unread,
      total,
      items: chapters.map((chapter) => ({
        id: chapter.id,
        workTitle: chapter.work.title,
        number: chapter.number.toString(),
        title: chapter.title,
        publishedAt: (chapter.publishedAt ?? new Date()).toISOString(),
        read: chapter.readNotifications.length > 0,
      })),
    };
  }

  async markAllNotificationsRead(req: IncomingMessage) {
    const userId = await this.access.requireUser(req, true);
    const where = await this.notificationWhere(userId);
    if (!where) {
      return { readAll: true, marked: 0 };
    }
    const cutoff = new Date();
    let marked = 0;
    while (true) {
      const unreadChapters = await this.db.chapter.findMany({
        where: {
          ...where,
          publishedAt: { lte: cutoff },
          NOT: { readNotifications: { some: { userId } } },
        },
        orderBy: [{ publishedAt: "asc" }, { id: "asc" }],
        select: { id: true },
        take: 500,
      });
      if (!unreadChapters.length) break;
      const result = await this.db.readNotification.createMany({
        data: unreadChapters.map((chapter) => ({
          userId,
          chapterId: chapter.id,
        })),
        skipDuplicates: true,
      });
      marked += result.count;
      if (unreadChapters.length < 500) break;
    }
    return { readAll: true, marked };
  }

  async markNotificationRead(req: IncomingMessage, chapterId: string) {
    const userId = await this.access.requireUser(req, true);
    if (!idPattern.test(chapterId)) {
      throw new NotFoundException("Esta notificación no está disponible.");
    }
    const chapter = await this.db.chapter.findFirst({
      where: { id: chapterId, ...published, work: visible },
      select: { id: true },
    });
    if (!chapter) {
      throw new NotFoundException("Esta notificación no está disponible.");
    }
    await this.db.readNotification.upsert({
      where: { userId_chapterId: { userId, chapterId } },
      create: { userId, chapterId },
      update: {},
    });
    return { read: true };
  }
}
