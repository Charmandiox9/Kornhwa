import { AuthModule } from "../auth/auth.module";
import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../infrastructure/database/database.module";
import { CacheService } from "../../infrastructure/cache/cache.service";
import { CatalogController } from "./catalog.controller";
import { CatalogService } from "./catalog.service";

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [CatalogController],
  providers: [CacheService, CatalogService],
})
export class CatalogModule {}
