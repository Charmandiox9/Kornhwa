import { NotFoundException, StreamableFile } from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { AuthService } from "../auth/auth.service";
import type { DatabaseService } from "../../infrastructure/database/database.service";
import { openPage } from "../../infrastructure/storage/object-storage";
import { openCover } from "../../infrastructure/storage/covers";
import {
  MediaService,
  computeMediaEtag,
  ifNoneMatchMatches,
} from "./media.service";

jest.mock("../auth/auth.service", () => ({
  AuthService: class AuthService {},
}));

jest.mock("../../infrastructure/database/database.service", () => ({
  DatabaseService: class DatabaseService {},
}));

jest.mock("../../infrastructure/storage/object-storage", () => ({
  openPage: jest.fn(),
}));

jest.mock("../../infrastructure/storage/covers", () => ({
  openCover: jest.fn(),
}));

const mockedOpenPage = jest.mocked(openPage);
const mockedOpenCover = jest.mocked(openCover);

function createMockReq(headers: Record<string, string | string[]> = {}) {
  return { headers } as unknown as IncomingMessage;
}

function createMockRes() {
  const headers = new Map<string, string>();
  const res = {
    statusCode: 200,
    setHeader: jest.fn((name: string, value: string) => {
      headers.set(name.toLowerCase(), value);
    }),
    end: jest.fn(),
    getHeader: (name: string) => headers.get(name.toLowerCase()),
  };
  return res as unknown as ServerResponse & {
    statusCode: number;
    setHeader: jest.Mock;
    end: jest.Mock;
    getHeader: (name: string) => string | undefined;
  };
}

function createStreamableFile(content = "webp-data") {
  return new StreamableFile(Readable.from([Buffer.from(content)]), {
    type: "image/webp",
  });
}

function createService() {
  const db = {
    page: { findUnique: jest.fn() },
    work: { findUnique: jest.fn() },
    chapter: { findUnique: jest.fn() },
    userRole: { findMany: jest.fn() },
    workAssignment: { findUnique: jest.fn() },
  };
  const auth = {
    getSession: jest.fn(),
  };
  const service = new MediaService(
    db as unknown as DatabaseService,
    auth as unknown as AuthService,
  );
  return { service, db, auth };
}

const publishedPage = {
  objectKey: "pages/work-1/rev-1/page-1.webp",
  mimeType: "image/webp",
  revisionId: "rev-1",
  revision: {
    chapter: {
      currentRevisionId: "rev-1",
      status: "PUBLISHED",
      work: { status: "ONGOING" },
    },
  },
};

