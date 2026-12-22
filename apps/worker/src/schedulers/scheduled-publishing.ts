import type { PrismaClient } from "@kornhwa/database";
import { logWorker } from "../observability/logger.js";

export async function publishScheduledRevisions(
  db: PrismaClient,
  isStopping: () => boolean,
  invalidateCatalog: () => Promise<void>,
): Promise<void> {
  const now = new Date();
  const due = await db.chapterRevision.findMany({
    where: {
      status: "READY",
      scheduledAt: { lte: now },
      pageCount: { gt: 0 },
    },
    select: {
      id: true,
      chapterId: true,
      version: true,
      scheduledById: true,
      chapter: {
        select: {
          id: true,
          workId: true,
          publishedAt: true,
          work: { select: { status: true } },
        },
      },
    },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
    take: 50,
  });

  for (const rev of due) {
    if (isStopping()) break;
    const published = await db.$transaction(async (tx) => {
      if (rev.chapter.work.status === "WITHDRAWN") {
        await tx.chapterRevision.updateMany({
          where: { id: rev.id, status: "READY", version: rev.version },
          data: {
            scheduledAt: null,
            scheduledById: null,
            scheduledTimezone: null,
            version: { increment: 1 },
          },
        });
        return;
      }

      const actorId = rev.scheduledById;
      let permitted = false;
      if (actorId) {
        const roles = await tx.userRole.findMany({
          where: { userId: actorId, role: { in: ["ADMIN", "PUBLISHER"] } },
        });
        const assigned = await tx.workAssignment.findFirst({
          where: { workId: rev.chapter.workId, userId: actorId },
        });
        permitted =
          roles.some((r) => r.role === "ADMIN") ||
          (roles.some((r) => r.role === "PUBLISHER") && Boolean(assigned));
      }

      if (!permitted) {
        await tx.chapterRevision.updateMany({
          where: { id: rev.id, status: "READY", version: rev.version },
          data: {
            scheduledAt: null,
            scheduledById: null,
            scheduledTimezone: null,
            version: { increment: 1 },
          },
        });
        await tx.auditEvent.create({
          data: {
            actorId: actorId ?? null,
            action: "CHAPTER_SCHEDULE_REVOKED",
            subjectType: "Chapter",
            subjectId: rev.chapterId,
            metadata: { revisionId: rev.id },
          },
        });
        return;
      }

      const cas = await tx.chapterRevision.updateMany({
        where: { id: rev.id, status: "READY", version: rev.version },
        data: {
          status: "PUBLISHED",
          scheduledAt: null,
          scheduledById: null,
          scheduledTimezone: null,
          version: { increment: 1 },
        },
      });
      if (cas.count !== 1) return;

      await tx.chapter.update({
        where: { id: rev.chapterId },
        data: {
          status: "PUBLISHED",
          currentRevisionId: rev.id,
          publishedAt: rev.chapter.publishedAt ?? now,
        },
      });

      if (rev.chapter.work.status === "DRAFT") {
        await tx.work.update({
          where: { id: rev.chapter.workId },
          data: { status: "ONGOING" },
        });
      }

      await tx.auditEvent.create({
        data: {
          actorId: actorId ?? null,
          action: "CHAPTER_PUBLISHED",
          subjectType: "Chapter",
          subjectId: rev.chapterId,
          metadata: { revisionId: rev.id, scheduled: true },
        },
      });
      return true;
    });
    if (published) {
      try {
        await invalidateCatalog();
      } catch {
        logWorker("warn", "catalog_invalidation_failed", {
          revisionId: rev.id,
        });
      }
    }
  }
}
