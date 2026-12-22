import { Controller, Get, Param, Header, Req, Res } from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { MediaService } from "./media.service";

@Controller("media")
export class MediaController {
  constructor(private readonly service: MediaService) {}

  @Get("access/:id")
  @Header("Cache-Control", "no-store")
  async access(@Param("id") id: string) {
    return this.service.access(id);
  }

  @Get("covers/:workId")
  @Header("X-Content-Type-Options", "nosniff")
  async cover(
    @Param("workId") workId: string,
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    return this.service.cover(workId, req, res);
  }

  @Get("chapters/:chapterId/cover")
  @Header("X-Content-Type-Options", "nosniff")
  async chapterCover(
    @Param("chapterId") chapterId: string,
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    return this.service.chapterCover(chapterId, req, res);
  }

  @Get("pages/:id/thumbnail")
  @Header("X-Content-Type-Options", "nosniff")
  @Header("Cache-Control", "private, no-cache")
  async thumbnail(
    @Param("id") id: string,
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    return this.service.thumbnail(id, req, res);
  }

  @Get("pages/:id")
  @Header("X-Content-Type-Options", "nosniff")
  @Header("Cache-Control", "private, no-cache")
  async get(
    @Param("id") id: string,
    @Req() req: IncomingMessage,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    return this.service.get(id, req, res);
  }
}
