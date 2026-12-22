# Kornhwa · Plan de trabajo y auditoría

## Fase 26 · Optimización de almacenamiento, procesamiento y distribución multimedia (22 de diciembre de 2026)

- **Distribución multimedia (API).** `MediaService` y `MediaController` añaden `ETag` determinista a partir de la clave del objeto y validación condicional `If-None-Match` → `304 Not Modified` antes de abrir el stream de S3 en páginas publicadas y portadas públicas. Las portadas públicas incluyen `Cache-Control: public, max-age=3600, stale-while-revalidate=86400`; las privadas (`DRAFT`/`WITHDRAWN` o capítulos no publicados) conservan `private, no-store` sin `ETag` ni `304`. Se añadió `GET /api/media/pages/:id/thumbnail` sirviendo `${objectKey}.thumb.webp` con la misma autorización de publicación y fallback automático a la página completa si falta la miniatura.
- **Procesamiento multimedia (Worker).** `apps/worker/src/index.ts` incorpora recorte opcional de ancho máximo (`maxWidth` / `WORKER_MAX_IMAGE_WIDTH`, por defecto `2000`, `0` desactiva), calidad/esfuerzo WebP y concurrencia configurables (`WORKER_WEBP_QUALITY`, `WORKER_IMAGE_CONCURRENCY`), conectados desde `import-job.processor.ts` y `storage-stream.ts`. En `processPdf`, las páginas rasterizadas se pasan como buffer RGBA crudo directamente de `@napi-rs/canvas` a `sharp`, eliminando la compresión intermedia a PNG (con fallback seguro si el buffer no coincide).
- **Almacenamiento S3 y Nginx.** Se extrajo `scripts/orphans-lib.mjs` corrigiendo la omisión crítica de `Chapter.coverObjectKey` en `scripts/inventory-orphans.mjs` (evitando falsos huérfanos en portadas de capítulos). Se añadió filtrado opcional `--prefix`, `--grace-hours` y borrado por lotes de hasta 1.000 objetos únicamente con `--delete --confirm-delete` (modo `dry-run` por defecto). En `infra/nginx/media.conf.template` se reenvía `If-None-Match` en las rutas multimedia manteniendo intacto `auth_request /_published` y `proxy_pass_request_headers off`.
- **Auditoría.** Durante la revisión integrada se conectaron `maxImageWidth`, `webpQuality` e `imageUploadConcurrency` desde `import-job.processor.ts` hacia `processPdf`/`processImages`. Pasaron 80 pruebas unitarias de API (+12 en `media-phase26.spec.ts`), 26 del worker (+4 en `media-phase26.test.ts`), 5 pruebas del inventario de huérfanos (`scripts/orphans-lib.test.mjs`), comprobación de tipos (5/5), compilación completa (4/4) y formato Prettier. Sigue pendiente validar con PostgreSQL, Redis, SeaweedFS y Nginx reales (Docker no ejecutado) y la advertencia de rutas largas de Turbo en Windows. Sin migraciones de esquema.

## Fase 25 · Descubrimiento, recomendaciones y personalización (22 de diciembre de 2026)

- **Recomendaciones personalizadas (API).** `RecommendationsService` (`GET /api/library/recommendations`) incorpora señales negativas (`DROPPED` y valoraciones `<= 2`), afinidad por formato (`type`) y demografía (`demography`), y bonus por valoración alta agregada (`ratingAverage >= 4`). Admite los parámetros opcionales `type` (validado contra `MANGA`, `MANHWA`, `MANHUA`, `COMIC`) y `excludeIds` (CSV acotado a 50 IDs). Enriquecido con `basedOnTypes`, `matchedGenres`, `reason`, `ratingAverage` y `ratingCount`, manteniendo compatibilidad con el contrato previo.
- **Descubrimiento en catálogo (API).** `GET /api/catalog/stats/trending` acepta el filtro opcional `type` (incluido en la clave de caché). Se añadió `GET /api/catalog/works/:id/related?limit=4` (cacheado en el namespace `catalog`), que puntúa obras visibles publicadas por géneros compartidos, autoría, formato y demografía, excluyendo la obra base y devolviendo `sharedGenres` y valoración agregada.
- **Interfaz y personalización (Web).** `RecommendedForYou` añade filtro rápido por formato, acción «No me interesa» persistida en `localStorage` (`kornhwa:hidden-recommendations:v1`, hasta 50 IDs) con botón «Restablecer ocultas», explicación breve (`reason`/`matchedGenres`), esqueleto de carga y recuperación ante error. `Discovery` añade filtro por formato en Tendencias, accesos rápidos de descubrimiento («Mejor valoradas», «Más populares», «Terminadas») y conecta `RelatedWorks` al nuevo endpoint `/related` con etiquetas de géneros compartidos y valoración.
- **Auditoría.** Durante la revisión integrada se actualizó el mock de `e2e/prototype.spec.ts` para el nuevo endpoint `/api/catalog/works/:id/related` y se completó el mock de `/api/catalog/latest` en la prueba de tendencias de `e2e/discovery-phase25.spec.ts`. Pasaron 68 pruebas unitarias de API (+10 nuevas), 22 del worker, 41 pruebas de navegador con API simulada a 360, 768 y 1440 px, comprobación de tipos (5/5), compilación completa (4/4) y formato Prettier. Sigue pendiente validar contra PostgreSQL, Redis y SeaweedFS reales (Docker no ejecutado) y la advertencia de rutas largas de Turbo en Windows. Sin migraciones de esquema.

## Fase 24 · Experiencia visual, accesibilidad y usabilidad (22 de diciembre de 2026)

- **Navegación y shell.** `AppShell` añade enlace «Saltar al contenido» (`#contenido`), etiquetas `aria-label` para navegación principal de escritorio y móvil, sugerencia de atajo `Ctrl K` en el buscador, botón de borrado con retorno de foco y menú de cuenta que se cierra al hacer clic/enfocar fuera o con `Escape` devolviendo el foco al disparador. Se corrigió el enrutado por hash para no interceptar anclas internas (`#contenido`, `#ficha-*`). La barra inferior móvil reserva `safe-area-inset-bottom` y mejora el indicador activo.
- **Notificaciones.** `NotificationBell` incorpora captura de foco con `Tab`/`Shift+Tab` dentro del diálogo, retorno de foco al botón al cerrar, objetivos táctiles mínimos de 44 px y mayor contraste en fechas (`text-white/65`).
- **Catálogo, destacado y tarjetas.** `LatestRelease` muestra la valoración media en el destacado y centra automáticamente el indicador activo en una tira desplazable con botones de 44 px. `PublishedCards` organiza las acciones rápidas sobre la portada sin solapamientos en móvil, incorpora navegación por teclado (`ArrowUp`, `ArrowDown`, `Home`, `End`, `Escape`) en el menú contextual y añade indicadores de estado editorial con color semántico. `CatalogView` refuerza estados vacíos y de recuperación con iconografía clara y acceso al Estudio para publicadores/administradores.
- **Ficha de obra.** Se incorporó `WorkDetailSkeleton` con animaciones respetuosas de `prefers-reduced-motion` y reserva de espacio durante la carga, junto con ajustes de espaciado, jerarquía y anclas de navegación en `WorkDetail` y `detail.css`.
- **Lector, Estudio y administración.** `reader.css` refuerza indicadores `:focus-visible`, controles táctiles de capítulos, estados deshabilitados, contraste de selectores y respeto a `prefers-reduced-motion`. `Publisher`/`dashboard.css` y `Admin`/`admin.css` adoptan navegación en cuadrícula adaptable en móvil, objetivos táctiles mínimos de 44 px, ajuste de texto y foco visible uniforme.
- **Auditoría.** Se corrigió el formato Prettier en cuatro archivos y se retiró un proceso residual de `next start` en el puerto 3000 antes de validar. Pasaron 58 pruebas unitarias de API, 22 del worker, 38 pruebas de navegador con API simulada a 360, 768 y 1440 px (incluyendo las nuevas regresiones de teclado en `e2e/prototype.spec.ts`), comprobación de tipos (5/5), compilación completa (4/4) y formato. Sigue pendiente validar con PostgreSQL, Redis y SeaweedFS reales (Docker no ejecutado) y la advertencia de rutas largas de Turbo en Windows.

