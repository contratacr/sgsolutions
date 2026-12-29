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

## Cuentas (`datos/cuentas/`)

`src/lib/datos/cuenta-cliente.ts` ofrece `crearAuth` (equivale a `cliente.auth`) y `crearAuthAdmin` (equivale a `clienteGestionUsuarios()`). La aplicación los recibe desde `src/lib/datos/servidor.ts`. La IP de los límites sale solo de `cf-connecting-ip`, que Cloudflare siempre reescribe.

Administradores importados: crean su contraseña con «¿Olvidó su contraseña?» en `/cuenta` y luego entran por `/admin`. A la primera persona se le abre el alta del doble factor con la orden `permitir-factor`; a las demás, otro administrador desde Usuarios → Administrar → «Autorizar la configuración».

Reglas que difieren de Supabase: la sesión normal vence a los 30 días sin uso (90 como máximo) y la del panel a 1 día sin uso (7 como máximo); la contraseña solo se cambia desde un enlace de correo reciente o con doble factor; la clave del registro queda pendiente hasta confirmar el código en el mismo navegador; Google se vincula por correo solo si administra ese buzón y nunca a un administrador (hay que importar sus identidades).

Primer factor de un administrador: exige un permiso de un solo uso que dura 30 minutos y se consume al verificar el código. Sin él, `enroll` y `challengeAndVerify` responden `mfa_enrollment_not_allowed`. Se abre de tres formas: al nombrar administrador a alguien (`gestionar_acceso_usuario`), con la RPC `permitir_alta_factor` de otro administrador con doble factor, o con la operación interna, que solo hace falta para la primera persona tras importar. Restablecimiento supervisado: `mfa.deleteFactor` y luego `permitir_alta_factor`.

Límites: cada quien tiene cupo por correo y red (429); el de cada buzón se gasta solo al enviar y, si se agota, no se nota en la respuesta. El panel tiene su propio cupo. Un navegador que ya entró lleva 180 días la cookie firmada `sg-navegador`, que le da cupo propio y no reemplaza ninguna comprobación. Cada ingreso calcula dos `scrypt` (cuenta y registro pendiente) para no revelar si el correo existe.

Pruebas: `node --import tsx --test tests/datos/cuentas-*.mjs`.

## Archivos, importación y operación

- `src/lib/datos/archivos.ts`: `crearArchivos({r2,datos,identidad,registro})` tiene la forma de `supabase.storage` (`upload`, `download`, `remove`, `getPublicUrl`; `createSignedUrl` responde 501: la ruta del panel entrega el archivo con `download`). Las fotos públicas se sirven en `/imagenes/subidas/{ruta}` desde `worker.mjs`.
- `datos/objeto-operacion.ts` es la clase que se publica. Fases: `vacia` → `importando` (la app recibe 503) → `lista` → `activa` (marcada con la primera llamada de la app bajo `SG_DATOS=cloudflare`; no se reimporta).
- Órdenes: el cron de 15 minutos lee `sg-archivos/_operacion/orden.json`:

```sh
echo '{"id":"ensayo-1","accion":"importar","permitirDiferencias":true}' > orden.json
npx wrangler r2 object put sg-archivos/_operacion/orden.json --file orden.json --remote
npx wrangler r2 object get sg-archivos/_operacion/estado.json --pipe --remote
```

`accion`: `estado`, `importar`, `comparar`, `restaurar` o `permitir-factor` (`{"id":"f-1","accion":"permitir-factor","usuario":"<uuid>"}`: abre 30 minutos, por un solo uso, el alta del doble factor de ese administrador). La importación rechaza administradores sin correo confirmado. Cada `id` se ejecuta una sola vez. Una importación grande se reparte en varias ejecuciones. El informe solo lleva tabla, llave abreviada y columna.

Secuencias: la API de Supabase no las entrega. Antes del cambio, ejecutar en el editor SQL `select sequencename,last_value from pg_sequences where schemaname='public';` y enviar el resultado en la orden: `"secuencias":{"asesoria_numero_seq":123,...}`. Sin eso, un número de una fila ya borrada podría repetirse.

### Configuración de `wrangler.jsonc`

Ya está declarada, salvo `limits`, que sigue pendiente de decidir:

```jsonc
"r2_buckets": [{"binding":"RESPALDOS","bucket_name":"sg-respaldos"},{"binding":"ARCHIVOS","bucket_name":"sg-archivos"}],
"durable_objects": {"bindings":[{"name":"BASE_SG","class_name":"BaseSG"}]},
"migrations": [{"tag":"v1","new_sqlite_classes":["BaseSG"]}],
"triggers": {"crons": ["*/15 * * * *", "7 * * * *", "17 * * * *"]},
"limits": {"cpu_ms": 300000}
```

La clase se exporta desde `datos/objeto-operacion` (no desde `datos/objeto`); la migración de Durable Objects se declara una sola vez.

Antes de publicar: crear los buckets privados `sg-archivos` y `sg-archivos-preview` (sin dominio público). Además, variables `SG_DATOS` y `EUROCOMP_SYNC_ACTIVA=1`, y al pasar a `cloudflare` desactivar `eurocomp.yml`.

## La aplicación

`src/lib/datos/origen.ts` lee `SG_DATOS` y `src/lib/datos/servidor.ts` crea los clientes: `clienteSesion` (persona validada en el servidor), `clienteAnonimo`, `elegirServicio` (donde antes iba la llave de servicio) y `clienteUsuarios`. Las fábricas de `src/lib/supabase/*` y de cada módulo los piden; las páginas no saben qué origen hay detrás. El tipo `ClienteApp` hace que el compilador rechace un método de supabase-js sin equivalente.

Variables con `SG_DATOS=cloudflare`: `SG_CUENTAS_LLAVE` (32 bytes en base64; cifra los factores: si se pierde, todos registran otro), `SG_FIRMA_LLAVE` (32 caracteres o más; firma lo que hoy firma la llave de servicio), `PEDIDOS_ORIGEN_PUBLICO`, `GOOGLE_CLIENT_ID` y, solo para el ingreso por redirección, `GOOGLE_CLIENT_SECRET`.

Mientras se importa, el sitio muestra «Estamos actualizando el sitio» en los dos idiomas y las API responden error; nunca sale el catálogo inicial con precios viejos.

### Modo local

`npm run local:cloudflare` compila y abre el Worker real en `http://127.0.0.1:3107`, con `BaseSG` y R2 en una carpeta temporal, datos ficticios y Brevo, Tilopay, Google y Eurocomp simulados en loopback. `npm run test:cloudflare` lo recorre con Playwright. En ese modo los pedidos manuales se guardan como de producción para ejercitar las reservas.

## Reparto

| Parte | Modelo |
| --- | --- |
| Núcleo: esquema, consultas, permisos, objeto, cliente | Opus 5.6 |
| Pedidos, inventario, Eurocomp y pagos | Opus 5.6 |
| Cuentas, sesiones, doble factor, Google | Opus 5.6 |
| Estadísticas, visitantes, publicidad y soporte | Sonnet 5.6 |
| Archivos, importación, respaldo y cron | Sonnet 5.6 |
| Revisión de seguridad independiente | Opus 5.6 |
