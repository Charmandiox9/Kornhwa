import type { IncomingMessage } from "node:http";
import { Controller, Get, Header, Param, Put, Req } from "@nestjs/common";
import { NotificationsService } from "./notifications.service";
import { ApiTags } from "@nestjs/swagger";

@ApiTags("Biblioteca")
@Controller("library")
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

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
