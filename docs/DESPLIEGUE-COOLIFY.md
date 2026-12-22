# Kornhwa · Guía operativa de despliegue en Coolify / VM

> Guía basada en [`compose.prod.yaml`](../compose.prod.yaml), [`.env.production.example`](../.env.production.example), [`INFRAESTRUCTURA.md`](INFRAESTRUCTURA.md) y el runbook de [`MONITORIZACION-RESPALDOS.md`](MONITORIZACION-RESPALDOS.md).

---

## 1. Estado de endurecimiento y verificación previa (`preflight:prod`)

Los bloqueantes antiguos de [`AUDITORIA-FASE6.md`](AUDITORIA-FASE6.md) ya están implementados en el código base:

- **Redis autenticado en API y worker:** tanto `api` como `worker` leen `REDIS_PASSWORD` y se conectan contra Redis con `--requirepass` y política `noeviction`.
- **Descargas ZIP por streaming con concurrencia acotada:** `apps/api/src/modules/downloads/downloads.service.ts` aplica contrapresión (`drain`) y límites configurables (`DOWNLOAD_MAX_CONCURRENT_GLOBAL`, por defecto `10`, y `DOWNLOAD_MAX_CONCURRENT_PER_USER`, por defecto `2`, devolviendo `429` al excederlos).
- **Límites multimedia del worker:** configurables mediante `WORKER_MAX_IMAGE_WIDTH` (por defecto `2000`; `0` desactiva el recorte, rango `400–8000`) y `WORKER_WEBP_QUALITY` (por defecto `82`, rango `50–95`), junto con `WORKER_CONCURRENCY`, `WORKER_PDF_CONCURRENCY` y `WORKER_IMAGE_CONCURRENCY`.
- **Apagado ordenado y logs:** comprobar en `compose.prod.yaml` que `stop_grace_period` dé margen suficiente al worker y a la API para cerrar trabajos y descargas activas sin truncarlos, y que los servicios críticos configuren rotación de logs con el driver `json-file` (`max-size` y `max-file`) para evitar llenar el disco de la VM.
- **Proxy inverso:** mantener `TRUST_PROXY=1` (o el número exacto de saltos confiables delante de la API) y validar que `X-Forwarded-Proto` y `Host` lleguen intactos.

Antes de cada despliegue o actualización en Coolify, ejecutar la verificación automática sobre el archivo de entorno de producción (sin imprimir secretos):

```bash
pnpm preflight:prod -- --env-file=/etc/kornhwa/prod.env
```

Si la comprobación devuelve error, corregir la variable o condición señalada antes de lanzar la nueva versión.

---

## 2. Configuración en Coolify (Docker Compose)

### 2.1 Origen, archivo Compose y variables de entorno

1. Crear un recurso **Docker Compose** apuntando al repositorio y seleccionar **`compose.prod.yaml`** (no usar `compose.yaml`, que es exclusivo de desarrollo local y contiene `mailpit`).
2. Cargar todas las variables de [`.env.production.example`](../.env.production.example) en **Environment Variables** de Coolify.
3. Generar secretos independientes (nunca reutilizar `local-change-me`):
   - `BETTER_AUTH_SECRET`: `openssl rand -hex 48`
   - `POSTGRES_PASSWORD`: `openssl rand -base64 32 | tr -d '/+='`
   - `REDIS_PASSWORD`: `openssl rand -base64 32 | tr -d '/+='`
   - `S3_ACCESS_KEY`: `openssl rand -hex 24`
   - `S3_SECRET_KEY`: `openssl rand -hex 36`
4. Si se va a activar el perfil opcional **`media`** (`COMPOSE_PROFILES=media`):
   - Definir `MEDIA_ORIGIN=http://media:8080` **antes** de compilar `web`, ya que `apps/web/next.config.ts` evalúa `MEDIA_ORIGIN` en tiempo de `next build`.
   - Mantener `MEDIA_API_HOST=api:4000`.

### 2.2 Volúmenes persistentes y privacidad de red

Confirmar en Coolify que los siguientes volúmenes nombrados persisten entre redespliegues:

- `postgres_data` → `/var/lib/postgresql/data` (incluido en backups)
- `seaweed_data` → `/data` (incluido en backups)
- `redis_data` → `/data` (AOF con `noeviction`)
- `media_cache` → `/var/cache/nginx` (solo si perfil `media`; regenerable, excluir de backups)

