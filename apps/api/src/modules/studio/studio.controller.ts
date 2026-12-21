import {
  CreateWorkDto,
  UpdateWorkDto,
  CreateChapterDto,
  ReorderDto,
  PublishDto,
} from "./studio.dto";
import {
  Controller,
  HttpCode,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Body,
  Req,
  Query,
} from "@nestjs/common";
import { StudioService, ReqWithHeaders, StudioWorkDto } from "./studio.service";

@Controller("studio")
export class StudioController {
  constructor(private readonly service: StudioService) {}

  @Get("works")
  @Header("Cache-Control", "private, no-store")
  async works(@Req() req: ReqWithHeaders): Promise<unknown> {
    return this.service.works(req);
  }

  @Post("works")
  async createWork(
    @Req() req: ReqWithHeaders,
    @Body()
    b: CreateWorkDto,
  ) {
    return this.service.createWork(req, b);
  }

  @Patch("works/:id")
  async updateWork(
    @Req() req: ReqWithHeaders,
    @Param("id") id: string,
    @Body()
    b: UpdateWorkDto,
  ): Promise<StudioWorkDto> {
    return this.service.updateWork(req, id, b);
  }

  @Post("works/:id/cover")
  async uploadCover(@Req() req: ReqWithHeaders, @Param("id") id: string) {
    return this.service.uploadCover(req, id);
  }

  @Get("chapters/:id")
  @Header("Cache-Control", "no-store")
  async getChapter(@Req() req: ReqWithHeaders, @Param("id") id: string) {
    return this.service.getChapter(req, id);
  }

  @Post("works/:workId/chapters")
  async createChapter(
    @Req() req: ReqWithHeaders,
    @Param("workId") workId: string,
    @Body() b: CreateChapterDto,
  ) {
    return this.service.createChapter(req, workId, b);
  }

  @Post("chapters/:id/revisions")
  async revision(@Req() req: ReqWithHeaders, @Param("id") id: string) {
    return this.service.revision(req, id);
  }

  @Post("chapters/:id/import")
  @HttpCode(202)
  async importFiles(@Req() req: ReqWithHeaders, @Param("id") id: string) {
    return this.service.importFiles(req, id);
  }

  @Post("pages/:id/replace")
  @HttpCode(202)
  async replacePage(
    @Req() req: ReqWithHeaders,
    @Param("id") id: string,
    @Query("version") version: string,
  ) {
    return this.service.replacePage(req, id, version);
  }

  @Post("chapters/:id/retry")
  async retry(@Req() req: ReqWithHeaders, @Param("id") id: string) {
    return this.service.retry(req, id);
  }

  @Get("pages/:id")
  @Header("Cache-Control", "private, no-store")
  async page(@Req() req: ReqWithHeaders, @Param("id") id: string) {
    return this.service.page(req, id);
  }

  @Get("pages/:id/thumb")
  @Header("Cache-Control", "private, no-store")
  async thumb(@Req() req: ReqWithHeaders, @Param("id") id: string) {
    return this.service.thumb(req, id);
  }

  @Put("chapters/:id/pages")
  async reorder(
    @Req() req: ReqWithHeaders,
    @Param("id") id: string,
    @Body() b: ReorderDto,
  ) {
    return this.service.reorder(req, id, b);
  }

  @Post("chapters/:id/publish")
  async publish(
    @Req() req: ReqWithHeaders,
    @Param("id") id: string,
    @Body() b: PublishDto,
  ) {
    return this.service.publish(req, id, b);
  }

  @Post("chapters/:id/withdraw")
  async withdrawChapter(@Req() req: ReqWithHeaders, @Param("id") id: string) {
    return this.service.withdrawChapter(req, id);
  }

  @Post("works/:id/withdraw")
  async withdrawWork(@Req() req: ReqWithHeaders, @Param("id") id: string) {
    return this.service.withdrawWork(req, id);
  }
}
