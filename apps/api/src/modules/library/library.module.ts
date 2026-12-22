import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../infrastructure/database/database.module";
import { AuthModule } from "../auth/auth.module";
import { CacheModule } from "../../infrastructure/cache/cache.module";

import { LibraryAccessService } from "./library-access.service";
import { CollectionService } from "./collection.service";
import { CollectionController } from "./collection.controller";
import { ReadingService } from "./reading.service";
import { ReadingController } from "./reading.controller";
import { RecommendationsService } from "./recommendations.service";
import { RecommendationsController } from "./recommendations.controller";
import { OrganizerService } from "./organizer.service";
import { OrganizerController } from "./organizer.controller";
import { NotificationsService } from "./notifications.service";
import { NotificationsController } from "./notifications.controller";
@Module({
  imports: [DatabaseModule, AuthModule, CacheModule],
  controllers: [
    CollectionController,
    ReadingController,
    RecommendationsController,
    OrganizerController,
    NotificationsController,
  ],
  providers: [
    LibraryAccessService,
    CollectionService,
    ReadingService,
    RecommendationsService,
    OrganizerService,
    NotificationsService,
  ],
})
export class LibraryModule {}