**Regla de red:** `postgres`, `redis`, `seaweedfs`, `seaweedfs-init` y `worker` no exponen puertos al host. Solo el proxy inverso de Coolify (Traefik/Caddy/Nginx) atiende `80/443` y reenvía internamente a `web:3000`, `api:4000` y, si aplica, `media:8080`.

### 2.3 Proxy inverso, TLS/HTTPS, cuerpo máximo y timeouts

Configurar el dominio público con **HTTPS obligatorio (Let's Encrypt)** y redirección HTTP → HTTPS:

- **Enrutamiento por rutas:**
  - `/api/*` → `http://api:4000` (conservando el prefijo `/api`, `Host`, `Origin`, `Cookie`, `X-Kornhwa` y `X-Forwarded-*`).
  - `/media/*` → `http://media:8080` (solo si se activa el perfil `media`; sin perfil `media`, `web`/`api` lo gestionan).
  - `/` → `http://web:3000`.
- **Caché del proxy:** desactivar caché del proxy externo sobre `/api/*`.
- **Límites para subidas del Estudio (`/api/studio/chapters/*/import`):**
  - Tamaño máximo de cuerpo: **`>= 160 MB`** (el límite de la app es 150 MB + sobrecarga multipart).
  - Timeout de lectura/envío del proxy: **`>= 120 s`** (para lotes de 200 imágenes o PDFs de hasta 150 MB).
  - Ejemplo Traefik (labels/middleware en Coolify si se personaliza): aumentar `buffering.maxRequestBodyBytes` (≥ 167772160) y `serversTransport.forwardingTimeouts.responseHeaderTimeout` (≥ 120s). Si el proxy delante de Traefik es Nginx/Cloudflare, ajustar `client_max_body_size 160m;` y `proxy_read_timeout 120s;`. _(Nota: Cloudflare en plan gratuito limita cargas a 100 MB; si se usa Cloudflare proxy, desactivar proxy naranja en el subdominio de carga o ajustar el límite)._

### 2.4 Migraciones y arranque inicial

Antes de actualizar, guardar una copia verificable de PostgreSQL y de los objetos, y registrar las etiquetas de las imágenes anteriores. Probar la actualización sobre una copia. Mantener las migraciones compatibles con la versión anterior durante la transición.

Compose ejecuta el servicio temporal `migrate` con la misma imagen de la API y `prisma migrate deploy`. Tanto API como worker esperan su salida satisfactoria. Si se inicia la imagen fuera de Compose, ejecutar la migración explícitamente antes de iniciar ambos procesos. Evitar ejecuciones simultáneas o migraciones al reiniciar cada réplica.

Si falla, detener la actualización y revisar `docker compose -f compose.prod.yaml logs migrate` y `prisma migrate status`. Corregir la causa y comprobar el estado antes de reintentar. Volver a las imágenes anteriores solo con esquema compatible. En otro caso ensayar la restauración coordinada en un entorno aislado y verificar los datos antes de devolver tráfico. Nunca usar reset en producción.

- `/api/health` y `/api/health/live` verifican el proceso.
- `/api/health/ready` comprueba PostgreSQL y las columnas de metadatos de obra con plazo de dos segundos. Compose espera esta señal.
- `/api/admin/dependencies` requiere administración y comprueba acceso al bucket y respuesta PING de Redis. Si alguno se degrada, revisar almacenamiento o cola antes de recibir importaciones. Estos diagnósticos no detienen el catálogo ni certifican que el worker procese trabajos.
- El detalle de monitorización continua, umbrales de alerta y respuesta a incidentes está en [`MONITORIZACION-RESPALDOS.md`](MONITORIZACION-RESPALDOS.md).

El servicio one-shot `seaweedfs-init` esperará automáticamente a `seaweedfs` saludable y creará el bucket privado `${S3_BUCKET}` si aún no existe antes de arrancar `api` y `worker`.

---

## 3. Correo SMTP productivo y registros DNS

La verificación de correo (`requireEmailVerification: true`) y la recuperación de contraseña dependen del transporte SMTP configurado en `apps/api/src/modules/auth/auth.service.ts`.

### 3.1 Registros DNS mínimos del dominio remitente (`SMTP_FROM`)

Configurar en el panel DNS del dominio usado en `SMTP_FROM` (recomendado un subdominio dedicado como `mail.tu-dominio.com`):

1. **SPF (`TXT`):** autoriza únicamente a tu proveedor/servidor SMTP (ejemplo: `v=spf1 include:<proveedor> ~all`).
2. **DKIM (`TXT` o `CNAME`):** clave pública proporcionada por el proveedor SMTP para firmar los mensajes salientes.
3. **DMARC (`TXT` en `_dmarc.tu-dominio.com`):** comenzar en monitoreo y endurecer tras validar entrega:
   - Inicial: `v=DMARC1; p=none; rua=mailto:postmaster@tu-dominio.com; adkim=r; aspf=r`
   - Estable: `v=DMARC1; p=quarantine; rua=mailto:postmaster@tu-dominio.com`

### 3.2 Proveedores recomendados y puertos

En muchos VPS los puertos salientes 25 y a veces 587 están restringidos; comprobar conectividad desde la VM antes de desplegar:

- **Resend / Postmark / Brevo / Amazon SES:** ofrecen relay SMTP autenticado por **puerto `465` (TLS implícito)** o **`587` (STARTTLS)** con verificación DNS guiada.
- Tras desplegar, probar registro real con verificación de enlace y flujo de recuperación de contraseña antes de habilitar registro público.

---

## 4. Primer administrador (`bootstrap-admin.mjs`) y rotación de secretos

### 4.1 Provisionar el primer `ADMIN`

1. Registrar normalmente la cuenta fundadora en la interfaz web y completar la **verificación por correo electrónico**.
2. Ejecutar el script idempotente desde el contenedor `api`:
   ```bash
   docker compose -f compose.prod.yaml exec api \
     node scripts/bootstrap-admin.mjs --email=fundador@tu-dominio.com
   ```
   _(Alternativa en host con `@kornhwa/database` compilado y acceso a `DATABASE_URL`: `ADMIN_EMAIL=fundador@tu-dominio.com node scripts/bootstrap-admin.mjs`)._
3. El script verifica que el correo esté confirmado (`emailVerified = true`), inserta `ADMIN` en `"UserRole"` solo si no existía y registra `AuditEvent` (`ROLE_GRANTED`, `metadata: { role: "ADMIN", bootstrap: true }`).

### 4.2 Rotación periódica de secretos

- **`BETTER_AUTH_SECRET`:** actualizar en Coolify y reiniciar `api`. Invalida sesiones y tokens de correo activos.
- **`POSTGRES_PASSWORD` / `DATABASE_URL`:** ejecutar `ALTER USER <usuario> WITH PASSWORD '<nueva>';` en PostgreSQL, actualizar ambas variables en Coolify y redesplegar `postgres`, `api` y `worker`.
- **`REDIS_PASSWORD`:** actualizar variable y reiniciar `redis`, `api` y `worker` en la misma ventana.
- **`S3_ACCESS_KEY` / `S3_SECRET_KEY`:** actualizar variables y reiniciar `seaweedfs`, `api` y `worker` juntos.
- **`SMTP_PASSWORD`:** generar nueva credencial en el proveedor, actualizar y reiniciar `api` antes de revocar la clave antigua.

---

## 5. Copias de seguridad externas y ensayo de restauración

### 5.1 Programación de `scripts/backup-prod.sh`

Guardar `BACKUP_ENCRYPTION_PASSPHRASE` en un archivo protegido fuera del repo (p. ej. `/etc/kornhwa/backup.env` con `chmod 600`) y programar cron diario en el host de la VM (y copiar el `.tar.gz.enc` + `.sha256` fuera de la VM hacia almacenamiento externo con `rclone` o `rsync`/SSH):

```cron
# Todos los días a las 03:15 UTC
15 3 * * * root set -a && . /etc/kornhwa/backup.env && set +a && cd /ruta/al/repo && ENV_FILE=/etc/kornhwa/prod.env ./scripts/backup-prod.sh >> /var/log/kornhwa-backup.log 2>&1
```

### 5.2 Ensayo obligatorio de restauración (`scripts/restore-drill.sh`)

Ejecutar periódicamente (y **obligatoriamente antes de abrir producción**) para comprobar que un respaldo real restaura sin errores en un proyecto Compose aislado (`kornhwa-drill-*`) sin afectar producción:

```bash
set -a && . /etc/kornhwa/backup.env && set +a
ENV_FILE=/etc/kornhwa/prod.env ./scripts/restore-drill.sh \
  /var/backups/kornhwa/kornhwa-backup-<TIMESTAMP>.tar.gz.enc
```

El script valida el SHA-256, descifra con `openssl enc -d -aes-256-cbc -pbkdf2`, restaura `/data` de SeaweedFS y `postgres.dump`, verifica conteos SQL, confirma respuesta HTTP `403` anónima en S3 y comprueba `HeadObject` autenticado sobre una muestra de `Page.objectKey` y `Chapter.coverObjectKey` restaurados antes de destruir los recursos temporales del ensayo. Para el flujo completo de copias externas, higiene S3 y runbook de incidentes, consultar [`MONITORIZACION-RESPALDOS.md`](MONITORIZACION-RESPALDOS.md).

---

## 6. Checklist compacto de salida a producción y rollback

### Salida a producción (go-live)

- [ ] `pnpm preflight:prod -- --env-file=/etc/kornhwa/prod.env` termina sin errores.
- [ ] Etiquetas de imágenes anteriores anotadas y copia previa verificada con `scripts/backup-prod.sh`.
- [ ] Secretos independientes cargados en Coolify; `postgres`, `redis`, `seaweedfs` y `worker` sin puertos expuestos al host.
- [ ] Proxy con HTTPS obligatorio, `>= 160 MB` de cuerpo máximo y `>= 120 s` de timeout en `/api/studio/chapters/*/import`.
- [ ] `migrate` y `seaweedfs-init` completados con éxito; `/api/health/ready` devuelve `200` y `/api/admin/dependencies` reporta PostgreSQL, Redis y S3 operativos.
- [ ] DNS (`SPF`, `DKIM`, `DMARC`) y entrega SMTP probados (verificación de correo y recuperación de contraseña).
- [ ] Primer `ADMIN` aprovisionado con `scripts/bootstrap-admin.mjs`.
- [ ] Cron de `backup-prod.sh` activo con destino externo (`BACKUP_OFFSITE_CMD` o equivalente) y al menos un `restore-drill.sh` superado.
- [ ] Prueba de importación de PDF representativo completada vigilando RAM del `worker` (`mem_limit: 2048m`), `stop_grace_period` y rotación `json-file`.

### Rollback rápido

1. **Con esquema compatible:** revertir en Coolify las etiquetas de `API_IMAGE`, `WORKER_IMAGE` y `WEB_IMAGE` a la versión anterior anotada, redesplegar y validar `/api/health/ready`, `/api/admin/dependencies` y un flujo de lectura/descarga.
2. **Con esquema incompatible o migración corrupta:** no ejecutar `prisma migrate reset` ni mezclar réplicas de versiones distintas. Activar ventana de mantenimiento, restaurar la copia previa coordinada (SeaweedFS + PostgreSQL) en un entorno aislado siguiendo [`MONITORIZACION-RESPALDOS.md`](MONITORIZACION-RESPALDOS.md), verificar integridad y denegación anónima `403`, y solo entonces conmutar tráfico.

---

## 7. Acciones manuales obligatorias fuera del repositorio

Los siguientes pasos **no pueden automatizarse dentro de Git** y requieren ejecución manual del operador:

1. Crear el proyecto/recurso Docker Compose en **Coolify**, asignar dominio y activar TLS/HTTPS + límites de proxy (`>= 160 MB`, `>= 120 s`).
2. Generar e introducir todos los secretos reales en **Environment Variables** de Coolify y en `/etc/kornhwa/backup.env` en la VM.
3. Configurar registros DNS (`A/AAAA`, `SPF`, `DKIM`, `DMARC`) y verificar el dominio remitente en el proveedor SMTP elegido.
4. Confirmar la salida correcta de `migrate` antes de habilitar tráfico, registrar/verificar la cuenta fundadora y correr `scripts/bootstrap-admin.mjs`.
5. Configurar destino externo fuera de la VM para los archivos `.tar.gz.enc` (p. ej. bucket externo o servidor secundario), activar cron de `backup-prod.sh` y ejecutar al menos un ensayo completo con `restore-drill.sh`.
6. Ejecutar la prueba de carga/memoria con un PDF de hasta 200 páginas en la VM para confirmar `mem_limit: 2048m` en `worker`.
