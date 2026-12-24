import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  StreamableFile,
  UnauthorizedException,
} from "@nestjs/common";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { PassThrough } from "node:stream";
import { DownloadsService } from "./downloads.service";
import type { AuthService } from "../auth/auth.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import { openPage } from "../../infrastructure/storage/object-storage";

jest.mock("../../infrastructure/storage/object-storage", () => ({
  openPage: jest.fn(),
}));
jest.mock("../auth/auth.service", () => ({
  AuthService: class AuthService {},
}));
jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class DatabaseService {},
}));

const mockedOpenPage = openPage as jest.MockedFunction<typeof openPage>;

type MockResponse = ServerResponse & {
  headers: Map<string, string>;
  chunks: Buffer[];
  statusCode: number;
  headersSent: boolean;
  destroyed: boolean;
  writableEnded: boolean;
  abortClient: () => void;
};

function createMockResponse(): MockResponse {
  const emitter = new EventEmitter();
  const headers = new Map<string, string>();
  const chunks: Buffer[] = [];
  const state = {
    headers,
    chunks,
    statusCode: 0,
    headersSent: false,
    destroyed: false,
    writableEnded: false,
  };

  const mock = Object.assign(emitter, state, {
    setHeader: jest.fn(
      (name: string, value: string | number | readonly string[]) => {
        headers.set(name.toLowerCase(), String(value));
        return emitter;
      },
    ),
    write: jest.fn((chunk: unknown) => {
      if (state.destroyed || state.writableEnded) {
        return false;
      }
      state.headersSent = true;
      chunks.push(
        Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array),
      );
      return true;
    }),
    end: jest.fn((chunk?: unknown) => {
      if (chunk !== undefined) {
        state.headersSent = true;
        chunks.push(
          Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array),
        );
      }
      state.writableEnded = true;
      return emitter;
    }),
    destroy: jest.fn(() => {
      state.destroyed = true;
      emitter.emit("close");
      return emitter;
    }),
    abortClient: () => {
      state.destroyed = true;
      emitter.emit("close");
    },
  });

  // Keep Object.assign property updates synced when mutated via `res.destroyed = ...`
  // or read via `res.writableEnded` / `res.headersSent` / `res.statusCode`.
  return Object.defineProperties(mock, {
    statusCode: {
      get: () => state.statusCode,
      set: (value: number) => {
        state.statusCode = value;
      },
      enumerable: true,
    },
    headersSent: {
      get: () => state.headersSent,
      set: (value: boolean) => {
        state.headersSent = value;
      },
      enumerable: true,
    },
    destroyed: {
      get: () => state.destroyed,
      set: (value: boolean) => {
        state.destroyed = value;
      },
      enumerable: true,
    },
    writableEnded: {
      get: () => state.writableEnded,
      set: (value: boolean) => {
        state.writableEnded = value;
      },
      enumerable: true,
    },
  }) as unknown as MockResponse;
}

type ChapterRecord = {
  id: string;
  number: { toString(): string };
  status: string;
  work: {
    id: string;
    slug: string;
    status: string;
    downloadsEnabled: boolean;
  };
  currentRevision: {
    id: string;
    chapterId: string;
    status: string;
    pageCount: number;
    pages: Array<{ objectKey: string }>;
  } | null;
};

function makeChapter(overrides?: Partial<ChapterRecord>): ChapterRecord {
  return {
    id: "ch-1",
    number: { toString: () => "1" },
    status: "PUBLISHED",
    work: {
      id: "work-1",
      slug: "mi-obra",
      status: "ONGOING",
      downloadsEnabled: true,
    },
    currentRevision: {
      id: "rev-1",
      chapterId: "ch-1",
      status: "PUBLISHED",
      pageCount: 1,
      pages: [{ objectKey: "pages/001.webp" }],
    },
    ...overrides,
  };
}

type WorkRecord = {
  id: string;
  slug: string;
  status: string;
  downloadsEnabled: boolean;
  chapters: Array<{
    id: string;
    number: { toString(): string };
    currentRevision: {
      id: string;
      chapterId: string;
      status: string;
      pageCount: number;
      pages: Array<{ objectKey: string }>;
    } | null;
  }>;
};

