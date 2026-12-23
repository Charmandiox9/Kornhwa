import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import sharp from "sharp";
import { createImportJobProcessor } from "../src/processors/import-job.processor.js";
import { loadWorkerLimits } from "../src/storage-stream.js";
import { publishScheduledRevisions } from "../src/schedulers/scheduled-publishing.js";
import {
  extractErrorCode,
  isTerminalError,
  mapWithConcurrency,
  reconcilePendingJobs,
  retryDelayMs,
} from "../src/services/job-recovery.service.js";

interface PendingJobRow {
  id: string;
  attempts: number;
}

interface FindManyArgs {
  take: number;
  skip?: number;
  cursor?: { id: string };
}

interface EnqueuedJob {
  name: string;
  data: { id: string };
  opts: {
    jobId: string;
    attempts: number;
    removeOnComplete: boolean;
    removeOnFail: boolean;
  };
}

function createReconcileMocks(jobs: PendingJobRow[]) {
  const findManyCalls: FindManyArgs[] = [];
  const enqueued: EnqueuedJob[] = [];

  const db = {
    job: {
      findMany: async (args: FindManyArgs) => {
        findManyCalls.push({
          take: args.take,
          ...(args.skip !== undefined ? { skip: args.skip } : {}),
          ...(args.cursor ? { cursor: args.cursor } : {}),
        });
        let startIndex = 0;
        if (args.cursor) {
          const cursorIndex = jobs.findIndex((j) => j.id === args.cursor?.id);
          startIndex =
            cursorIndex === -1 ? jobs.length : cursorIndex + (args.skip ?? 0);
        }
        return jobs.slice(startIndex, startIndex + args.take);
      },
    },
  };

  const queue = {
    add: async (
      name: string,
      data: { id: string },
      opts: EnqueuedJob["opts"],
    ) => {
      enqueued.push({ name, data, opts });
    },
  };

  return {
    db: db as unknown as Parameters<typeof reconcilePendingJobs>[0]["db"],
    queue: queue as unknown as Parameters<
      typeof reconcilePendingJobs
    >[0]["queue"],
    findManyCalls,
    enqueued,
  };
}

interface ScheduledRevisionRow {
  id: string;
  chapterId: string;
  version: number;
  scheduledById: string | null;
  chapter: {
    id: string;
    workId: string;
    publishedAt: Date | null;
    work: { status: "DRAFT" | "ONGOING" | "WITHDRAWN" };
  };
}

function createConcurrentPublishDb(rev: ScheduledRevisionRow) {
  let revisionState = { status: "READY", version: rev.version };
  let casAttempts = 0;
  const casCounts: number[] = [];
  const chapterUpdates: Array<{ id: string; currentRevisionId: string }> = [];
  const workUpdates: Array<{ id: string; status: string }> = [];
  const auditEvents: Array<{
    action: string;
    subjectId: string;
    metadata: Record<string, unknown>;
  }> = [];

  const db = {
    chapterRevision: {
      findMany: async () => [rev],
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const tx = {
        userRole: {
          findMany: async () => [{ role: "ADMIN" as const }],
        },
        workAssignment: {
          findFirst: async () => null,
        },
        chapterRevision: {
          updateMany: async (args: {
            where: { id: string; status: string; version: number };
            data: { status?: string; version?: { increment: number } };
          }) => {
            casAttempts += 1;
            // Yield so concurrent callers interleave before checking CAS outcome.
            await new Promise((resolve) => setTimeout(resolve, 10));
            const matches =
              args.where.id === rev.id &&
              args.where.status === revisionState.status &&
              args.where.version === revisionState.version;
            if (!matches) {
              casCounts.push(0);
              return { count: 0 };
            }
            revisionState = {
              status: args.data.status ?? revisionState.status,
              version:
                revisionState.version + (args.data.version?.increment ?? 0),
            };
            casCounts.push(1);
            return { count: 1 };
          },
        },
        chapter: {
          update: async (args: {
            where: { id: string };
            data: { currentRevisionId: string };
          }) => {
            chapterUpdates.push({
              id: args.where.id,
              currentRevisionId: args.data.currentRevisionId,
            });
            return args.data;
          },
        },
        work: {
          update: async (args: {
            where: { id: string };
            data: { status: string };
          }) => {
            workUpdates.push({ id: args.where.id, status: args.data.status });
            return args.data;
          },
        },
        auditEvent: {
          create: async (args: {
            data: {
              action: string;
              subjectId: string;
              metadata: Record<string, unknown>;
            };
          }) => {
            auditEvents.push(args.data);
            return args.data;
          },
        },
      };
      return fn(tx);
    },
  };

  return {
    db: db as unknown as Parameters<typeof publishScheduledRevisions>[0],
    getRevisionState: () => ({ ...revisionState }),
    getCasAttempts: () => casAttempts,
    casCounts,
    chapterUpdates,
    workUpdates,
    auditEvents,
  };
}

