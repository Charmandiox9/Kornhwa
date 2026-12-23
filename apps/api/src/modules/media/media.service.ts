import {
  Injectable,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { openPage } from "../../infrastructure/storage/object-storage";
import { openCover } from "../../infrastructure/storage/covers";

const PUBLIC_COVER_CACHE_CONTROL =
  "public, max-age=3600, stale-while-revalidate=86400";
const PUBLIC_PAGE_CACHE_CONTROL =
  "public, max-age=600, stale-while-revalidate=86400";

export function computeMediaEtag(key: string): string {
  const hash = createHash("sha256").update(key).digest("hex");
  return `"${hash.slice(0, 16)}"`;
}

export function ifNoneMatchMatches(
  req: IncomingMessage,
  etag: string,
): boolean {
  const raw = req.headers?.["if-none-match"];
  if (!raw) return false;
  const headerValue = Array.isArray(raw) ? raw.join(",") : raw;
  const target = etag.replace(/^W\//, "").trim();
  return headerValue.split(",").some((part) => {
    const candidate = part.trim();
    if (!candidate) return false;
    if (candidate === "*") return true;
    return candidate.replace(/^W\//, "") === target;
  });
}

@Injectable()
export class MediaService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  private async published(id: string) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) return null;
    const page = await this.db.page.findUnique({
      where: { id },
      select: {
        objectKey: true,
        mimeType: true,
        revisionId: true,
        revision: {
          select: {
            chapter: {
              select: {
                currentRevisionId: true,
                status: true,
                work: { select: { status: true } },
              },
            },
          },
        },
      },
    });
    const chapter = page?.revision.chapter;
    if (
      !page ||
      !chapter ||
      chapter.status !== "PUBLISHED" ||
      chapter.currentRevisionId !== page.revisionId ||
      ["DRAFT", "WITHDRAWN"].includes(chapter.work.status) ||
      page.mimeType !== "image/webp"
    )
      return null;
    return page;
  }

  async access(id: string) {
    if (!(await this.published(id))) throw new ForbiddenException();
    return { allowed: true };
  }

  private async canPreviewWork(req: IncomingMessage, workId: string) {
    const session = await this.auth.getSession(req.headers);
    if (!session) return false;
    const roles = await this.db.userRole.findMany({
      where: { userId: session.user.id },
      select: { role: true },
    });
    if (roles.some((r) => r.role === "ADMIN")) return true;
    if (!roles.some((r) => r.role === "PUBLISHER")) return false;
    const assignment = await this.db.workAssignment.findUnique({
      where: { workId_userId: { workId, userId: session.user.id } },
      select: { workId: true },
    });
    return Boolean(assignment);
  }

  async cover(workId: string, req: IncomingMessage, res: ServerResponse) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(workId)) {
      throw new NotFoundException();
    }
    const work = await this.db.work.findUnique({
      where: { id: workId },
      select: { status: true, coverObjectKey: true },
    });
    if (!work || !work.coverObjectKey) {
      throw new NotFoundException();
    }
    const isPrivateWork = ["DRAFT", "WITHDRAWN"].includes(work.status);
    if (isPrivateWork) {
      if (!(await this.canPreviewWork(req, workId))) {
        throw new NotFoundException();
      }
      res.setHeader("Cache-Control", "private, no-store");
    } else {
      res.setHeader("Cache-Control", PUBLIC_COVER_CACHE_CONTROL);
      const etag = computeMediaEtag(work.coverObjectKey);
      res.setHeader("ETag", etag);
      if (ifNoneMatchMatches(req, etag)) {
        res.statusCode = 304;
        res.end();
        return;
      }
    }
    return openCover(work.coverObjectKey);
  }

  async chapterCover(
    chapterId: string,
    req: IncomingMessage,
    res: ServerResponse,
  ) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(chapterId)) {
      throw new NotFoundException();
    }
    const chapter = await this.db.chapter.findUnique({
      where: { id: chapterId },
      select: {
        status: true,
        coverObjectKey: true,
        workId: true,
        work: { select: { status: true } },
      },
    });
    if (!chapter || !chapter.coverObjectKey) {
      throw new NotFoundException();
    }
    const isPublic =
      chapter.status === "PUBLISHED" &&
      !["DRAFT", "WITHDRAWN"].includes(chapter.work.status);
    if (!isPublic) {
      if (!(await this.canPreviewWork(req, chapter.workId))) {
        throw new NotFoundException();
      }
      res.setHeader("Cache-Control", "private, no-store");
    } else {
      res.setHeader("Cache-Control", PUBLIC_COVER_CACHE_CONTROL);
      const etag = computeMediaEtag(chapter.coverObjectKey);
      res.setHeader("ETag", etag);
      if (ifNoneMatchMatches(req, etag)) {
        res.statusCode = 304;
        res.end();
        return;
      }
    }
    return openCover(chapter.coverObjectKey);
  }

  async thumbnail(id: string, req?: IncomingMessage, res?: ServerResponse) {
    const page = await this.published(id);
    if (!page) throw new NotFoundException();
    res?.setHeader("Cache-Control", PUBLIC_PAGE_CACHE_CONTROL);
    const thumbKey = `${page.objectKey}.thumb.webp`;
    const etag = computeMediaEtag(thumbKey);
    res?.setHeader("ETag", etag);
    if (req && res && ifNoneMatchMatches(req, etag)) {
      res.statusCode = 304;
      res.end();
      return;
    }
    try {
      return await openPage(thumbKey);
    } catch (error) {
      if (error instanceof NotFoundException) {
        return openPage(page.objectKey);
      }
      throw error;
    }
  }

  async get(id: string, req?: IncomingMessage, res?: ServerResponse) {
    const page = await this.published(id);
    if (!page) throw new NotFoundException();
    res?.setHeader("Cache-Control", PUBLIC_PAGE_CACHE_CONTROL);
    const etag = computeMediaEtag(page.objectKey);
    res?.setHeader("ETag", etag);
    if (req && res && ifNoneMatchMatches(req, etag)) {
      res.statusCode = 304;
      res.end();
      return;
    }
    return openPage(page.objectKey);
  }
}
