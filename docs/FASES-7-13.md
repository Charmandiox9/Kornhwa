# Kornhwa · Fases 7 a 13

[Plan general](PLAN.md) · [Sistema](SISTEMA.md) · [Infraestructura](INFRAESTRUCTURA.md) · [Despliegue](DESPLIEGUE-COOLIFY.md)

**Estado del ciclo.** La fase 7 se verificó en local. Las casillas abiertas indican entregas pendientes de verificación. El objetivo del ciclo es que un publicador pueda preparar varios capítulos, un lector encuentre y retome contenido real y un administrador detecte y resuelva fallos desde una VM autohospedada.

## Orden de ejecución

1. Cerrar la fase 7 antes de incorporar cambios funcionales. Tomar medidas de referencia con datos propios.
2. Ejecutar 8A, 8B y 8C en paralelo con responsables separados. Diseñar la navegación y el lector mientras se estabilizan los contratos.
3. Integrar 9A primero. Iniciar el lector en cuanto haya rutas y datos, sin esperar al rediseño completo del inicio. Avanzar con Estudio en paralelo cuando esté disponible 8B.
4. Preparar las definiciones de métricas de 12B durante 8A. Entregar las secciones sociales y personalizadas solo cuando tengan datos reales. Integrar el panel con los eventos del Estudio.
5. Repetir la validación conjunta en 13 y dejar constancia de lo que requiere acceso a la VM.

La prioridad de producto es la lectura. El primer recorrido demostrable tras estabilizar el sistema debe permitir abrir un enlace, elegir capítulo, leer y retomar desde otro dispositivo.

## 7 · Recuperar una base verificable

**Responsables** — Plataforma, web y QA. Puntos de partida en `compose.prod.yaml`, `apps/api/src/modules/health/health.controller.ts`, `apps/web/app/page.tsx` y `apps/api/test/studio.integration.mjs`.

- [x] **7A · Esquema.** Verificar el estado de Prisma en una base vacía y en una copia anterior a `20261221050000_work_metadata`. Automatizar una ejecución única de `prisma migrate deploy` antes de habilitar API y worker. Documentar respaldo, compatibilidad y recuperación ante fallo. Evitar resetear bases existentes.
- [x] **7B · Disponibilidad.** Mantener una señal de proceso vivo y añadir una comprobación de disponibilidad con tiempos máximos. Comprobar base y esquema, distinguir degradación de cola y almacenamiento, conectar los controles de Compose y exponer detalles operativos solo a administración.
- [x] **7C · Datos reales.** Aislar las demos en pruebas o desarrollo. Retirar tarjetas, destacados, lector y guardados ficticios del flujo público. Unificar la consulta de texto, alias, tipo, género y estado. Diferenciar carga, catálogo vacío, cero coincidencias y fallo con reintento. No mezclar las claves locales de la demo con el progreso real.
- [x] **7D · Regresiones.** Sustituir `#pub-work` por la selección de la obra creada y los botones accesibles «Gestionar capítulos» y «Gestionar». Actualizar los selectores del lector. Cubrir orden con teclado, deshacer, guardar, publicar, corregir, retirar, PDF dañado, reintento y PDF válido. Integrar la prueba en CI con datos aislados y limpieza garantizada.

**Cierre.** Reproducir el fallo por esquema antiguo y verificar que el servicio no recibe tráfico incompatible. Tras migrar, crear una obra y consultar el catálogo sin errores 500. Probar «Cancelado» con cero resultados y con una coincidencia entre varias obras. Verificar que una base vacía no muestra las seis tarjetas de ejemplo. Ejecutar `pnpm test:studio` tal como está versionado.

## 8 · Rendimiento, fiabilidad y organización

**Responsables** — API y datos para 8A, worker y almacenamiento para 8B, descargas para 8C. El orquestador integra los cambios de esquema y tipos compartidos.

