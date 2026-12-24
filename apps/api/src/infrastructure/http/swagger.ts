import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";

export function setupSwagger(app: INestApplication): void {
  if (process.env.ENABLE_SWAGGER === "false") return;

  const config = new DocumentBuilder()
    .setTitle("Kornhwa API")
    .setDescription(
      [
        "Documentación OpenAPI de la API de Kornhwa.",
        "",
        "- **Autenticación:** Better Auth (`/api/auth/*`) mediante cookie de sesión o token Bearer.",
        "- **Mutaciones del Estudio:** requieren el header `X-Kornhwa: studio` (o `Origin` válido coincidente con `BETTER_AUTH_URL`).",
        "- **Mutaciones de cuenta:** requieren el header `X-Kornhwa: account` (o `Origin` válido coincidente con `BETTER_AUTH_URL`).",
      ].join("\n"),
    )
    .setVersion("0.1.0")
    .addBearerAuth(
      {
        type: "http",
        scheme: "bearer",
        description: "Token de sesión Bearer de Better Auth",
      },
      "bearer",
    )
    .addCookieAuth("better-auth.session_token", {
      type: "apiKey",
      in: "cookie",
      name: "better-auth.session_token",
    })
    .addTag("Salud", "Estado del servicio y dependencias")
    .addTag("Identidad", "Perfil, sesión y configuración de cuenta")
    .addTag("Catálogo", "Obras y capítulos públicos")
    .addTag("Biblioteca", "Colección, favoritos, progreso, notas y recomendaciones")
    .addTag("Descargas", "Descarga de capítulos y obras completas en ZIP")
    .addTag("Medios", "Servicio autenticado/protegido de páginas y portadas")
    .addTag("Estudio", "Gestión editorial, carga por lotes, cola y publicación")
    .addTag("Importación ManhwaWeb", "Búsqueda, comparación y actualización desde ManhwaWeb")
    .addTag("Administración", "Roles, asignaciones, auditoría y notas administrativas")
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api/docs", app, document, {
    customSiteTitle: "Kornhwa · API Docs (Swagger)",
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: "list",
      filter: true,
      tryItOutEnabled: true,
    },
  });
}
