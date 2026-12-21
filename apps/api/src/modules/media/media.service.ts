import {
  Injectable,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AuthService } from "../auth/auth.service";
import { DatabaseService } from "../../infrastructure/database/database.service";
import { openPage } from "../../infrastructure/storage/object-storage";
import { openCover } from "../../infrastructure/storage/covers";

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
      res.setHeader("Cache-Control", "public, max-age=3600");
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
      res.setHeader("Cache-Control", "public, max-age=3600");
    }
    return openCover(chapter.coverObjectKey);
  }

  async get(id: string) {
    const page = await this.published(id);
    if (!page) throw new NotFoundException();
    return openPage(page.objectKey);
  }
}
