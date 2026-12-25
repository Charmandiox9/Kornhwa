# Importación y actualización desde múltiples fuentes

El Estudio amplía la importación de [ManhwaWeb](IMPORTACION-MANHWAWEB.md) con [MangaDex](https://mangadex.org), [Komiwa](https://www.komiwa.net) y [SomosTMO](https://www.somostmo.lat). Al buscar por título se consultan las cuatro fuentes, los resultados que coinciden se agrupan por obra y cada grupo se despliega para mostrar las fuentes disponibles con su URL, estado, capítulos, información y un botón **Importar** por fuente.

## Fuentes y estrategia de consulta

| Fuente    | Clave       | Identificador (`sourceId`)      | Consulta                                                   |
| --------- | ----------- | ------------------------------- | ---------------------------------------------------------- |
| ManhwaWeb | `manhwaweb` | slug de la obra                 | API pública ya usada por `ManhwaWebClient`                 |
| MangaDex  | `mangadex`  | UUID de la obra                 | API oficial `https://api.mangadex.org` (sin scraping HTML) |
| Komiwa    | `komiwa`    | slug de `/manga/{slug}`         | Páginas SSR: `/catalog?q=`, ficha y `/capitulos/{n}`       |
| SomosTMO  | `somostmo`  | `{tipo}:{slug}` (`manhwa:jinx`) | Páginas SSR: `/buscar?q=`, ficha y `/capitulos/{n}`        |

- **MangaDex** usa un `User-Agent` identificable no navegador (`Kornhwa/1.0 (self-hosted manga library)` o `MANGADEX_USER_AGENT`); con un UA de Chrome la API responde con un challenge. Se buscan obras con traducción `es` o `es-la`, se combinan los feeds de ambos idiomas prefiriendo `es` por número de capítulo y se omiten capítulos externos (`externalUrl`) o sin páginas (`pages === 0`). Las portadas usan `uploads.mangadex.org` (original para la obra, `.512.jpg` para búsqueda). La cobertura en español es irregular: una obra puede aparecer con `es` disponible y no tener capítulos importables; la vista previa lo indica.
- **Komiwa** toma las tarjetas de `/catalog?q=`, la ficha desde JSON-LD `ComicSeries` y `<dl>` (tipo, estado, demografía, año) y los capítulos de `/manga/{slug}/capitulos/{n}` (100 por página, hasta 30 páginas). Las imágenes del lector son URLs del proxy `*.komiwa.net/v/...` o, en algunas obras, enlaces externos `img.manhwashot.lat/img/...` que redirigen a `img.manhwashox.org`; se descargan **sin `Referer`** porque esos CDN responden 403 al recibirlo (el propio lector usa `referrerPolicy="no-referrer"`).
- **SomosTMO** parsea las tarjetas de `/buscar?q=`, la ficha desde JSON-LD (`@graph` con `ComicSeries`) y los capítulos de la ficha y de `/{tipo}/{slug}/capitulos/{n}` cuando hay paginación. Las imágenes del lector están en `storage.zonatmo.org` y se descargan **sin `Referer`**: con `Referer: https://www.somostmo.lat/` Cloudflare responde 403 (hotlink bloqueado) y sin él devuelve 200.
- **Límites y respeto a las fuentes:** búsquedas y vistas previas se cachean en memoria 60 s; las páginas de capítulos se piden con concurrencia máxima 4; no se hacen descargas masivas al buscar ni al previsualizar. Komiwa y SomosTMO permiten crawlers generales pero bloquean bots de entrenamiento de IA, por lo que se consultan solo las páginas necesarias con UA de navegador y `Referer` del sitio. Si una fuente falla o bloquea la petición, la búsqueda sigue con las demás y muestra el aviso correspondiente.

## Flujo de usuario

1. **Importar** abre el diálogo **Importar desde fuentes**. La búsqueda consulta las cuatro fuentes en paralelo (`/api/studio/imports/search`).
2. Los resultados se agrupan por título normalizado y títulos alternativos (unión por alias): cada tarjeta muestra portada, título canónico, alternativas y cuántas fuentes la tienen. La prioridad para elegir título canónico, portada y orden de fuentes es `manhwaweb > mangadex > somostmo > komiwa`.
3. Al pulsar **Ver fuentes** se despliega el panel del grupo. Cada fuente muestra su etiqueta, título en esa fuente, tipo, estado, nº de capítulos, año, autoría, URL clicable, descripción y el botón **Importar** (o **Abrir en el estudio** si esa fuente ya está importada).
4. **Importar** carga la vista previa de la obra en esa fuente (`/api/studio/imports/:source/works/:id`) y pasa a la vista **Configurar importación**, donde se muestran ficha completa, URL, géneros, alias, sinopsis, advertencia de capítulos no importables y selección de capítulos (todos, últimos 10, ninguno). Las obras importadas se crean en `DRAFT` con su portada y un job remoto por capítulo.
5. También se puede pegar un enlace directo de ManhwaWeb, MangaDex, Komiwa o SomosTMO (o un identificador: UUID de MangaDex, `tipo:slug` de SomosTMO o slug de ManhwaWeb).
6. **Actualizar obras** llama a `/api/studio/imports/refresh`: las obras vinculadas a cualquier fuente usan el adaptador de su `source`; las obras manuales sin fuente siguen emparejándose por título solo contra ManhwaWeb (y quedan vinculadas si coinciden). `onlyOngoing` aplica a todas las fuentes soportadas. El reporte incluye ahora la fuente de cada obra actualizada.

## Endpoints (bajo `/api/studio/imports`)

| Método y ruta                   | Uso                          | Respuesta                                                                                                                                                                                                                                                                                               |
| ------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /search?q=&page=&sources=` | Búsqueda agregada y agrupada | `{ query, page, groups[], hasMore, sources[] }`; cada grupo incluye `key`, `title`, `alternativeTitles`, `coverUrl` y `sources[]` con fuente, URL, estado, capítulos, autoría, año, descripción, `alreadyImported` y `existingWorkId`; `sources[]` informa del estado y error de cada fuente            |
| `GET /:source/works/:id`        | Vista previa de una obra     | Ficha unificada: `source`, `sourceLabel`, `sourceId`, `url`, sinopsis, autoría, tipo, demografía, clasificación, estado, año, idioma, géneros, alias, portada, `chapters[]` (`number`, `title`, `chapterRef`, `uploadedAt`, `versions`), `unavailableChapterCount`, `alreadyImported`, `existingWorkId` |
| `GET /:source/image?url=`       | Proxy de imágenes            | Bytes con `Cache-Control: private, max-age=3600`; valida host por fuente, sin redirecciones y máx. 5 MB                                                                                                                                                                                                 |
| `POST /:source`                 | Importar obra                | Body `{ sourceId, chapterNumbers[] }` → 201 `{ workId, title, chaptersQueued, chapterNumbers, coverImported, warnings }`                                                                                                                                                                                |
| `POST /refresh?onlyOngoing=`    | Actualizar obras accesibles  | 200 `{ checked, matched, upToDate, chaptersQueued, updated[], skipped[], errors[] }`; `updated[]` incluye `source`                                                                                                                                                                                      |

Las rutas antiguas `/api/studio/imports/manhwaweb/{search,image,works/:id,refresh}` y `POST /api/studio/imports/manhwaweb` siguen respondiendo con el mismo contrato (delegan en el servicio multi-fuente con `source = "manhwaweb"`). `chapters/:chapterId/compare` y `apply-update` continúan en el servicio específico de ManhwaWeb y la UI solo muestra el botón **Actualizar** del editor para obras con `source === "manhwaweb"`. Todas las rutas exigen rol `PUBLISHER` o `ADMIN`.

## Datos, worker y portadas

- **Sin migración nueva:** se reutilizan `Work.source` y `Work.sourceId` (únicos en conjunto). Los valores nuevos de `source` son `mangadex`, `komiwa` y `somostmo`. `StudioWorkDto` expone `source` y `sourceId` para que la UI adapte las acciones.
- **Payload remoto genérico:** `{ kind: "remote-images", source, sourceWorkId, chapterRef, chapterNumber, coverUrl? }`. `chapterRef` es el slug para ManhwaWeb (se sigue enviando además `chapterSlug` por compatibilidad), el UUID del capítulo para MangaDex y Komiwa, y `{tipo}/{slug}/capitulo/{num}` para SomosTMO. El reintento de capítulos acepta los cuatro formatos.
- **Resolución de imágenes en el worker:** ManhwaWeb reutiliza su API; MangaDex consulta `/at-home/server/{chapterId}` y descarga desde `uploads.mangadex.org` o `*.mangadex.network`; Komiwa y SomosTMO leen el HTML del lector y extraen las imágenes permitidas (`*.komiwa.net/v/...`, `img.manhwashot.lat|manhwashox.org/img/...`, `storage.zonatmo.org`, etc.). Las descargas siguen redirecciones de forma manual (máx. 3 saltos) validando cada destino contra la allowlist https de la fuente, usan timeout y los mismos límites (máx. 15 MB por imagen, 150 MB y 450 páginas por capítulo, 4 descargas concurrentes); 4xx salvo 408/429 son errores terminales y 5xx/429/red se reintentan. Solo ManhwaWeb envía `Referer`; MangaDex, Komiwa y SomosTMO descargan imágenes sin `Referer` para evitar bloqueos de hotlink (403).
- **Portadas:** la obra toma la portada de la fuente (original en MangaDex). Las tres fuentes nuevas no traen portada por capítulo: el worker usa como portada del capítulo la primera página procesada (o la preview de ManhwaWeb si existe), con el mismo fallback ya implementado. Si el usuario sube una portada propia mientras el capítulo procesa, no se sobrescribe.
- **Límite de importación:** entre 1 y 2000 capítulos por solicitud (Komiwa puede superar los 1200 capítulos en obras largas como One Piece); la transacción de importación tiene timeout ampliado a 300 s.

## Textos y notificaciones

- Botón del estado vacío del dashboard: **Importar desde fuentes**; encabezado del modal: **Importar desde fuentes** / **Configurar importación**; kicker con las cuatro fuentes.
- Toasts Sileo: errores de búsqueda con título `No se pudo buscar en las fuentes`, error de vista previa `No se pudo cargar la obra`, importación correcta/con avisos y errores de actualización con los mismos títulos que antes. El reporte de actualización usa el kicker `ACTUALIZACIÓN · FUENTES`, muestra la etiqueta de la fuente en cada obra actualizada y el texto `Todo está al día: no se encontraron capítulos nuevos en tus fuentes para tus obras.`

## Archivos principales

- API: `apps/api/src/modules/studio/imports/` (`import-source.types.ts`, `group-search.ts`, `manhwaweb.adapter.ts`, `mangadex.adapter.ts`, `komiwa.adapter.ts`, `somostmo.adapter.ts`, `multi-source-import.{controller,service}.ts`, `imports.spec.ts`), `studio.module.ts`, `manhwaweb-import.controller.ts`, `studio.mapper.ts`, `chapters.service.ts`.
- Worker: `apps/worker/src/import-sources.ts`, `apps/worker/src/manhwaweb.ts` (descarga remota genérica), `apps/worker/src/processors/import-job.processor.ts`, `apps/worker/test/import-sources.test.ts`.
- Web: `apps/web/features/studio/{ImportWorkModal,UpdateReportModal,Dashboard,PageEditor,presentation,useStudio,types}.tsx|ts`, `import.css`.
- Pruebas: `apps/api/src/modules/studio/imports/imports.spec.ts`, `apps/worker/test/import-sources.test.ts`, `e2e/import.spec.ts`.

## Verificación realizada

- `pnpm --filter @kornhwa/api typecheck`, `pnpm --filter @kornhwa/worker typecheck` y `pnpm --filter @kornhwa/web typecheck`: correctos.
- `pnpm --filter @kornhwa/api test`: 27 suites, 138 pruebas (incluye agrupación, allowlists, parseo de búsqueda/ficha/capítulos y fusión `es`/`es-la` de MangaDex).
- `pnpm --filter @kornhwa/worker test`: 46 pruebas (incluye validación de payload remoto por fuente, descarga MangaDex/Komiwa/SomosTMO y portadas).
- `pnpm exec playwright test e2e/import.spec.ts`: 3/3 a 360, 768 y 1440 px (búsqueda agregada, error + reintento, aviso de fuente caída, desplegable agrupado con dos fuentes, importación desde ManhwaWeb, portada de capítulo y actualización).
- Prueba real de los adaptadores con peticiones acotadas: MangaDex (búsqueda + ficha de Berserk con 403 capítulos `es`/`es-la` fusionados), Komiwa (búsqueda + One Piece con 1284 capítulos y metadatos JSON-LD) y SomosTMO (búsqueda + Jinx con 110 capítulos y fechas).
- **Corrección verificada tras reporte de 403 al importar:** se comprobó que `storage.zonatmo.org` (SomosTMO) devuelve 403 si recibe `Referer` y 200 sin él, y que Komiwa usa imágenes externas `img.manhwashot.lat` que redirigen a `img.manhwashox.org` (también 403 con `Referer`, 200 sin él). El worker ahora descarga sin `Referer` en Komiwa/SomosTMO y sigue redirecciones permitidas; prueba real de descarga completa del capítulo 0 de Solo Leveling: 3 páginas en Komiwa y 12 páginas en SomosTMO, sin avisos de páginas faltantes.
- **Pendiente de entorno con Docker activo:** `pnpm test:manhwaweb` y pruebas integradas contra API/worker reales con las fuentes nuevas. Docker Desktop no estaba disponible al cerrar este cambio.
