# Migración completa a Cloudflare

Meta: que SG Solutions no dependa de Supabase. Quedan fuera solo Tilopay, Brevo, Google (acceso) y Meta.

## Arquitectura

| Hoy | Después |
| --- | --- |
| Postgres (34 tablas, ~55 funciones) | Un Durable Object `BaseSG` con SQLite, una sola instancia por entorno. Un solo hilo y `transactionSync` sustituyen a los `pg_advisory_xact_lock` |
| Supabase Auth | Cuentas, sesiones, TOTP y Google en el mismo Durable Object |
| Supabase Storage (3 buckets) | R2 privado `sg-archivos`; las imágenes públicas se sirven por una ruta del sitio |
| `eurocomp.yml` en GitHub Actions | Cron del Worker (ya tiene los secretos `EUROCOMP_*`) |
| Respaldo Supabase → R2 | Respaldo `BaseSG` → R2, más la recuperación de 30 días de Durable Objects |

D1 se descartó: no tiene transacciones interactivas, y la reserva de inventario las necesita.

## Contrato del código

Todo vive en `datos/` (TypeScript puro, sin importar `next` ni `server-only`) y se prueba en Node con `node:sqlite`:

- `datos/tipos.ts`: `Sql` (subconjunto de `SqlStorage`), `Contexto {sql, identidad, ahora}`, `Identidad {rol:'anon'|'usuario'|'servicio', usuarioId?, sesionId?, aal?}`, `Funcion=(ctx,args)=>unknown` **síncrona**, `ErrorDatos(code,message)`.
- `datos/esquema.ts`: DDL versionado (`migraciones[]`) y mapa de tipos por columna.
- `datos/consultas.ts`: ejecuta consultas serializadas equivalentes a las de supabase-js que usa la app, con las políticas de acceso que hoy impone RLS. Lo no permitido se rechaza por omisión.
- `datos/disparadores.ts`: reglas que hoy son triggers; se aplican en toda escritura.
- `datos/documentos.ts`: JSON grande por partes (una fila de SQLite admite 2 MB; el catálogo privado pesa 3 MB).
- `datos/funciones/*.ts`: cada RPC con el mismo nombre, argumentos, resultado y mensajes de error que en Postgres.
- `datos/objeto.ts`: clase `BaseSG`; una llamada = una transacción.
- `src/lib/datos/cliente.ts`: cliente con la misma forma que supabase-js (`from`, `rpc`, `{data,error}`), para que las páginas cambien lo mínimo.

Convenciones: mismos nombres de tablas y columnas. Fechas en texto UTC con formato único `YYYY-MM-DDTHH:MM:SS.ffffff+00:00` (se comparan como texto). Booleanos 0/1 y JSON en texto, convertidos al leer. La identidad la pone el servidor tras validar la sesión, nunca el navegador.

La fuente de verdad del comportamiento es `supabase/migrations/` (gana la última definición). Cada función portada lleva una prueba diferencial: el mismo caso contra Postgres (PGlite, como en `tests/sql/`) y contra SQLite, con resultados iguales.

### Diferencias decididas con Postgres

- Toda escritura pasa por `datos/escritura.ts`; con SQL directo no corren disparadores ni las restricciones con expresión regular.
- Fechas siempre con seis decimales (PostgREST omite los ceros). Representan el mismo instante y sirven para filtrar por igualdad.
- Un intento fallido no gasta números de secuencia; ningún número entregado se reutiliza.
- El orden de texto usa `Intl.Collator('en-US')`; `>` y `<` sobre texto comparan por bytes.
- `soporte_empresas` y `soporte_equipos` guardan una columna interna `*_clave` para el único sin mayúsculas ni espacios.
- `publicidad_cola.fbc` acepta de 1 a 300 caracteres como pide la migración; Postgres rechaza esa expresión (su máximo es 255) y en PGlite falla todo evento con `fbc`; falta confirmarlo en producción.
- Las claves foráneas a `auth.users` las comprueba `datos/enganche.ts`; `alBorrarUsuario` aplica las cascadas.

## Cambio y reversa

`SG_DATOS=supabase|cloudflare` elige el origen. Supabase queda intacto hasta que el nuevo sistema lleve un tiempo estable; borrarlo requiere aprobación expresa del usuario.

1. Catálogo en R2 (corta el consumo).
2. Núcleo, funciones, cuentas y archivos, con la bandera en `supabase`.
3. Importación de prueba a un `BaseSG` de ensayo y comparación completa.
4. Ventana corta sin escrituras: importación final, comparación, cambio de bandera.
5. Los 5 administradores crean contraseña nueva y registran de nuevo el doble factor.

## Reparto

| Parte | Modelo |
| --- | --- |
| Núcleo: esquema, consultas, permisos, objeto, cliente | Opus 5.6 |
| Pedidos, inventario, Eurocomp y pagos | Opus 5.6 |
| Cuentas, sesiones, doble factor, Google | Opus 5.6 |
| Estadísticas, visitantes, publicidad y soporte | Sonnet 5.6 |
| Archivos, importación, respaldo y cron | Sonnet 5.6 |
| Revisión de seguridad independiente | Opus 5.6 |
