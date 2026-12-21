# Kornhwa · Auditoría técnica previa al lanzamiento (Fase 6)

> **Alcance:** Auditoría de solo lectura sobre la documentación del sistema (`PLAN.md`, `INFRAESTRUCTURA.md`, `FASE3.md`, `FASE4.md`, `FASE5.md`, `MEDIA.md`, `IDENTIDAD.md`, `PROCESAMIENTO.md`, `DATOS.md`, `SISTEMA.md`), configuración de infraestructura (`compose.yaml`, `.env.example`, `infra/`, `.github/workflows/verify.yml`) y código fuente de `@kornhwa/api`, `@kornhwa/worker`, `@kornhwa/web` y `@kornhwa/database`.  
> **Nota metodológica:** Este documento recoge exclusivamente hallazgos verificados en archivos del repositorio. La ejecución completa de la suite de pruebas y las validaciones sobre VM/Coolify quedan reservadas para el cierre del orquestador en la sección 5.

---

## 1. Resumen ejecutivo de estado del lanzamiento

### Qué está listo localmente
- **Núcleo funcional (Fases 1–5 implementadas en código):**
  - **Identidad (`apps/api/src/auth.ts`, `identity.controller.ts`):** Better Auth con adaptador Prisma sobre PostgreSQL, verificación obligatoria de correo (`requireEmailVerification: true`), revocación de sesiones al restablecer contraseña (`revokeSessionsOnPasswordReset: true`), perfil `GET/PATCH /api/me` y comprobaciones de acceso `/api/studio/access` y `/api/admin/access`.
  - **Estudio y procesamiento (`apps/api/src/studio.controller.ts`, `studio-storage.ts`, `apps/worker/src/main.ts`, `apps/worker/src/index.ts`):** Flujo completo con borrador privado, carga multipart acotada (150 MB, 200 archivos, 15 MB por imagen), outbox durable en tabla `Job` + reconciliación BullMQ cada 5 s, rasterizado PDF (`pdfjs-dist` + `@napi-rs/canvas`), conversión WebP + miniaturas (`sharp`), preservación de `Page.stableId` entre revisiones, control optimista por `version`, publicación transaccional y retirada de capítulo/obra.
  - **Catálogo, biblioteca y lector (`apps/api/src/catalog.controller.ts`, `library.controller.ts`, `publications.tsx`):** Catálogo público filtrado solo a obras visibles y capítulos publicados con `pageCount > 0`; biblioteca personal aislada por `userId`; progreso separado de colección con bloqueo optimista (`409`); historial `ReadChapter` preservado tras quitar de colección.
  - **Descargas y administración (`apps/api/src/downloads.controller.ts`, `admin.controller.ts`, `admin.tsx`):** Descarga ZIP STORE con comprobación de sesión, estado publicado y `downloadsEnabled`; panel `#admin` con gestión de roles (`PUBLISHER`, `ADMIN`), asignaciones por obra, bloqueo de auto-revocación de `ADMIN` (`409`) y registro en `AuditEvent`.
  - **Entrega multimedia opcional (`apps/api/src/media.controller.ts`, `infra/nginx/media.conf.template`):** Subsolicitud `auth_request /_published` hacia NestJS antes de servir caché Nginx (`512m`, 5 min), sin reenviar cookies ni cabeceras del usuario.
- **Entorno local reproducible (`compose.yaml`, `scripts/init-local.mjs`, `.github/workflows/verify.yml`):** Infraestructura de desarrollo (PostgreSQL 17.10, Redis 7.0 con AOF y `noeviction`, SeaweedFS 4.00 S3 privado, Mailpit y perfil opcional `media`), migraciones Prisma versionadas y pipeline de CI definido en GitHub Actions.