## Fase 23 · Modularización de biblioteca, catálogo y Estudio (22 de diciembre de 2026)

- **Biblioteca.** `LibraryModule` registra cinco pares de controlador y servicio para colección, lectura, organización personal, recomendaciones y notificaciones. `LibraryAccessService` centraliza la sesión y el origen de las escrituras. Los cinco controladores conservan el prefijo `/api/library`. Las reglas de visibilidad, paginación y formato de progreso compartidas se encuentran en `library.shared.ts`.
- **Catálogo.** `CatalogService` mantiene el contrato del controlador y la política de caché. Las consultas de resumen y últimas publicaciones se separaron en `catalog-summary.query.ts` y `catalog-latest.query.ts`. Los criterios, proyecciones de Prisma y cursores se prueban a través de las mismas operaciones públicas.
- **Web.** `CollectionWorkCard` presenta una obra de la colección, `useLibraryTransfer` gestiona las transferencias JSON y `useWorkLibrary` coordina el progreso y seguimiento en la ficha. El Estudio separa la portada del capítulo en `ChapterCoverEditor` y la selección, ordenación y vista previa en `PageArrangement`. El editor conserva el estado de revisión, guardado y publicación.
- **Compatibilidad.** No se modifican rutas públicas, permisos, esquema de datos ni servicios de infraestructura. La prueba `library.module.spec.ts` arranca NestJS en la interfaz local con autenticación y persistencia simuladas. Comprueba las 32 rutas originales sin sesión, el rechazo de escrituras de origen ajeno y la respuesta privada de avisos. Las pruebas del Estudio incluyen selección múltiple, movimiento y deshacer mediante teclado.

- **Auditoría.** La comparación de los 32 métodos HTTP con la fase anterior no mostró diferencias. Se corrigió una recodificación de los acentos en Mi biblioteca detectada por Playwright y se repitió la batería completa seleccionada. Pasaron 58 pruebas de API, 22 del worker, 38 de navegador con API simulada a 360, 768 y 1440 px, tipos y compilación. Sigue pendiente validar los servicios reales y el empaquetado en la VM por la advertencia de rutas largas de Turbo en Windows.

## Fase 22 · Bibliotecas grandes, caché y paginación (22 de diciembre de 2026)

- **Biblioteca.** La web divide el JSON en solicitudes de hasta 100 entradas por lista y 90 KiB. La API consulta la visibilidad por lotes, devuelve cantidades importadas y omitidas y admite reintentos por obra. La importación no es atómica entre lotes. Si falla, volver a importar el mismo archivo conserva una sola entrada por usuario y obra.
- **Avisos.** Marcar todas procesa grupos de 500 hasta agotar los avisos pendientes publicados al iniciar la acción. La campana vuelve a consultar el contador para conservar los avisos nuevos.
- **Catálogo.** El listado anterior `GET /api/catalog` conserva el array y admite `page` desde 1 y `limit` de 24 por defecto, máximo 100. Tanto el listado como `GET /api/catalog/works/:id` incluyen solo el primer capítulo en `chapters` y el total en `chapterCount`. Consumir `GET /api/catalog/works/:id/chapters` con cursor para recorrer el resto. La ficha añade `latestChapterCoverUrl`. Desplegar la web junto con la API. La ruta privada de estado por obra añade `savedChapter` y `nextUnreadChapter`. El lector consulta los dos vecinos por orden editorial.
- **Redis.** API y worker deben apuntar a la misma base de caché. Ambos dan prioridad a `REDIS_URL` y admiten las variables de host, puerto y contraseña de Compose. El worker usa una conexión independiente de BullMQ con `ioredis` y tiempo de espera limitado. La publicación programada y manual invalidan tras confirmar la transacción. También se invalidan cambios de metadatos, portadas, colección y valoraciones. Ante fallo de invalidación pueden quedar datos anteriores hasta expirar la clave.
- **Auditoría.** Se corrigió una consulta sin límite en el estado privado y la invalidación manual dentro de la transacción. Pasaron 57 pruebas de API, 22 de worker y 38 de navegador con API simulada, incluidas las vistas de 360, 768 y 1440 px. Queda pendiente el ensayo con PostgreSQL y Redis reales, incluyendo publicaciones simultáneas, y verificar el empaquetado en la VM por la advertencia de rutas largas de Turbo en Windows. Sin migraciones de esquema.

## Fase 21 · Valoraciones de obras (22 de diciembre de 2026)

- **Datos.** Aplicar la migración `20261222140000_work_ratings` antes de actualizar la API. Se añade el modelo `WorkRating` (`userId`, `workId`, `score` con restricción `CHECK ("score" BETWEEN 1 AND 5)` e índice por `workId`).
- **API.** `GET /api/catalog/works/:id/stats` ahora incluye `ratingAverage` (promedio redondeado a un decimal o `null`) y `ratingCount`. En biblioteca privada se añadieron `PUT /api/library/ratings/:workId` (entero 1..5), `DELETE /api/library/ratings/:workId` y el campo `rating` en `GET /api/library/organizer?workId=...`, validando sesión, visibilidad y cabecera/origen con `Cache-Control: no-store`.
- **Interfaz.** `WorkDetail.tsx` muestra el promedio y total de valoraciones junto a las métricas de la ficha y recarga estadísticas al cambiar la nota. `WorkOrganizer.tsx` incorpora un selector accesible de 1 a 5 estrellas con actualización optimista, reversión en error y opción para quitar la valoración.
- **Verificación.** `prisma validate` + `pnpm generate`, `pnpm typecheck` (5/5), `pnpm --filter @kornhwa/api test` (9 suites, 40/40), `pnpm build` (4/4) y Playwright (`e2e/library-phase18.spec.ts` 4/4 a 360, 768 y 1440 px) en verde. Sin ejecutar Docker; queda pendiente aplicar la migración en PostgreSQL real.

