# Contrato de datos de Kornhwa

El paquete `@kornhwa/database` contiene el esquema PostgreSQL y el cliente Prisma compartido por API y trabajador. La versión fijada de Prisma ORM es 6.19.0. Las migraciones son la fuente versionada del cambio de esquema; producción las aplica con `prisma migrate deploy` antes de iniciar servicios nuevos.

## Modelos y límites

- **Identidad (Better Auth):** `User`, `Session`, `Account` y `Verification` reflejan los campos de Better Auth. Las sesiones, credenciales y verificaciones se eliminan al borrar la cuenta. `UserRole` distingue lector (implícito por defecto) de publicador y administrador. Crear usuario no crea privilegios editoriales.
- **Autorización editorial:** `WorkAssignment` limita publicadores a obras asignadas. La API debe comprobar rol, pertenencia, estado y permiso vigentes en cada operación, incluida la ejecución de trabajos; el esquema no sustituye controles de servidor.
- **Catálogo:** `Work` contiene metadatos y disponibilidad de descarga; `WorkAlias`, `Genre` y `WorkGenre` estructuran búsqueda y filtros. Los slugs son únicos; alias normalizados solo son únicos dentro de una obra para permitir homónimos. `Work.source` y `Work.sourceId` (únicos en conjunto, migración `20261221120000_work_source`) registran la procedencia externa cuando una obra se importa o se vincula desde una fuente soportada (`manhwaweb`, `mangadex`, `komiwa` o `somostmo`); los valores nulos permiten obras propias o sin fuente.
- **Publicación:** `Chapter` conserva número decimal único y orden editorial único por obra, además de una portada opcional (`coverObjectKey`, migración `20261221130000_chapter_cover`). Si un capítulo no tiene portada propia, la interfaz usa la portada de la obra. `ChapterRevision` mantiene revisiones previas y `currentRevisionId` indica la versión visible. `Page.id` identifica la fila; `Page.stableId` es la identidad lógica de una página y se reutiliza al copiarla a una revisión nueva. Es única junto con la revisión, y la posición es única dentro de cada revisión.
- **Lectura:** `Collection` representa elección del lector, independiente de `ReadingProgress` y `ReadChapter`. Una clave compuesta evita duplicar colección/progreso o capítulo leído. `version` permite escrituras optimistas del progreso.
- **Trabajo durable:** `Job` persiste tipo, titular, estado e idempotencia; la cola Redis transporta identificadores. `AuditEvent` registra decisiones administrativas y editoriales; al borrar la cuenta conserva el evento pero desvincula al actor.

## Invariantes

1. Una cuenta nueva es lector por defecto; roles privilegiados solo se asignan por una acción administrativa explícita y auditable.
2. Una obra se gestiona únicamente por administración o por publicador asignado con rol vigente. Ningún worker puede publicar por sí mismo.
3. Un capítulo tiene número y posición editorial distintos dentro de su obra. Una revisión no puede repetir posición de página. Publicar exige validar páginas completas y actualizar capítulo/revisión en una transacción.
4. Corregir crea revisión nueva; las anteriores permanecen disponibles para referencias y auditoría. `publishedAt` es la primera publicación y no se cambia por correcciones.
5. La lectura pública se limita a capítulos publicados y a páginas de la revisión vigente. Retirar impide emitir accesos nuevos. Descargas requieren `downloadsEnabled` y autorización por obra.
6. Colección y progreso son independientes. `ReadingProgress.pageId` guarda `Page.stableId` (no el ID de fila), para conservar el punto al recrear revisiones; el lector localiza la página estable en la revisión vigente y aplica su política de página cercana si desapareció. La posición relativa está en `[0, 1]` y la posición de página es positiva. El cliente actualiza progreso con la versión esperada; conflicto de versión se resuelve explícitamente. Marcar capítulo leído no termina automáticamente una obra.
7. Las claves de objeto son opacas, generadas en servidor y privadas. Nunca se guardan URL firmadas como identificador durable.
8. Al eliminar cuenta se eliminan sesiones, credenciales, colección y progreso; las obras se transfieren/desvinculan conforme al flujo de borrado y auditoría conserva evento sin identidad personal.

Las restricciones que dependen de filas relacionadas (página/progreso pertenece al mismo capítulo/obra, rol y asignación actuales, transición de estado, `pageCount` concordante) se validan en transacciones de servidor. PostgreSQL no puede imponerlas mediante claves foráneas simples en este esquema.

## Comandos

Desde `packages/database`: `pnpm generate`, `pnpm validate`, `pnpm build`, `pnpm typecheck`. `DATABASE_URL` se requiere para validar Prisma; no se incluye ningún secreto ni base de datos en el repositorio. La migración inicial debe revisarse y probarse con PostgreSQL real antes de considerarla lista para despliegue.

## Evidencia de validación

Las migraciones aditivas `20261221120000_work_source` y `20261221130000_chapter_cover` se aplicaron con `prisma migrate deploy` sobre PostgreSQL 17.10 local y el flujo de importación/actualización se verificó con `pnpm test:manhwaweb` (obras en `DRAFT`, capítulos procesados por el worker con portada propia, actualización idempotente y exclusión del catálogo público).

En PostgreSQL local de Compose (PostgreSQL 17.7, base `kornhwa`) se aplicaron correctamente la migración inicial y `20261220230000_stable_page_identity`, sin reset. `pnpm validate`, `pnpm generate`, `pnpm typecheck` y `pnpm build` finalizaron con código 0 usando `DATABASE_URL` local de desarrollo. La primera aplicación inicial detectó un BOM UTF-8 en SQL generado por PowerShell; se quitó, se marcó esa ejecución fallida como revertida y se repitió `migrate deploy` con éxito. No se probaron permisos HTTP ni flujos de identidad; requieren la API y sus pruebas de integración.
