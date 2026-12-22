#!/usr/bin/env bash
# ==============================================================================
# Kornhwa · Ensayo de restauración en entorno aislado (sin tocar producción)
# ==============================================================================
# Verifica integridad SHA-256, descifra el paquete generado por backup-prod.sh,
# levanta un proyecto Docker Compose temporal independiente, restaura SeaweedFS
# y PostgreSQL, y valida consistencia BD <-> objetos S3 + denegación anónima 403.
#
# Uso:
#   BACKUP_ENCRYPTION_PASSPHRASE="..." scripts/restore-drill.sh /var/backups/kornhwa/kornhwa-backup-....tar.gz.enc
#   ENV_FILE=.env.production BACKUP_ENCRYPTION_PASSPHRASE="..." scripts/restore-drill.sh --backup=/ruta/archivo.tar.gz.enc
# ==============================================================================

set -euo pipefail
umask 077

BACKUP_FILE=""
for arg in "$@"; do
  case "${arg}" in
    --backup=*)
      BACKUP_FILE="${arg#--backup=}"
      ;;
    -h|--help)
      echo "Uso: BACKUP_ENCRYPTION_PASSPHRASE=... $0 [--backup=]<ruta-al-backup.tar.gz.enc>"
      exit 0
      ;;
    *)
      if [[ -z "${BACKUP_FILE}" ]]; then
        BACKUP_FILE="${arg}"
      else
        echo "Error: argumento inesperado '${arg}'." >&2
        exit 1
      fi
      ;;
  esac
done

if [[ -z "${BACKUP_FILE}" || ! -f "${BACKUP_FILE}" ]]; then
  echo "Error: especifica un archivo de respaldo cifrado existente." >&2
  exit 1
fi

