import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../infrastructure/database/database.module";
import { AuthModule } from "../auth/auth.module";
import { StudioController } from "./studio.controller";
import { StudioService } from "./studio.service";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [StudioController],
  providers: [StudioService],
})
export class StudioModule {}