- [x] **8A · Catálogo.** Separar resumen, detalle y capítulos en `modules/catalog/catalog.service.ts`. Dar a cada tarjeta portada, metadatos breves, conteo y última publicación. Consultar el estado privado del lector por lote. Paginar obras, capítulos y novedades con límites, orden estable y desempate por ID. Conservar temporalmente el contrato anterior hasta migrar sus consumidores. _(Implementado y cubierto por pruebas unitarias; falta medir planes `EXPLAIN` con catálogo sintético.)_
- [x] **8B · Importaciones.** Ampliar la reconciliación de `apps/worker/src/main.ts`. Recorrer lotes sin bloquear trabajos posteriores, registrar vencimiento de la reserva y renovar mientras haya actividad. Distinguir fallos transitorios de terminales, limitar reintentos con espera creciente y exigir una reserva vigente para confirmar. Revalidar revisión, rol y asignación. Conservar PostgreSQL como registro durable y BullMQ como cola. _(Implementado; falta ensayo integrado con >100 trabajos inválidos y reinicio de Redis/worker.)_
- [x] **8C · ZIP.** En `modules/downloads/downloads.service.ts`, transmitir cada objeto por fragmentos, calcular CRC incrementalmente y respetar el ritmo de escritura del cliente. Limitar concurrencia por usuario y global, liberar recursos al cancelar y verificar permisos. Mantener orden, nombres y compatibilidad del archivo. _(Implementado con Data Descriptor `0x0808` y pruebas unitarias; falta extracción concurrente integrada.)_
- [ ] **8D · Objetos.** Generar miniaturas adaptativas y servir el tamaño apropiado. Inventariar objetos huérfanos tras fallos y reintentos. _(Inventario en modo solo lectura implementado en `scripts/inventory-orphans.mjs`; faltan miniaturas adaptativas adicionales y ejecución contra S3 activo.)_
- [x] **8E · Caché.** Comparar consultas optimizadas con una caché Redis independiente de la cola si la carga lo justifica. _(Decisión registrada en `PLAN.md`: se pospone Redis de caché dedicada hasta que las mediciones sobre catálogo sintético lo justifiquen.)_

**Cierre.** Comparar antes y después con el mismo catálogo sintético, registrando consultas, bytes, latencia p95 y memoria máxima. Multiplicar por diez los capítulos de una obra sin aumentar proporcionalmente el resumen. Simular más de 100 trabajos inválidos seguidos de uno válido, reiniciar Redis y worker y comprobar que se publica una sola revisión. Extraer y comparar ZIP concurrentes, cortar una descarga y comprobar que libera su plaza. Verificar retirada con caché caliente. Registrar el resultado aunque se decida omitir la caché.

### Modularización durante las entregas

La [organización del backend](../apps/api/README.md) se adelantó al inicio de la fase 8. Las áreas de capítulos y publicación comparten el módulo `studio`. Las cuentas se gestionan en `identity` y la administración en `admin`. Las optimizaciones de las fases siguientes se implementarán sobre esos módulos.

Extraer por flujo después de cubrirlo con pruebas. Conservar Next.js, NestJS como monolito modular, Prisma, PostgreSQL 17.10 Alpine, Redis 7.0 Alpine, SeaweedFS y worker independiente. Mantener las rutas de Next en `app/` y mover lógica y componentes a `apps/web/features/`. En `apps/api/src/modules/` separar controladores HTTP, servicios y consultas.

| Momento | Web                                                                                                                              | API                                                    |
| ------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 8 y 9   | `catalog`                                                                                                                        | `catalog`, `chapters`, `media`, `downloads`            |
| 10      | `reader`                                                                                                                         | Progreso y preferencias en `library`                   |
| 11      | Extraer de `publisher.tsx` los componentes de `studio/dashboard`, `works`, `chapters`, `uploader` y `page-editor` bajo `studio/` | `publishing`                                           |
| 12      | `library`, `profile`, `admin`                                                                                                    | `auth`, `users`, `administration` y resto de `library` |

Cada extracción debe conservar permisos y contratos observables. Separar el commit de reorganización del cambio funcional.

## 9 · Navegación, catálogo e inicio editorial

**Responsables** — Web, diseño y catálogo. Mantener fondo oscuro, acentos violetas, Manrope, Inter y portadas 2:3. Validar primero la jerarquía con obras de títulos largos, portada ausente y catálogo pequeño.

