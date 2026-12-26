# Respaldos de SG Solutions

Workflow `.github/workflows/respaldo.yml`. Destino: bucket privado de Cloudflare R2 en la cuenta de SG.

- Base de datos: diario (`produccion/base/*.dump.cms`, `pg_dump` en formato custom).
- Archivos de Supabase Storage: domingos (`produccion/archivos/*.tar.gz.cms`).
- Retención: 30 días con regla de ciclo de vida del bucket.
- Cifrado: CMS AES-256 con `scripts/respaldo-clave-publica.pem`. La clave privada **no** está en el repositorio ni en GitHub; sin ella los respaldos no se pueden abrir.

## Activación

1. Activar R2, crear el bucket `sg-respaldos` y su regla de borrado a 30 días.
2. En el environment `respaldos` de GitHub: secretos `DATABASE_URL` (cadena *Session pooler*, puerto 5432), `R2_ACCESS_KEY_ID` y `R2_SECRET_ACCESS_KEY` (token limitado a ese bucket); variables `R2_ENDPOINT` y `R2_BUCKET_RESPALDOS`.
3. Variable de repositorio `RESPALDOS_ACTIVOS=true`.
4. Ejecutar a mano (`base` y `archivos`) y probar la restauración antes de darlo por activo.

## Restaurar

```bash
openssl cms -decrypt -binary -inform DER -in ARCHIVO.cms -inkey sg-respaldo-privada.pem -recip scripts/respaldo-clave-publica.pem -out ARCHIVO
pg_restore --no-owner --dbname="URL_DE_UNA_BASE_VACIA" ARCHIVO.dump
```

Restaurar primero en una base aparte, nunca directamente sobre producción. Los roles y extensiones propios de Supabase pueden dar errores al restaurar en un Postgres común.

Estado: preparado y probado en local; **todavía no activo**.
