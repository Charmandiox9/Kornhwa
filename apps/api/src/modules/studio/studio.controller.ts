import {
  CreateWorkDto,
  UpdateWorkDto,
  CreateChapterDto,
  CreateChaptersBatchDto,
  ReorderDto,
  PublishDto,
  SchedulePublishDto,
  BatchPublishDto,
} from "./studio.dto";
import {
  Controller,
  Delete,
  HttpCode,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Body,
  Req,
  Res,
  Query,
} from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { StudioWorkDto } from "./studio.mapper";
import {
  WorksService,
  type StudioSummaryDto,
  type StudioWorksPageDto,
} from "./works.service";
import { ChaptersService } from "./chapters.service";
import { WorkBundleService } from "./work-bundle.service";

import { ApiBody, ApiTags } from "@nestjs/swagger";

@ApiTags("Estudio")
@Controller("studio")
export class StudioController {
  constructor(
    private readonly workService: WorksService,
    private readonly chapterService: ChaptersService,
    private readonly bundleService: WorkBundleService,
  ) {}

  @Get("summary")
  @Header("Cache-Control", "no-store")
  async summary(@Req() req: IncomingMessage): Promise<StudioSummaryDto> {
    return this.workService.summary(req);
  }

  @Get("works")
  @Header("Cache-Control", "private, no-store")
  async works(
    @Req() req: IncomingMessage,
    @Query("light") light?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("q") q?: string,
  ): Promise<StudioWorkDto[] | StudioWorksPageDto> {
    const isLight = light === "1" || light === "true";
    if (page !== undefined || pageSize !== undefined) {
      return this.workService.worksPage(req, isLight, { page, pageSize, q });
    }
    return this.workService.works(req, isLight);
  }

  @Post("works/import-bundle")
  @HttpCode(202)
  async importWorkBundle(@Req() req: IncomingMessage) {
    return this.bundleService.importWorkBundle(req);
  }

  @Get("works/:id/export")
  async exportWorkBundle(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Res() res: ServerResponse,
  ) {
    return this.bundleService.exportWorkBundle(req, id, res);
  }

  @Get("works/:id")
  @Header("Cache-Control", "private, no-store")
  async work(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Query("light") light?: string,
  ): Promise<StudioWorkDto> {
    return this.workService.work(req, id, light !== "0" && light !== "false");
  }

