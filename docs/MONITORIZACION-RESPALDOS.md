# Kornhwa · Monitorización, respaldos y runbook de incidentes

> Documento operativo complementario a [`DESPLIEGUE-COOLIFY.md`](DESPLIEGUE-COOLIFY.md), [`INFRAESTRUCTURA.md`](INFRAESTRUCTURA.md) y [`SISTEMA.md`](SISTEMA.md).

---

## 1. Monitorización y salud

### 1.1 Endpoints reales de diagnóstico

| Endpoint                      | Autenticación  | Qué verifica                                                                                                                                                      | Frecuencia recomendada                                  |
| :---------------------------- | :------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| `GET /api/health/live`        | Pública        | Que el proceso HTTP de la API sigue vivo y responde.                                                                                                              | Cada 15–30 s (liveness del proxy/orquestador).          |
| `GET /api/health/ready`       | Pública        | Conectividad con PostgreSQL y disponibilidad de las columnas de metadatos de obra (timeout de 2 s).                                                               | Cada 15 s (healthcheck de Compose y balanceador).       |
| `GET /api/admin/dependencies` | Sesión `ADMIN` | Estado de acceso al bucket privado S3 (SeaweedFS) y respuesta `PING` de Redis.                                                                                    | Cada 1–5 min (monitor externo o sintético autenticado). |
| `GET /api/admin/overview`     | Sesión `ADMIN` | Conteo de usuarios, obras, almacenamiento (`Page._sum.bytes`), trabajos por estado, `oldestQueuedAt` y actividad 24 h / 7 d.                                      | Cada 5 min (panel o alerta operativa).                  |
| `GET /api/admin/jobs`         | Sesión `ADMIN` | Listado y detalle de trabajos de importación/procesamiento (`QUEUED`, `RUNNING`, `FAILED`, etc.) para diagnóstico y reintento (`POST /api/admin/jobs/:id/retry`). | Bajo demanda o ante alerta de cola.                     |

> Nota: `/api/health/ready` no detiene el catálogo ante una caída puntual de Redis o del worker; por eso conviene vigilar también `/api/admin/dependencies` y `/api/admin/overview`.

### 1.2 Umbrales de alerta recomendados

| Señal                                                                   | Umbral de aviso                | Umbral crítico                                | Acción inicial                                                                                                                       |
| :---------------------------------------------------------------------- | :----------------------------- | :-------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| Uso de disco en la VM (`/`, volúmenes `postgres_data` y `seaweed_data`) | `> 75 %`                       | `> 80 %`                                      | Ejecutar limpieza de respaldos antiguos según retención, revisar rotación `json-file` y auditar huérfanos S3 (`dry-run`).            |
| Memoria RAM del contenedor `worker` (respecto a `mem_limit`)            | `> 75 %`                       | `> 85 %`                                      | Revisar tamaño de PDFs/imágenes en curso, ajustar `WORKER_MAX_IMAGE_WIDTH` / `WORKER_CONCURRENCY` y confirmar ausencia de OOM kills. |
| Trabajos en estado `FAILED`                                             | Incremento sostenido en 15 min | `>= 3` fallos consecutivos o `> 5 %` del lote | Inspeccionar `/api/admin/jobs`, revisar logs del `worker` y dependencias (SeaweedFS/Redis).                                          |
| Antigüedad de cola (`oldestQueuedAt` en `/api/admin/overview`)          | `> 10 min`                     | `> 15 min`                                    | Comprobar si el `worker` está activo, si Redis responde `PING` y si hay un PDF bloqueando el carril.                                 |
| Tasa de respuestas HTTP `5xx` en proxy/API                              | `> 1 %` en 5 min               | `> 5 %` en 5 min                              | Revisar `/api/health/ready`, `/api/admin/dependencies`, logs de `api` y saturación de PostgreSQL.                                    |

---

## 2. Respaldos y recuperación

### 2.1 Objetivos de recuperación

- **RPO (pérdida máxima de datos aceptable):** **24 horas** (copia diaria cifrada).
- **RTO (tiempo máximo objetivo de restauración):** **4 horas** en una VM limpia usando la copia externa verificada.

### 2.2 Flujo de `scripts/backup-prod.sh`

El script ejecuta un respaldo coordinado para evitar que PostgreSQL referencie objetos aún no capturados en SeaweedFS:

