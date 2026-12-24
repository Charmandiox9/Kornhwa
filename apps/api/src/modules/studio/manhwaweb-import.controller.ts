import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  StreamableFile,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { ManhwaWebImportService } from "./manhwaweb-import.service";

import { ApiBody, ApiTags } from "@nestjs/swagger";

@ApiTags("Importación ManhwaWeb")
@Controller("studio/imports/manhwaweb")
export class ManhwaWebImportController {
  constructor(private readonly importService: ManhwaWebImportService) {}

  @Get("search")
  @Header("Cache-Control", "private, no-store")
  search(
    @Req() req: IncomingMessage,
    @Query("q") q?: string,
    @Query("page") page?: string,
  ) {
    return this.importService.search(req, q, page);
  }

  @Get("image")
  @Header("Cache-Control", "private, max-age=3600")
  async image(@Req() req: IncomingMessage, @Query("url") url?: string) {
    const { bytes, mimeType } = await this.importService.image(req, url);
    return new StreamableFile(bytes, {
      type: mimeType,
      length: bytes.length,
    });
  }

  @Get("works/:id")
  @Header("Cache-Control", "private, no-store")
  preview(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.importService.preview(req, id);
  }

  @Post()
  @ApiBody({
    schema: {
      type: "object",
      example: {
        sourceId: "solo_leveling_1",
        chapters: ["1", "2", "3"],
      },
    },
  })
  importWork(@Req() req: IncomingMessage, @Body() body: unknown) {
    return this.importService.importWork(req, body);
  }

  @Post("refresh")
  @HttpCode(200)
  refresh(
    @Req() req: IncomingMessage,
    @Query("onlyOngoing") onlyOngoing?: string,
  ) {
    return this.importService.refresh(
      req,
      onlyOngoing === "1" || onlyOngoing === "true",
    );
  }

  @Get("chapters/:chapterId/compare")
  @Header("Cache-Control", "private, no-store")
  compareChapter(
    @Req() req: IncomingMessage,
    @Param("chapterId") chapterId: string,
  ) {
    return this.importService.compareChapter(req, chapterId);
  }

  @Post("chapters/:chapterId/apply-update")
  @HttpCode(202)
  applyChapterUpdate(
    @Req() req: IncomingMessage,
    @Param("chapterId") chapterId: string,
  ) {
    return this.importService.applyChapterUpdate(req, chapterId);
  }
}
