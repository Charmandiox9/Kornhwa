import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller";
import { NestFactory } from "@nestjs/core";
import { DatabaseService } from "./database.service";
import { IdentityController } from "./identity.controller";
import { authHandler } from "./auth";
import { MediaController } from "./media.controller";
import { StudioController } from "./studio.controller";
import { CatalogController } from "./catalog.controller";
import { LibraryController } from "./library.controller";
import { DownloadsController } from "./downloads.controller";
import { AdminController } from "./admin.controller";
import type { IncomingMessage, ServerResponse } from "node:http";

@Module({
  controllers: [
    HealthController,
    IdentityController,
    MediaController,
    StudioController,
    CatalogController,
    LibraryController,
    DownloadsController,
    AdminController,
  ],
  providers: [DatabaseService],
})
class AppModule {}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const expressApp = app.getHttpAdapter().getInstance() as {
    set: (setting: string, value: unknown) => unknown;
  };
  if (
    process.env.TRUST_PROXY === "1" ||
    process.env.TRUST_PROXY === "true" ||
    process.env.NODE_ENV === "production"
  ) {
    expressApp.set("trust proxy", 1);
  }
  app.use(
    (
      request: IncomingMessage & { path: string },
      response: ServerResponse,
      next: () => void,
    ) => {
      if (
        request.path === "/api/auth" ||
        request.path.startsWith("/api/auth/")
      ) {
        void authHandler(request, response).catch(next);
        return;
      }
      next();
    },
  );
  app.setGlobalPrefix("api");
  await app.listen(Number(process.env.PORT ?? 4000), "0.0.0.0");
}

void bootstrap();
