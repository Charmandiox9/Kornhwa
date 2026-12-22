import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publishScheduledRevisions } from "../src/schedulers/scheduled-publishing.js";

type WorkStatus = "DRAFT" | "ONGOING" | "WITHDRAWN";

interface DueRevision {
  id: string;
  chapterId: string;
  version: number;
  scheduledById: string | null;
  chapter: {
    id: string;
    workId: string;
    publishedAt: Date | null;
    work: { status: WorkStatus };
  };
}

interface UpdateManyCall {
  where: { id: string; status: string; version: number };
  data: Record<string, unknown>;
}

interface ChapterUpdateCall {
  where: { id: string };
  data: Record<string, unknown>;
}

interface WorkUpdateCall {
  where: { id: string };
  data: Record<string, unknown>;
}

interface AuditCreateCall {
  data: {
    actorId: string | null;
    action: string;
    subjectType: string;
    subjectId: string;
    metadata: Record<string, unknown>;
  };
}

interface MockDbOptions {
  due: DueRevision[];
  rolesByUserId?: Record<string, Array<{ role: "ADMIN" | "PUBLISHER" }>>;
  assignedKeys?: string[];
  casCountByRevId?: Record<string, number>;
  failChapterUpdateForRevId?: string;
}

function makeRevision(overrides: Partial<DueRevision> = {}): DueRevision {
  return {
    id: "rev-1",
    chapterId: "ch-1",
    version: 1,
    scheduledById: "user-1",
    chapter: {
      id: "ch-1",
      workId: "work-1",
      publishedAt: null,
      work: { status: "DRAFT" },
    },
    ...overrides,
  };
}