function makeWork(overrides?: Partial<WorkRecord>): WorkRecord {
  return {
    id: "work-1",
    slug: "mi-obra",
    status: "ONGOING",
    downloadsEnabled: true,
    chapters: [
      {
        id: "ch-1",
        number: { toString: () => "1" },
        currentRevision: {
          id: "rev-1",
          chapterId: "ch-1",
          status: "PUBLISHED",
          pageCount: 1,
          pages: [{ objectKey: "pages/ch1-001.webp" }],
        },
      },
      {
        id: "ch-2",
        number: { toString: () => "2" },
        currentRevision: {
          id: "rev-2",
          chapterId: "ch-2",
          status: "PUBLISHED",
          pageCount: 1,
          pages: [{ objectKey: "pages/ch2-001.webp" }],
        },
      },
    ],
    ...overrides,
  };
}

function createService(options?: {
  sessionUserId?: string | null;
  chapter?: ChapterRecord | null;
  work?: WorkRecord | null;
  roles?: string[];
  assigned?: boolean;
}) {
  const sessionUserId =
    options && "sessionUserId" in options ? options.sessionUserId : "user-1";
  const chapter =
    options && "chapter" in options ? options.chapter : makeChapter();
  const work = options && "work" in options ? options.work : makeWork();
  const roles = options?.roles ?? [];
  const assigned = options?.assigned ?? false;

  const db = {
    chapter: {
      findUnique: jest.fn().mockResolvedValue(chapter),
    },
    work: {
      findUnique: jest.fn().mockResolvedValue(work),
    },
    userRole: {
      findMany: jest.fn().mockResolvedValue(roles.map((role) => ({ role }))),
    },
    workAssignment: {
      findUnique: jest.fn().mockResolvedValue(assigned ? { workId: "work-1" } : null),
    },
    auditEvent: {
      create: jest.fn().mockResolvedValue({ id: "audit-1" }),
    },
  };

  const auth = {
    getSession: jest
      .fn()
      .mockResolvedValue(
        sessionUserId ? { user: { id: sessionUserId } } : null,
      ),
  };

  const service = new DownloadsService(
    db as unknown as DatabaseService,
    auth as unknown as AuthService,
  );

  return { service, db, auth };
}

async function flushAsync(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
}