## Fase 20 · Paginación y búsqueda de capítulos en la ficha de obra (22 de diciembre de 2026)

- **Interfaz.** Se extrajo `WorkChapters.tsx` desde `WorkDetail.tsx` para consumir `GET /api/catalog/works/:id/chapters?order=desc|asc&q=...&limit=50&cursor=...` en lugar de renderizar de golpe toda la lista de capítulos de la obra.
- **Comportamiento.** Carga páginas de 50 capítulos por cursor con botón `Cargar más capítulos`, orden reversible (`Más recientes` / `Más antiguos`) y búsqueda con debounce de 200 ms enviada al servidor. Conserva el marcado de leído/no leído, descarga ZIP, estados de carga/vacío/error con reintento y el total real desde `stats.publishedChapters`.
- **Verificación.** Tipos (`pnpm typecheck` 5/5), compilación (`@kornhwa/web build`) y Playwright (`e2e/prototype.spec.ts` 10/10 y `e2e/library-phase18.spec.ts` 4/4 a 360, 768 y 1440 px) en verde. Sin ejecutar Docker; se cierra el pendiente de paginación de capítulos en la ficha registrado en las fases 14 y 15.

## Fase 19 · Programación visual en el Estudio (22 de diciembre de 2026)

- **API.** `chapterDto` en `apps/api/src/modules/studio/studio.mapper.ts` ahora expone `scheduledAt` (ISO UTC) y `scheduledTimezone` de la revisión más reciente, permitiendo mostrar y gestionar programaciones activas sin consultas adicionales. Se añadieron pruebas unitarias para `chapterDto`, `schedulePublish` (fecha pasada, revisión no `READY`, CAS y auditoría `CHAPTER_SCHEDULED`) y `cancelSchedule` (`CHAPTER_SCHEDULE_CANCELLED`) en `studio-schedule.spec.ts`.
- **Interfaz.** Nuevo componente `SchedulePublishPanel.tsx` integrado en `PageEditor.tsx` con selector `datetime-local`, validación de fecha futura, reprogramación, cancelación (`DELETE /chapters/:id/schedule?revisionId=...`), visualización en zona horaria local y avisos con Sileo. `WorkOverview.tsx` muestra ahora la insignia `Programado` en capítulos con fecha programada.
- **Verificación.** Tipos (`pnpm typecheck` 5/5), compilación (`pnpm build` 4/4), pruebas unitarias de API (4/4 en `studio-schedule.spec.ts`) y Playwright (`e2e/studio-schedule.spec.ts` 3/3 a 360, 768 y 1440 px) en verde. Sin ejecutar Docker; queda pendiente probar el despacho automático de `publishScheduledRevisions` en el worker contra PostgreSQL real.

## Fase 18 · Favoritos, listas personales y notificaciones (22 de diciembre de 2026)

- **Datos.** Aplicar la migración `20261222120000_library_lists_notifications` antes de actualizar la API. Se añaden los modelos `Favorite`, `PersonalList`, `PersonalListItem` y `ReadNotification` con claves compuestas e índices por usuario y fecha, además de unicidad de nombre de lista por cuenta.
- **API.** `LibraryController` y `LibraryService` exponen favoritos (`GET/PUT/DELETE /api/library/favorites`), listas personales (`GET/POST /api/library/lists`, `PATCH/DELETE /api/library/lists/:listId`, `GET/PUT/DELETE /api/library/lists/:listId/works`), organizador de obra (`GET /api/library/organizer?workId=...`) y notificaciones derivadas de obras en estado `FOLLOWING` (`GET /api/library/notifications`, `PUT /api/library/notifications/read-all`, `PUT /api/library/notifications/:chapterId/read`). Todas las rutas exigen sesión y validan pertenencia, visibilidad y cabecera/origen en mutaciones con `Cache-Control: no-store`.
- **Interfaz y auditoría.** Se corrigieron el envío de `JSON.stringify` al crear/renombrar listas, la limpieza de resultados al eliminar la última lista, las etiquetas de tipo de obra en `PersonalLists.tsx` y la actualización optimista con reversión en error de `WorkOrganizer.tsx`. Se integraron `NotificationBell` en `AppShell`, `WorkOrganizer` en `WorkDetail` y `PersonalLists` (favoritos y listas) en `MyLibrary` solo con sesión activa.
- **Verificación.** Tipos (`pnpm typecheck` 5/5), pruebas unitarias API (8 suites, 35/35), compilación de producción (`pnpm build` 4/4 y `@kornhwa/web build`), `prisma validate` y Playwright (`e2e/library-phase18.spec.ts` 4/4 y `e2e/prototype.spec.ts` 10/10 a 360, 768 y 1440 px) en verde. Sin ejecutar Docker; queda pendiente aplicar la migración en PostgreSQL real y probar notificaciones y listas con dos cuentas reales en integración.

## Fase 17 · Lectura y recuperación de posición (22 de diciembre de 2026)

- **Lectura.** En modo paginado se puede tocar un lateral o deslizar horizontalmente. La dirección japonesa invierte ambos gestos y las flechas. El centro alterna los controles. La doble página se activa a partir de 800 px. La barra permite saltar de página con teclado o arrastrando. El selector de capítulos admite búsqueda y paginación de 25 en 25.
- **Preferencias.** Se conserva el formato global anterior con valores predeterminados para las opciones nuevas. Los ajustes propios de una obra se almacenan en el dispositivo con consentimiento. Desactivar esa opción elimina su configuración específica y recupera la general. El modo paginado evita la precarga con ahorro de datos o red 2G, anticipa una página en 3G y hasta dos en el resto de conexiones.
- **Datos.** Aplicar la migración `20261222090000_reader_page_offset` antes de actualizar la API. La columna opcional `ReadingProgress.pageOffset` almacena la fracción de altura de la página que cruza el 35 % de la pantalla. El identificador estable de página y la posición relativa del capítulo conservan su significado. Los registros anteriores vuelven al inicio de la página guardada.
- **Conflictos.** Si falla la carga inicial de la biblioteca, el lector permite leer y suspende las escrituras. Ante un 409, el usuario puede retomar la lectura remota o guardar la posición actual con la nueva versión. El marcado automático requiere que el extremo inferior de la última imagen cargada haya entrado en pantalla.
- **Auditoría.** Se corrigieron la detección de gestos verticales, el aislamiento de las preferencias por obra, el espacio reservado para cada página y las escrituras intermedias al arrastrar la barra. Se verificaron los tipos, las compilaciones, el esquema Prisma y pruebas con datos simulados a 360, 768 y 1440 px. Pendiente aplicar la migración en un entorno de integración, ejecutar `pnpm test:library` y comprobar el progreso compartido en dos dispositivos físicos.

## Fase 16 · Descubrimiento y ficha de obra (22 de diciembre de 2026)

