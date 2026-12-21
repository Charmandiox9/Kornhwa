# Importación y actualización desde ManhwaWeb

El Estudio permite traer obras de [ManhwaWeb](https://manhwaweb.com) como borradores propios y mantenerlas actualizadas con capítulos nuevos. La integración se apoya en la API pública que consume el frontend de ManhwaWeb y en el pipeline existente de capítulos (BullMQ + worker + Sharp + S3).

## Flujo de usuario

1. En `/estudio`, junto a **Nueva obra**, aparecen **Importar** y **Actualizar obras**.
2. **Importar** abre un diálogo en dos pasos:
   - Búsqueda por título contra ManhwaWeb (con paginación «Cargar más», estado vacío, error y reintento). Las portadas se muestran a través de un proxy interno para evitar el bloqueo por `Referer` del CDN.
   - vista previa de la obra (ficha, géneros, alias, portada, capítulos) con selección de capítulos: todos, ninguno o últimos 10. Los capítulos solo externos se informan y no se importan. Las obras ya importadas muestran «Ya importada» y permiten abrir su workspace.
3. Al importar se crea la obra en `DRAFT`, asignada al publicador, con su portada y un capítulo `PROCESSING` + revisión `PROCESSING` + `Job IMPORT_PROCESSING` por cada capítulo elegido. El diálogo se cierra, se abre el workspace de la obra y una notificación toast confirma la importación (o avisa si la portada no se pudo guardar).
4. **Actualizar obras** revisa todas las obras activas accesibles al usuario (admin: todas; publicador: asignadas; se excluyen `WITHDRAWN`):
   - Si la obra está vinculada (`source = "manhwaweb"` y `sourceId`), consulta esa misma obra en ManhwaWeb.
   - Si no está vinculada, busca por su título y alias y acepta solo coincidencias exactas normalizadas (sin diacríticos, mayúsculas ni puntuación) contra `name_esp` / `the_real_name` / `name_raw`. Si coincide, la vincula (`source` / `sourceId`) y en adelante se actualiza por fuente.
   - Crea capítulos `PROCESSING` + revisiones + jobs remotos solo para números de capítulo que no existan ya en Kornhwa (comparación por `Decimal`), conservando el orden editorial. No borra ni modifica capítulos existentes.
   - Devuelve un reporte con obras actualizadas y capítulos añadidos, obras al día, omitidas (sin coincidencia o ya vinculadas a otra obra) y errores. La UI lo muestra en un diálogo y lo resume en un toast.

## Decisiones de diseño

- **Procedencia y deduplicación:** `Work.source` (`VARCHAR(40)`) y `Work.sourceId` (`VARCHAR(200)`) con índice único `(source, sourceId)` (migración `20261221120000_work_source`). Impide importar dos veces la misma obra y permite que «Actualizar obras» sea determinista. Las obras manuales pueden quedar vinculadas al coincidir por título.
- **Siempre borrador:** una obra importada nace en `DRAFT`, `downloadsEnabled = false`, `language = "es"`. El estado de ManhwaWeb (`En emisión`, `Finalizado`, etc.) solo se muestra en la vista previa; no se publica nada automáticamente. Al publicar el primer capítulo, la obra pasa a `ONGOING` como cualquier otra.
- **Descarga en el worker:** la API no descarga las imágenes de los capítulos. Crea un job con payload `{ kind: "remote-images", source: "manhwaweb", sourceWorkId, chapterSlug, chapterNumber }`. El worker reconcilia el job, consulta `chapters/see_new/{slug}` en ManhwaWeb, descarga las imágenes con `Referer: https://manhwaweb.com/` y reutiliza `processImages` para generar WebP y miniaturas. Así la petición de importación responde rápido aunque se importen cientos de capítulos y se mantiene el reintento durable existente (`JOB_MAX_ATTEMPTS`, backoff y botón «Reintentar» en el Estudio para jobs `FAILED`).
- **Límites de red del worker:** solo se descargan URLs `https` de hosts permitidos (`img1mw.xyz`, `img2mw.xyz`, `uploads.manhwaweb.com`, `imagizer.imageshack.com`, `ccdn.lezhin.com`), con `redirect: "error"`, timeout, máximo 15 MB por imagen, 150 MB y 200 páginas por capítulo. Las respuestas 4xx (salvo 408/429) y los datos inválidos son errores terminales (`INVALID` / `LIMIT`); 5xx, 429, timeouts y fallos de red son reintentables (`UPSTREAM`). Si ManhwaWeb cambia de CDN habrá que actualizar la lista en `manhwaweb.mapper.ts` y `apps/worker/src/manhwaweb.ts`.
- **Importación máxima:** entre 1 y 500 capítulos por solicitud. La UI por defecto selecciona todos los capítulos importables de la obra; se recomienda revisar la selección en obras muy largas porque el worker procesa los capítulos en cola (concurrencia 1).
- **Proxy de portada:** `GET /api/studio/imports/manhwaweb/image?url=...` exige sesión de publicador/admin, valida el host contra la misma allowlist, no sigue redirecciones y limita la respuesta a 5 MB. La importación guarda la portada en S3 con `saveCoverBuffer` (máx. 10 MB, JPEG/PNG/WebP). Un fallo de portada no aborta la obra: se devuelve `coverImported: false` y un aviso.
- **Actualización sin sobrescrituras:** «Actualizar obras» no cambia título, sinopsis, géneros, portada ni capítulos existentes; solo vincula la fuente si faltaba, agrega capítulos nuevos y actualiza `updatedAt`. Si dos actualizaciones compiten, la restricción única `(workId, number)` evita duplicados y el conflicto se informa en el reporte.
- **Errores externos:** si ManhwaWeb no responde, la API devuelve 503 con un mensaje en español; la UI muestra el error inline y un toast con opción de reintentar. Una obra vinculada que devuelve 404 se reporta como omitida.

## Endpoints (bajo `/api/studio/imports/manhwaweb`)

| Método y ruta | Uso | Respuesta |
| --- | --- | --- |
| `GET /search?q=&page=` | Buscar obras en ManhwaWeb | `{ items, page, hasMore }`; cada item incluye `sourceId`, `title`, `alternativeTitle`, `coverUrl` (proxy), `type`, `statusLabel`, `chapterCount`, `alreadyImported`, `existingWorkId` |
| `GET /works/:id` | Vista previa de una obra | Ficha mapeada, `genres`, `aliases`, `coverUrl`, `chapters` importables, `unavailableChapterCount`, `alreadyImported`, `existingWorkId` |
| `GET /image?url=` | Proxy de portada | Bytes de imagen con `Cache-Control: private, max-age=3600` |
| `POST /` | Importar obra | Body `{ sourceId, chapterNumbers[] }` → 201 `{ workId, title, chaptersQueued, chapterNumbers, coverImported, warnings }` |
| `POST /refresh` | Actualizar obras accesibles | 200 `{ checked, matched, upToDate, chaptersQueued, updated[], skipped[], errors[] }` |

Todas las rutas exigen sesión con rol `PUBLISHER` o `ADMIN` (`StudioAccessService`). Las mutaciones pasan por la validación de origen/CSRF existente.

## Notificaciones toast (Sileo)

Las notificaciones usan la librería [Sileo](https://github.com/hiaaryan/sileo) (`sileo@^0.1.6` en `@kornhwa/web`, con animaciones físicas y SVG gooey). El `<Toaster />` se monta una sola vez en el layout raíz mediante el componente cliente `apps/web/components/SileoToaster.tsx`:

- Posición `bottom-right`, fondo `#1f1c27`, radio 14, `autopilot` con expansión a 150 ms y colapso a 3,5 s.
- Tema oscuro del Estudio: `theme="light"` de Sileo (su variante de superficie oscura) con descripción `#d6d0e2`, título sin capitalización forzada y en negrita.
- Ancho adaptable en móvil (`--sileo-width: min(350px, calc(100vw - 48px))`) y `z-index: 70` para quedar por encima de los modales del Estudio.
- `useStudio.ts` expone `notify({ kind, title, message })`, que invoca `sileo.success`, `sileo.error`, `sileo.warning` o `sileo.info` con duración de 10 s para errores/avisos y 6,5 s para éxitos e información. Sileo aporta `aria-live="polite"`, pausa al pasar el cursor, cierre deslizando el toast y respeto a `prefers-reduced-motion`.

- **Importar:** éxito (`Obra importada`), éxito con avisos (`Obra importada con avisos`), error de importación (`No se pudo importar la obra`), error de búsqueda (`No se pudo buscar en ManhwaWeb`) y error al cargar la vista previa (`No se pudo cargar la obra`). Los errores de validación del buscador permanecen inline.
- **Actualizar obras:** éxito con capítulos nuevos (`Obras actualizadas`), error total o parcial (`No se pudieron actualizar todas las obras`), sin coincidencias (`Revisión completada sin coincidencias`), sin obras (`No hay obras para actualizar`), todo al día (`Todo al día`) y fallo de la petición (`No se pudieron actualizar las obras`).

## Archivos principales

- Base de datos: `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261221120000_work_source/migration.sql`.
- API: `apps/api/src/modules/studio/manhwaweb.{client,mapper}.ts`, `manhwaweb-import.{controller,service}.ts`, `manhwaweb.mapper.spec.ts`; `infrastructure/storage/covers.ts` (`saveCoverBuffer`); `chapters.service.ts` (`retry` acepta payloads remotos).
- Worker: `apps/worker/src/manhwaweb.ts`, `apps/worker/src/main.ts` (payload `remote-images`), `apps/worker/test/manhwaweb.test.ts`.
- Web: `apps/web/features/studio/{ImportWorkModal,UpdateReportModal}.tsx`, `import.css`, `Publisher.tsx`, `Dashboard.tsx`, `useStudio.ts`, `types.ts`; `apps/web/components/SileoToaster.tsx`; `apps/web/app/{globals.css,layout.tsx}`.
- Pruebas: `apps/api/test/manhwaweb.integration.mjs` (`pnpm test:manhwaweb`), `e2e/import.spec.ts`.

## Verificación realizada

- `pnpm --filter @kornhwa/database validate`, `generate`, `build`.
- `pnpm --filter @kornhwa/api typecheck`, `test` (6 suites, 16 pruebas) y `build`.
- `pnpm --filter @kornhwa/worker typecheck`, `test` (11 pruebas) y `build`.
- `pnpm --filter @kornhwa/web typecheck` y `pnpm test:web` (8/8; `e2e/import.spec.ts` aporta 3 pruebas a 360/768/1440 px): búsqueda, vacío, error + reintento, configuración de capítulos, error de importación + reintento, toast de Sileo (visible y descartado con gesto de deslizamiento), workspace, actualización con fallo + recuperación, reporte detallado, todo al día y cierre con Escape.
- `pnpm test:library` verificado tras actualizar sus selectores a las rutas reales (`/obra/...`, `/leer/...`).
- `pnpm test:manhwaweb` con Docker Compose, API, worker y web activos: búsqueda, proxy de portada, importación real (obra de 2 capítulos, solo cap. 1), 36 páginas procesadas por el worker, deduplicación 409, actualización por `source` (cap. 2, 27 páginas) y por título (cap. 1, 3 páginas), segunda actualización idempotente y obra fuera del catálogo público.
- Prueba de navegador real (capturas a 1440, 768 y 360 px): importación completa, toast, capítulo en estado «Listo», reporte de actualización y estado «Ya importada», sin desbordamiento horizontal.

## Limitaciones conocidas

- Depende de la API pública no documentada de ManhwaWeb; un cambio de contrato o de CDN puede requerir ajustes en el cliente/worker.
- No descarga capítulos con enlaces externos ni actualiza metadatos de obras ya existentes.
- No hay sincronización automática programada: «Actualizar obras» es una acción manual del Estudio.
- El uso debe ser personal y respetar los derechos de autor y las condiciones del sitio de origen.
