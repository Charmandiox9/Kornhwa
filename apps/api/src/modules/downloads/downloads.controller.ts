import { Controller, Get, Headers, Param, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { DownloadsService } from "./downloads.service";

@Controller("downloads")
export class DownloadsController {
  constructor(private readonly service: DownloadsService) {}

  @Get("chapters/:chapterId")
  async downloadChapter(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("chapterId") chapterId: string,
    @Res() res: ServerResponse,
  ): Promise<void> {
    return this.service.downloadChapter(headers, chapterId, res);
  }
}
