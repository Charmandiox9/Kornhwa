import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../infrastructure/database/database.module";
import { AuthModule } from "../auth/auth.module";
import { CacheModule } from "../../infrastructure/cache/cache.module";
import { LibraryController } from "./library.controller";
import { LibraryService } from "./library.service";

@Module({
  imports: [DatabaseModule, AuthModule, CacheModule],
  controllers: [LibraryController],
  providers: [LibraryService],
})
export class LibraryModule {}
