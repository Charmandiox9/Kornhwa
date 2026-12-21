import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../infrastructure/database/database.module";
import { AuthModule } from "../auth/auth.module";
import { DownloadsController } from "./downloads.controller";
import { DownloadsService } from "./downloads.service";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [DownloadsController],
  providers: [DownloadsService],
})
export class DownloadsModule {}
