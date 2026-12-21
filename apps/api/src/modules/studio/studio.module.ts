import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../infrastructure/database/database.module";
import { AuthModule } from "../auth/auth.module";
import { StudioController } from "./studio.controller";
import { WorksService } from "./works.service";
import { ChaptersService } from "./chapters.service";
import { StudioAccessService } from "./studio-access.service";
import { ManhwaWebImportController } from "./manhwaweb-import.controller";
import { ManhwaWebImportService } from "./manhwaweb-import.service";
import { ManhwaWebClient } from "./manhwaweb.client";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [StudioController, ManhwaWebImportController],
  providers: [
    StudioAccessService,
    WorksService,
    ChaptersService,
    ManhwaWebClient,
    ManhwaWebImportService,
  ],
})
export class StudioModule {}