describe("MediaService phase 26 caching and thumbnails", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("computeMediaEtag / ifNoneMatchMatches", () => {
    it("computes deterministic quoted short SHA-256 ETags", () => {
      const etag = computeMediaEtag("pages/a.webp");
      expect(etag).toMatch(/^"[0-9a-f]{16}"$/);
      expect(computeMediaEtag("pages/a.webp")).toBe(etag);
      expect(computeMediaEtag("pages/b.webp")).not.toBe(etag);
    });

    it("supports exact match, weak W/ prefix, comma-separated lists, and wildcard", () => {
      const etag = computeMediaEtag("pages/a.webp");
      expect(
        ifNoneMatchMatches(createMockReq({ "if-none-match": etag }), etag),
      ).toBe(true);
      expect(
        ifNoneMatchMatches(
          createMockReq({ "if-none-match": `W/${etag}` }),
          etag,
        ),
      ).toBe(true);
      expect(
        ifNoneMatchMatches(
          createMockReq({ "if-none-match": `"other", W/${etag}, "another"` }),
          etag,
        ),
      ).toBe(true);
      expect(
        ifNoneMatchMatches(createMockReq({ "if-none-match": "*" }), etag),
      ).toBe(true);
      expect(
        ifNoneMatchMatches(createMockReq({ "if-none-match": '"other"' }), etag),
      ).toBe(false);
      expect(ifNoneMatchMatches(createMockReq(), etag)).toBe(false);
    });
  });

  describe("get", () => {
    it("returns stream and sets ETag when If-None-Match is absent", async () => {
      const { service, db } = createService();
      db.page.findUnique.mockResolvedValue(publishedPage);
      const stream = createStreamableFile();
      mockedOpenPage.mockResolvedValue(stream);

      const req = createMockReq();
      const res = createMockRes();
      const result = await service.get("page-1", req, res);

      expect(result).toBe(stream);
      expect(res.getHeader("cache-control")).toBe(
        "public, max-age=600, stale-while-revalidate=86400",
      );
      expect(res.getHeader("etag")).toBe(
        computeMediaEtag(publishedPage.objectKey),
      );
      expect(res.statusCode).toBe(200);
      expect(res.end).not.toHaveBeenCalled();
      expect(mockedOpenPage).toHaveBeenCalledWith(publishedPage.objectKey);
    });

    it("returns 304 and skips openPage for matching weak or listed If-None-Match", async () => {
      const { service, db } = createService();
      db.page.findUnique.mockResolvedValue(publishedPage);
      const etag = computeMediaEtag(publishedPage.objectKey);

      for (const header of [etag, `W/${etag}`, `"deadbeef", W/${etag}`]) {
        const req = createMockReq({ "if-none-match": header });
        const res = createMockRes();
        const result = await service.get("page-1", req, res);

        expect(result).toBeUndefined();
        expect(res.statusCode).toBe(304);
        expect(res.getHeader("cache-control")).toBe(
          "public, max-age=600, stale-while-revalidate=86400",
        );
        expect(res.getHeader("etag")).toBe(etag);
        expect(res.end).toHaveBeenCalledTimes(1);
      }

      expect(mockedOpenPage).not.toHaveBeenCalled();
    });

    it("throws NotFoundException when page is not published", async () => {
      const { service, db } = createService();
      db.page.findUnique.mockResolvedValue(null);

      await expect(
        service.get("page-1", createMockReq(), createMockRes()),
      ).rejects.toThrow(NotFoundException);
      expect(mockedOpenPage).not.toHaveBeenCalled();
    });
  });

  describe("thumbnail", () => {
    it("opens .thumb.webp and sets ETag", async () => {
      const { service, db } = createService();
      db.page.findUnique.mockResolvedValue(publishedPage);
      const stream = createStreamableFile("thumb");
      mockedOpenPage.mockResolvedValue(stream);

      const thumbKey = `${publishedPage.objectKey}.thumb.webp`;
      const req = createMockReq();
      const res = createMockRes();
      const result = await service.thumbnail("page-1", req, res);

      expect(result).toBe(stream);
      expect(res.getHeader("cache-control")).toBe(
        "public, max-age=600, stale-while-revalidate=86400",
      );
      expect(res.getHeader("etag")).toBe(computeMediaEtag(thumbKey));
      expect(mockedOpenPage).toHaveBeenCalledWith(thumbKey);
    });

    it("returns 304 and skips openPage when thumbnail ETag matches", async () => {
      const { service, db } = createService();
      db.page.findUnique.mockResolvedValue(publishedPage);
      const thumbKey = `${publishedPage.objectKey}.thumb.webp`;
      const etag = computeMediaEtag(thumbKey);

      const req = createMockReq({ "if-none-match": `W/${etag}` });
      const res = createMockRes();
      const result = await service.thumbnail("page-1", req, res);

      expect(result).toBeUndefined();
      expect(res.statusCode).toBe(304);
      expect(res.getHeader("cache-control")).toBe(
        "public, max-age=600, stale-while-revalidate=86400",
      );
      expect(res.getHeader("etag")).toBe(etag);
      expect(res.end).toHaveBeenCalledTimes(1);
      expect(mockedOpenPage).not.toHaveBeenCalled();
    });

    it("falls back to original objectKey when .thumb.webp is missing", async () => {
      const { service, db } = createService();
      db.page.findUnique.mockResolvedValue(publishedPage);
      const fallbackStream = createStreamableFile("full");
      const thumbKey = `${publishedPage.objectKey}.thumb.webp`;

      mockedOpenPage
        .mockRejectedValueOnce(
          new NotFoundException("La página no está disponible."),
        )
        .mockResolvedValueOnce(fallbackStream);

      const req = createMockReq();
      const res = createMockRes();
      const result = await service.thumbnail("page-1", req, res);

      expect(result).toBe(fallbackStream);
      expect(mockedOpenPage).toHaveBeenNthCalledWith(1, thumbKey);
      expect(mockedOpenPage).toHaveBeenNthCalledWith(
        2,
        publishedPage.objectKey,
      );
    });
  });

  describe("cover", () => {
    it("sets stale-while-revalidate and ETag for public work and returns 304 without openCover", async () => {
      const { service, db } = createService();
      const coverKey = "covers/work-1/cover.webp";
      db.work.findUnique.mockResolvedValue({
        status: "ONGOING",
        coverObjectKey: coverKey,
      });
      const etag = computeMediaEtag(coverKey);

      const reqMiss = createMockReq();
      const resMiss = createMockRes();
      const stream = createStreamableFile("cover");
      mockedOpenCover.mockResolvedValue(stream);

      const resultMiss = await service.cover("work-1", reqMiss, resMiss);
      expect(resultMiss).toBe(stream);
      expect(resMiss.getHeader("cache-control")).toBe(
        "public, max-age=3600, stale-while-revalidate=86400",
      );
      expect(resMiss.getHeader("etag")).toBe(etag);
      expect(mockedOpenCover).toHaveBeenCalledTimes(1);

      mockedOpenCover.mockClear();
      const reqHit = createMockReq({ "if-none-match": etag });
      const resHit = createMockRes();
      const resultHit = await service.cover("work-1", reqHit, resHit);

      expect(resultHit).toBeUndefined();
      expect(resHit.statusCode).toBe(304);
      expect(resHit.getHeader("cache-control")).toBe(
        "public, max-age=3600, stale-while-revalidate=86400",
      );
      expect(resHit.getHeader("etag")).toBe(etag);
      expect(resHit.end).toHaveBeenCalledTimes(1);
      expect(mockedOpenCover).not.toHaveBeenCalled();
    });

    it("keeps private, no-store and omits ETag/304 for private work", async () => {
      const { service, db, auth } = createService();
      const coverKey = "covers/work-draft/cover.webp";
      db.work.findUnique.mockResolvedValue({
        status: "DRAFT",
        coverObjectKey: coverKey,
      });
      auth.getSession.mockResolvedValue({ user: { id: "admin-1" } });
      db.userRole.findMany.mockResolvedValue([{ role: "ADMIN" }]);
      const stream = createStreamableFile("private-cover");
      mockedOpenCover.mockResolvedValue(stream);

      const req = createMockReq({ "if-none-match": "*" });
      const res = createMockRes();
      const result = await service.cover("work-draft", req, res);

      expect(result).toBe(stream);
      expect(res.statusCode).toBe(200);
      expect(res.getHeader("cache-control")).toBe("private, no-store");
      expect(res.getHeader("etag")).toBeUndefined();
      expect(res.end).not.toHaveBeenCalled();
      expect(mockedOpenCover).toHaveBeenCalledWith(coverKey);
    });
  });

  describe("chapterCover", () => {
    it("sets stale-while-revalidate and ETag for public chapter and returns 304 without openCover", async () => {
      const { service, db } = createService();
      const coverKey = "covers/chapters/ch-1/cover.webp";
      db.chapter.findUnique.mockResolvedValue({
        status: "PUBLISHED",
        coverObjectKey: coverKey,
        workId: "work-1",
        work: { status: "ONGOING" },
      });
      const etag = computeMediaEtag(coverKey);

      const reqHit = createMockReq({ "if-none-match": `W/${etag}` });
      const resHit = createMockRes();
      const resultHit = await service.chapterCover("ch-1", reqHit, resHit);

      expect(resultHit).toBeUndefined();
      expect(resHit.statusCode).toBe(304);
      expect(resHit.getHeader("cache-control")).toBe(
        "public, max-age=3600, stale-while-revalidate=86400",
      );
      expect(resHit.getHeader("etag")).toBe(etag);
      expect(resHit.end).toHaveBeenCalledTimes(1);
      expect(mockedOpenCover).not.toHaveBeenCalled();
    });

    it("keeps private, no-store and omits ETag/304 for unpublished chapter", async () => {
      const { service, db, auth } = createService();
      const coverKey = "covers/chapters/ch-draft/cover.webp";
      db.chapter.findUnique.mockResolvedValue({
        status: "DRAFT",
        coverObjectKey: coverKey,
        workId: "work-1",
        work: { status: "ONGOING" },
      });
      auth.getSession.mockResolvedValue({ user: { id: "admin-1" } });
      db.userRole.findMany.mockResolvedValue([{ role: "ADMIN" }]);
      const stream = createStreamableFile("private-ch-cover");
      mockedOpenCover.mockResolvedValue(stream);

      const req = createMockReq({ "if-none-match": "*" });
      const res = createMockRes();
      const result = await service.chapterCover("ch-draft", req, res);

      expect(result).toBe(stream);
      expect(res.statusCode).toBe(200);
      expect(res.getHeader("cache-control")).toBe("private, no-store");
      expect(res.getHeader("etag")).toBeUndefined();
      expect(res.end).not.toHaveBeenCalled();
      expect(mockedOpenCover).toHaveBeenCalledWith(coverKey);
    });
  });
});