describe("reconcilePendingJobs", () => {
  it("paginates with cursor across multiple batches and formats jobId from attempts", async () => {
    const pending: PendingJobRow[] = [
      { id: "job-1", attempts: 0 },
      { id: "job-2", attempts: 1 },
      { id: "job-3", attempts: 0 },
      { id: "job-4", attempts: 3 },
      { id: "job-5", attempts: 2 },
    ];
    const { db, queue, findManyCalls, enqueued } =
      createReconcileMocks(pending);

    await reconcilePendingJobs({
      db,
      queue,
      jobLeaseMs: 60_000,
      batchSize: 2,
      isStopping: () => false,
    });

    assert.equal(findManyCalls.length, 3);
    assert.deepEqual(findManyCalls, [
      { take: 2 },
      { take: 2, skip: 1, cursor: { id: "job-2" } },
      { take: 2, skip: 1, cursor: { id: "job-4" } },
    ]);

    assert.deepEqual(
      enqueued.map((j) => ({ id: j.data.id, jobId: j.opts.jobId })),
      [
        { id: "job-1", jobId: "job-1" },
        { id: "job-2", jobId: "job-2-r1" },
        { id: "job-3", jobId: "job-3" },
        { id: "job-4", jobId: "job-4-r3" },
        { id: "job-5", jobId: "job-5-r2" },
      ],
    );
  });

  it("stops enqueuing after the first job and requests no further batches when stopping", async () => {
    const pending: PendingJobRow[] = [
      { id: "job-1", attempts: 0 },
      { id: "job-2", attempts: 1 },
      { id: "job-3", attempts: 0 },
      { id: "job-4", attempts: 2 },
      { id: "job-5", attempts: 0 },
    ];
    let stopping = false;
    const { db, queue, findManyCalls, enqueued } =
      createReconcileMocks(pending);
    const wrappedQueue = {
      add: async (
        name: string,
        data: { id: string },
        opts: EnqueuedJob["opts"],
      ) => {
        await queue.add(name, data, opts);
        stopping = true;
      },
    } as unknown as Parameters<typeof reconcilePendingJobs>[0]["queue"];

    await reconcilePendingJobs({
      db,
      queue: wrappedQueue,
      jobLeaseMs: 60_000,
      batchSize: 2,
      isStopping: () => stopping,
    });

    assert.equal(findManyCalls.length, 1);
    assert.deepEqual(
      enqueued.map((j) => j.data.id),
      ["job-1"],
    );
  });
});

describe("error classification and retryDelayMs", () => {
  it("extracts terminal and transient error codes accurately", () => {
    assert.equal(extractErrorCode(new Error("REVOKED")), "REVOKED");
    assert.equal(extractErrorCode(new Error("S3_EMPTY_BODY")), "S3_EMPTY_BODY");

    const limitErr = Object.assign(new Error("too large"), { code: "LIMIT" });
    const invalidErr = Object.assign(new Error("bad input"), {
      code: "INVALID",
    });
    const unsupportedErr = Object.assign(new Error("unsupported"), {
      code: "UNSUPPORTED",
    });
    const resetErr = Object.assign(new Error("connection reset"), {
      code: "ECONNRESET",
    });
    const noSuchKeyErr = new Error("missing object");
    noSuchKeyErr.name = "NoSuchKey";

    assert.equal(extractErrorCode(limitErr), "LIMIT");
    assert.equal(extractErrorCode(invalidErr), "INVALID");
    assert.equal(extractErrorCode(unsupportedErr), "UNSUPPORTED");
    assert.equal(extractErrorCode(resetErr), "ECONNRESET");
    assert.equal(extractErrorCode(noSuchKeyErr), "NoSuchKey");
    assert.equal(
      extractErrorCode(new Error("unexpected")),
      "PROCESSING_FAILED",
    );
    assert.equal(extractErrorCode("non-error"), "PROCESSING_FAILED");
  });

  it("classifies terminal errors separately from transient ones", () => {
    for (const code of [
      "REVOKED",
      "LIMIT",
      "INVALID",
      "UNSUPPORTED",
      "NoSuchKey",
      "S3_EMPTY_BODY",
    ]) {
      assert.equal(isTerminalError(code), true, `${code} should be terminal`);
    }

    for (const code of ["PROCESSING_FAILED", "ECONNRESET"]) {
      assert.equal(isTerminalError(code), false, `${code} should be transient`);
    }
  });

  it("computes exponential backoff strictly capped by maxMs", () => {
    assert.equal(retryDelayMs(0, 1000, 10_000), 1000);
    assert.equal(retryDelayMs(1, 1000, 10_000), 1000);
    assert.equal(retryDelayMs(2, 1000, 10_000), 2000);
    assert.equal(retryDelayMs(3, 1000, 10_000), 4000);
    assert.equal(retryDelayMs(4, 1000, 10_000), 8000);
    assert.equal(retryDelayMs(5, 1000, 10_000), 10_000);
    assert.equal(retryDelayMs(20, 1000, 10_000), 10_000);
  });
});