if [[ -n "${ENV_FILE:-}" && -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

: "${BACKUP_ENCRYPTION_PASSPHRASE:?Debes definir BACKUP_ENCRYPTION_PASSPHRASE en el entorno.}"

COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yaml}"
POSTGRES_DB="${POSTGRES_DB:-kornhwa}"
POSTGRES_USER="${POSTGRES_USER:-kornhwa}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-drill-postgres-pass}"
REDIS_PASSWORD="${REDIS_PASSWORD:-drill-redis-pass}"
S3_BUCKET="${S3_BUCKET:-kornhwa-private}"
S3_ACCESS_KEY="${S3_ACCESS_KEY:-drill-access-key}"
S3_SECRET_KEY="${S3_SECRET_KEY:-drill-secret-key}"
DATABASE_URL="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}"
BETTER_AUTH_URL="${BETTER_AUTH_URL:-https://drill.invalid}"
BETTER_AUTH_SECRET="${BETTER_AUTH_SECRET:-drill-only-secret-0123456789abcdef0123456789abcdef}"
SMTP_HOST="${SMTP_HOST:-localhost}"
SMTP_PORT="${SMTP_PORT:-465}"
SMTP_USER="${SMTP_USER:-drill}"
SMTP_PASSWORD="${SMTP_PASSWORD:-drill}"
SMTP_FROM="${SMTP_FROM:-Kornhwa <noreply@drill.invalid>}"

export POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD REDIS_PASSWORD \
  S3_BUCKET S3_ACCESS_KEY S3_SECRET_KEY DATABASE_URL \
  BETTER_AUTH_URL BETTER_AUTH_SECRET SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD SMTP_FROM

for cmd in docker openssl sha256sum tar mktemp; do
  command -v "${cmd}" >/dev/null 2>&1 || {
    echo "Error: falta el comando requerido '${cmd}'." >&2
    exit 1
  }
done

TS="$(date -u +%Y%m%d%H%M%S)"
DRILL_PROJECT="kornhwa-drill-${TS}"
STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/${DRILL_PROJECT}.XXXXXX")"

cleanup() {
  echo "[Limpieza] Eliminando contenedores y volúmenes aislados (${DRILL_PROJECT})..."
  docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "${STAGE_DIR}"
}
trap cleanup EXIT

SHA_FILE="${BACKUP_FILE}.sha256"
if [[ -f "${SHA_FILE}" ]]; then
  echo "[1/6] Verificando checksum SHA-256..."
  (
    cd "$(dirname "${BACKUP_FILE}")"
    sha256sum -c "$(basename "${SHA_FILE}")"
  )
else
  echo "[1/6] Aviso: no se encontró ${SHA_FILE}; calculando SHA-256 actual..."
  sha256sum "${BACKUP_FILE}"
fi

echo "[2/6] Descifrando respaldo..."
export BACKUP_ENCRYPTION_PASSPHRASE
openssl enc -d -aes-256-cbc -pbkdf2 \
  -in "${BACKUP_FILE}" \
  -out "${STAGE_DIR}/bundle.tar.gz" \
  -pass env:BACKUP_ENCRYPTION_PASSPHRASE

tar -C "${STAGE_DIR}" -xzf "${STAGE_DIR}/bundle.tar.gz"
cat "${STAGE_DIR}/manifest.txt"

echo "[3/6] Levantando PostgreSQL y SeaweedFS aislados (${DRILL_PROJECT})..."
docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" up -d --wait postgres seaweedfs

echo "[4/6] Restaurando volumen /data de SeaweedFS..."
docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" stop seaweedfs
docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" run --rm -T --no-deps \
  --entrypoint /bin/sh seaweedfs \
  -c 'rm -rf /data/* && tar -xzf - -C /data' < "${STAGE_DIR}/seaweedfs-data.tar.gz"
docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" up -d --wait seaweedfs

echo "[5/6] Restaurando volcado de PostgreSQL..."
docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" exec -T postgres \
  pg_restore -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" \
  --clean --if-exists --no-owner --no-privileges < "${STAGE_DIR}/postgres.dump"

echo "[6/6] Ejecutando comprobaciones de integridad y seguridad..."
docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" exec -T postgres \
  psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -v ON_ERROR_STOP=1 -c "
    SELECT
      (SELECT count(*) FROM \"user\") AS users,
      (SELECT count(*) FROM \"UserRole\" WHERE role = 'ADMIN') AS admins,
      (SELECT count(*) FROM \"Work\") AS works,
      (SELECT count(*) FROM \"Chapter\") AS chapters,
      (SELECT count(*) FROM \"ChapterRevision\") AS revisions,
      (SELECT count(*) FROM \"Page\") AS pages,
      (SELECT count(*) FROM \"Job\" WHERE status IN ('QUEUED','RUNNING')) AS pending_jobs;
  "

# Verificar denegación anónima en SeaweedFS S3 (espera HTTP 403).
docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" exec -T seaweedfs \
  /bin/sh -c "wget -S -O /dev/null http://127.0.0.1:8333/${S3_BUCKET}/ 2>&1 | grep -q 'HTTP/1.1 403'"

# Verificar muestreo de Page.objectKey y Chapter.coverObjectKey contra SeaweedFS S3 autenticado usando la imagen de API.
SAMPLE_PAGE_KEYS="$(docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" exec -T postgres \
  psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -At -c \
  'SELECT "objectKey" FROM "Page" ORDER BY id LIMIT 10;')"

SAMPLE_COVER_KEYS="$(docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" exec -T postgres \
  psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -At -c \
  'SELECT "coverObjectKey" FROM "Chapter" WHERE "coverObjectKey" IS NOT NULL ORDER BY id LIMIT 5;')"

SAMPLE_KEYS="$(printf '%s\n%s\n' "${SAMPLE_PAGE_KEYS}" "${SAMPLE_COVER_KEYS}" | sed '/^$/d' | sort -u)"

if [[ -n "${SAMPLE_KEYS}" ]]; then
  echo "Comprobando objetos en S3 para muestra de páginas y portadas de capítulos restauradas..."
  printf '%s\n' "${SAMPLE_KEYS}" | docker compose -p "${DRILL_PROJECT}" -f "${COMPOSE_FILE}" run --rm -T --no-deps \
    -w /app/apps/api seaweedfs-init \
    node -e '
      const fs = require("node:fs");
      const { S3Client, HeadBucketCommand, HeadObjectCommand } = require("@aws-sdk/client-s3");
      const keys = fs.readFileSync(0, "utf8").split(/\r?\n/).filter(Boolean);
      const bucket = process.env.S3_BUCKET;
      const s3 = new S3Client({
        region: process.env.S3_REGION || "us-east-1",
        endpoint: "http://seaweedfs:8333",
        forcePathStyle: true,
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY,
          secretAccessKey: process.env.S3_SECRET_KEY,
        },
      });
      (async () => {
        await s3.send(new HeadBucketCommand({ Bucket: bucket }));
        for (const key of keys) {
          await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        }
        console.log("Objetos S3 verificados:", keys.length);
      })().catch((err) => {
        console.error("Fallo verificando objetos S3:", err);
        process.exit(1);
      });
    '
else
  echo "Aviso: no se encontraron Page.objectKey ni Chapter.coverObjectKey en el respaldo; se omite muestreo de objetos."
fi

echo "Ensayo de restauración completado correctamente."