- [x] **9A · Rutas.** Migrar enlaces y pantallas progresivamente al App Router (`/`, `/biblioteca`, `/ultimos`, `/obra/[id]`, `/leer/[id]`, `/mi-biblioteca`, `/estudio`, `/admin`) con metadatos y URL canónica en páginas públicas, conservando compatibilidad con hashes antiguos. _(Pendiente: persistir filtros y orden en query string y restauración de posición.)_

| Entrada anterior                        | Destino previsto                                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `/#inicio`, `/#biblioteca`, `/#ultimos` | `/`, `/biblioteca`, `/ultimos`                                                                   |
| `/#serie/{id}`                          | Resolver la obra real en `/obra/[slug]`                                                          |
| `/#publicado/{id}`                      | Resolver capítulo en `/leer/[slug]/[numero]`, por ejemplo `/leer/mi-obra/106`                    |
| `/#mis-manhwas`, `/mis-manhwas`         | `/mi-biblioteca`, conservando «Mis manhwas» como título                                          |
| `/#estudio`, `/#admin`                  | `/estudio`, `/admin` y subrutas protegidas                                                       |
| `/#obra/5`, `/#leer/5` de demostración  | Solo mapear con equivalencia verificada. En otro caso explicar la retirada y ofrecer el catálogo |

Usar el ID estable internamente para progreso y permisos. Normalizar decimales, conservar alias cuando cambien slug o número y evitar reasignar enlaces históricos a otro capítulo. Respetar orden editorial para especiales. Esta propuesta actualiza la forma de URL del sistema inicial.

- [x] **9B · Tarjetas.** Insignias discretas de Manga, Manhwa, Manhua y Cómic. Acción rápida de guardar, pendientes de lectura y barra de progreso para cuentas. Sinopsis al pulsar control táctil accesible. Reservar espacio con esqueletos de carga (`CardSkeleton`). _(Puntuación y seguidores quedan para 12B.)_
- [x] **9C · Ficha.** Banner panorámico independiente con portada superpuesta. Mostrar autor, artista, demografía, año, alias, sinopsis y géneros. Elegir «Empezar» o «Continuar» según progreso. Buscar capítulos, invertir orden y distinguir leídos y pendientes. _(Similares y estadísticas quedan para 12B.)_
- [x] **9D · Inicio.** Carrusel manual accesible sin rotación automática. «Continuar leyendo» con progreso y enlace directo para lectores recurrentes. «Últimos capítulos» y «Obras terminadas». En «Últimos», alternar todo y seguidas. Ocultar secciones sin contenido útil. _(Selección editorial en admin, recién agregados separados, tendencias y recomendaciones quedan para 12B/12C.)_

**Cierre.** Abrir enlaces antiguos y nuevos directamente, recargar y volver desde ficha y lector. Probar sesión nueva y recurrente. Retirar un destacado y comprobar que desaparece de inicio y búsquedas. Validar carrusel, filtros y acciones de tarjeta con teclado y tacto.

## 10 · Lector y continuidad

**Responsables** — Lector y biblioteca. Compartir el componente de lectura con la vista previa editorial. Partir de los modos y del progreso ya implementados.

- [x] **10A · Prioridad alta.** Lectura vertical continua, paginada izquierda a derecha y japonesa derecha a izquierda. Ancho configurable, navegación anterior/siguiente. Ocultar controles por inactividad, conservarlos al recibir foco y permitir recuperarlos con toque o teclado. Omitir navegación global. Objetivos táctiles mínimos de 44 × 44 px en acciones principales.
- [x] **10B · Prioridad alta.** Guardar capítulo, página estable (`stableId`) y posición al detenerse, reanudar tras cambio de dispositivo o corrección editorial, y manejar conflictos `409`. Precargar hasta 2 páginas vecinas en modo paginado y reintentar imágenes fallidas por separado. _(Pendiente: importación de historial local del visitante y prueba E2E de rotación/dos sesiones.)_
- [x] **10C · Prioridad media.** Separación entre páginas (`0/4/12/24 px`), fondo negro, gris o blanco suave y pantalla completa cuando esté disponible. Preferencias persistentes en `localStorage` (`kornhwa:reader-prefs:v1`).
- [x] **10D · Prioridad baja.** Doble página opcional en modo paginado para pantallas anchas, respetando sentido `ltr`/`rtl`.