### Qué requiere la VM / Coolify antes de abrir producción
- **Empaquetado de producción ausente en el repositorio:** `compose.yaml` solo define los servicios de respaldo (`postgres`, `redis`, `seaweedfs`, `mailpit`, `media`). **No existen todavía `Dockerfile` ni un Compose de producción** para `apps/web`, `apps/api` y `apps/worker`, ni configuración explícita de `trust proxy` en Express/NestJS (`apps/api/src/main.ts`) para TLS terminado en el proxy de Coolify.
- **Secretos y credenciales de producción:** Sustituir todas las credenciales de `.env.example`, `compose.yaml` (`local-change-me`) e `infra/seaweedfs/s3.json` (`kornhwa-local-access` / `local-secret-change-me`), además de crear previamente el bucket `S3_BUCKET` en SeaweedFS (en `NODE_ENV=production`, `studio-storage.ts` no lo crea automáticamente).
- **Correo SMTP real y DNS:** Reemplazar Mailpit por un proveedor/servidor SMTP productivo con TLS y remitente verificado (`SMTP_FROM`), y probar entrega real de verificación y recuperación.
- **Provisionamiento del primer `ADMIN`:** No existe script de semilla ni variable de arranque; debe ejecutarse un procedimiento controlado para otorgar `ADMIN` al primer usuario verificado.
- **Límites de recursos, observabilidad y copias de seguridad:** Medir consumo real de RAM con PDFs multipágina en el worker y ZIPs grandes en la API, fijar límites de memoria por contenedor, configurar copias externas cifradas de PostgreSQL + SeaweedFS y ejecutar una restauración de prueba en entorno aislado.
- **Verificación en CI remota y suite integral:** Ejecutar el workflow de GitHub Actions en remoto y completar la batería E2E local/staging (sección 5).

---

## 2. Matriz de verificación de seguridad y permisos (código real)