1. **Verificación previa de espacio libre:** valida que el directorio de destino (`BACKUP_DIR`, por defecto `/var/backups/kornhwa`) tenga al menos `BACKUP_MIN_FREE_MB` disponibles antes de iniciar el volcado.
2. **Instantánea de SeaweedFS (`/data`):** comprime datos y metadatos del master/filer antes de tocar la base de datos.
3. **Volcado lógico de PostgreSQL:** `pg_dump --format=custom --no-owner --no-privileges`.
4. **Manifiesto y cifrado:** empaqueta `seaweedfs-data.tar.gz`, `postgres.dump` y `manifest.txt`, cifra con `openssl enc -aes-256-cbc -pbkdf2` usando `BACKUP_ENCRYPTION_PASSPHRASE` (por entorno, nunca en CLI) y genera/verifica la suma `.sha256`.
5. **Copia fuera del host (`BACKUP_OFFSITE_CMD`):** si se define, ejecuta el comando configurado para replicar el `.tar.gz.enc` y su `.sha256` fuera de la VM (p. ej., `rclone` o `rsync`/SSH). Una VM es un punto único de fallo: conservar la copia solo en disco local no cumple el RTO/RPO ante pérdida del servidor.
6. **Poda por retención (`BACKUP_RETENTION_DAYS`):** elimina copias locales más antiguas que el umbral (por defecto `14` días; `0` desactiva la poda).

Ejemplo de ejecución diaria por cron (con `/etc/kornhwa/backup.env` en modo `0600`):

```cron
# Todos los días a las 03:15 UTC
15 3 * * * root set -a && . /etc/kornhwa/backup.env && set +a && cd /ruta/al/repo && ENV_FILE=/etc/kornhwa/prod.env ./scripts/backup-prod.sh >> /var/log/kornhwa-backup.log 2>&1
```

> Guardar `BACKUP_ENCRYPTION_PASSPHRASE` en un gestor de secretos separado de las copias. Conservar claves antiguas hasta que expiren los respaldos cifrados con ellas.

### 2.3 Ensayo periódico obligatorio (`scripts/restore-drill.sh`)

Ejecutar **antes de abrir producción** y de forma periódica (recomendado: mensual o tras cambios de esquema/infraestructura):

```bash
set -a && . /etc/kornhwa/backup.env && set +a
ENV_FILE=/etc/kornhwa/prod.env ./scripts/restore-drill.sh \
  /var/backups/kornhwa/kornhwa-backup-<TIMESTAMP>.tar.gz.enc
```

El ensayo levanta un proyecto Compose aislado (`kornhwa-drill-*`) sin afectar producción y valida:

1. Checksum `.sha256` y descifrado con OpenSSL.
2. Restauración de `/data` en SeaweedFS y `pg_restore` en PostgreSQL.
3. Conteos SQL de usuarios, administradores, obras, capítulos, revisiones, páginas y trabajos pendientes.
4. **Denegación anónima en S3:** petición sin credenciales al bucket debe responder **HTTP `403`**.
5. **Integridad BD ↔ S3:** comprobación autenticada (`HeadObject`) sobre muestras de `Page.objectKey` y `Chapter.coverObjectKey` (las portadas de capítulo también deben permanecer accesibles).
6. Limpieza automática de contenedores y volúmenes temporales al finalizar.

---

## 3. Higiene de almacenamiento S3 (objetos huérfanos)

Para auditar objetos que ya no están referenciados por `Work.coverObjectKey`, `Chapter.coverObjectKey`, `Page.objectKey` (incluyendo `.thumb.webp` y `.thumb-sm.webp`) ni por trabajos activos (`QUEUED`/`RUNNING`), usar [`scripts/inventory-orphans.mjs`](../scripts/inventory-orphans.mjs).

### 3.1 Paso 1: Inventario en `dry-run` (solo lectura)

```bash
node --env-file=/etc/kornhwa/prod.env scripts/inventory-orphans.mjs \
  --prefix=<prefijo-a-revisar> \
  --grace-hours=24 > /tmp/orphans-report.json
```

Revisar `/tmp/orphans-report.json`:

- Confirmar `mode: "dry-run"`, `bucket`, `prefix` y `graceCutoff`.
- Inspeccionar `orphanCount`, `orphanBytes` y la lista `orphans`.
- Verificar que no haya importaciones masivas recientes ni restauraciones en curso dentro de la ventana de gracia (`ORPHAN_GRACE_HOURS`, por defecto `24` h).

### 3.2 Paso 2: Eliminación confirmada (solo tras revisar el JSON)

El script bloquea el borrado si no se pasan **ambas** banderas `--delete` y `--confirm-delete`. Limitar siempre el alcance con `--prefix`:

```bash
node --env-file=/etc/kornhwa/prod.env scripts/inventory-orphans.mjs \
  --prefix=<prefijo-a-revisar> \
  --grace-hours=24 \
  --delete \
  --confirm-delete > /tmp/orphans-deleted.json
```