describe("mapWithConcurrency", () => {
  it("caps active tasks at concurrency and preserves original result order", async () => {
    const items = Array.from({ length: 10 }, (_, i) => i);
    let active = 0;
    let maxActive = 0;
    const completionOrder: number[] = [];

    const results = await mapWithConcurrency(items, 3, async (item, index) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      const delayMs = (items.length - index) * 8;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      completionOrder.push(item);
      active -= 1;
      return `item-${item}`;
    });

    assert.equal(maxActive, 3);
    assert.deepEqual(
      results,
      items.map((i) => `item-${i}`),
    );
    assert.notDeepEqual(completionOrder, items);
  });
});

describe("publishScheduledRevisions concurrency and cache failure", () => {
  it("publishes and audits only once when two concurrent calls race on the same revision", async () => {
    const rev: ScheduledRevisionRow = {
      id: "rev-race",
      chapterId: "ch-race",
      version: 1,
      scheduledById: "admin-1",
      chapter: {
        id: "ch-race",
        workId: "work-race",
        publishedAt: null,
        work: { status: "DRAFT" },
      },
    };
    const {
      db,
      getRevisionState,
      getCasAttempts,
      casCounts,
      chapterUpdates,
      workUpdates,
      auditEvents,
    } = createConcurrentPublishDb(rev);

    let invalidateCalls = 0;
    const bumpCatalogCache = async () => {
      invalidateCalls += 1;
    };

    await Promise.all([
      publishScheduledRevisions(db, () => false, bumpCatalogCache),
      publishScheduledRevisions(db, () => false, bumpCatalogCache),
    ]);

    assert.equal(getCasAttempts(), 2);
    assert.deepEqual(
      casCounts.sort((a, b) => b - a),
      [1, 0],
    );
    assert.deepEqual(getRevisionState(), { status: "PUBLISHED", version: 2 });
    assert.equal(chapterUpdates.length, 1);
    assert.equal(workUpdates.length, 1);
    assert.equal(auditEvents.length, 1);
    assert.equal(auditEvents[0]?.action, "CHAPTER_PUBLISHED");
    assert.equal(invalidateCalls, 1);
  });

  it("does not fail or revert publication when bumpCatalogCache throws after commit", async () => {
    const rev: ScheduledRevisionRow = {
      id: "rev-cache-fail",
      chapterId: "ch-cache-fail",
      version: 1,
      scheduledById: "admin-1",
      chapter: {
        id: "ch-cache-fail",
        workId: "work-cache-fail",
        publishedAt: null,
        work: { status: "ONGOING" },
      },
    };
    const { db, getRevisionState, chapterUpdates, auditEvents } =
      createConcurrentPublishDb(rev);

    let bumpCalls = 0;
    const bumpCatalogCache = async () => {
      bumpCalls += 1;
      throw new Error("redis unavailable");
    };

    await assert.doesNotReject(() =>
      publishScheduledRevisions(db, () => false, bumpCatalogCache),
    );

    assert.equal(bumpCalls, 1);
    assert.deepEqual(getRevisionState(), { status: "PUBLISHED", version: 2 });
    assert.equal(chapterUpdates.length, 1);
    assert.equal(auditEvents.length, 1);
    assert.equal(auditEvents[0]?.action, "CHAPTER_PUBLISHED");
  });
});

