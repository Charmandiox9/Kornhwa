import { Module } from "@nestjs/common";
import { CacheModule } from "./infrastructure/cache/cache.module";
import { AdminModule } from "./modules/admin/admin.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { DownloadsModule } from "./modules/downloads/downloads.module";
import { HealthModule } from "./modules/health/health.module";
import { IdentityModule } from "./modules/identity/identity.module";
import { LibraryModule } from "./modules/library/library.module";
import { MediaModule } from "./modules/media/media.module";
import { StudioModule } from "./modules/studio/studio.module";

@Module({
  imports: [
    CacheModule,
    AdminModule,
    CatalogModule,
    DownloadsModule,
    HealthModule,
    IdentityModule,
    LibraryModule,
    MediaModule,
    StudioModule,
  ],
})
export class AppModule {}
