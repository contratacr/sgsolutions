# Respaldos de SG Solutions

El Worker de producción copia los datos al bucket privado `sg-respaldos` de Cloudflare R2 (`respaldo/`, cron `7 * * * *`; hace una copia al día, desde las 3 a. m. de Costa Rica, y reintenta cada hora si falla). El origen es Supabase o, con `SG_DATOS=cloudflare`, `BaseSG` y el bucket `sg-archivos`; el formato es el mismo. La primera copia después de activar `BaseSG` sale en la hora siguiente; si el día ya tenía la de Supabase, se guarda aparte en `base/AAAA-MM-DD-cloudflare/` (para bajarla, use ese nombre completo como fecha). Una base sin activar no se copia.

| Contenido | Ruta en R2 | Retención |
| --- | --- | --- |
| Tablas expuestas por la API, cuentas y manifiesto | `base/AAAA-MM-DD/` | 30 días |
| Archivos de Storage (solo nuevos o modificados) | `archivos/` | Sin vencimiento |
| Fallos | `errores/` y correo al remitente de Brevo | — |

Cifrado: AES-256-GCM con la llave envuelta por RSA. La clave privada **no** está en el repositorio ni en Cloudflare; sin ella las copias no se pueden abrir.

No incluye: contraseñas, sesiones, enlaces de correo ni factores de doble autenticación (hay que volver a configurarlos tras restaurar), el esquema `sg_archivo` de Supabase (archivado y vacío) ni el esquema de la base, que vive en `supabase/migrations/` y `datos/esquema.ts`. Desde `BaseSG`, si `historial_roles_clientes` tiene filas, se guarda aparte.

Los archivos borrados en Supabase se conservan en R2; ante una solicitud de eliminación de datos personales hay que borrarlos también allí.

## Restaurar en BaseSG

1. `node scripts/respaldo/descargar.mjs AAAA-MM-DD .privado/restauracion`
2. `node scripts/respaldo/subir-restauracion.mjs .privado/restauracion`. Sube `completa.json` al final; sin esa marca, `usuarios.json` y todas las tablas, la orden se rechaza sin tocar la base (una copia anterior a una tabla nueva necesita ese archivo con `[]`).
3. Subir la orden `{"id":"restaurar-AAAAMMDD","accion":"restaurar"}` a `sg-archivos/_operacion/orden.json`. Con `SG_DATOS=cloudflare` hay que poner antes `SG_PAUSA=1`. Si la base ya recibió ventas, hay que agregar `"confirmar":"REEMPLAZAR-BASE-ACTIVA"`: **reemplaza todos los datos actuales**.
4. Revisar `_operacion/estado.json`. Al terminar bien se borran las tablas en claro de R2; si falla, bórrelas a mano. Después suba la orden `activar` (antes de 2 horas), revise y quite `SG_PAUSA`.
5. Borrar la carpeta local descargada.

Los números de secuencia se deducen de las filas copiadas; si la base conserva los suyos, nunca retroceden. `historial_roles_clientes` no se restaura solo.

Para un borrado o cambio accidental reciente, la recuperación a un punto en el tiempo (30 días) de Durable Objects suele ser mejor que la copia diaria.

## Restaurar en Postgres

1. Base vacía con las migraciones aplicadas (por ejemplo `npm run db:iniciar`).
2. `node scripts/respaldo/descargar.mjs AAAA-MM-DD .privado/restauracion`
3. `node scripts/respaldo/restaurar-sql.mjs .privado/restauracion > .privado/restaurar.sql` y ejecutarlo con `psql` como superusuario.
4. Subir los archivos de `.privado/restauracion/archivos/` a los mismos buckets y rutas.
5. Borrar la carpeta descargada: contiene datos personales sin cifrar.