| Dominio | Implementación verificada en código | Estado | Observaciones / Brechas detectadas |
|---|---|---|---|
| **Autenticación y sesiones** | `apps/api/src/auth.ts` (`betterAuth` con `prismaAdapter`, `requireEmailVerification: true`, `revokeSessionsOnPasswordReset: true`); `main.ts` monta `authHandler` en `/api/auth` y `/api/auth/*`. Todos los controladores protegidos llaman a `auth.api.getSession({ headers })`. | **Conforme con reservas** | Falta configurar `trust proxy` en `NestFactory.create` (`apps/api/src/main.ts`) para que Express/Better Auth reciban IP y esquema HTTPS reales tras el proxy de Coolify. Verificar `rateLimit` de Better Auth en producción. |
| **Aislamiento por `userId`** | `LibraryController` (`apps/api/src/library.controller.ts`) deriva siempre `userId` de `session.user.id` en `requireUser()`. Todas las consultas/mutaciones filtran por `{ userId, workId }` o `{ userId, chapterId }` y nunca aceptan `userId` del body/query. | **Conforme** | `GET /api/library/works/:workId`, `collection` y `progress` aíslan estrictamente por sesión. |
| **Validación de rol y asignación en servidor** | `IdentityController`, `AdminController`, `StudioController` y `apps/worker/src/main.ts` consultan `userRole` y `workAssignment` directamente en PostgreSQL en cada petición/ejecución (no confían en claims de sesión). `StudioController` revalida dentro de `$transaction` vía `authorizeWrite()` en creación/importación/reemplazo/publicación. `AdminController.revokeRole` bloquea auto-revocarse `ADMIN` (`409`). | **Conforme con detalle menor** | En `StudioController.retry`, `reorder`, `withdrawChapter` y `withdrawWork`, la verificación de asignación se hace antes de `$transaction` y no llama a `authorizeWrite(tx, ...)` dentro de la transacción (aunque `retry` queda protegido por la triple comprobación del worker y `reorder` por bloqueo optimista `status: "READY"`). `withdrawWork` sí actualiza obra y capítulos atómicamente. |
| **Protección CSRF / Origin / CORS** | `main.ts` **no** habilita CORS (`enableCors` ausente). Todas las mutaciones en `AdminController`, `IdentityController` (`PATCH /api/me`), `LibraryController` y `StudioController` validan `origin === new URL(BETTER_AUTH_URL).origin` si `Origin` está presente, o exigen cabecera personalizada `X-Kornhwa` (`admin` / `account` / `library` / `studio`) cuando `Origin` es `undefined`. | **Conforme con bug puntual (P1)** | En `apps/api/src/studio.controller.ts` (línea 76), `new URL(expected).origin` **no tiene `try/catch`** (a diferencia de los otros tres controladores); si `BETTER_AUTH_URL` estuviera mal formada, lanzaría `TypeError` (500) en lugar de `403`. `BETTER_AUTH_URL` debe coincidir exactamente con el origen público HTTPS final. |
| **Privacidad S3 / Nginx y acceso a borradores** | `infra/seaweedfs/s3.json` requiere credenciales para S3; `s3.integration.ts` verifica HTTP `403` ante lectura anónima. `CatalogController` filtra `status NOT IN ('DRAFT','WITHDRAWN')` y capítulos `PUBLISHED` con `pageCount > 0`. `MediaController` solo sirve `PUBLISHED` + `currentRevisionId === revisionId` + `mimeType === 'image/webp'`. `StudioController.page` / `thumb` exigen rol y asignación para leer borradores. `infra/nginx/media.conf.template` bloquea métodos distintos de `GET/HEAD`, rechaza query strings (`$args != ""`), desactiva reenvío de cabeceras/body del cliente (`proxy_pass_request_headers off`) y ejecuta `auth_request /_published` en cada lectura de `/media/pages/:id`. | **Conforme** | Ningún objeto `originals/`, revisión en borrador/fallida o capítulo retirado es accesible por `/api/media/*`, `/media/*` ni `/api/catalog/*`. Requiere mantener puertos de SeaweedFS, PostgreSQL y Redis privados en la red interna de Coolify. |
| **Cabeceras `Cache-Control` y seguridad HTTP** | `CatalogController`, `LibraryController`, `DownloadsController`, `AdminController`, `IdentityController` (`GET/PATCH /me`) y `MediaController.access` envían `Cache-Control: no-store`. `StudioController` envía `private, no-store` / `no-store`. `MediaController.get` y Nginx envían `Cache-Control: private, no-cache` y `X-Content-Type-Options: nosniff`. `DownloadsController` añade `nosniff` y `Content-Disposition: attachment`. `/restablecer/route.ts` añade `Cache-Control: no-store` y `Referrer-Policy: no-referrer`. | **Conforme con detalle menor** | `GET /api/studio/access` y `GET /api/admin/access` (`identity.controller.ts` líneas 144–161) no declaran `@Header("Cache-Control", "no-store")`. Tampoco hay cabeceras globales como `Strict-Transport-Security`, `X-Frame-Options` o CSP (pueden añadirse en proxy de Coolify o middleware). |
| **Validación de archivos (carga)** | `studio-storage.ts` valida campo único `files`, máx. 200 archivos, 150 MB por lote (`content-length` + medidor de stream + busboy), 15 MB por imagen, extensión PDF única o lote de imágenes, nombres `<= 240` chars y genera claves S3 opacas `originals/{uuid}/{i}`. `apps/worker/src/index.ts` verifica cabecera real con `sharp(...).metadata()` (`jpeg`/`png`/`webp`), `limitInputPixels: 40_000_000`, `failOn: "error"`, y captura errores de `pdfjs-dist` (PDFs rotos/cifrados) devolviendo `ProcessingError`. | **Conforme con brecha de limpieza (P2)** | `apps/web/app/api/studio/chapters/[id]/import/route.ts` hace streaming directo sin buffering en Next.js; sin embargo, `POST /api/studio/pages/:id/replace` pasa por el rewrite estándar de Next.js. Además, no hay limpieza programada (`cron`/GC) para objetos en `originals/` ya procesados ni de revisiones huérfanas tras 24 h (indicado en `SISTEMA.md`). |
| **Descargas ZIP** | `downloads.controller.ts` exige sesión (`401`), valida formato de `chapterId` (`idPattern`), comprueba capítulo/revisión publicados (`404`) y `work.downloadsEnabled === true` (`403`), sanea el nombre de descarga (`sanitizeSlug`/`sanitizeNumber`), registra `AuditEvent` (`CHAPTER_DOWNLOADED`) y genera ZIP estándar STORE con `zlib.crc32`. | **Riesgo de memoria (P0/P1)** | Aunque autoriza correctamente, **descarga todas las páginas a un array en RAM y concatena el ZIP completo en memoria** antes de emitir el `StreamableFile` (detalle en sección 3). |

---

## 3. Riesgos técnicos y plan de mitigación priorizados

### P0 · Bloqueantes o críticos para lanzamiento en producción