- **Inicio.** El carrusel manual muestra hasta seis destacados y permite navegar con las flechas del teclado. El fondo usa la portada del capítulo o de la obra. No se requiere subir un banner adicional. El inicio presenta seis capítulos recientes y enlaza el listado de Últimos. Continuar leyendo ordena por la fecha del progreso y solo muestra el número si corresponde al capítulo de destino.
- **Descubrimiento.** Las tendencias muestran hasta seis obras por lectores únicos en las últimas 24 horas, 7 días o 30 días. Los géneros populares y las secciones de obras recién agregadas y terminadas enlazan a la biblioteca filtrada. El orden `sort=new` usa la fecha de creación de la obra con desempate por identificador.
- **Biblioteca y ficha.** Cuadrícula y lista comparten filtros y paginación. Las tarjetas indican la antigüedad de la publicación, el estado y el progreso disponible. La ficha muestra seguidores, géneros enlazados, capítulos con fecha y hasta cuatro sugerencias del primer género, excluyendo la propia obra. Una primera visita ofrece empezar a leer.
- **Auditoría.** Se eliminaron indicadores duplicados de estado y progreso, se ajustó el carrusel móvil y se corrigió la etiqueta de reanudación. Las pruebas de navegador con datos simulados cubren teclado, filtros, carrusel y búsqueda de capítulos a 360, 768 y 1440 px. También se probaron tendencias y reanudación. Compilaciones de producción de API y web, tipos y pruebas unitarias verificados. Pendiente medir con PostgreSQL real el coste de la agregación de tendencias y de cargar la colección personal en el inicio.

## Fases 14 y 15 · Catálogo y diseño (22 de diciembre de 2026)

- **Fase 14.** La biblioteca y la búsqueda consultan `GET /api/catalog/summary?page=1&limit=24`. El número de página empieza en 1 y excluye el uso simultáneo de cursor. El servidor devuelve el total filtrado junto con las tarjetas. Se conserva el contrato por cursor y el listado anterior para clientes existentes. Las tarjetas usan `chapterCount` y consultan el estado de las obras visibles.
- **Navegación.** En `/biblioteca`, los parámetros `q`, `type`, `genre`, `status`, `sort` y `page` permiten compartir y recuperar resultados. La búsqueda reemplaza la entrada actual del historial. Los filtros y la paginación generan entradas para volver atrás.
- **Inicio y últimas publicaciones.** El inicio muestra los últimos 24 capítulos y solicita hasta seis obras destacadas y seis terminadas por separado. La opción Seguidas usa `/api/catalog/latest?scope=following` y exige sesión. El servidor filtra por la cuenta antes de limitar los resultados.
- **Fase 15.** Los componentes de `apps/web/components/ui` comparten los colores y tamaños de Tailwind. Cuenta y catálogo usan estos controles. Los filtros se despliegan en móvil. Ctrl o Cmd + K enfoca el buscador y Escape permite salir. Se ajustó el aviso de privacidad y la navegación inferior.
- **Auditoría.** Se corrigieron el envío del formulario de acceso y el solapamiento de controles con la navegación inferior. Se verificaron los tipos, las compilaciones de API y web y las pruebas unitarias. Las pruebas de navegador emplean respuestas simuladas, incluidos 110 títulos y el progreso de la obra 101. Queda validar las consultas con PostgreSQL y medir el rendimiento bajo carga. La ficha de obra aún solicita su lista completa de capítulos.

## Ciclo anterior

El [plan de fases 7 a 13](FASES-7-13.md) parte de la revisión de la versión `615df78`. La fase 7 está verificada en local. La fase 8 tiene sus cambios principales implementados y probados con pruebas unitarias y compilación; falta validar con carga sintética e integraciones vivas antes de cerrarla.

| Fase | Resultado                                                        | Dependencias                     |
| ---- | ---------------------------------------------------------------- | -------------------------------- |
| 7    | Catálogo fiable, migraciones y pruebas de regresión              | Base actual                      |
| 8    | Consultas paginadas, trabajos recuperables y descargas acotadas  | 7                                |
| 9    | Rutas reales, tarjetas, ficha e inicio editorial                 | 8A para datos, diseño desde 7    |
| 10   | Lector y reanudación entre dispositivos                          | 9A y contrato de capítulos de 8A |
| 11   | Estudio por lotes, programación y versiones                      | 8B y 9A, vista previa con 10A    |
| 12   | Historial, listas, recomendaciones, tendencias y administración  | 8 y 9, integración con 10 y 11   |
| 13   | Validación de capacidad, recuperación y preparación para Coolify | 7 a 12 integradas                |

## Importación y actualización desde ManhwaWeb (implementado y verificado en local)

- **Producto y datos.** Botones **Importar** y **Actualizar obras** en `/estudio`; migración aditiva `20261221120000_work_source` (`Work.source`, `Work.sourceId`, único por conjunto) para deduplicar y vincular obras. Detalle en [IMPORTACION-MANHWAWEB.md](IMPORTACION-MANHWAWEB.md).
- **API y worker.** Nuevos endpoints `studio/imports/manhwaweb/{search,works/:id,image,refresh}` y payload remoto `remote-images` procesado por el worker (descarga con `Referer`, allowlist de hosts, límites y reintentos). «Actualizar obras» vincula por fuente o por título normalizado y agrega solo capítulos nuevos.
- **Portadas de capítulos.** `Chapter.coverObjectKey` opcional (migración `20261221130000_chapter_cover`), endpoints `POST/DELETE /api/studio/chapters/:id/cover` y `GET /api/media/chapters/:chapterId/cover` con control de privacidad. En importación/actualización el worker guarda como portada la preview de ManhwaWeb (`chapters[].img[0]`) o, si no existe o falla, la primera página procesada. El Estudio permite subir/cambiar/quitar la portada del capítulo con toasts de Sileo; el catálogo público y el Estudio muestran la portada propia o, en su defecto, la de la obra. Verificado en `pnpm test:manhwaweb`, `pnpm test:studio`, `e2e/import.spec.ts` y prueba de navegador real con capturas 1440/360.
- **UI.** Modales de importación y reporte, toasts con Sileo (`sileo@^0.1.6`: éxito, aviso, error, información; cierre deslizando, pausa al pasar el cursor y ancho adaptable), estados de carga/vacío/error con reintento y adaptación a 360/768/1440 px.
- **Evidencia local.** Typecheck, 16 pruebas API, 11 pruebas worker, build, `pnpm test:manhwaweb` (flujo real contra ManhwaWeb con worker), `test:media`, `test:auth`, `test:studio`, `test:library`, `test:phase5` y `test:web` (8/8, incluidos los 3 de `e2e/import.spec.ts`), más prueba de navegador real con capturas. Se actualizaron `test:library` y `e2e/prototype.spec.ts` para esperar las rutas reales (`/obra/...`, `/leer/...`) en lugar de los antiguos enlaces hash; el `curl (7)` inicial de CI era solo el primer reintento antes de que Next terminara de arrancar.

## Auditoría de fase 13 (validación local parcial · VM pendiente)

