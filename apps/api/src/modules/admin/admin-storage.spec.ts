import { BadRequestException } from "@nestjs/common";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import type { AuthService } from "../auth/auth.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import { AdminService } from "./admin.service";

const mockSend = jest.fn();

jest.mock("../auth/auth.service", () => ({ AuthService: class {} }));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
jest.mock("../../infrastructure/storage/object-storage", () => ({
  Bucket: "kornhwa-test",
  checkBucket: jest.fn(),
  storage: () => ({ send: mockSend }),
}));

function buildMocks() {
  const db = {
    userRole: { findUnique: jest.fn().mockResolvedValue({ role: "ADMIN" }) },
    work: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ coverObjectKey: "covers/work-1.webp" }]),
    },
    chapter: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ coverObjectKey: "covers/chapter-1.webp" }]),
    },
    page: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ objectKey: "revisions/r1/001.webp" }]),
    },
    job: {
      findMany: jest.fn().mockResolvedValue([
        {
          payload: {
            files: [{ key: "originals/active-job/page.png" }, { key: null }],
          },
        },
      ]),
    },
    auditEvent: {
      create: jest.fn().mockResolvedValue({ id: "audit-1" }),
    },
  };
  const auth = {
    getSession: jest.fn().mockResolvedValue({ user: { id: "admin-1" } }),
  };
  const service = new AdminService(
    db as unknown as DatabaseService,
    auth as unknown as AuthService,
  );
  return { db, auth, service };
}