1. **Ausencia de Dockerfiles / Compose de producción y configuración de red en Coolify**
   - **Evidencia:** `compose.yaml` solo define `media`, `postgres`, `redis`, `seaweedfs` y `mailpit` con puertos ligados a `127.0.0.1` y credenciales de desarrollo. No existen Dockerfiles para `apps/web`, `apps/api` y `apps/worker`. En `apps/api/src/studio-storage.ts` (línea 52), `ensureBucket()` omite crear `S3_BUCKET` cuando `NODE_ENV === "production"`.
   - **Impacto:** Imposibilidad de desplegar de forma reproducible en Coolify; fallo `503` al subir archivos si el bucket no fue creado; exposición accidental si se abre `mailpit` o puertos internos.
   - **Mitigación:** Crear Dockerfiles multi-stage (Node 24 + pnpm 10.31.0, con librerías nativas para `sharp` y `@napi-rs/canvas` en `worker`), definir `compose.prod.yaml` sin `mailpit` y con red interna privada, ejecutar `prisma migrate deploy` como paso previo único de despliegue y crear explícitamente el bucket privado `S3_BUCKET` en SeaweedFS antes de habilitar tráfico.

2. **Ensamblado completo en memoria del ZIP en `apps/api/src/downloads.controller.ts`**
   - **Evidencia:** En `downloadChapter` (líneas 207–221), cada página de S3 se consume íntegramente mediante `consumeStream()` a un `Buffer` guardado en `entries[]`, y `buildStoreZip(entries)` vuelve a duplicar el tamaño al ejecutar `Buffer.concat([...localParts, centralDirectory, endOfCentralDir])`.
   - **Impacto:** Un capítulo de 150–200 páginas (~200–400 MB) consume ~400–800 MB de memoria nativa/heap por petición. Dos o tres descargas simultáneas pueden provocar un **OOM kill** del contenedor de la API, afectando también a lectura y autenticación.
   - **Mitigación:**
     - *Corto plazo (pre-lanzamiento):* Migrar `buildStoreZip` a un generador/stream incremental (`Readable` o `PassThrough`) que haga streaming de cada cabecera local + chunks del `GetObjectCommand` directamente al cliente sin retener páginas anteriores en memoria (calculando `crc32` incremental sobre cada objeto o almacenando tamaño/CRC en metadatos de página/streaming con data descriptor bit `0x0008` de PKZIP), o limitar descargas concurrentes con un semáforo/cola y tope de bytes.
     - *Mediano plazo:* Implementar el contrato `JobType.DOWNLOAD_BUILD` ya definido en `schema.prisma` (línea 53) para cachear el ZIP por `revisionId` en S3 (prefijo `downloads/`) con caducidad de 24 h, tal como contempla `docs/SISTEMA.md`.

3. **Provisionamiento del primer administrador (`ADMIN`) y rotación de secretos**
   - **Evidencia:** No existe script de bootstrap ni seed de `ADMIN` en `scripts/`, `packages/database/` ni `apps/api/`. En `infra/seaweedfs/s3.json` y `.env.example` hay credenciales públicas locales (`kornhwa-local-access` / `local-secret-change-me`).
   - **Impacto:** Sin primer `ADMIN` no se pueden asignar roles `PUBLISHER` ni obras desde `#admin`. Usar credenciales por defecto en la VM comprometería S3 y PostgreSQL.
   - **Mitigación:** Documentar e implementar un script idempotente de un solo uso (o procedimiento SQL/Prisma auditado) que, tras registrar y verificar por correo la cuenta fundadora, inserte el rol `ADMIN` en `"UserRole"` y registre `AuditEvent`. Generar secretos únicos (`BETTER_AUTH_SECRET`, contraseñas de PostgreSQL y claves S3 en `s3.json` montado desde secreto en Coolify).

4. **SMTP de producción y entrega real de verificación/recuperación**
   - **Evidencia:** `apps/api/src/auth.ts` (`requireEmailVerification: true`) bloquea el inicio de sesión hasta verificar el correo. El transporte Nodemailer usa `secure: Number(SMTP_PORT) === 465`, sin timeouts explícitos ni reintentos, y solo se ha probado con Mailpit local.
   - **Impacto:** Si el SMTP de producción falla, tiene puertos STARTTLS bloqueados por el proveedor VPS o cae en spam por falta de SPF/DKIM/DMARC, ningún usuario nuevo podrá iniciar sesión ni recuperar su contraseña.
   - **Mitigación:** Configurar dominio remitente (`SMTP_FROM`) con SPF, DKIM y DMARC verificados, usar credenciales dedicadas en Coolify, verificar conectividad desde el contenedor `api` hacia el puerto SMTP elegido (465 TLS o 587 STARTTLS) y validar un flujo real de registro y recuperación antes de abrir acceso público.