- **Validación de configuración.** `docker compose -f compose.prod.yaml config --quiet` validó correctamente con variables de prueba (`exit 0`).
- **Pruebas integradas previas (con Docker activo en esta misma sesión).** `pnpm test:web` (5/5), `pnpm test:media`, `pnpm test:phase5`, `pnpm test:library`, `pnpm test:studio`, `pnpm test:auth` e `inventory-orphans.mjs` (`dry-run`) pasaron tras aplicar `20261221050000_work_metadata`.
- **Re-ejecución final.** Al lanzar la pasada final de fase 13, **Docker Desktop** estaba detenido (`dockerDesktopLinuxEngine` no disponible), por lo que las pruebas que requieren PostgreSQL/Redis/SeaweedFS/Mailpit/Nginx no pudieron completarse en esa segunda pasada. No se reportan como re-verificadas tras los últimos commits de fase 11C/12.
- **Pendiente en VM/Coolify (fuera del entorno local).** Ensayo de capacidad bajo carga simultánea (`13A`), backup y restauración aislada de PostgreSQL + SeaweedFS (`13B`), SMTP productivo, verificación con/sin Nginx multimedia y autorización de despliegue (`13C`).

## Auditoría de fase 12 (API base implementada)

- **12A · Historial privado (API).** `GET /api/library/history` (cronológico, búsqueda, paginación `limit`/`offset`), `DELETE /api/library/history/:chapterId` y `DELETE /api/library/history` en `LibraryController`/`LibraryService`.
- **12B · Estadísticas y tendencias públicas (API).** `GET /api/catalog/stats/trending?period=day|week|month` (lectores únicos deduplicados por cuenta y obra), `GET /api/catalog/stats/genres` y `GET /api/catalog/works/:id/stats` (seguidores `FOLLOWING`, lecturas agregadas y capítulos publicados), excluyendo obras en borrador/retiradas y sin exponer identidades.
- **12C · Administración operativa (API).** `GET /api/admin/overview` (usuarios, obras, almacenamiento `Page._sum.bytes`, trabajos por estado, `oldestQueuedAt`, actividad 24h/7d), `GET /api/admin/jobs` y `POST /api/admin/jobs/:id/retry` con auditoría `JOB_RETRIED`.
- **Pendiente de fase 12.** UI de historial/listas personalizadas, favoritos y valoraciones, y pestaña operativa en `#admin`.

## Auditoría de fase 11 (parcial · editor y pruebas integradas)

- **11B · Editor de páginas.** `PageEditor.tsx` incorpora selección múltiple (`Seleccionar todas` / `Limpiar selección`), acciones en bloque (`Subir bloque`, `Bajar bloque`, `Eliminar seleccionadas` preservando al menos 1 página y con soporte de `Deshacer`) y conmutador de `Lista compacta` para pantallas estrechas.
- **Pruebas integradas ejecutadas (local, servicios activos + migración `20261221050000_work_metadata` aplicada):**
  - `pnpm test:web`: **5/5 OK** (9,4 s, incluye `360/768/1440 px`).
  - `pnpm test:media`: **OK** (S3 privado, borrador, publicación, MISS, HIT y retirada).
  - `pnpm test:phase5`: **OK** (descarga ZIP streaming con _Data Descriptor_ `0x0808`, perfil, admin y auditoría).
  - `pnpm test:library`: **OK** (catálogo, filtros, progreso optimista `409`, reanudación multidispositivo).
  - `pnpm test:studio`: **OK** (autorización, duplicado, orden por teclado, publicación, corrección, `stableId`, retirada y PDF).
  - `pnpm test:auth`: **OK** (registro, verificación, permisos, recuperación y nueva contraseña).
  - `node --env-file-if-exists=.env scripts/inventory-orphans.mjs`: **OK** (`exit 0`, modo `dry-run`).
- **11A · Lote de capítulos (API + UI).** Se añadió `POST /api/studio/works/:workId/chapters/batch` (1 a 50 borradores, validación, duplicados omitidos y auditoría `CHAPTERS_BATCH_CREATED`) y el panel `BatchChaptersPanel.tsx` en `WorkOverview.tsx`.
- **11B · Editor y vista previa.** `PageEditor.tsx` añade selección múltiple, acciones en bloque con `Deshacer`, `Lista compacta` y vista previa privada respetando las preferencias de lectura de `10A` (`useReaderPrefs`) sin registrar historial.
- **11C · Publicación programada (migración + API + worker).** Migración aditiva `20261221100000_scheduled_publishing` (`ChapterRevision.scheduledAt`, `scheduledById`, `scheduledTimezone` + índice `[status, scheduledAt]`). Endpoints `POST/DELETE /api/studio/chapters/:id/schedule` con auditoría (`CHAPTER_SCHEDULED` / `CHAPTER_SCHEDULE_CANCELLED`) y despacho periódico `publishScheduledRevisions()` en `apps/worker/src/main.ts` con CAS, revalidación de permisos/asignación (`CHAPTER_SCHEDULE_REVOKED`) y publicación idempotente (`CHAPTER_PUBLISHED`).
- **11D · Historial y restauración de revisiones (API + UI).** `GET /api/studio/chapters/:id/revisions`, `POST /api/studio/chapters/:id/revisions/:revisionId/restore` (clonando objetos S3 a claves únicas) y `RevisionHistory.tsx` en `PageEditor.tsx`.
- **Pendiente menor de fase 11.** Selector visual de fecha/hora para programar desde el Estudio y prueba integrada específica de `publishScheduledRevisions` y `restore`.

## Auditoría de fase 10 (parcial · código y compilación)

- **10A–10D · Lector avanzado.** Se creó `apps/web/features/reader/useReaderPrefs.ts` con preferencias persistentes en `localStorage` (`kornhwa:reader-prefs:v1`). `PublishedReader` ahora soporta dirección occidental (`ltr`) y japonesa (`rtl`) con atajos de teclado acordes, ancho configurable (`600`/`720`/`900`/`1100`/`100%`), separación en modo continuo (`0`/`4`/`12`/`24 px`), fondos oscuro/gris/blanco suave, pantalla completa, doble página opcional en paginado, ocultación automática de controles por inactividad (siempre visibles al enfocar o abrir ajustes) y precarga de las 2 páginas vecinas.
- **Documentación.** Se actualizaron las casillas de `docs/FASES-7-13.md` para fases 8, 9 y 10 indicando con transparencia las verificaciones integradas que siguen pendientes.
- **Pendiente de cierre.** Probar con Playwright a 360/768/1440 px, rotación, dos sesiones concurrentes con conflicto `409` y navegación por teclado en ambos sentidos.

## Auditoría de fase 9 (parcial · código y compilación)

