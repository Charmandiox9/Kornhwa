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
import { LibraryService, ReqWithHeaders } from "./library.service";

@Controller("library")
export class LibraryController {
  constructor(private readonly service: LibraryService) {}

  @Get("collection")
  @Header("Cache-Control", "no-store")
  async listCollection(@Req() req: ReqWithHeaders) {
    return this.service.listCollection(req);
  }

  @Get("works/:workId")
  @Header("Cache-Control", "no-store")
  async workState(@Req() req: ReqWithHeaders, @Param("workId") workId: string) {
    return this.service.workState(req, workId);
  }

  @Put("collection/:workId")
  @Header("Cache-Control", "no-store")
  async upsertCollection(
    @Req() req: ReqWithHeaders,
    @Param("workId") workId: string,
    @Body() body: UpsertCollectionDto,
  ) {
    return this.service.upsertCollection(req, workId, body);
  }

  @Delete("collection/:workId")
  @Header("Cache-Control", "no-store")
  async removeCollection(
    @Req() req: ReqWithHeaders,
    @Param("workId") workId: string,
  ) {
    return this.service.removeCollection(req, workId);
  }

  @Put("progress/:workId")
  @Header("Cache-Control", "no-store")
  async updateProgress(
    @Req() req: ReqWithHeaders,
    @Param("workId") workId: string,
    @Body()
    body: UpdateProgressDto,
  ) {
    return this.service.updateProgress(req, workId, body);
  }

  @Post("read/:chapterId")
  @Header("Cache-Control", "no-store")
  async markRead(
    @Req() req: ReqWithHeaders,
    @Param("chapterId") chapterId: string,
  ) {
    return this.service.markRead(req, chapterId);
  }

  @Delete("read/:chapterId")
  @Header("Cache-Control", "no-store")
  async unmarkRead(
    @Req() req: ReqWithHeaders,
    @Param("chapterId") chapterId: string,
  ) {
    return this.service.unmarkRead(req, chapterId);
  }
}