describe("createImportJobProcessor storage optimization", () => {
  async function runProcessorScenario(options: { failTransaction?: boolean }) {
    const pngBytes = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 3,
        background: { r: 20, g: 120, b: 200 },
      },
    })
      .png()
      .toBuffer();

    const putKeys: string[] = [];
    const deletedKeys: string[] = [];
    const files = [
      { key: "originals/job-1/001.png", name: "001.png" },
      { key: "revisions/keep-me/002.png", name: "002.png" },
    ];

    const s3 = {
      send: async (command: unknown) => {
        if (command instanceof GetObjectCommand) {
          return { Body: Readable.from([pngBytes]) };
        }
        if (command instanceof PutObjectCommand) {
          if (command.input.Key) putKeys.push(command.input.Key);
          return {};
        }
        if (command instanceof DeleteObjectCommand) {
          if (command.input.Key) deletedKeys.push(command.input.Key);
          throw new Error("delete failed");
        }
        return {};
      },
    };

    const jobRow = {
      id: "job-1",
      type: "IMPORT_PROCESSING",
      ownerId: "admin-1",
      chapterId: "ch-1",
      revisionId: "rev-1",
      status: "QUEUED",
      attempts: 0,
      payload: { kind: "images", files },
    };

    let txCallCount = 0;
    const db = {
      job: {
        findUnique: async () => jobRow,
        updateMany: async () => ({ count: 1 }),
      },
      chapter: {
        findUnique: async () => ({
          id: "ch-1",
          workId: "work-1",
          currentRevisionId: null,
          work: { assignments: [] },
        }),
      },
      chapterRevision: {
        findUnique: async () => ({
          id: "rev-1",
          chapterId: "ch-1",
          status: "PROCESSING",
          version: 1,
        }),
        findFirst: async () => ({
          id: "rev-1",
          chapterId: "ch-1",
          status: "PROCESSING",
          version: 1,
        }),
      },
      user: {
        findUnique: async () => ({
          id: "admin-1",
          roles: [{ role: "ADMIN" }],
        }),
      },
      userRole: {
        findMany: async () => [{ role: "ADMIN" }],
      },
      workAssignment: {
        findFirst: async () => null,
      },
      page: {
        findMany: async () => [],
      },
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
        txCallCount += 1;
        if (options.failTransaction && txCallCount === 1) {
          throw new Error("TX_FAILED");
        }
        const tx = {
          userRole: { findMany: async () => [{ role: "ADMIN" }] },
          workAssignment: { findFirst: async () => null },
          chapterRevision: { updateMany: async () => ({ count: 1 }) },
          job: { updateMany: async () => ({ count: 1 }) },
          page: { createMany: async () => ({ count: 2 }) },
          chapter: {
            update: async () => ({}),
            updateMany: async () => ({ count: 1 }),
          },
        };
        return fn(tx);
      },
    };

    const queue = {
      add: async () => undefined,
    };

    const processJob = createImportJobProcessor({
      db: db as unknown as Parameters<typeof createImportJobProcessor>[0]["db"],
      s3: s3 as unknown as Parameters<typeof createImportJobProcessor>[0]["s3"],
      queue: queue as unknown as Parameters<
        typeof createImportJobProcessor
      >[0]["queue"],
      config: {
        bucket: "test-bucket",
        limits: loadWorkerLimits({}),
        jobLeaseMs: 60_000,
        jobMaxAttempts: 1,
        jobRetryBaseMs: 1_000,
        jobRetryMaxMs: 5_000,
      } as unknown as Parameters<typeof createImportJobProcessor>[0]["config"],
    });

    await processJob("job-1");
    return { putKeys, deletedKeys };
  }

  it("skips .thumb-sm.webp uploads and deletes only originals/ after SUCCEEDED (best-effort)", async () => {
    const { putKeys, deletedKeys } = await runProcessorScenario({});
    assert.ok(putKeys.includes("revisions/rev-1/pages/1.webp"));
    assert.ok(putKeys.includes("revisions/rev-1/pages/1.webp.thumb.webp"));
    assert.equal(
      putKeys.some((key) => key.endsWith(".thumb-sm.webp")),
      false,
    );
    assert.deepEqual(deletedKeys, ["originals/job-1/001.png"]);
  });

  it("does not delete originals/ when the transaction fails", async () => {
    const { deletedKeys } = await runProcessorScenario({
      failTransaction: true,
    });
    assert.deepEqual(deletedKeys, []);
  });
});