  @Post("works")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        title: "Ejemplo de obra",
        synopsis: "Una sinopsis de ejemplo.",
        author: "Autor Ejemplo",
        artist: "Ilustrador Ejemplo",
        demography: "Seinen",
        category: "Webtoon",
        contentRating: "Todo público",
        releaseYear: 2026,
        type: "MANHWA",
        genres: ["Acción", "Fantasía"],
        aliases: ["Example Work"],
        downloadsEnabled: false,
      },
    },
  })
  async createWork(
    @Req() req: IncomingMessage,
    @Body()
    b: CreateWorkDto,
  ) {
    return this.workService.createWork(req, b);
  }

  @Patch("works/:id")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        title: "Ejemplo actualizado",
        status: "ONGOING",
        downloadsEnabled: true,
        genres: ["Acción", "Drama"],
      },
    },
  })
  async updateWork(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Body()
    b: UpdateWorkDto,
  ): Promise<StudioWorkDto> {
    return this.workService.updateWork(req, id, b);
  }

  @Post("works/:id/cover")
  async uploadCover(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.workService.uploadCover(req, id);
  }

  @Get("chapters/:id")
  @Header("Cache-Control", "no-store")
  async getChapter(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.getChapter(req, id);
  }

  @Post("works/:workId/chapters")
  @ApiBody({
    schema: {
      type: "object",
      example: { number: "1", title: "Prólogo" },
    },
  })
  async createChapter(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
    @Body() b: CreateChapterDto,
  ) {
    return this.chapterService.createChapter(req, workId, b);
  }

  @Post("works/:workId/chapters/batch")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        chapters: [
          { number: "1", title: "Inicio" },
          { number: "2", title: null },
        ],
      },
    },
  })
  async createChaptersBatch(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
    @Body() b: CreateChaptersBatchDto,
  ) {
    return this.chapterService.createChaptersBatch(req, workId, b);
  }

  @Post("works/:workId/import-zip")
  @HttpCode(202)
  async importWorkZip(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
  ) {
    return this.chapterService.importWorkZip(req, workId);
  }

  @Get("chapters/:id/revisions")
  @Header("Cache-Control", "private, no-store")
  async listRevisions(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.listRevisions(req, id);
  }

  @Post("chapters/:id/revisions/:revisionId/restore")
  async restoreRevision(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Param("revisionId") revisionId: string,
  ) {
    return this.chapterService.restoreRevision(req, id, revisionId);
  }

  @Post("chapters/:id/revisions/:revisionId/copy-current")
  async copyCurrentIntoRevision(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Param("revisionId") revisionId: string,
  ) {
    return this.chapterService.copyCurrentIntoRevision(req, id, revisionId);
  }

  @Delete("chapters/:id/revisions/:revisionId")
  async discardRevision(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Param("revisionId") revisionId: string,
  ) {
    return this.chapterService.discardRevision(req, id, revisionId);
  }

  @Post("chapters/:id/revisions")
  async revision(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.revision(req, id);
  }

  @Post("chapters/:id/import")
  @HttpCode(202)
  async importFiles(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.importFiles(req, id);
  }

  @Post("pages/:id/replace")
  @HttpCode(202)
  async replacePage(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Query("version") version: string,
  ) {
    return this.chapterService.replacePage(req, id, version);
  }

  @Post("chapters/:id/retry")
  async retry(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.retry(req, id);
  }

  @Post("chapters/:id/job/pause")
  async pauseJob(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.pauseJob(req, id);
  }

  @Post("chapters/:id/job/resume")
  async resumeJob(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.resumeJob(req, id);
  }

  @Post("works/:workId/jobs/pause")
  async pauseWorkJobs(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
  ) {
    return this.chapterService.pauseWorkJobs(req, workId);
  }

  @Post("works/:workId/jobs/resume")
  async resumeWorkJobs(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
  ) {
    return this.chapterService.resumeWorkJobs(req, workId);
  }

  @Post("jobs/pause-queued")
  async pauseQueuedJobs(@Req() req: IncomingMessage) {
    return this.chapterService.pauseQueuedJobs(req);
  }

  @Post("jobs/resume-paused")
  async resumePausedJobs(@Req() req: IncomingMessage) {
    return this.chapterService.resumePausedJobs(req);
  }

  @Delete("pages/:id/warning")
  async dismissPageWarning(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
  ) {
    return this.chapterService.dismissPageWarning(req, id);
  }

  @Delete("chapters/:id/warnings")
  async dismissChapterWarnings(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
  ) {
    return this.chapterService.dismissChapterWarnings(req, id);
  }

  @Post("chapters/:id/cover")
  async uploadChapterCover(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
  ) {
    return this.chapterService.uploadCover(req, id);
  }

  @Delete("chapters/:id/cover")
  async removeChapterCover(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
  ) {
    return this.chapterService.removeCover(req, id);
  }

  @Get("pages/:id")
  @Header("Cache-Control", "private, no-store")
  async page(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.page(req, id);
  }

  @Get("pages/:id/thumb")
  @Header("Cache-Control", "private, no-store")
  async thumb(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.thumb(req, id);
  }

  @Put("chapters/:id/pages")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        revisionId: "rev_id_1",
        version: 2,
        pageIds: ["page_1", "page_2", "page_3"],
      },
    },
  })
  async reorder(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Body() b: ReorderDto,
  ) {
    return this.chapterService.reorder(req, id, b);
  }

  @Post("chapters/:id/publish")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        revisionId: "rev_id_1",
        version: 2,
        confirmed: true,
      },
    },
  })
  async publish(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Body() b: PublishDto,
  ) {
    return this.chapterService.publish(req, id, b);
  }

  @Post("works/:workId/chapters/publish-batch")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        confirmed: true,
        chapters: [
          { chapterId: "ch_1", revisionId: "rev_1", version: 1 },
          { chapterId: "ch_2", revisionId: "rev_2", version: 1 },
        ],
      },
    },
  })
  async publishBatch(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
    @Body() b: BatchPublishDto,
  ) {
    return this.chapterService.publishBatch(req, workId, b);
  }

  @Post("chapters/:id/schedule")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        revisionId: "rev_id_1",
        version: 2,
        scheduledAt: "2026-12-31T20:00:00.000Z",
        timezone: "America/Santiago",
      },
    },
  })
  async schedulePublish(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Body() b: SchedulePublishDto,
  ) {
    return this.chapterService.schedulePublish(req, id, b);
  }

  @Delete("chapters/:id/schedule")
  async cancelSchedule(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Query("revisionId") revisionId?: string,
  ) {
    return this.chapterService.cancelSchedule(req, id, revisionId);
  }

  @Post("chapters/:id/withdraw")
  async withdrawChapter(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.chapterService.withdrawChapter(req, id);
  }

  @Post("works/:id/withdraw")
  async withdrawWork(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.workService.withdrawWork(req, id);
  }

  @Delete("works/:id")
  async deleteWork(@Req() req: IncomingMessage, @Param("id") id: string) {
    return this.workService.deleteWork(req, id);
  }
}
