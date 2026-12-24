import { Controller, Get, Headers, Param, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { ServerResponse } from "node:http";
import { DownloadsService } from "./downloads.service";

@ApiTags("Descargas")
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

  @Get("works/:workId")
  async downloadWork(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("workId") workId: string,
    @Res() res: ServerResponse,
  ): Promise<void> {
    return this.service.downloadWork(headers, workId, res);
  }
}
