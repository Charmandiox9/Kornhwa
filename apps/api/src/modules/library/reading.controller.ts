import type { IncomingMessage } from "node:http";
import { UpdateProgressDto } from "./library.dto";
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import { ReadingService } from "./reading.service";
import { ApiBody, ApiTags } from "@nestjs/swagger";

@ApiTags("Biblioteca")
@Controller("library")
export class ReadingController {
  constructor(private readonly service: ReadingService) {}

  @Get("history")
  @Header("Cache-Control", "no-store")
  async listHistory(@Req() req: IncomingMessage) {
    return this.service.listHistory(req);
  }

  @Delete("history/:chapterId")
  @Header("Cache-Control", "no-store")
  async removeHistoryEntry(
    @Req() req: IncomingMessage,
    @Param("chapterId") chapterId: string,
  ) {
    return this.service.removeHistoryEntry(req, chapterId);
  }

  @Delete("history")
  @Header("Cache-Control", "no-store")
  async clearHistory(@Req() req: IncomingMessage) {
    return this.service.clearHistory(req);
  }

  @Get("state")
  @Header("Cache-Control", "no-store")
  async batchWorkStates(@Req() req: IncomingMessage) {
    return this.service.batchWorkStates(req);
  }

  @Get("works/:workId")
  @Header("Cache-Control", "no-store")
  async workState(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
  ) {
    return this.service.workState(req, workId);
  }

  @Put("progress/:workId")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        chapterId: "chapter_id_1",
        pageId: "page_id_5",
        position: 0.42,
        pageOffset: 0.15,
        version: 1,
      },
    },
  })
  async updateProgress(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
    @Body()
    body: UpdateProgressDto,
  ) {
    return this.service.updateProgress(req, workId, body);
  }

  @Post("read/:chapterId")
  @Header("Cache-Control", "no-store")
  async markRead(
    @Req() req: IncomingMessage,
    @Param("chapterId") chapterId: string,
  ) {
    return this.service.markRead(req, chapterId);
  }

  @Delete("read/:chapterId")
  @Header("Cache-Control", "no-store")
  async unmarkRead(
    @Req() req: IncomingMessage,
    @Param("chapterId") chapterId: string,
  ) {
    return this.service.unmarkRead(req, chapterId);
  }

  @Post("read-up-to/:chapterId")
  @Header("Cache-Control", "no-store")
  async markReadUpTo(
    @Req() req: IncomingMessage,
    @Param("chapterId") chapterId: string,
  ) {
    return this.service.markReadUpTo(req, chapterId);
  }
}
