#!/usr/bin/env bash
# ==============================================================================
# Kornhwa · Copia de seguridad cifrada de producción (PostgreSQL + SeaweedFS)
# ==============================================================================
# Orden coordinado:
#   1. Instantánea de SeaweedFS (/data) antes que PostgreSQL, evitando que la BD
#      referencie objectKey publicados aún no volcados en almacenamiento.
#   2. Volcado lógico consistente de PostgreSQL (pg_dump --format=custom).
#   3. Empaquetado tar.gz, cifrado AES-256-CBC con PBKDF2 y suma SHA-256.
#
# Variables requeridas / opcionales:
#   BACKUP_ENCRYPTION_PASSPHRASE  (obligatoria; pasar por entorno seguro, no CLI)
#   ENV_FILE                      (opcional, p. ej. .env.production)
#   COMPOSE_FILE                  (por defecto: compose.prod.yaml)
#   COMPOSE_PROJECT_NAME          (opcional; necesario si Coolify usa prefijo)
#   BACKUP_DIR                    (por defecto: /var/backups/kornhwa)
#   BACKUP_RETENTION_DAYS         (por defecto: 14; 0 desactiva poda)
#   BACKUP_MIN_FREE_MB            (por defecto: 512; 0 desactiva verificación)
#   BACKUP_OFFSITE_CMD            (opcional; recibe BACKUP_ARCHIVE_PATH y BACKUP_SHA256_PATH)
#   POSTGRES_DB / POSTGRES_USER   (por defecto: kornhwa / kornhwa o desde ENV_FILE)
# ==============================================================================

set -euo pipefail
umask 077

if [[ -n "${ENV_FILE:-}" && -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yaml}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/kornhwa}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_MIN_FREE_MB="${BACKUP_MIN_FREE_MB:-512}"
POSTGRES_DB="${POSTGRES_DB:-kornhwa}"
POSTGRES_USER="${POSTGRES_USER:-kornhwa}"

: "${BACKUP_ENCRYPTION_PASSPHRASE:?Debes definir BACKUP_ENCRYPTION_PASSPHRASE en el entorno.}"

for cmd in docker openssl sha256sum tar gzip mktemp df awk; do
  command -v "${cmd}" >/dev/null 2>&1 || {
    echo "Error: falta el comando requerido '${cmd}'." >&2
    exit 1
  }
done

COMPOSE_ARGS=(-f "${COMPOSE_FILE}")
if [[ -n "${COMPOSE_PROJECT_NAME:-}" ]]; then
  COMPOSE_ARGS+=(-p "${COMPOSE_PROJECT_NAME}")
fi

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/kornhwa-backup-${TIMESTAMP}.XXXXXX")"
mkdir -p "${BACKUP_DIR}"

if [[ "${BACKUP_MIN_FREE_MB}" =~ ^[0-9]+$ ]] && (( BACKUP_MIN_FREE_MB > 0 )); then
  FREE_MB="$(df -Pm "${BACKUP_DIR}" | awk 'NR==2 {print $4}')"
  if [[ ! "${FREE_MB}" =~ ^[0-9]+$ ]]; then
    echo "Error: no se pudo determinar el espacio libre en ${BACKUP_DIR}." >&2
    exit 1
  fi
  if (( FREE_MB < BACKUP_MIN_FREE_MB )); then
    echo "Error: espacio libre insuficiente en ${BACKUP_DIR} (${FREE_MB} MB disponibles; mínimo requerido: ${BACKUP_MIN_FREE_MB} MB)." >&2
    exit 1
  fi
fi

cleanup() {
  rm -rf "${STAGE_DIR}"
}
trap cleanup EXIT

ARCHIVE_NAME="kornhwa-backup-${TIMESTAMP}.tar.gz.enc"
FINAL_ARCHIVE="${BACKUP_DIR}/${ARCHIVE_NAME}"
FINAL_SHA256="${FINAL_ARCHIVE}.sha256"

echo "[1/4] Capturando datos y metadatos de SeaweedFS (/data)..."
docker compose "${COMPOSE_ARGS[@]}" exec -T seaweedfs \
  tar -C /data -cf - . | gzip -1 > "${STAGE_DIR}/seaweedfs-data.tar.gz"

echo "[2/4] Capturando PostgreSQL (${POSTGRES_DB}) con pg_dump..."
docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
  pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --format=custom --no-owner --no-privileges \
  > "${STAGE_DIR}/postgres.dump"

LATEST_MIGRATION="$(docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
  psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -At -c \
  'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1;' \
  2>/dev/null | tr -d '\r\n' || true)"
if [[ -z "${LATEST_MIGRATION}" ]]; then
  LATEST_MIGRATION="unknown"
fi

cat > "${STAGE_DIR}/manifest.txt" <<EOF
timestamp_utc=${TIMESTAMP}
postgres_db=${POSTGRES_DB}
s3_bucket=${S3_BUCKET:-unknown}
latest_migration=${LATEST_MIGRATION}
git_commit=$(git rev-parse --short HEAD 2>/dev/null || echo "unknown")
EOF

echo "[3/4] Empaquetando y cifrando con OpenSSL (AES-256-CBC + PBKDF2)..."
tar -C "${STAGE_DIR}" -czf "${STAGE_DIR}/bundle.tar.gz" \
  seaweedfs-data.tar.gz \
  postgres.dump \
  manifest.txt

export BACKUP_ENCRYPTION_PASSPHRASE
openssl enc -aes-256-cbc -pbkdf2 -salt \
  -in "${STAGE_DIR}/bundle.tar.gz" \
  -out "${FINAL_ARCHIVE}" \
  -pass env:BACKUP_ENCRYPTION_PASSPHRASE

echo "[4/4] Generando y verificando checksum SHA-256..."
(
  cd "${BACKUP_DIR}"
  sha256sum "${ARCHIVE_NAME}" > "${ARCHIVE_NAME}.sha256"
  sha256sum -c "${ARCHIVE_NAME}.sha256"
)

if [[ -n "${BACKUP_OFFSITE_CMD:-}" ]]; then
  echo "Replicando copia cifrada fuera de la VM (BACKUP_OFFSITE_CMD)..."
  export BACKUP_ARCHIVE_PATH="${FINAL_ARCHIVE}"
  export BACKUP_SHA256_PATH="${FINAL_SHA256}"
  sh -c "${BACKUP_OFFSITE_CMD}"
fi

if [[ "${BACKUP_RETENTION_DAYS}" =~ ^[0-9]+$ ]] && (( BACKUP_RETENTION_DAYS > 0 )); then
  find "${BACKUP_DIR}" -maxdepth 1 -type f \
    \( -name 'kornhwa-backup-*.tar.gz.enc' -o -name 'kornhwa-backup-*.tar.gz.enc.sha256' \) \
    -mtime "+${BACKUP_RETENTION_DAYS}" -delete
fi

echo "Copia completada: ${FINAL_ARCHIVE}"
echo "Checksum SHA-256: ${FINAL_SHA256}"