---

### P1 · Riesgos altos que deben resolverse antes o inmediatamente al desplegar

5. **Consumo de memoria de PDF multipágina en `@kornhwa/worker`**
   - **Evidencia:** En `apps/worker/src/index.ts` (`processPdf`, líneas 128–161), todo el PDF (hasta 150 MB) se carga en memoria (`new Uint8Array(await readFile(file))`), y cada página (hasta 200 páginas de hasta 40 MP) reserva un canvas RGBA (`40M × 4 B = 160 MB` nativos en `@napi-rs/canvas`), exporta a PNG en memoria (`canvas.toBuffer("image/png")`) y ejecuta `sharp` dos veces. En `apps/worker/src/main.ts` (líneas 224–236 y 250–276), al corregir revisiones se descargan todas las páginas previas en memoria para calcular SHA-256 y se vuelve a decodificar cada WebP dos veces (`metadata()` + `stats()`). Los benchmarks actuales (`docs/PROCESAMIENTO.md`) solo midieron 1 página sintética (519 MB RSS pico) y 6 páginas de muestra (563 MiB RSS pico), nunca un PDF real de 100–200 páginas.
   - **Impacto:** Un PDF pesado puede agotar la RAM asignada al worker, reiniciar el proceso dejando el trabajo en `RUNNING` hasta la siguiente reconciliación (loop de OOM si el PDF sigue fallando).
   - **Mitigación:**
     1. Ejecutar un benchmark real con un PDF de **200 páginas** en Linux/Docker antes de dimensionar la VM y asignar reserva de memoria dedicada al contenedor `worker` (p. ej. límite ≥ 1.5–2 GiB con `concurrency: 1`).
     2. Reutilizar un solo buffer/lectura o stream en `processJob` (evitar releer el WebP con `sharp` 2 veces para `metadata`/`stats` cuando `outputPair` ya obtuvo dimensiones).
     3. Añadir detección de trabajos atascados/reintentos máximos (`attempts >= N`) en `reconcile()` para evitar bucles infinitos de OOM con un mismo PDF malicioso o descomunal.

6. **Backups, consistencia y restauración de PostgreSQL + SeaweedFS**
   - **Evidencia:** `compose.yaml` persiste datos en volúmenes Docker locales (`postgres_data`, `seaweedfs_data`, `redis70_data`), pero no hay scripts ni automatización de backup externo ni ensayo de restauración. PostgreSQL guarda claves `objectKey` que apuntan a SeaweedFS; si ambos backups se toman en instantes muy separados, puede haber referencias rotas o huérfanos.
   - **Impacto:** Fallo de disco o corrupción en la VM provoca pérdida irreversible de cuentas, progreso y capítulos publicados (punto único de fallo señalado en `docs/INFRAESTRUCTURA.md`).
   - **Mitigación:** Implementar copias diarias cifradas fuera de la VM (p. ej. `pg_dump --format=custom` + copia de volúmenes/filer de SeaweedFS o `rclone`/`restic` a almacenamiento externo), idealmente en ventana coordinada o con PostgreSQL tomado inmediatamente después de sincronizar SeaweedFS (los objetos publicados son inmutables). Verificar restauración completa en máquina limpia (ver sección 4).

7. **Contexto de proxy inverso (`trust proxy`), `BETTER_AUTH_URL` y bug menor en `StudioController`**
   - **Evidencia:** `apps/api/src/main.ts` no configura `trust proxy` en Express; `apps/api/src/studio.controller.ts` línea 76 ejecuta `new URL(expected).origin` sin `try/catch`; el proxy de Coolify terminará TLS en HTTPS hacia HTTP interno. Además, en `apps/api/src/studio-storage.ts` y `apps/web/app/api/studio/chapters/[id]/import/route.ts`, las cargas pueden alcanzar 150 MB y tardar decenas de segundos.
   - **Impacto:** Riesgo de cookies o detección de protocolo/IP incorrectos tras proxy, error 500 ante `BETTER_AUTH_URL` mal configurada, o cortes `413` / `504` en el proxy de Coolify (Traefik/Caddy/Nginx) si no se ajustan límites de cuerpo y timeouts para `/api/studio/chapters/:id/import`.
   - **Mitigación:** Añadir `try/catch` en `StudioController` igual que en los otros controladores; configurar `app.getHttpAdapter().getInstance().set("trust proxy", 1)` (o equivalente) en `main.ts` si la API está detrás de proxy confiable; validar `BETTER_AUTH_URL=https://<dominio>` y aumentar `client_max_body_size` / timeouts del proxy de Coolify ≥ 160 MB y ≥ 120 s para subidas del Estudio.