function createMockDb(options: MockDbOptions) {
  const events: string[] = [];
  const revisionUpdates: UpdateManyCall[] = [];
  const chapterUpdates: ChapterUpdateCall[] = [];
  const workUpdates: WorkUpdateCall[] = [];
  const auditEvents: AuditCreateCall[] = [];
  const assignedSet = new Set(options.assignedKeys ?? []);

  const mock = {
    chapterRevision: {
      findMany: async () => {
        events.push("findMany");
        return options.due;
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      events.push("tx:start");
      const tx = {
        userRole: {
          findMany: async (args: { where: { userId: string } }) => {
            return options.rolesByUserId?.[args.where.userId] ?? [];
          },
        },
        workAssignment: {
          findFirst: async (args: {
            where: { workId: string; userId: string };
          }) => {
            const key = `${args.where.workId}:${args.where.userId}`;
            return assignedSet.has(key) ? { id: key } : null;
          },
        },
        chapterRevision: {
          updateMany: async (args: UpdateManyCall) => {
            events.push(`revision:updateMany:${args.where.id}`);
            revisionUpdates.push(args);
            const count = options.casCountByRevId?.[args.where.id] ?? 1;
            return { count };
          },
        },
        chapter: {
          update: async (args: ChapterUpdateCall) => {
            events.push(`chapter:update:${args.where.id}`);
            const matchingRev = options.due.find(
              (r) => r.chapterId === args.where.id,
            );
            if (
              matchingRev &&
              options.failChapterUpdateForRevId === matchingRev.id
            ) {
              throw new Error(`db failure for ${matchingRev.id}`);
            }
            chapterUpdates.push(args);
            return args.data;
          },
        },
        work: {
          update: async (args: WorkUpdateCall) => {
            events.push(`work:update:${args.where.id}`);
            workUpdates.push(args);
            return args.data;
          },
        },
        auditEvent: {
          create: async (args: AuditCreateCall) => {
            events.push(`audit:${args.data.action}:${args.data.subjectId}`);
            auditEvents.push(args);
            return args.data;
          },
        },
      };

      const result = await fn(tx);
      events.push("tx:commit");
      return result;
    },
  };

  return {
    db: mock as unknown as Parameters<typeof publishScheduledRevisions>[0],
    events,
    revisionUpdates,
    chapterUpdates,
    workUpdates,
    auditEvents,
  };
}

describe("publishScheduledRevisions", () => {
  it("calls invalidate once only after the publication transaction commits", async () => {
    const rev = makeRevision({
      id: "rev-1",
      chapterId: "ch-1",
      scheduledById: "admin-1",
      chapter: {
        id: "ch-1",
        workId: "work-1",
        publishedAt: null,
        work: { status: "DRAFT" },
      },
    });
    const { db, events, chapterUpdates, workUpdates, auditEvents } =
      createMockDb({
        due: [rev],
        rolesByUserId: { "admin-1": [{ role: "ADMIN" }] },
        casCountByRevId: { "rev-1": 1 },
      });

    let invalidateCalls = 0;
    const invalidate = async (): Promise<void> => {
      invalidateCalls += 1;
      events.push("invalidate");
    };

    await publishScheduledRevisions(db, () => false, invalidate);

    assert.equal(invalidateCalls, 1);
    assert.deepEqual(events, [
      "findMany",
      "tx:start",
      "revision:updateMany:rev-1",
      "chapter:update:ch-1",
      "work:update:work-1",
      "audit:CHAPTER_PUBLISHED:ch-1",
      "tx:commit",
      "invalidate",
    ]);
    assert.equal(chapterUpdates.length, 1);
    assert.equal(workUpdates.length, 1);
    assert.equal(auditEvents.length, 1);
    assert.equal(auditEvents[0]?.data.action, "CHAPTER_PUBLISHED");
  });

  it("does not publish or invalidate when CAS fails", async () => {
    const rev = makeRevision({
      id: "rev-cas",
      chapterId: "ch-cas",
      scheduledById: "admin-1",
    });
    const { db, chapterUpdates, workUpdates, auditEvents } = createMockDb({
      due: [rev],
      rolesByUserId: { "admin-1": [{ role: "ADMIN" }] },
      casCountByRevId: { "rev-cas": 0 },
    });

    let invalidateCalls = 0;
    const invalidate = async (): Promise<void> => {
      invalidateCalls += 1;
    };

    await publishScheduledRevisions(db, () => false, invalidate);

    assert.equal(chapterUpdates.length, 0);
    assert.equal(workUpdates.length, 0);
    assert.equal(auditEvents.length, 0);
    assert.equal(invalidateCalls, 0);
  });

  it("revokes schedule and does not invalidate when actor role is revoked", async () => {
    const rev = makeRevision({
      id: "rev-revoked",
      chapterId: "ch-revoked",
      scheduledById: "pub-1",
      chapter: {
        id: "ch-revoked",
        workId: "work-1",
        publishedAt: null,
        work: { status: "ONGOING" },
      },
    });
    const { db, revisionUpdates, chapterUpdates, workUpdates, auditEvents } =
      createMockDb({
        due: [rev],
        rolesByUserId: { "pub-1": [{ role: "PUBLISHER" }] },
        assignedKeys: [],
      });

    let invalidateCalls = 0;
    const invalidate = async (): Promise<void> => {
      invalidateCalls += 1;
    };

    await publishScheduledRevisions(db, () => false, invalidate);

    assert.equal(revisionUpdates.length, 1);
    assert.equal(revisionUpdates[0]?.data.scheduledAt, null);
    assert.equal(revisionUpdates[0]?.data.scheduledById, null);
    assert.equal(revisionUpdates[0]?.data.scheduledTimezone, null);
    assert.equal(chapterUpdates.length, 0);
    assert.equal(workUpdates.length, 0);
    assert.equal(auditEvents.length, 1);
    assert.equal(auditEvents[0]?.data.action, "CHAPTER_SCHEDULE_REVOKED");
    assert.equal(invalidateCalls, 0);
  });

  it("does not invalidate when the transaction rolls back", async () => {
    const rev = makeRevision({
      id: "rev-rollback",
      chapterId: "ch-rollback",
      scheduledById: "admin-1",
    });
    const { db, auditEvents } = createMockDb({
      due: [rev],
      rolesByUserId: { "admin-1": [{ role: "ADMIN" }] },
      casCountByRevId: { "rev-rollback": 1 },
      failChapterUpdateForRevId: "rev-rollback",
    });

    let invalidateCalls = 0;
    const invalidate = async (): Promise<void> => {
      invalidateCalls += 1;
    };

    await assert.rejects(
      () => publishScheduledRevisions(db, () => false, invalidate),
      /db failure for rev-rollback/,
    );

    assert.equal(auditEvents.length, 0);
    assert.equal(invalidateCalls, 0);
  });

  it("does not stop following publications when invalidation fails", async () => {
    const rev1 = makeRevision({
      id: "rev-1",
      chapterId: "ch-1",
      scheduledById: "admin-1",
      chapter: {
        id: "ch-1",
        workId: "work-1",
        publishedAt: null,
        work: { status: "ONGOING" },
      },
    });
    const rev2 = makeRevision({
      id: "rev-2",
      chapterId: "ch-2",
      scheduledById: "admin-1",
      chapter: {
        id: "ch-2",
        workId: "work-2",
        publishedAt: null,
        work: { status: "ONGOING" },
      },
    });
    const { db, events, chapterUpdates, auditEvents } = createMockDb({
      due: [rev1, rev2],
      rolesByUserId: { "admin-1": [{ role: "ADMIN" }] },
      casCountByRevId: { "rev-1": 1, "rev-2": 1 },
    });

    let invalidateCalls = 0;
    const invalidate = async (): Promise<void> => {
      invalidateCalls += 1;
      events.push(`invalidate:${invalidateCalls}`);
      if (invalidateCalls === 1) {
        throw new Error("cache invalidation failed");
      }
    };

    await publishScheduledRevisions(db, () => false, invalidate);

    assert.equal(invalidateCalls, 2);
    assert.deepEqual(
      chapterUpdates.map((u) => u.where.id),
      ["ch-1", "ch-2"],
    );
    assert.equal(auditEvents.length, 2);
    assert.deepEqual(events, [
      "findMany",
      "tx:start",
      "revision:updateMany:rev-1",
      "chapter:update:ch-1",
      "audit:CHAPTER_PUBLISHED:ch-1",
      "tx:commit",
      "invalidate:1",
      "tx:start",
      "revision:updateMany:rev-2",
      "chapter:update:ch-2",
      "audit:CHAPTER_PUBLISHED:ch-2",
      "tx:commit",
      "invalidate:2",
    ]);
  });
});
