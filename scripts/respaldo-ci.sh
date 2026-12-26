#!/usr/bin/env bash
# Respaldo cifrado de SG Solutions hacia un bucket privado de Cloudflare R2.
# Uso: respaldo-ci.sh [base|archivos]. El repositorio es público: no imprimir datos ni subir artefactos.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = "true"
: "${R2_ENDPOINT:?}" "${R2_BUCKET_RESPALDOS:?}" "${AWS_ACCESS_KEY_ID:?}" "${AWS_SECRET_ACCESS_KEY:?}"
tipo="${1:-base}"
clave="$(dirname "$0")/respaldo-clave-publica.pem"
temporal="$(mktemp -d)"
trap 'rm -rf "$temporal"' EXIT
fecha="$(date -u +%Y%m%dT%H%M%SZ)"
# Nada se guarda sin cifrar fuera del directorio temporal; la clave privada no está en GitHub.
cifrar() { openssl cms -encrypt -binary -stream -aes-256-cbc -outform DER -out "$1" "$clave"; }

case "$tipo" in
  base)
    : "${DATABASE_URL:?}"
    nombre="$fecha.dump.cms"
    docker run --rm -e DATABASE_URL postgres:17 sh -c 'pg_dump --dbname="$DATABASE_URL" --no-owner --no-acl --format=custom' | cifrar "$temporal/$nombre"
    ;;
  archivos)
    nombre="$fecha.tar.gz.cms"
    node "$(dirname "$0")/respaldo-archivos.mjs" "$temporal/archivos"
    tar -C "$temporal/archivos" -czf - . | cifrar "$temporal/$nombre"
    ;;
  *) echo "Tipo de respaldo desconocido" >&2; exit 1 ;;
esac
test -s "$temporal/$nombre"
aws s3 cp "$temporal/$nombre" "s3://$R2_BUCKET_RESPALDOS/${SG_DESTINO:-produccion}/$tipo/$nombre" --endpoint-url "$R2_ENDPOINT" --only-show-errors
echo "Respaldo cifrado de $tipo subido."
