import {
  RoleName,
  AdminUserDto,
  AdminWorkDto,
  AdminAuditDto,
  AdminNoteDto,
  GrantRoleDto,
  AssignWorkDto,
  CreateAdminNoteDto,
  UpdateAdminNoteDto,
  AdminStorageOrphansReportDto,
  CleanupStorageOrphansDto,
} from "./admin.dto";
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { AdminService } from "./admin.service";

import { ApiBody, ApiTags } from "@nestjs/swagger";

@ApiTags("Administración")
@Controller("admin")
export class AdminController {
  constructor(private readonly service: AdminService) {}

  @Get("dependencies")
  @Header("Cache-Control", "no-store")
  async dependencies(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    return this.service.dependencies(headers);
  }

  @Get("overview")
  @Header("Cache-Control", "no-store")
  async overview(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    return this.service.overview(headers);
  }

  @Get("jobs")
  @Header("Cache-Control", "no-store")
  async listJobs(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Query("status") status?: string,
    @Query("limit") limit?: string,
    @Query("page") page?: string,
  ) {
    return this.service.listJobs(headers, status, limit, page);
  }

  @Post("jobs/:id/retry")
  @Header("Cache-Control", "no-store")
  async retryJob(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("id") id: string,
  ) {
    return this.service.retryJob(headers, id);
  }

  @Get("users")
  @Header("Cache-Control", "no-store")
  async listUsers(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<AdminUserDto[]> {
    return this.service.listUsers(headers);
  }

  @Post("users/:id/roles")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: { role: "PUBLISHER" },
    },
  })
  async grantRole(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("id") id: string,
    @Body() body: GrantRoleDto,
  ): Promise<{ userId: string; roles: RoleName[] }> {
    return this.service.grantRole(headers, id, body);
  }

  @Delete("users/:id/roles/:role")
  @Header("Cache-Control", "no-store")
  async revokeRole(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("id") id: string,
    @Param("role") roleParam: string,
  ): Promise<{ userId: string; roles: RoleName[] }> {
    return this.service.revokeRole(headers, id, roleParam);
  }

  @Get("works")
  @Header("Cache-Control", "no-store")
  async listWorks(
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<AdminWorkDto[]> {
    return this.service.listWorks(headers);
  }

  @Patch("works/:workId/featured")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: { featured: true },
    },
  })
  async setWorkFeatured(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("workId") workId: string,
    @Body() body: { featured?: unknown } | undefined,
  ) {
    return this.service.setWorkFeatured(headers, workId, body);
  }

  @Post("works/:workId/assignments")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: { userId: "user_id_1" },
    },
  })
  async assignWork(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("workId") workId: string,
    @Body() body: AssignWorkDto,
  ) {
    return this.service.assignWork(headers, workId, body);
  }

  @Delete("works/:workId/assignments/:userId")
  @Header("Cache-Control", "no-store")
  async unassignWork(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("workId") workId: string,
    @Param("userId") userId: string,
  ) {
    return this.service.unassignWork(headers, workId, userId);
  }

  @Get("audit")
  @Header("Cache-Control", "no-store")
  async listAudit(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Query("action") action?: string,
    @Query("limit") limit?: string,
  ): Promise<AdminAuditDto[]> {
    return this.service.listAudit(headers, action, limit);
  }

  @Get("notes")
  @Header("Cache-Control", "no-store")
  async listNotes(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Query("kind") kind?: string,
    @Query("status") status?: string,
  ): Promise<AdminNoteDto[]> {
    return this.service.listNotes(headers, kind, status);
  }

  @Post("notes")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        kind: "PENDING_IMPORT",
        title: "Obra pendiente",
        content: "Revisar capítulos disponibles",
        linkUrl: "https://manhwaweb.com/manhwa/ejemplo",
      },
    },
  })
  async createNote(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: CreateAdminNoteDto,
  ): Promise<AdminNoteDto> {
    return this.service.createNote(headers, body);
  }

  @Patch("notes/:id")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        title: "Obra pendiente (actualizado)",
        status: "DONE",
      },
    },
  })
  async updateNote(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("id") id: string,
    @Body() body: UpdateAdminNoteDto,
  ): Promise<AdminNoteDto> {
    return this.service.updateNote(headers, id, body);
  }

  @Delete("notes/:id")
  @Header("Cache-Control", "no-store")
  async deleteNote(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Param("id") id: string,
  ): Promise<{ deleted: true; id: string }> {
    return this.service.deleteNote(headers, id);
  }

  @Get("storage/orphans")
  @Header("Cache-Control", "no-store")
  async auditStorageOrphans(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Query("graceHours") graceHours?: string,
    @Query("prefix") prefix?: string,
    @Query("cursor") cursor?: string,
    @Query("maxPages") maxPages?: string,
  ): Promise<AdminStorageOrphansReportDto> {
    return this.service.auditStorageOrphans(
      headers,
      graceHours,
      prefix,
      cursor,
      maxPages,
    );
  }

  @Post("storage/orphans/cleanup")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        confirm: true,
        graceHours: 24,
        prefix: "originals/",
        maxPages: 5,
      },
    },
  })
  async cleanupStorageOrphans(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body?: CleanupStorageOrphansDto,
  ): Promise<AdminStorageOrphansReportDto> {
    return this.service.cleanupStorageOrphans(headers, body);
  }
}
