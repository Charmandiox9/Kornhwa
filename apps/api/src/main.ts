import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { AuthService } from "./modules/auth/auth.service";
import { createJsonCompressionMiddleware } from "./infrastructure/http/compression.middleware";
import { setupSwagger } from "./infrastructure/http/swagger";
import type { IncomingMessage, ServerResponse } from "node:http";
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const authHandler = app.get(AuthService).handler;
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
  app.use(createJsonCompressionMiddleware());
  app.setGlobalPrefix("api");
  setupSwagger(app);
  await app.listen(Number(process.env.PORT ?? 4000), "0.0.0.0");
}

void bootstrap();