**Cierre.** Leer una imagen larga hasta la mitad y retomar en otro ancho en el mismo punto relativo. Probar dos sesiones concurrentes, una página sustituida y una conexión interrumpida. Recorrer ambos sentidos con teclas y gestos sin alterar el orden guardado. Verificar que la vista previa no modifica el historial personal.

## 11 · Estudio editorial

**Responsables** — Estudio, publicación y worker. Conservar el panel actual y el flujo individual de imágenes, PDF y CBZ.

- [x] **11A · Importación por lotes.** Agrupar archivos por capítulo, duplicar metadatos seleccionados sin copiar identificadores o permisos, validar números y confirmar el resumen antes de crear borradores. _(Endpoint `POST /api/studio/works/:workId/chapters/batch` y panel `BatchChaptersPanel.tsx` en Estudio para crear hasta 50 borradores validados informando duplicados omitidos.)_
- [x] **11B · Editor.** Selección múltiple, movimiento en bloque, deshacer y alternativa de teclado al arrastre. Bajo 420 px usar lista compacta con miniatura y acciones de 44 px. Mantener el orden manual al reintentar. Previsualizar el borrador con las preferencias del lector de 10A mediante autorización privada del Estudio sin alterar historial ni métricas.
- [x] **11C · Programación.** Registrar instante UTC, zona horaria, revisión y responsable (`ChapterRevision.scheduledAt`/`scheduledById`/`scheduledTimezone`). Permitir programar o cancelar (`POST/DELETE /api/studio/chapters/:id/schedule`). El worker (`publishScheduledRevisions`) revalida permisos, asignación y estado de la obra al ejecutar, recupera vencimientos tras reinicio y evita duplicar publicaciones mediante CAS. _(Pendiente: controles visuales de calendario/hora en la UI del Estudio.)_
- [x] **11D · Versiones.** Mostrar autor, fecha y cambios. Restaurar una versión como nuevo borrador y exigir confirmación de publicación. Conservar la versión pública hasta completar el cambio. _(Backend y UI implementados en `RevisionHistory.tsx`: lista de revisiones, clonado seguro en S3, restauración como borrador `READY` y auditoría `REVISION_RESTORED`; estadísticas por obra quedan para 12B.)_

**Cierre.** Subir tres capítulos con un archivo dañado y reintentar solo el fallido. Verificar el orden 1, 2, 10 y su modificación en móvil. Probar cancelación, reinicio, pérdida de rol y corrección mientras hay publicación programada. Restaurar una versión preservando el historial de auditoría y comprobar que un visitante no accede a borradores.

## 12 · Biblioteca personal, descubrimiento y administración

**Responsables** — Biblioteca, datos y administración. Acordar antes de las migraciones la retención de eventos, su eliminación y el coste de almacenamiento. Mantener las métricas operativas separadas de la actividad personal.