- **9A · Rutas y metadatos.** Se añadieron rutas reales en App Router (`/biblioteca`, `/ultimos`, `/mi-biblioteca`, `/estudio`, `/admin`, `/obra/[id]`, `/leer/[id]`) reutilizando `AppShell` con `initialSection`/`initialArg` y metadatos/canónicos propios. Se conserva compatibilidad con todos los hashes existentes (`#inicio`, `#biblioteca`, `#ultimos`, `#serie/{id}`, `#publicado/{id}`, `#mis-manhwas`, `#estudio`, `#admin`).
- **9B · Tarjetas y esqueletos.** Se añadió `CardSkeleton` con espacio 2:3 reservado durante la carga. `PublishedCards` incorpora vista previa táctil/accesible de sinopsis, guardado rápido (`PUT/DELETE /api/library/collection/:workId`), barra de progreso y conteo de pendientes alimentados por una sola consulta por lote (`GET /api/library/state?workIds=...`). Se reubicó `.lib-card-status` a la esquina inferior izquierda para evitar colisión con los botones rápidos.
- **9C · Ficha de obra.** `WorkDetail` muestra banner panorámico difuminado con portada superpuesta, buscador de capítulos por número/título, ordenación reversible (`Más recientes` / `Más antiguos`) y resumen de leídos/pendientes.
- **9D · Inicio y Últimos.** `LatestRelease` implementa un carrusel manual accesible (sin rotación automática) sobre hasta 5 destacados. `CatalogView` añade «Continuar leyendo» (si hay historial) y «Obras terminadas» (si hay coincidencias), y en «Últimos» permite alternar entre «Todas» y «Seguidas».
- **Resultados locales.** Prettier, `pnpm --filter @kornhwa/web typecheck` y `pnpm --filter @kornhwa/web build` (14 rutas compiladas) en verde.
- **Pendiente de cierre.** Verificar visualmente a 360/768/1440 px y con teclado mediante Playwright (`pnpm test:web`) con datos reales y persistir filtros/orden en query string de la URL.

## Auditoría de fase 8 (parcial · código y pruebas unitarias)

- **8A · Catálogo y biblioteca.** Se añadieron `GET /api/catalog/summary`, `GET /api/catalog/latest`, `GET /api/catalog/works/:id/chapters` (paginación por cursor con desempate por `id`, límites validados, tarjetas ligeras con `chapterCount` y `latestChapter` sin listar todos los capítulos) y `GET /api/library/state?workIds=...` (consulta por lote en 3 queries). Se conservó `GET /api/catalog` para compatibilidad con el frontend actual.
- **8B · Importaciones.** En `apps/worker/src/main.ts`, `reconcile()` ahora recorre lotes por cursor `(createdAt, id)` para no bloquear trabajos posteriores tras >100 entradas antiguas. Se añadió control de reserva con renovación periódica (`JOB_LEASE_MS`) usando `attempts` como token CAS, clasificación entre errores terminales y transitorios y reintentos con espera exponencial acotada (`JOB_MAX_ATTEMPTS`, `JOB_RETRY_BASE_MS`, `JOB_RETRY_MAX_MS`). El `jobId` de reintento (`${id}-r${attempt}`) coincide con el de reconciliación para evitar duplicados.
- **8C · ZIP.** `DownloadsService` y `zip.ts` transmiten cada página por fragmentos desde S3 sin cargar el archivo completo en memoria, usando _Data Descriptor_ ZIP (`0x0808`), `crc32` incremental y control de contrapresión (`drain`). Se añadieron límites de concurrencia global y por usuario (`DOWNLOAD_MAX_CONCURRENT_GLOBAL`, `DOWNLOAD_MAX_CONCURRENT_PER_USER`) con respuesta `429` y liberación garantizada al cancelar o finalizar.
- **8D · Objetos huérfanos.** Se añadió `scripts/inventory-orphans.mjs` en modo **solo lectura** (`dry-run`) con periodo de gracia (`ORPHAN_GRACE_HOURS=24`), contrastando S3 contra `Work.coverObjectKey`, `Page.objectKey`, `${objectKey}.thumb.webp` y archivos de trabajos `QUEUED`/`RUNNING`. Queda pendiente evaluar miniaturas adaptativas adicionales.
- **8E · Caché.** Se pospone añadir una instancia Redis dedicada a caché hasta medir latencia p95 y planes `EXPLAIN` sobre un catálogo sintético real.
- **Resultados locales.** `pnpm typecheck` (5/5), `pnpm build` (4/4), `@kornhwa/worker:test` (5/5) y `@kornhwa/api:test` (5 suites, 8/8 pruebas) en verde. Formato verificado con Prettier.
- **Pendiente de cierre.** Ejecutar pruebas integradas con PostgreSQL/Redis/SeaweedFS activos (`EXPLAIN`, ensayo con >100 trabajos inválidos + reinicio de Redis/worker, extracción de ZIP concurrentes con _Data Descriptor_ y cancelación, e informe real de `inventory-orphans.mjs`).

## Auditoría de fase 7

- **7A y 7B · `a850e0f`.** Prisma aplicó cuatro migraciones en una base vacía y solo la de metadatos en una copia de la base anterior. La comprobación de proceso devolvió 200 con ambos esquemas. La de disponibilidad devolvió 503 con el anterior y 200 con el actualizado. La consulta de Redis y S3 devolvió 401 sin sesión, 403 para lector y ambos servicios operativos para administración. Se añadió ioredis, ya utilizado por la cola, como dependencia directa de la API para probar PING con autenticación y tiempo limitado.
- **Privacidad · `fba042d`.** El control de portada distingue una obra en borrador de una pública sin capítulos. La prueba multimedia verificó 404 y 200 respectivamente para una visita anónima.
- **7C · `b2cdaa4`.** El inicio destaca la última publicación real mientras se implementa la selección editorial de 9D. Los enlaces de muestra ofrecen volver a la biblioteca. Playwright cubrió vacío, filtro Cancelado, combinación de filtros, fallo y recuperación a 360, 768 y 1440 px. La integración ejercitó también alias normalizado en PostgreSQL y la sugerencia del siguiente capítulo sin leer.
- **7D · `6f53761`.** Se reprodujo un error de unicidad al crear simultáneamente dos obras del mismo género. La prueba comprueba que ambas comparten un único género. Se verificaron orden por teclado, deshacer, publicación, lectura, corrección, retirada y reintentos con PDF.
- **Resultados locales.** Turbo completó 10 de 10 tareas de tipos, pruebas y compilación, seis desde caché. Pasaron las integraciones de autenticación, multimedia, Estudio, biblioteca y administración con descargas, además de cinco pruebas web. Se verificaron el formato de los archivos principales y las diferencias Git. Compose de producción validó su configuración con valores de prueba.
- **Pendientes.** Ejecutar el flujo remoto de CI y comprobar en la VM la imagen de producción y las dependencias de arranque de Coolify. Plataforma revisará en fase 8 el aviso de Turbo al almacenar un enlace largo de Next standalone en Windows. La compilación finalizó correctamente. La base original conserva su esquema anterior hasta ejecutar las migraciones documentadas.

## Registro histórico

Las verificaciones de las fases 1 a 6 corresponden a sus respectivas versiones. Ver [auditoría de fase 6](AUDITORIA-FASE6.md), [sistema](SISTEMA.md) y [reglas](../AGENTS.md).

## Auditoría de fase 6