---

### P2 · Mejoras de robustez, escalabilidad y detalles menores

8. **Recolección de basura en SeaweedFS (`originals/` y revisiones fallidas/retiradas)**
   - **Evidencia:** `studio-storage.ts` borra objetos solo si falla la creación de la transacción (`discardFiles`), pero no borra `originals/{uuid}/...` tras completarse `IMPORT_PROCESSING`, ni limpia revisiones fallidas/temporales tras 24 h.
   - **Impacto:** Crecimiento continuo del disco en SeaweedFS con originales sin uso.
   - **Mitigación:** Programar limpieza periódica de `originals/` vinculados a trabajos `SUCCEEDED` (cuando ya no se permita reintento) y de objetos en `revisions/` sin referencia vigente ni historial retenido.

9. **Ausencia de paginación en listados y limitación de tasa (rate limiting)**
   - **Evidencia:** `GET /api/catalog`, `GET /api/library/collection`, `GET /api/studio/works`, `GET /api/admin/users` y `GET /api/admin/works` devuelven colecciones completas sin `take`/`skip`. Tampoco hay throttling explícito en endpoints públicos o costosos (`/api/downloads/chapters/:id`, `/api/catalog`).
   - **Impacto:** Degradación de latencia y memoria al superar cientos de obras, capítulos o usuarios, y exposición a abuso de descargas ZIP repetidas.
   - **Mitigación:** Añadir rate limiting en proxy o NestJS (especialmente en auth y descargas ZIP) y paginación por cursor/página al crecer el catálogo.

10. **Autenticación de Redis y detalle de localización en UI (`admin.tsx`)**
    - **Evidencia:** `apps/worker/src/main.ts` (líneas 37–40) solo lee `REDIS_HOST` y `REDIS_PORT`, sin `REDIS_PASSWORD`. En `apps/web/app/admin.tsx` (línea 737), la ficha resumen muestra `{selectedWork.type}` sin traducir (`MANGA`/`MANHWA`/`COMIC`), aunque el `<select>` de obras (línea 724) ya traduce `status` mediante `WORK_STATUS_LABELS`. También en `IdentityController`, `/api/studio/access` y `/api/admin/access` carecen de `Cache-Control: no-store`.
    - **Mitigación:** Mantener Redis estrictamente en red interna privada (o añadir soporte de `REDIS_PASSWORD`), añadir mapa de tipos en `admin.tsx` y `Cache-Control: no-store` en ambos endpoints de acceso.

---

## 4. Lista de comprobación operativa previa al despliegue en Coolify

### 4.1 Variables de entorno obligatorias en producción
- **Base de datos y cola:**
  - [ ] `DATABASE_URL` con usuario y contraseña robustos apuntando al servicio `postgres` interno.
  - [ ] `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` (sin valores `local-change-me`).
  - [ ] `REDIS_HOST` (nombre del servicio interno, p. ej. `redis`) y `REDIS_PORT=6379`.
- **Identidad y enlaces públicos:**
  - [ ] `BETTER_AUTH_URL=https://<tu-dominio>` (exacto, sin barra final, coincidiendo con `Origin` del navegador).
  - [ ] `BETTER_AUTH_SECRET` generado con ≥ 48 bytes aleatorios (`openssl rand -hex 48`).
  - [ ] `SMTP_HOST`, `SMTP_PORT` (`465` para TLS implícito o `587` para STARTTLS), `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` con dominio propio verificado.
