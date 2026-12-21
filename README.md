# Kornhwa

Plataforma autohospedable en español para leer y publicar manga, manhwa, manhua y cómic. Construida como monorepo pnpm + Turborepo con Next.js, NestJS, PostgreSQL, Prisma, Redis/BullMQ, SeaweedFS (S3) y un perfil opcional de Nginx para distribución y caché multimedia.

## Funcionalidades implementadas

- **Identidad y cuentas** (`#registro`, `#ingresar`, `#recuperar`, `#restablecer`, `#perfil`): correo y contraseña con Better Auth, verificación por correo (Mailpit en local), recuperación de contraseña, sesiones, edición de nombre (`PATCH /api/me`) y roles (`READER`, `PUBLISHER`, `ADMIN`).
- **Estudio editorial** (`#estudio`): creación de obras y capítulos, portada opcional por capítulo (con la portada de la obra como respaldo), subida de imágenes o PDF, procesamiento asíncrono con BullMQ + Sharp + PDF.js, reordenamiento y reemplazo de páginas, advertencias de duplicados/páginas uniformes, correcciones sin ocultar la revisión publicada y retiro de capítulos/obras.
- **Importación desde ManhwaWeb** (`#estudio`): botón **Importar** para buscar obras, elegir capítulos y traer ficha, portada, imágenes y portadas de capítulos (preview de ManhwaWeb o primera página) como borradores procesados por el worker; botón **Actualizar obras** para revisar las obras del Estudio (vinculadas o con el mismo título que en ManhwaWeb) y agregar los capítulos nuevos. Incluye notificaciones toast con Sileo, reporte de resultados y deduplicación por fuente (`Work.source` / `Work.sourceId`). Ver [Importación ManhwaWeb](docs/IMPORTACION-MANHWAWEB.md).
- **Catálogo, lector y colección** (`#inicio`, `#biblioteca`, `#ultimos`, `#serie/{id}`, `#publicado/{id}`, `#mis-manhwas`): filtros combinados por búsqueda, tipo, género y estado; lector continuo y por páginas con teclado (`ArrowLeft`/`ArrowRight`/`Escape`) y navegación entre capítulos; colección persistente (`Siguiendo`, `Pendiente`, `Terminado`, `En pausa`, `Abandonado`), progreso optimista con `Page.stableId` y control de conflictos `409`, y marcado de capítulos leídos.
- **Descargas ZIP** (`/api/downloads/chapters/:chapterId`): generación en modo STORE para obras con `downloadsEnabled: true`, con sesión verificada y validación por solicitud.
- **Administración** (`#admin`): pestañas de **Usuarios y roles**, **Asignaciones** y **Auditoría** (`AuditEvent`), exclusivas para `ADMIN`.

Consulta la [estructura de la API NestJS](apps/api/README.md) para localizar cada módulo, sus pruebas y sus dependencias.

## Requisitos locales

- Node.js 24+ y pnpm `10.31.0`
- Docker Compose (`postgres:17.10-alpine`, `redis:7.0-alpine`, `seaweedfs:4.00`, `mailpit:v1.27`, perfil opcional `media` con `nginx:1.28-alpine`)

## Arranque local

```powershell
pnpm install --frozen-lockfile
pnpm init:local
docker compose --profile media up -d --wait
$env:DATABASE_URL='postgresql://kornhwa:local-change-me@127.0.0.1:5432/kornhwa'
pnpm generate
pnpm --filter @kornhwa/database exec prisma migrate deploy
pnpm build
```

En terminales separadas, inicia los servicios de aplicación:

```sh
pnpm start:api
pnpm start:worker
pnpm dev
```

- Web: [http://localhost:3000](http://localhost:3000)
- API salud: [http://localhost:4000/api/health](http://localhost:4000/api/health)
- Bandeja SMTP de desarrollo (Mailpit): [http://localhost:8025](http://localhost:8025)

En Bash usa `export DATABASE_URL=...` en lugar de `$env:DATABASE_URL=...`. Las credenciales de `.env.example` e `infra/seaweedfs/s3.json` son públicas y exclusivas para desarrollo local.

## Verificación

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium --only-shell
pnpm test:auth
pnpm test:media
pnpm test:studio
pnpm test:manhwaweb
pnpm test:library
pnpm test:phase5
pnpm test:web
pnpm --filter @kornhwa/worker bench
```

Las pruebas de integración (`test:auth`, `test:media`, `test:studio`, `test:library`, `test:phase5`) requieren Compose, API, worker y web en ejecución. `test:manhwaweb` requiere además acceso a internet porque contrasta el flujo real contra la API pública de ManhwaWeb.

## Documentación

- [Definición del sistema](docs/SISTEMA.md) · [Plan de trabajo y auditorías](docs/PLAN.md)
- [Infraestructura](docs/INFRAESTRUCTURA.md) · [Media / Nginx](docs/MEDIA.md) · [Datos (Prisma)](docs/DATOS.md) · [Identidad](docs/IDENTIDAD.md)
- [Procesamiento](docs/PROCESAMIENTO.md) · [Ensayo S3](docs/PRUEBA-S3.md) · [Importación ManhwaWeb](docs/IMPORTACION-MANHWAWEB.md)
- Contratos por fase: [Fase 3](docs/FASE3.md) · [Fase 4](docs/FASE4.md) · [Fase 5](docs/FASE5.md)
- [Auditoría previa al lanzamiento (Fase 6)](docs/AUDITORIA-FASE6.md)
