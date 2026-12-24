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
import { ApiBody, ApiTags } from "@nestjs/swagger";
import type { IncomingMessage } from "node:http";
import { MultiSourceImportService } from "./multi-source-import.service";

@ApiTags("Importación de obras")
@Controller("studio/imports")
export class MultiSourceImportController {
  constructor(private readonly importService: MultiSourceImportService) {}

  @Get("search")
  @Header("Cache-Control", "private, no-store")
  search(
    @Req() req: IncomingMessage,
    @Query("q") q?: string,
    @Query("page") page?: string,
    @Query("sources") sources?: string,
  ) {
    return this.importService.search(req, q, page, sources);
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

  @Get(":source/image")
  @Header("Cache-Control", "private, max-age=3600")
  async image(
    @Req() req: IncomingMessage,
    @Param("source") source: string,
    @Query("url") url?: string,
  ) {
    const { bytes, mimeType } = await this.importService.image(
      req,
      source,
      url,
    );
    return new StreamableFile(bytes, {
      type: mimeType,
      length: bytes.length,
    });
  }

  @Get(":source/works/:id")
  @Header("Cache-Control", "private, no-store")
  preview(
    @Req() req: IncomingMessage,
    @Param("source") source: string,
    @Param("id") id: string,
  ) {
    return this.importService.preview(req, source, id);
  }

  @Post(":source")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        sourceId: "solo_leveling",
        chapterNumbers: ["1", "2", "3"],
      },
    },
  })
  importWork(
    @Req() req: IncomingMessage,
    @Param("source") source: string,
    @Body() body: unknown,
  ) {
    return this.importService.importWork(req, source, body);
  }
}