- **Almacenamiento S3 (SeaweedFS):**
  - [ ] `S3_ENDPOINT` apuntando al servicio interno (p. ej. `http://seaweedfs:8333`).
  - [ ] `S3_BUCKET` (bucket privado **pre-creado** manualmente antes del arranque, ya que `NODE_ENV=production` desactiva la autocreación).
  - [ ] `S3_ACCESS_KEY` y `S3_SECRET_KEY` únicos, sincronizados con el archivo de configuración `s3.json` montado en SeaweedFS.
- **Enrutamiento Web / Media:**
  - [ ] `NODE_ENV=production`.
  - [ ] `API_ORIGIN=http://api:4000` (en el contenedor `web`, tanto en build/runtime según corresponda al rewrite de `next.config.ts`).
  - [ ] Si se activa el perfil `media`: `MEDIA_ORIGIN=http://media:8080` en `web` (definido **antes** de `next build` porque `next.config.ts` evalúa `MEDIA_ORIGIN` al compilar rewrites) y `MEDIA_API_HOST=api:4000` en `media`.

### 4.2 Volúmenes persistentes y privacidad de red
- [ ] `postgres_data` → `/var/lib/postgresql/data` (respaldado externamente).
- [ ] `seaweed_data` → `/data` (respaldado externamente; contiene datos y metadatos de master/filer).
- [ ] `redis_data` → `/data` con `--appendonly yes --appendfsync everysec --maxmemory-policy noeviction` (sin evicción para evitar corrupción de colas BullMQ).
- [ ] `media_cache` → `/var/cache/nginx` (solo si se activa `media`; **excluir de backups**, regenerable).
- [ ] **Puertos privados:** Verificar que `postgres` (5432), `redis` (6379), `seaweedfs` (8333 / consola / filer) y `api` directo no queden expuestos a `0.0.0.0` fuera de la red Docker privada; solo el proxy de Coolify recibe tráfico público `80/443`.
- [ ] **Mailpit deshabilitado:** Confirmar que `mailpit` no se despliega ni expone en producción.

### 4.3 Healthchecks, perfiles Compose y límites
- [ ] `api`: `GET http://127.0.0.1:4000/api/health` → `200 { "status": "ok" }`.
- [ ] `web`: HTTP `200` en `/`.
- [ ] `media` (si está activo el perfil `["media"]`): `wget -q -O /dev/null http://127.0.0.1:8080/healthz` → `204`.
- [ ] `postgres`: `pg_isready -U $POSTGRES_USER -d $POSTGRES_DB`.
- [ ] `redis`: `redis-cli ping`.
- [ ] `seaweedfs`: comprobación HTTP `403` en `http://127.0.0.1:8333/` (confirma S3 arriba y lectura anónima denegada).
- [ ] `worker`: comprobación de proceso activo y conectividad a PostgreSQL/Redis + límites de memoria (`mem_limit`) verificados tras benchmark de PDF multipágina.
- [ ] Migraciones: ejecutar `pnpm --filter @kornhwa/database exec prisma migrate deploy` una sola vez antes de arrancar la nueva versión de `api` y `worker`.

