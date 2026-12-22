import { BadRequestException, ConflictException } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import type { StudioAccessService } from "./studio-access.service";
import { ChaptersService } from "./chapters.service";
import { chapterDto } from "./studio.mapper";

jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class {},
}));
jest.mock("./studio-access.service", () => ({
  StudioAccessService: class {},
}));

const req = { headers: {} } as unknown as IncomingMessage;

function makeChapter(overrides: Record<string, unknown> = {}) {
  return {
    id: "ch-1",
    workId: "w-1",
    status: "DRAFT",
    work: { id: "w-1", status: "ONGOING" },
    revisions: [
      {
        id: "rev-1",
        status: "READY",
        version: 2,
        pages: [{ id: "p-1" }],
      },
    ],
    ...overrides,
  };
}

function setup(chapter = makeChapter()) {
  const tx = {
    chapterRevision: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    auditEvent: {
      create: jest.fn().mockResolvedValue({}),
    },
  };
  const db = {
    chapter: {
      findUnique: jest.fn().mockResolvedValue(chapter),
    },
    chapterRevision: {
      findFirst: jest.fn().mockResolvedValue(chapter.revisions[0]),
    },
    $transaction: (fn: (client: unknown) => unknown) => fn(tx),
  };
  const access = {
    user: jest.fn().mockResolvedValue({ id: "pub-1", admin: false }),
    assigned: jest.fn().mockResolvedValue(undefined),
    authorizeWrite: jest.fn().mockResolvedValue(undefined),
  };
  return {
    tx,
    service: new ChaptersService(
      db as unknown as DatabaseService,
      access as unknown as StudioAccessService,
    ),
  };
}

describe("Studio scheduled publishing", () => {
  it("exposes scheduledAt and scheduledTimezone in chapterDto", () => {
    const scheduled = new Date("2027-01-15T18:30:00.000Z");
    const dto = chapterDto({
      id: "ch-1",
      number: { toString: () => "1" },
      title: "Inicio",
      coverObjectKey: null,
      status: "DRAFT",
      currentRevisionId: null,
      revisions: [
        {
          id: "rev-1",
          status: "READY",
          version: 3,
          scheduledAt: scheduled,
          scheduledTimezone: "America/Santiago",
          pages: [{ id: "p-1", position: 1, warning: null }],
        },
      ],
    } as never);
    expect(dto.scheduledAt).toBe(scheduled.toISOString());
    expect(dto.scheduledTimezone).toBe("America/Santiago");
  });

  it("rejects past dates and non-ready revisions", async () => {
    const { service } = setup();
    await expect(
      service.schedulePublish(req, "ch-1", {
        revisionId: "rev-1",
        version: 2,
        scheduledAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const draft = setup(
      makeChapter({
        revisions: [{ id: "rev-1", status: "DRAFT", version: 2, pages: [] }],
      }),
    );
    await expect(
      draft.service.schedulePublish(req, "ch-1", {
        revisionId: "rev-1",
        version: 2,
        scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("schedules a READY revision, checks CAS and records audit event", async () => {
    const future = new Date(Date.now() + 3_600_000).toISOString();
    const { service, tx } = setup();
    const res = await service.schedulePublish(req, "ch-1", {
      revisionId: "rev-1",
      version: 2,
      scheduledAt: future,
      timezone: "America/Santiago",
    });
    expect(res).toEqual({
      revisionId: "rev-1",
      scheduledAt: future,
      timezone: "America/Santiago",
    });
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: "pub-1",
        action: "CHAPTER_SCHEDULED",
        subjectId: "ch-1",
      }),
    });

    tx.chapterRevision.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.schedulePublish(req, "ch-1", {
        revisionId: "rev-1",
        version: 2,
        scheduledAt: future,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("cancels an active schedule and records audit event", async () => {
    const { service, tx } = setup();
    await expect(service.cancelSchedule(req, "ch-1", "rev-1")).resolves.toEqual(
      { revisionId: "rev-1", scheduledAt: null },
    );
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: "pub-1",
        action: "CHAPTER_SCHEDULE_CANCELLED",
        subjectId: "ch-1",
      }),
    });
  });
});
