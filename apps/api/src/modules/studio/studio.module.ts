import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../infrastructure/database/database.module";
import { AuthModule } from "../auth/auth.module";
import { StudioController } from "./studio.controller";
import { WorksService } from "./works.service";
import { ChaptersService } from "./chapters.service";
import { StudioAccessService } from "./studio-access.service";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [StudioController],
  providers: [StudioAccessService, WorksService, ChaptersService],
})
export class StudioModule {}