### 4.4 TLS/HTTPS y proxy inverso de Coolify
- [ ] Certificado TLS activo (Let's Encrypt en Coolify) y redirección `HTTP → HTTPS`.
- [ ] Enrutamiento del proxy: `/api/*` → `api:4000` (conservando prefijo `/api` y cabecera `Origin` / `Cookie` / `X-Kornhwa`), `/media/*` → `media:8080` (si se usa perfil `media`) y `/` → `web:3000`.
- [ ] Desactivar cualquier caché del proxy externo sobre `/api/*` y permitir caché del navegador solo según cabeceras emitidas por la app.
- [ ] Aumentar límite de cuerpo del proxy y timeouts para subidas del Estudio (`≥ 160 MB`, timeout `≥ 120 s` en `/api/studio/chapters/*/import`).
- [ ] Verificar desde navegador externo en HTTPS: registro con correo real, verificación por enlace, login, creación/edición en `#estudio`, descarga ZIP y rechazo `403` sin sesión/permiso.

### 4.5 CI remota en GitHub Actions y prueba de restauración aislada
- [ ] Verificar en GitHub Actions (`.github/workflows/verify.yml`) una corrida verde completa en `ubuntu-latest` (`typecheck`, `test`, `test:s3`, `build`, `test:media`, `test:auth`, `test:web`) y confirmar si conviene incorporar `test:studio`, `test:library` y `test:phase5` al workflow tras el lanzamiento/pre-lanzamiento.
- [ ] **Ensayo obligatorio de restauración aislada (prueba #7 de `PLAN.md`):**
  1. Tomar copia de PostgreSQL (`pg_dump -Fc`) y del directorio `/data` de SeaweedFS mientras el entorno de prueba tiene obras publicadas, usuarios, roles, asignaciones, progreso y una corrección en curso.
  2. Destruir/crear volúmenes limpios en un host o Compose aislado.
  3. Restaurar SeaweedFS y PostgreSQL, arrancar `api`, `worker`, `web` y verificar:
     - Mismos usuarios, `UserRole` y `WorkAssignment`.
     - Mismas revisiones publicadas (`currentRevisionId`), orden de páginas y `stableId`.
     - Todas las imágenes WebP y miniaturas responden `200` sin `NoSuchKey`.
     - Trabajos pendientes en `Job` se reconcilian sin duplicar capítulos ni exponer borradores.
     - Lectura anónima directa a SeaweedFS sigue devolviendo `403`.

---

## 5. Resultados de la suite completa

> **Instrucción para el orquestador:** Completar esta tabla con las salidas reales observadas tras ejecutar cada comprobación en el entorno limpio / pre-lanzamiento. No marcar como aprobado ningún comando no ejecutado tras el último cambio.

| Comprobación | Comando | Entorno | Estado | Duración / Detalle observado |
|---|---|---|---|---|
| Generación Prisma | `pnpm generate` | `[PENDIENTE]` | `[PENDIENTE]` | `[Completar por orquestador]` |
| Comprobación de tipos | `pnpm typecheck` | PASS | 6.2 s | 5/5 tareas correctas |
| Pruebas unitarias | `pnpm test` | PASS | 7.1 s | 3/3 tareas (5 worker + 1 API) |
| Integración S3 privada | `pnpm --filter @kornhwa/api test:s3` | `[PENDIENTE]` | — | Verificado en fase 1; no repetido en cierre fase 6 |
| Compilación completa | `pnpm build` | PASS | 20.2 s | 4/4 tareas correctas |
| Integración identidad | `pnpm test:auth` | PASS | OK | Registro, verificación, permisos, recuperación, cierre y nueva contraseña |
| Integración media / Nginx | `pnpm test:media` | PASS | OK | S3 privado, borrador, publicación, MISS, HIT y retirada |
| Integración estudio (Fase 3) | `pnpm test:studio` | PASS | OK | Autorización, orden, conflicto 409, publicación, corrección, retiro y PDF |
| Integración biblioteca (Fase 4) | `pnpm test:library` | PASS | OK | Catálogo, filtros, aislamiento, progreso optimista 409 y reanudación |
| Integración descargas y admin (Fase 5) | `pnpm test:phase5` | PASS | OK | Descarga ZIP STORE, perfil editable, admin API/UI y auditoría |
| E2E Playwright (360 / 768 / 1440 px) | `pnpm test:web` | PASS | 11.4 s | 5/5 tests (`account`, `media` PDF 6 págs 1937 ms / RSS 572836 KiB, `prototype` 1440/768/360) |
| Benchmark worker (sintético / multipágina) | `pnpm --filter @kornhwa/worker bench` | `[PENDIENTE]` | `[PENDIENTE]` | `[Completar RSS pico y tiempo]` |
| CI remota (GitHub Actions) | Workflow `verify.yml` en `ubuntu-latest` | `[PENDIENTE]` | `[PENDIENTE]` | `[URL / Run ID y resultado]` |
| Restauración aislada (PostgreSQL + SeaweedFS) | Ensayo manual en entorno limpio | `[PENDIENTE]` | `[PENDIENTE]` | `[Fecha, hash/copia y verificación]` |

### Hallazgos adicionales pendientes de decisión
- `[ ]` Confirmar si el streaming de ZIP en `downloads.controller.ts` se corrige antes de abrir producción (recomendado: **sí, P0**) o se acota temporalmente el tamaño/concurrencia mientras se habilita `DOWNLOAD_BUILD`.
- `[ ]` Confirmar la estrategia de empaquetado (`Dockerfile` por app + `compose.prod.yaml`) para Coolify.
- `[ ]` Decidir si `test:studio`, `test:library` y `test:phase5` se añaden a `.github/workflows/verify.yml`.