- El subagente **Flash** (`qa_fase6`) realizó una auditoría de seguridad, permisos y preparación operativa documentada en [AUDITORIA-FASE6.md](AUDITORIA-FASE6.md), con riesgos priorizados `P0/P1/P2` y checklist de Coolify.
- Se completó `WORK_STATUS_LABELS` en `apps/web/app/admin.tsx` (`ONGOING`, `COMPLETED`, `HIATUS`, `CANCELLED`) y se actualizó la aserción antigua de `e2e/prototype.spec.ts` para el comportamiento persistente de `#mis-manhwas` (visitantes ven `#ingresar`).
- **Suite completa en verde localmente**: `pnpm typecheck` (5/5), `pnpm test` (3/3), `pnpm build` (4/4), `pnpm test:auth`, `pnpm test:media`, `pnpm test:studio`, `pnpm test:library`, `pnpm test:phase5` y `pnpm test:web` (5/5).
- **Pendiente antes del lanzamiento en producción**: Dockerfiles y Compose de producción para Coolify, pre-creación de `S3_BUCKET`, bootstrap del primer `ADMIN`, SMTP productivo, backups/restauración aislada de PostgreSQL + SeaweedFS, CI remota en GitHub Actions y streaming de ZIP grandes / benchmark PDF de 200 páginas.

## Auditoría de fase 5

- Se delegó la fase en tres subagentes **Flash** con archivos disjuntos según [FASE5.md](FASE5.md): `gestion_api` (`downloads.controller.ts`, `admin.controller.ts`, `identity.controller.ts`, `main.ts`), `admin_ui` (`admin.tsx`, `admin.css`, `account.tsx`) y `qa_fase5` (`apps/api/test/admin-downloads.integration.mjs`). El orquestador añadió el enlace `ZIP` en `publications.tsx`, integró `#admin` en `page.tsx` y añadió `test:phase5` en `package.json`.
- Durante la auditoría se ajustaron dos expectativas de `admin-downloads.integration.mjs` (código `201` por defecto de NestJS en los `POST` de administración y `state: "attached"` para `<option>` dentro de `<select>`).
- `pnpm test:phase5` pasó en extremo a extremo (16 s): descargas ZIP STORE con `zlib.crc32` (`401` anónimo, `403` con `downloadsEnabled: false`, `200` con firma `PK\x03\x04` y entradas `001.webp`/`002.webp`, `404` tras retirar la obra); edición de perfil `PATCH /api/me` y persistencia tras recarga en `#perfil`; permisos de administración (`403` para lector, `409` al intentar auto-revocarse `ADMIN`), otorgar/revocar `PUBLISHER`, asignar/desasignar obra, eventos en `AuditEvent` (`ROLE_GRANTED`, `ROLE_REVOKED`, `WORK_ASSIGNED`, `WORK_UNASSIGNED`, `CHAPTER_DOWNLOADED`, `PROFILE_UPDATED`), y panel `#admin` con 3 pestañas y capturas a `360/768/1440 px` sin desbordamiento.
- `pnpm typecheck` (5/5) y `pnpm build` (4/4) pasaron.
- Hallazgo menor para fase 6: en el `<select>` de obras de `admin.tsx` se muestra el estado en inglés (`ONGOING`); conviene traducirlo al español. También evaluar streaming directo para ZIP de capítulos muy grandes.

## Auditoría de fase 4

- Se delegó la fase en tres subagentes **Flash** con archivos disjuntos según [FASE4.md](FASE4.md): `catalogo_api` (`catalog.controller.ts`, `library.controller.ts`, `main.ts`), `lector_ui` (`publications.tsx`, `library.css`) y `qa_fase4` (`apps/api/test/library.integration.mjs`). El orquestador integró `page.tsx` y `package.json`.
- Durante la auditoría se detectó y corrigió una carrera/desajuste de selector en `library.integration.mjs` (el lector usa `.lib-reader-title` dentro de `.lib-reader-tools` y el texto de botón es `"Continuar Cap. X"`).
- `pnpm test:library` pasó en extremo a extremo (17 s): catálogo con filtros `q`/`type`/`genre`/`status`, `/catalog/genres`, `/catalog/works/:id`, navegación `prevChapterId`/`nextChapterId` y `stableId`; colección aislada entre dos lectores (`401` sin sesión); progreso con control de concurrencia optimista (`409`); preservación de `ReadingProgress` y `ReadChapter` tras quitar la obra de la colección; inicio de sesión en un segundo dispositivo Chromium, `Mis manhwas`, ficha, lector continuo/por páginas, cambio de capítulo y capturas a `360/768/1440 px` sin desbordamiento horizontal.
- Regresiones y compilación: `pnpm test:studio` PASS, `pnpm test` (3/3), `pnpm typecheck` (5/5) y `pnpm build` (4/4).
- Pendiente: no se repitieron `pnpm test:auth`, `pnpm test:media` ni `pnpm test:web`, además de CI remoto en GitHub Actions y despliegue en Coolify.

## Auditoría de fase 3

- Se implementó el flujo completo de publicación en `@kornhwa/api` (`studio.controller.ts`), `@kornhwa/worker` (`main.ts` con BullMQ + outbox en PostgreSQL) y `@kornhwa/web` (`publisher.tsx`, `publisher.css`).
- `pnpm test:studio` pasó en extremo a extremo contra PostgreSQL 17.10, Redis 7.0, SeaweedFS, Nginx, API, Worker y Chromium: autorización y denegación sin rol `PUBLISHER`, detección de capítulos duplicados, carga mixta inválida rechazada, orden natural y advertencia de duplicado, reemplazo de página individual, conflicto de versión (409), orden persistido con teclado desde el Estudio a 360/768/1440 px, publicación transaccional y lectura en `#publicado/{chapterId}`.
- También se verificaron correcciones que mantienen visible la revisión publicada previa, identidad `stableId` entre revisiones, retiro de capítulo y de obra, PDF dañado con reintento fallido y sustitución por PDF válido de dos páginas.
- Pasaron `pnpm typecheck` (5/5), `pnpm test` (3/3) y `pnpm build` (4/4).
- Pendiente de ejecución remota: CI en GitHub Actions y despliegue en Coolify. No se repitieron `pnpm test:auth`, `pnpm test:media` ni `pnpm test:web` en este cierre.

## Auditoría de fase 2

- GPT Luna 6.0 trabajó en la API de identidad, la interfaz de cuenta y el ensayo de autenticación. La integración corrigió la exportación de Prisma para NestJS, la conservación del prefijo HTTP y la sincronización del formulario de recuperación.
- Se verificaron registro, confirmación por Mailpit, sesión, cambio de contraseña y revocación. Se probó en la misma sesión la concesión y retirada de permisos de publicador y administrador.
- El [perfil opcional media](MEDIA.md) bloqueó borradores, devolvió MISS y HIT con los mismos bytes WebP de SeaweedFS y denegó la lectura tras retirar el capítulo. También se verificó la navegación sin Nginx.
- Se instaló con lockfile congelado y se ejecutaron tipos, compilación y pruebas unitarias en una copia limpia de las fuentes sobre Windows. Las pruebas integradas utilizaron los servicios locales. Falta la ejecución remota de GitHub Actions y la validación en la VM.

## Decisiones que condicionan el primer lanzamiento

