# Respaldos de SG Solutions

El Worker de producción copia Supabase al bucket privado `sg-respaldos` de Cloudflare R2 (`respaldo/`, cron `7 * * * *`; hace una copia al día, desde las 3 a. m. de Costa Rica, y reintenta cada hora si falla).

| Contenido | Ruta en R2 | Retención |
| --- | --- | --- |
| Tablas expuestas por la API, cuentas y manifiesto | `base/AAAA-MM-DD/` | 30 días |
| Archivos de Storage (solo nuevos o modificados) | `archivos/` | Sin vencimiento |
| Fallos | `errores/` y correo al remitente de Brevo | — |

Cifrado: AES-256-GCM con la llave envuelta por RSA. La clave privada **no** está en el repositorio ni en Cloudflare; sin ella las copias no se pueden abrir.

No incluye: contraseñas ni factores de doble autenticación (hay que volver a configurarlos tras restaurar), el esquema `sg_archivo` (archivado y vacío) ni el esquema de la base, que vive en `supabase/migrations/`.

Los archivos borrados en Supabase se conservan en R2; ante una solicitud de eliminación de datos personales hay que borrarlos también allí.

## Restaurar

1. Base vacía con las migraciones aplicadas (por ejemplo `npm run db:iniciar`).
2. `node scripts/respaldo/descargar.mjs AAAA-MM-DD .privado/restauracion`
3. `node scripts/respaldo/restaurar-sql.mjs .privado/restauracion > .privado/restaurar.sql` y ejecutarlo con `psql` como superusuario.
4. Subir los archivos de `.privado/restauracion/archivos/` a los mismos buckets y rutas.
5. Borrar la carpeta descargada: contiene datos personales sin cifrar.
