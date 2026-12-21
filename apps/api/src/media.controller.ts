import {
  Controller,
  Get,
  Param,
  Header,
  Req,
  Res,
  ForbiddenException,
  StreamableFile,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { auth } from "./auth";
import { DatabaseService } from "./database.service";
import { openCover } from "./studio-storage";

@Controller("media")
export class MediaController {
  constructor(private readonly db: DatabaseService) {}
  private client?: S3Client;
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

  @Get("access/:id")
  @Header("Cache-Control", "no-store")
  async access(@Param("id") id: string) {
    if (!(await this.published(id))) throw new ForbiddenException();
    return { allowed: true };
  }

  private async canPreviewWork(req: IncomingMessage, workId: string) {
    const requestHeaders = new globalThis.Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value !== undefined) {
        requestHeaders.set(
          key,
          Array.isArray(value) ? value.join(", ") : value,
        );
      }
    }
    const session = await auth.api.getSession({ headers: requestHeaders });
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

  @Get("covers/:workId")
  @Header("X-Content-Type-Options", "nosniff")
  async cover(
    @Param("workId") workId: string,
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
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

  @Get("pages/:id")
  @Header("X-Content-Type-Options", "nosniff")
  @Header("Cache-Control", "private, no-cache")
  async get(@Param("id") id: string) {
    const page = await this.published(id);
    if (!page) throw new NotFoundException();
    const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY } =
      process.env;
    if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY || !S3_SECRET_KEY)
      throw new ServiceUnavailableException();
    this.client ??= new S3Client({
      endpoint: S3_ENDPOINT,
      region: "us-east-1",
      forcePathStyle: true,
      credentials: {
        accessKeyId: S3_ACCESS_KEY,
        secretAccessKey: S3_SECRET_KEY,
      },
    });
    try {
      const { Body, ContentLength } = await this.client.send(
        new GetObjectCommand({ Bucket: S3_BUCKET, Key: page.objectKey }),
      );
      if (!(Body instanceof Readable)) throw new Error("Objeto sin contenido");
      return new StreamableFile(Body, {
        type: "image/webp",
        length: ContentLength,
      });
    } catch (error) {
      if ((error as { name?: string }).name === "NoSuchKey")
        throw new NotFoundException();
      throw new ServiceUnavailableException();
    }
  }
}