describe("DownloadsService concurrency and authorization", () => {
  beforeEach(() => {
    mockedOpenPage.mockReset();
  });

  it("rejects with 401 when there is no session", async () => {
    const { service, db } = createService({ sessionUserId: null });
    const res = createMockResponse();

    await expect(service.downloadChapter({}, "ch-1", res)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(db.chapter.findUnique).not.toHaveBeenCalled();
  });

  it("rejects with 403 when downloadsEnabled is false", async () => {
    const base = makeChapter();
    const { service } = createService({
      chapter: makeChapter({
        work: { ...base.work, downloadsEnabled: false },
      }),
    });
    const res = createMockResponse();

    await expect(service.downloadChapter({}, "ch-1", res)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it.each(["DRAFT", "WITHDRAWN"])(
    "rejects with 404 when the work status is %s",
    async (status) => {
      const base = makeChapter();
      const { service } = createService({
        chapter: makeChapter({
          work: { ...base.work, status },
        }),
      });
      const res = createMockResponse();

      await expect(service.downloadChapter({}, "ch-1", res)).rejects.toThrow(
        NotFoundException,
      );
    },
  );

  it("enforces the default per-user limit of 2 simultaneous downloads", async () => {
    const stream1 = new PassThrough();
    const stream2 = new PassThrough();
    const stream3 = new PassThrough();
    mockedOpenPage
      .mockResolvedValueOnce(new StreamableFile(stream1))
      .mockResolvedValueOnce(new StreamableFile(stream2))
      .mockResolvedValueOnce(new StreamableFile(stream3));

    const { service } = createService();
    const res1 = createMockResponse();
    const res2 = createMockResponse();
    const res3 = createMockResponse();

    const dl1 = service.downloadChapter({}, "ch-1", res1);
    const dl2 = service.downloadChapter({}, "ch-1", res2);
    await flushAsync();

    let caughtError: unknown;
    try {
      await service.downloadChapter({}, "ch-1", res3);
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(HttpException);
    expect((caughtError as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(mockedOpenPage).toHaveBeenCalledTimes(2);

    stream1.end(Buffer.from("page-1"));
    stream2.end(Buffer.from("page-2"));
    await Promise.all([dl1, dl2]);

    expect(res1.writableEnded).toBe(true);
    expect(res2.writableEnded).toBe(true);
  });

  it("releases a slot after an in-flight download finishes", async () => {
    const stream1 = new PassThrough();
    const stream2 = new PassThrough();
    const stream3 = new PassThrough();
    mockedOpenPage
      .mockResolvedValueOnce(new StreamableFile(stream1))
      .mockResolvedValueOnce(new StreamableFile(stream2))
      .mockResolvedValueOnce(new StreamableFile(stream3));

    const { service } = createService();
    const res1 = createMockResponse();
    const res2 = createMockResponse();
    const res3 = createMockResponse();

    const dl1 = service.downloadChapter({}, "ch-1", res1);
    const dl2 = service.downloadChapter({}, "ch-1", res2);
    await flushAsync();

    stream1.end(Buffer.from("page-1"));
    await dl1;
    expect(res1.writableEnded).toBe(true);

    const dl3 = service.downloadChapter({}, "ch-1", res3);
    await flushAsync();

    stream2.end(Buffer.from("page-2"));
    stream3.end(Buffer.from("page-3"));
    await Promise.all([dl2, dl3]);

    expect(res2.writableEnded).toBe(true);
    expect(res3.writableEnded).toBe(true);
    expect(res3.statusCode).toBe(200);
  });

  it("releases a slot when the client aborts mid-download", async () => {
    const stream1 = new PassThrough();
    const stream2 = new PassThrough();
    const stream3 = new PassThrough();
    mockedOpenPage
      .mockResolvedValueOnce(new StreamableFile(stream1))
      .mockResolvedValueOnce(new StreamableFile(stream2))
      .mockResolvedValueOnce(new StreamableFile(stream3));

    const { service } = createService();
    const res1 = createMockResponse();
    const res2 = createMockResponse();
    const res3 = createMockResponse();

    const dl1 = service.downloadChapter({}, "ch-1", res1);
    const dl2 = service.downloadChapter({}, "ch-1", res2);
    await flushAsync();

    res1.abortClient();
    await dl1;
    expect(stream1.destroyed).toBe(true);

    const dl3 = service.downloadChapter({}, "ch-1", res3);
    await flushAsync();

    stream2.end(Buffer.from("page-2"));
    stream3.end(Buffer.from("page-3"));
    await Promise.all([dl2, dl3]);

    expect(res2.writableEnded).toBe(true);
    expect(res3.writableEnded).toBe(true);
  });

  it("releases a slot when openPage fails midway through a multi-page chapter", async () => {
    const page1First = new PassThrough();
    const page1Second = new PassThrough();
    const recoveryStream = new PassThrough();

    mockedOpenPage
      .mockResolvedValueOnce(new StreamableFile(page1First))
      .mockRejectedValueOnce(new Error("Fallo de almacenamiento"))
      .mockResolvedValueOnce(new StreamableFile(page1Second))
      .mockResolvedValueOnce(new StreamableFile(recoveryStream));

    const base = makeChapter();
    const { service, db } = createService({
      chapter: makeChapter({
        currentRevision: {
          ...base.currentRevision!,
          pageCount: 2,
          pages: [
            { objectKey: "pages/001.webp" },
            { objectKey: "pages/002.webp" },
          ],
        },
      }),
    });

    const resFail = createMockResponse();
    const dlFail = service.downloadChapter({}, "ch-1", resFail);
    await flushAsync();

    page1First.end(Buffer.from("page-1-data"));
    await dlFail;

    expect(resFail.destroyed).toBe(true);
    expect(db.auditEvent.create).not.toHaveBeenCalled();

    // Verify no slot leaked: the same user can still run 2 concurrent downloads.
    const resOk1 = createMockResponse();
    const resOk2 = createMockResponse();
    const singlePageChapter = makeChapter();
    db.chapter.findUnique.mockResolvedValue(singlePageChapter);

    const dlOk1 = service.downloadChapter({}, "ch-1", resOk1);
    const dlOk2 = service.downloadChapter({}, "ch-1", resOk2);
    await flushAsync();

    page1Second.end(Buffer.from("ok-1"));
    recoveryStream.end(Buffer.from("ok-2"));
    await Promise.all([dlOk1, dlOk2]);

    expect(resOk1.writableEnded).toBe(true);
    expect(resOk2.writableEnded).toBe(true);
    expect(db.auditEvent.create).toHaveBeenCalledTimes(2);
  });

  it("downloadWork rejects with 401 when there is no session", async () => {
    const { service, db } = createService({ sessionUserId: null });
    const res = createMockResponse();

    await expect(service.downloadWork({}, "work-1", res)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(db.work.findUnique).not.toHaveBeenCalled();
  });

  it("downloadWork rejects with 403 when downloadsEnabled is false", async () => {
    const { service } = createService({
      work: makeWork({ downloadsEnabled: false }),
    });
    const res = createMockResponse();

    await expect(service.downloadWork({}, "work-1", res)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("downloadWork allows ADMIN when downloadsEnabled is false", async () => {
    const stream1 = new PassThrough();
    const stream2 = new PassThrough();
    mockedOpenPage
      .mockResolvedValueOnce(new StreamableFile(stream1))
      .mockResolvedValueOnce(new StreamableFile(stream2));
    const { service } = createService({
      work: makeWork({ downloadsEnabled: false }),
      roles: ["ADMIN"],
    });
    const res = createMockResponse();
    const promise = service.downloadWork({}, "work-1", res);
    await flushAsync();
    stream1.end(Buffer.from("a"));
    await flushAsync();
    stream2.end(Buffer.from("b"));
    await promise;
    expect(res.writableEnded).toBe(true);
  });

  it("downloadChapter allows assigned PUBLISHER when downloadsEnabled is false", async () => {
    const stream = new PassThrough();
    mockedOpenPage.mockResolvedValueOnce(new StreamableFile(stream));
    const base = makeChapter();
    const { service } = createService({
      chapter: makeChapter({
        work: { ...base.work, downloadsEnabled: false },
      }),
      roles: ["PUBLISHER"],
      assigned: true,
    });
    const res = createMockResponse();
    const promise = service.downloadChapter({}, "ch-1", res);
    await flushAsync();
    stream.end(Buffer.from("a"));
    await promise;
    expect(res.writableEnded).toBe(true);
  });

  it("downloadWork streams a complete work ZIP with chapter folders and logs WORK_DOWNLOADED", async () => {
    const stream1 = new PassThrough();
    const stream2 = new PassThrough();
    mockedOpenPage
      .mockResolvedValueOnce(new StreamableFile(stream1))
      .mockResolvedValueOnce(new StreamableFile(stream2));

    const { service, db } = createService();
    const res = createMockResponse();

    const dl = service.downloadWork({}, "work-1", res);
    await flushAsync();

    stream1.end(Buffer.from("ch1-page1"));
    await flushAsync();
    stream2.end(Buffer.from("ch2-page1"));
    await dl;

    expect(res.statusCode).toBe(200);
    expect(res.writableEnded).toBe(true);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="mi-obra-completa.zip"',
    );

    const zipBuffer = Buffer.concat(res.chunks);
    expect(zipBuffer.includes(Buffer.from("cap-1/001.webp", "utf8"))).toBe(
      true,
    );
    expect(zipBuffer.includes(Buffer.from("cap-2/001.webp", "utf8"))).toBe(
      true,
    );

    expect(db.auditEvent.create).toHaveBeenCalledTimes(1);
    expect(db.auditEvent.create).toHaveBeenCalledWith({
      data: {
        actorId: "user-1",
        action: "WORK_DOWNLOADED",
        subjectType: "Work",
        subjectId: "work-1",
        metadata: {
          chapterCount: 2,
          pageCount: 2,
        },
      },
    });
  });
});