describe("AdminService storage orphan audit & cleanup", () => {
  beforeEach(() => {
    mockSend.mockReset();
  });

  it("auditStorageOrphans detects old originals and .thumb-sm.webp, respects graceHours, and protects referenced keys", async () => {
    const { service } = buildMocks();
    const oldDate = new Date(Date.now() - 48 * 3_600_000);
    const recentDate = new Date(Date.now() - 2 * 3_600_000);

    mockSend
      .mockResolvedValueOnce({
        Contents: [
          { Key: "covers/work-1.webp", Size: 1000, LastModified: oldDate },
          { Key: "covers/chapter-1.webp", Size: 900, LastModified: oldDate },
          { Key: "revisions/r1/001.webp", Size: 5000, LastModified: oldDate },
          {
            Key: "revisions/r1/001.webp.thumb.webp",
            Size: 800,
            LastModified: oldDate,
          },
          {
            Key: "revisions/r1/001.webp.thumb-sm.webp",
            Size: 300,
            LastModified: oldDate,
          },
          {
            Key: "originals/active-job/page.png",
            Size: 4000,
            LastModified: oldDate,
          },
        ],
        IsTruncated: true,
        NextContinuationToken: "token-2",
      })
      .mockResolvedValueOnce({
        Contents: [
          {
            Key: "originals/stale/old.png",
            Size: 2500,
            LastModified: oldDate,
          },
          {
            Key: "originals/recent/new.png",
            Size: 1500,
            LastModified: recentDate,
          },
        ],
        IsTruncated: false,
      });

    const report = await service.auditStorageOrphans({}, "24", "");

    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockSend.mock.calls[0][0]).toBeInstanceOf(ListObjectsV2Command);
    expect(mockSend.mock.calls[1][0]).toBeInstanceOf(ListObjectsV2Command);
    expect(mockSend.mock.calls[1][0].input.ContinuationToken).toBe("token-2");

    expect(report.bucket).toBe("kornhwa-test");
    expect(report.graceHours).toBe(24);
    expect(report.prefix).toBe("");
    expect(report.totalObjects).toBe(8);
    expect(report.totalBytes).toBe(16000);
    expect(report.referencedCount).toBe(5);
    expect(report.orphanCount).toBe(2);
    expect(report.orphanBytes).toBe(2800);
    expect(report.sample.map((s) => s.key)).toEqual([
      "originals/stale/old.png",
      "revisions/r1/001.webp.thumb-sm.webp",
    ]);
    expect(report.nextCursor).toBeNull();
    expect(report.hasMore).toBe(false);
    expect(report.scannedPages).toBe(2);
  });

  it("auditStorageOrphans paginates with maxPages and cursor and reuses cached referenced keys", async () => {
    const { db, service } = buildMocks();
    const oldDate = new Date(Date.now() - 48 * 3_600_000);

    mockSend
      .mockResolvedValueOnce({
        Contents: [
          {
            Key: "revisions/r1/orphan-1.webp",
            Size: 1000,
            LastModified: oldDate,
          },
        ],
        IsTruncated: true,
        NextContinuationToken: "token-page-2",
      })
      .mockResolvedValueOnce({
        Contents: [
          {
            Key: "revisions/r1/orphan-2.webp",
            Size: 2000,
            LastModified: oldDate,
          },
        ],
        IsTruncated: false,
      });

    const first = await service.auditStorageOrphans(
      {},
      "24",
      "revisions/",
      undefined,
      "1",
    );

    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toBe("token-page-2");
    expect(first.scannedPages).toBe(1);
    expect(first.orphanCount).toBe(1);
    expect(db.work.findMany).toHaveBeenCalledTimes(1);
    expect(db.chapter.findMany).toHaveBeenCalledTimes(1);
    expect(db.page.findMany).toHaveBeenCalledTimes(1);
    expect(db.job.findMany).toHaveBeenCalledTimes(1);

    const second = await service.auditStorageOrphans(
      {},
      "24",
      "revisions/",
      first.nextCursor ?? undefined,
      "1",
    );

    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockSend.mock.calls[1][0].input.ContinuationToken).toBe(
      "token-page-2",
    );
    expect(second.hasMore).toBe(false);
    expect(second.nextCursor).toBeNull();
    expect(second.scannedPages).toBe(1);
    expect(second.orphanCount).toBe(1);
    expect(db.work.findMany).toHaveBeenCalledTimes(1);
    expect(db.chapter.findMany).toHaveBeenCalledTimes(1);
    expect(db.page.findMany).toHaveBeenCalledTimes(1);
    expect(db.job.findMany).toHaveBeenCalledTimes(1);
  });

  it("auditStorageOrphans rejects disallowed prefix and invalid graceHours", async () => {
    const { service } = buildMocks();

    await expect(
      service.auditStorageOrphans({}, "24", "secrets/"),
    ).rejects.toThrow(BadRequestException);
    await expect(service.auditStorageOrphans({}, "999", "")).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.auditStorageOrphans({}, "-5", "")).rejects.toThrow(
      BadRequestException,
    );
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("cleanupStorageOrphans rejects when confirm is not DELETE_ORPHANS", async () => {
    const { db, service } = buildMocks();

    await expect(
      service.cleanupStorageOrphans(
        { "x-kornhwa": "admin" },
        { confirm: "WRONG", graceHours: 24, prefix: "originals/" },
      ),
    ).rejects.toThrow("Confirmación inválida.");

    expect(mockSend).not.toHaveBeenCalled();
    expect(db.auditEvent.create).not.toHaveBeenCalled();
  });

  it("cleanupStorageOrphans deletes orphans with DeleteObjectsCommand and records auditEvent", async () => {
    const { db, service } = buildMocks();
    const oldDate = new Date(Date.now() - 48 * 3_600_000);

    mockSend
      .mockResolvedValueOnce({
        Contents: [
          {
            Key: "originals/stale/a.png",
            Size: 2000,
            LastModified: oldDate,
          },
          {
            Key: "originals/stale/b.png",
            Size: 1000,
            LastModified: oldDate,
          },
          {
            Key: "originals/active-job/page.png",
            Size: 4000,
            LastModified: oldDate,
          },
        ],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({
        Errors: [{ Key: "originals/stale/b.png", Code: "InternalError" }],
      });

    const result = await service.cleanupStorageOrphans(
      { "x-kornhwa": "admin" },
      { confirm: "DELETE_ORPHANS", graceHours: 24, prefix: "originals/" },
    );

    expect(mockSend).toHaveBeenCalledTimes(2);
    const listCmd = mockSend.mock.calls[0][0];
    expect(listCmd).toBeInstanceOf(ListObjectsV2Command);
    expect(listCmd.input.Prefix).toBe("originals/");

    const deleteCmd = mockSend.mock.calls[1][0];
    expect(deleteCmd).toBeInstanceOf(DeleteObjectsCommand);
    expect(deleteCmd.input).toEqual({
      Bucket: "kornhwa-test",
      Delete: {
        Objects: [
          { Key: "originals/stale/a.png" },
          { Key: "originals/stale/b.png" },
        ],
        Quiet: true,
      },
    });

    expect(result.orphanCount).toBe(2);
    expect(result.orphanBytes).toBe(3000);
    expect(result.deletedCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.nextCursor).toBeNull();
    expect(result.hasMore).toBe(false);
    expect(result.scannedPages).toBe(1);

    expect(db.auditEvent.create).toHaveBeenCalledWith({
      data: {
        actorId: "admin-1",
        action: "STORAGE_ORPHANS_CLEANED",
        subjectType: "Storage",
        subjectId: "kornhwa-test",
        metadata: {
          graceHours: 24,
          prefix: "originals/",
          orphanCount: 2,
          orphanBytes: 3000,
          deletedCount: 1,
          failedCount: 1,
        },
      },
    });
  });

  it("cleanupStorageOrphans falls back to DeleteObjectCommand when DeleteObjectsCommand fails", async () => {
    const { db, service } = buildMocks();
    const oldDate = new Date(Date.now() - 48 * 3_600_000);

    mockSend
      .mockResolvedValueOnce({
        Contents: [
          {
            Key: "revisions/stale/a.webp",
            Size: 1500,
            LastModified: oldDate,
          },
          {
            Key: "revisions/stale/b.webp",
            Size: 1200,
            LastModified: oldDate,
          },
        ],
        IsTruncated: false,
      })
      .mockRejectedValueOnce(new Error("MissingContentMD5"))
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("AccessDenied"));

    const result = await service.cleanupStorageOrphans(
      { "x-kornhwa": "admin" },
      {
        confirm: "DELETE_ORPHANS",
        graceHours: 24,
        prefix: "revisions/",
        maxPages: 1,
      },
    );

    expect(mockSend).toHaveBeenCalledTimes(4);
    expect(mockSend.mock.calls[1][0]).toBeInstanceOf(DeleteObjectsCommand);
    expect(mockSend.mock.calls[2][0]).toBeInstanceOf(DeleteObjectCommand);
    expect(mockSend.mock.calls[3][0]).toBeInstanceOf(DeleteObjectCommand);
    expect(result.deletedCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.scannedPages).toBe(1);
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
    expect(db.auditEvent.create).toHaveBeenCalledTimes(1);
  });
});
