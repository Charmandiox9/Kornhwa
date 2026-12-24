import type { IncomingMessage } from "node:http";
import {
  BatchCollectionDto,
  ImportLibraryDto,
  UpsertCollectionDto,
} from "./library.dto";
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
import { CollectionService } from "./collection.service";
import { ApiBody, ApiTags } from "@nestjs/swagger";

@ApiTags("Biblioteca")
@Controller("library")
export class CollectionController {
  constructor(private readonly service: CollectionService) {}

  @Get("collection")
  @Header("Cache-Control", "no-store")
  async listCollection(@Req() req: IncomingMessage) {
    return this.service.listCollection(req);
  }

  @Put("collection/:workId")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: { status: "READING", note: "Buen ritmo hasta el cap. 20" },
    },
  })
  async upsertCollection(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
    @Body() body: UpsertCollectionDto,
  ) {
    return this.service.upsertCollection(req, workId, body);
  }

  @Post("collection/batch")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        workIds: ["work_id_1", "work_id_2"],
        action: "SET_STATUS",
        status: "COMPLETED",
      },
    },
  })
  async batchCollection(
    @Req() req: IncomingMessage,
    @Body() body: BatchCollectionDto,
  ) {
    return this.service.batchCollection(req, body);
  }

  @Delete("collection/:workId")
  @Header("Cache-Control", "no-store")
  async removeCollection(
    @Req() req: IncomingMessage,
    @Param("workId") workId: string,
  ) {
    return this.service.removeCollection(req, workId);
  }

  @Get("export")
  @Header("Cache-Control", "no-store")
  async exportLibrary(@Req() req: IncomingMessage) {
    return this.service.exportLibrary(req);
  }

  @Post("import")
  @Header("Cache-Control", "no-store")
  @ApiBody({
    schema: {
      type: "object",
      example: {
        collection: [
          { workId: "work_id_1", status: "FOLLOWING", note: "Pendiente" },
        ],
        favorites: ["work_id_1"],
      },
    },
  })
  async importLibrary(
    @Req() req: IncomingMessage,
    @Body() body: ImportLibraryDto,
  ) {
    return this.service.importLibrary(req, body);
  }
}