| Tema            | Propuesta inicial                                                           | Consecuencia                                                                                     |
| --------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Público         | Lectura abierta y cuenta para sincronizar, guardar y descargar              | Facilita explorar antes del registro                                                             |
| Publicación     | Solo publicadores y administradores                                         | Hace falta provisionar el primer administrador y asignar obras                                   |
| Contenido       | Ediciones en español con permiso de publicación, descarga opcional por obra | Los publicadores deben poder registrar ambos permisos por separado                               |
| Diseño          | Oscuro, violeta, móvil primero                                              | Validar bocetos de inicio, ficha, lector y estudio antes de extender el sistema visual           |
| Identidad       | Correo y contraseña                                                         | Probar verificación y recuperación sin Google. Elegir configuración SMTP antes del lanzamiento   |
| Infraestructura | VM autohospedada mediante Coolify y Docker Compose                          | Validar [SeaweedFS, Redis y restauración](INFRAESTRUCTURA.md) con la capacidad real del servidor |

## Secuencia y responsables

El orquestador mantiene el contrato de datos, integra y audita. Distribuir los bloques independientes exclusivamente entre GPT Luna 6.0 y Gemini Helium, ambos con esfuerzo medio, según las [reglas de orquestación](../AGENTS.md#orquestación). Cada entrega incluye una demostración reproducible y pruebas. No iniciar una integración sobre contratos pendientes.

| Fase                                 | Responsables y dependencias                                                                                                                                                   | Criterio de salida                                                                                                                                             |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 · Definición                       | Orquestador, producto y arquitectura                                                                                                                                          | Revisar las decisiones de la tabla con el responsable del proyecto                                                                                             |
| 1 · Diseño y viabilidad              | UX prepara prototipos móvil y escritorio. Datos diseña el esquema Prisma. Infraestructura ensaya SeaweedFS vía S3 desde NestJS. Procesamiento prueba archivos representativos | Recorrer los cuatro bocetos interactivos y medir memoria, tiempo y tamaño al convertir PDF y lotes de imágenes                                                 |
| 2 · Base                             | Plataforma configura proyecto y CI. Identidad implementa cuentas. Datos crea migraciones y permisos según fase 1                                                              | Arranque reproducible desde un clon limpio con Compose y migraciones de Prisma, registro, recuperación, sesión y denegación comprobada de roles no autorizados |
| 3 · Publicación                      | Estudio, trabajador y catálogo comparten el contrato de revisión de fase 2                                                                                                    | Publicar una obra con PDF y otro capítulo con imágenes reordenadas. Verificar orden, reintento, permisos y retirada                                            |
| 4 · Descubrimiento y lectura         | Catálogo, lector y colección trabajan sobre publicaciones de fase 3                                                                                                           | Encontrar una obra, seguirla, leer en ambos modos, retomar en otro dispositivo y cambiar su estado                                                             |
| 5 · Descargas y gestión              | Procesamiento, perfil y administración                                                                                                                                        | Descargar ZIP autorizado, denegar otro, editar perfil, revocar permisos y verificar registros                                                                  |
| 6 · Validación previa al lanzamiento | QA independiente y orquestador                                                                                                                                                | Pruebas integradas, accesibilidad, recuperación, costes, revisión de contenido y autorización de despliegue documentados                                       |

## Pruebas de aceptación prioritarias

1. Registrar dos lectores y un publicador. Comprobar que un lector no puede consultar la colección del otro ni publicar por API. Un publicador tampoco puede modificar obras sin asignación.
2. Importar 1.jpg, 10.jpg y 2.jpg. Verificar 1–2–10, mover 10 al inicio con teclado, recargar, publicar y contrastar miniaturas, lector y ZIP.
3. Procesar PDF con página girada, PDF dañado y lote fuera de límite. Simular interrupción y doble publicación. Esperar diagnóstico, un único capítulo y ningún borrador visible.
4. Entrar desde Últimos, guardar como Pendiente, cambiar a Siguiendo, llegar a la página 6 y volver desde otro dispositivo. Verificar que marcar Terminado y quitar de la colección conservan el punto de lectura.
5. Corregir una página con lectores activos. Verificar que la revisión anterior se mantiene hasta publicar, que no se duplican novedades y que la retirada corta nuevos accesos.
6. Comprobar filtros combinados, biblioteca vacía, red interrumpida, navegación por teclado, zoom y tamaños definidos en AGENTS.md. Verificar que un enlace de descarga vencido no funciona.
7. Restaurar una copia en un entorno aislado. Comparar usuarios, revisiones publicadas, orden de páginas y referencias a objetos.
8. Retirar el rol de un publicador con la sesión abierta y una importación en cola. Denegar nuevas acciones y comprobar que el trabajo pendiente no permite publicar ni acceder al borrador.
9. Reiniciar la VM, interrumpir Redis y agotar el espacio en un entorno de pruebas. Comprobar alertas, reintentos sin duplicados y conservación de las revisiones publicadas.

## Registro de revisión inicial

| Fuente              | Hallazgo                                                                               | Resolución propuesta                                                                        |
| ------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Luna · producto     | La colección y la lectura pueden desincronizarse o pisarse entre dispositivos          | Datos separados, versiones y elección explícita en conflictos                               |
| Luna · arquitectura | Una importación parcial o duplicada podría quedar pública                              | Revisiones privadas, reintentos idempotentes y publicación transaccional                    |
| Luna · arquitectura | Los ZIP repetidos elevan coste y la URL puede sobrevivir a una retirada                | Reutilización temporal por revisión, autorización por solicitud y enlaces breves            |
| Luna · VM           | Un fallo de disco afecta a todos los servicios                                         | Respaldar datos y metadatos fuera de la VM y ensayar restauración                           |
| Luna · permisos     | Un trabajo puede sobrevivir a la revocación del rol                                    | Validar alcance al ejecutar y reservar la publicación para una acción explícita autorizada  |
| Orquestador         | Exigir sesión para toda lectura contradice la exploración pública                      | Permitir lectura de derivados publicados y limitar originales, borradores y descargas       |
| Orquestador         | El borrador previo usa Express y SQLite. El lector importa una hoja de estilos ausente | Mantener los borradores fuera de la base aprobada. Revisar qué reutilizar al iniciar fase 1 |

Esta tabla describe la revisión documental inicial. Cada auditoría futura registrará fase, responsable, versión, escenarios, evidencia, severidad, corrección y resultado de la repetición.

## Auditoría de fase 1

- Playwright recorre Inicio, ficha, lector, colección y Estudio a 360, 768 y 1440 px. El prototipo usa fragmentos de URL y datos locales. Solo la obra destacada tiene una página ilustrada adicional a la portada.
- El [ensayo de procesamiento](PROCESAMIENTO.md) cubre PDF ilustrado y lote de imágenes. Se corrigió la aceptación de SVG y una incompatibilidad entre versiones de canvas.
- [Prisma](DATOS.md) se validó sobre PostgreSQL local. Una segunda migración permite mantener la identidad de páginas entre revisiones.
- Los cuatro servicios de Compose respondieron a sus comprobaciones de salud. El [ensayo S3](PRUEBA-S3.md) se ejecuta en el paquete API. Falta conectar estos componentes a la publicación real.