Si `failedDeletes` no está vacío, el proceso termina con código de salida `1`; revisar cada clave y reintentar tras confirmar el estado de SeaweedFS.

---

## 4. Runbook de incidentes comunes

### (a) Redis degradado o caído

- **Impacto esperado:** la caché opera en modo _fail-open_ (las lecturas públicas siguen atendiendo desde PostgreSQL/API). La cola BullMQ queda en pausa temporalmente: no se procesan nuevas importaciones ni se despachan trabajos pendientes.
- **Acciones:**
  1. Comprobar `/api/admin/dependencies` y estado del contenedor: `docker compose -f compose.prod.yaml ps redis`.
  2. Revisar memoria y logs (AOF corrupto o presión por `noeviction`): `docker compose -f compose.prod.yaml logs --tail=100 redis`.
  3. Confirmar que `REDIS_PASSWORD` coincide entre `redis`, `api` y `worker`.
  4. Reiniciar el servicio si es necesario (`docker compose -f compose.prod.yaml restart redis`).
  5. Al recuperarse Redis, el despachador reconcilia automáticamente los trabajos pendientes desde PostgreSQL. Verificar que `oldestQueuedAt` en `/api/admin/overview` vuelva a descender.

### (b) SeaweedFS sin espacio o inaccesible

- **Impacto esperado:** fallan las subidas del Estudio, las importaciones del worker y las lecturas de páginas/portadas no cacheadas. `/api/admin/dependencies` reportará S3 degradado.
- **Acciones:**
  1. Revisar uso de disco en el host (`df -h`) y tamaño de `seaweed_data`.
  2. Comprobar estado y logs: `docker compose -f compose.prod.yaml ps seaweedfs` y `logs --tail=100 seaweedfs`.
  3. Si el disco está lleno (`> 80 %`), liberar espacio urgente (respaldos locales ya replicados fuera del host, logs antiguos no rotados o artefactos temporales) antes de reiniciar.
  4. Confirmar que la denegación anónima HTTP `403` sigue activa y que `S3_ACCESS_KEY` / `S3_SECRET_KEY` coinciden entre `seaweedfs`, `api` y `worker`.
  5. Una vez saludable, reintentar los trabajos afectados desde `/api/admin/jobs` o `POST /api/admin/jobs/:id/retry` y, en ventana tranquila, ejecutar `inventory-orphans.mjs` en `dry-run`.

### (c) Fallo de `migrate` durante un despliegue

- **Impacto esperado:** `api` y `worker` no arrancan porque dependen de `migrate: service_completed_successfully`.
- **Acciones:**
  1. **No** ejecutar `prisma migrate reset` ni forzar el arranque de contenedores nuevos sobre un esquema incompleto.
  2. Revisar la salida exacta: `docker compose -f compose.prod.yaml logs migrate`.
  3. Consultar el estado de migraciones: `docker compose -f compose.prod.yaml run --rm migrate pnpm --filter @kornhwa/database exec prisma migrate status`.
  4. Corregir la causa raíz (bloqueo temporal, variable `DATABASE_URL`, SQL incompatible o migración fallida) y comprobar si la versión anterior sigue siendo compatible con el esquema actual.
  5. Si se requiere revertir y el esquema ya cambió de forma incompatible, seguir el procedimiento de restauración coordinada en entorno aislado (sección 2.3) antes de reabrir tráfico.

### (d) Worker saturado o reiniciando por OOM

- **Impacto esperado:** `oldestQueuedAt` supera los 15 min, aumentan trabajos `FAILED` o `docker ps` muestra reinicios frecuentes del contenedor `worker` (código `137`).
- **Acciones:**
  1. Confirmar causa OOM: `docker inspect <id-worker> --format '{{.State.OOMKilled}} {{.State.ExitCode}}'` y revisar `docker compose -f compose.prod.yaml logs --tail=100 worker`.
  2. Identificar si un trabajo concreto (PDF muy grande o imagen atípica) provoca el pico desde `/api/admin/jobs`.
  3. Reducir presión ajustando variables de entorno y reiniciando `worker`:
     - Bajar `WORKER_CONCURRENCY` a `1` y `WORKER_PDF_CONCURRENCY` a `1`.
     - Limitar `WORKER_MAX_IMAGE_WIDTH` (p. ej. `1600`) y `WORKER_WEBP_QUALITY` (p. ej. `78–82`).
  4. Si la RAM de la VM lo permite, aumentar `mem_limit` del `worker` (mínimo recomendado `1.5–2 GiB`).
  5. Verificar en `/api/admin/overview` que la cola se drena y la memoria se mantiene por debajo del `85 %`.
