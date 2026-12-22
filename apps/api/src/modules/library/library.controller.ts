import type { IncomingMessage } from "node:http";
import {
  BatchCollectionDto,
  ImportLibraryDto,
  PersonalListNameDto,
  UpsertCollectionDto,
  UpsertRatingDto,
  UpdateProgressDto,
} from "./library.dto";
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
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

  @Post("collection/batch")
  @Header("Cache-Control", "no-store")
  async batchCollection(
    @Req() req: IncomingMessage,
    @Body() body: BatchCollectionDto,
  ) {
    return this.service.batchCollection(req, body);
  }

  @Get("export")
  @Header("Cache-Control", "no-store")
  async exportLibrary(@Req() req: IncomingMessage) {
    return this.service.exportLibrary(req);
  }

  @Get("recommendations")
  @Header("Cache-Control", "no-store")
  async recommendations(@Req() req: IncomingMessage) {
    return this.service.recommendations(req);
  }

  @Post("import")
  @Header("Cache-Control", "no-store")
  async importLibrary(
    @Req() req: IncomingMessage,
    @Body() body: ImportLibraryDto,
  ) {
    return this.service.importLibrary(req, body);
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

  @Post("read-up-to/:chapterId")
  @Header("Cache-Control", "no-store")
  async markReadUpTo(
    @Req() req: IncomingMessage,
    @Param("chapterId") chapterId: string,
  ) {
    return this.service.markReadUpTo(req, chapterId);
  }

  @Get("organizer")
  @Header("Cache-Control", "no-store")
  async organizer(@Req() req: IncomingMessage) {
    return this.service.organizer(req);
  }

  @Get("favorites")
  @Header("Cache-Control", "no-store")
  async listFavorites(@Req() req: IncomingMessage) {
    return this.service.listFavorites(req);
  }

  @Put("favorites/:workId")
  @Header("Cache-Control", "no-store")
  async addFavorite(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
  ) {
    return this.service.addFavorite(req, workId);
  }

  @Delete("favorites/:workId")
  @Header("Cache-Control", "no-store")
  async removeFavorite(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
  ) {
    return this.service.removeFavorite(req, workId);
  }

  @Put("ratings/:workId")
  @Header("Cache-Control", "no-store")
  async upsertRating(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
    @Body() body: UpsertRatingDto,
  ) {
    return this.service.upsertRating(req, workId, body);
  }

  @Delete("ratings/:workId")
  @Header("Cache-Control", "no-store")
  async removeRating(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
  ) {
    return this.service.removeRating(req, workId);
  }

  @Get("lists")
  @Header("Cache-Control", "no-store")
  async listPersonalLists(@Req() req: IncomingMessage) {
    return this.service.listPersonalLists(req);
  }

  @Post("lists")
  @Header("Cache-Control", "no-store")
  async createPersonalList(
    @Req() req: IncomingMessage,
    @Body() body: PersonalListNameDto,
  ) {
    return this.service.createPersonalList(req, body);
  }

  @Patch("lists/:listId")
  @Header("Cache-Control", "no-store")
  async renamePersonalList(
    @Req() req: IncomingMessage,
    @Param("listId") listId: string,
    @Body() body: PersonalListNameDto,
  ) {
    return this.service.renamePersonalList(req, listId, body);
  }

  @Delete("lists/:listId")
  @Header("Cache-Control", "no-store")
  async deletePersonalList(
    @Req() req: IncomingMessage,
    @Param("listId") listId: string,
  ) {
    return this.service.deletePersonalList(req, listId);
  }

  @Get("lists/:listId/works")
  @Header("Cache-Control", "no-store")
  async listPersonalListWorks(
    @Req() req: IncomingMessage,
    @Param("listId") listId: string,
  ) {
    return this.service.listPersonalListWorks(req, listId);
  }

  @Put("lists/:listId/works/:workId")
  @Header("Cache-Control", "no-store")
  async addWorkToPersonalList(
    @Req() req: IncomingMessage,
    @Param("listId") listId: string,
    @Param("workId") workId: string,
  ) {
    return this.service.addWorkToPersonalList(req, listId, workId);
  }

  @Delete("lists/:listId/works/:workId")
  @Header("Cache-Control", "no-store")
  async removeWorkFromPersonalList(
    @Req() req: IncomingMessage,
    @Param("listId") listId: string,
    @Param("workId") workId: string,
  ) {
    return this.service.removeWorkFromPersonalList(req, listId, workId);
  }

  @Get("notifications")
  @Header("Cache-Control", "no-store")
  async listNotifications(@Req() req: IncomingMessage) {
    return this.service.listNotifications(req);
  }

  @Put("notifications/read-all")
  @Header("Cache-Control", "no-store")
  async markAllNotificationsRead(@Req() req: IncomingMessage) {
    return this.service.markAllNotificationsRead(req);
  }

  @Put("notifications/:chapterId/read")
  @Header("Cache-Control", "no-store")
  async markNotificationRead(
    @Req() req: IncomingMessage,
    @Param("chapterId") chapterId: string,
  ) {
    return this.service.markNotificationRead(req, chapterId);
  }
}
