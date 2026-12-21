import type { IncomingMessage } from "node:http";
import { UpsertCollectionDto, UpdateProgressDto } from "./library.dto";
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
import { LibraryService } from "./library.service";

@Controller("library")
export class LibraryController {
  constructor(private readonly service: LibraryService) {}

  @Get("collection")
  @Header("Cache-Control", "no-store")
  async listCollection(@Req() req: IncomingMessage) {
    return this.service.listCollection(req);
  }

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

  @Put("collection/:workId")
  @Header("Cache-Control", "no-store")
  async upsertCollection(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
    @Body() body: UpsertCollectionDto,
  ) {
    return this.service.upsertCollection(req, workId, body);
  }

  @Delete("collection/:workId")
  @Header("Cache-Control", "no-store")
  async removeCollection(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
  ) {
    return this.service.removeCollection(req, workId);
  }

  @Put("progress/:workId")
  @Header("Cache-Control", "no-store")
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
}
