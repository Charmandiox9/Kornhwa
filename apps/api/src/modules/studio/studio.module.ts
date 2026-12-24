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
import { WorkBundleService } from "./work-bundle.service";
import { MultiSourceImportController } from "./imports/multi-source-import.controller";
import { MultiSourceImportService } from "./imports/multi-source-import.service";
import { ManhwaWebSourceAdapter } from "./imports/manhwaweb.adapter";
import { MangaDexSourceAdapter } from "./imports/mangadex.adapter";
import { KomiwaSourceAdapter } from "./imports/komiwa.adapter";
import { SomosTmoSourceAdapter } from "./imports/somostmo.adapter";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [
    StudioController,
    ManhwaWebImportController,
    MultiSourceImportController,
  ],
  providers: [
    StudioAccessService,
    WorksService,
    ChaptersService,
    WorkBundleService,
    ManhwaWebClient,
    ManhwaWebImportService,
    ManhwaWebSourceAdapter,
    MangaDexSourceAdapter,
    KomiwaSourceAdapter,
    SomosTmoSourceAdapter,
    MultiSourceImportService,
  ],
})
export class StudioModule {}