- [ ] **12A · Historial y listas.** Historial privado completo, cronológico y paginado con fecha, obra, capítulo, posición, búsqueda, reanudación y borrado. Explicitar desde qué fecha se dispone de eventos. Listas personalizadas privadas con creación, cambio de nombre, eliminación y pertenencia múltiple. Separarlas de los estados Siguiendo, Pendiente, Terminado, En pausa y Abandonado. Hacer visibles las pestañas desplazables y llevar la activa a pantalla. Quitar una obra de una lista conserva progreso e historial.
- [ ] **12B · Estadísticas y descubrimiento.** Propuesta inicial de seguidores por estado Siguiendo, favoritos por marca explícita y una valoración editable por cuenta y obra. Mostrar media y cantidad de votos. Definir lectura válida por avance registrado, deduplicar por cuenta y obra dentro del periodo y excluir previsualizaciones. Crear agregados para tendencias diarias, semanales y mensuales, géneros populares y estadísticas por obra. Calcular recomendaciones con géneros y biblioteca personal, excluir retiradas y ofrecer novedades a cuentas sin historial. Mostrar solo agregados públicos, sin exponer quién lee cada obra.
- [ ] **12C · Administración.** Ampliar el panel existente con actividad, uso de almacenamiento, cola pendiente, antigüedad, duración, fallos y reintentos controlados. Integrar destacados y banners de 9D. Gestionar límites de subida y descarga por tamaño, cantidad y concurrencia, aplicados en servidor. Ampliar `AuditEvent` con actor, fecha, acción, recurso y resultado para cambios de roles, límites, programación, restauración, destacados y reintentos. Permitir filtrar el registro y fijar retención.
- [ ] **12D · Ampliaciones posteriores al mínimo.** Planificar en entregas separadas calendario y notificaciones de nuevas publicaciones con preferencias, comentarios con spoilers, reportes y moderación, perfil público voluntario y PWA instalable. Mantener el historial privado. Antes de habilitar comentarios validar el flujo de reporte, revisión y retirada. Evitar almacenar contenido privado en la caché de la PWA.

**Cierre.** Verificar aislamiento entre dos cuentas y acceso restringido de publicadores. Probar retirada de obras, borrado de cuenta, valoración editada, relecturas y cambios de periodo con datos controlados. Comprobar que los totales coinciden con los datos de prueba y que toda acción administrativa relevante deja registro. Las ampliaciones 12D se pueden entregar después de 13.

## 13 · Validación previa a producción

**Responsables** — Plataforma y QA independiente. Usar los Dockerfiles y `compose.prod.yaml` existentes. Seguir el [procedimiento para Coolify](DESPLIEGUE-COOLIFY.md).

- [ ] **13A · Capacidad.** Repetir pruebas con navegación, lector, importaciones y descargas simultáneas. Registrar CPU, memoria, disco, tráfico, latencia p95, errores y demora de cola. Fijar límites de concurrencia según la VM medida y comparar con 8. Documentar coste de miniaturas, versiones y respaldos.
- [ ] **13B · Recuperación.** Ensayar instalación limpia y actualización, creación del bucket privado, alta del administrador inicial, SMTP y recuperación de cuenta. Restaurar PostgreSQL y objetos en un entorno aislado, reconstruir la cola y comprobar lectura y descarga. Registrar tiempos, pérdida máxima observada y procedimiento para volver a la versión compatible.
- [ ] **13C · Entrega.** Probar con y sin Nginx multimedia, comprobar retirada tras caché, revisar permisos y ejecutar los recorridos integrados. Registrar versión, evidencias, límites, incidencias, responsables y decisión de lanzamiento. El despliegue real requiere autorización explícita.

**Cierre.** Bloquear la entrega ante pérdida de datos, exposición de borradores, permisos incorrectos, fallo del recorrido principal o restauración fallida. Distinguir pruebas locales de las ejecutadas en la VM. Registrar como pendientes las comprobaciones remotas que no hayan podido realizarse.

## Reglas para cada fase

- El orquestador acuerda contrato, archivos exclusivos, datos de prueba, exclusiones y aceptación antes de delegar en GPT Luna 6.0. Un único responsable modifica cada archivo compartido. Los agentes no vuelven a delegar. El orquestador revisa diferencias y reproduce el flujo integrado.
- Comparar el comportamiento anterior y posterior con pruebas propias. Ejecutar formato, `pnpm typecheck`, `pnpm test`, `pnpm build` y las integraciones aplicables. Para 13 repetir `pnpm test:auth`, `pnpm test:media`, `pnpm test:studio`, `pnpm test:library`, `pnpm test:phase5` y `pnpm test:web` con servicios aislados.
- En cada pantalla verificar 360, 768 y 1440 px, teclado, foco, zoom, contraste, movimiento reducido, carga, vacío, error y recuperación. Conservar capturas de los flujos de aceptación sin datos privados.
- Versionar migraciones, documentar cambios de producto, costes, permisos y datos. Hacer commits por responsabilidad. Marcar una casilla solo tras registrar versión, pruebas, resultados, riesgos y pendientes en el [plan general](PLAN.md).
