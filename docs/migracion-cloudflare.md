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

Dos variables, leídas por el servidor:

- `SG_DATOS=supabase|cloudflare` elige el origen (sin definir: Supabase).
- `SG_PAUSA=1` cierra compras, asesorías, solicitudes, soporte, cuentas, panel y medición; la tienda se sigue viendo con un aviso ES/EN. El cierre está en `src/lib/pausa-web.ts`, que `worker.mjs` llama antes que a Next y que solo deja pasar una lista corta: lo nuevo nace cerrado. Con la base nueva hay una segunda barrera en `datos/objeto-operacion.ts`.

| En pausa | Con Supabase | Con la base nueva |
| --- | --- | --- |
| Ver la tienda, los pedidos por enlace y el panel | Sí | Sí |
| Comprar, solicitar, cambiar algo en el panel | No | No |
| Retorno y conciliación de tarjetas ya iniciadas | **Sí**, para que terminen antes de copiar | No; se concilian al reabrir |
| Entrar | Solo el panel | Solo administradores: contraseña nueva, ingreso y doble factor |
| Conversiones de Meta, estadísticas y Eurocomp | No; las conversiones pendientes salen al reabrir | No |

**El punto de no retorno es reabrir las ventas con la base nueva** (quitar `SG_PAUSA` con `SG_DATOS=cloudflare`). Antes de eso Supabase tiene todo, porque la pausa no deja escribir nada del negocio en la base nueva, y se vuelve sin pérdida. Después habría ventas que Supabase no conoce. No existe un paso inverso de los datos; no cambie `SG_DATOS` a `supabase` después de reabrir. Supabase queda intacto hasta que el nuevo sistema lleve un tiempo estable; borrarlo requiere aprobación expresa del usuario.

`npm run test:cambio` recorre esta guía completa con el Worker compilado y los servicios simulados.

### Días antes

1. Buckets privados `sg-archivos` y `sg-archivos-preview` creados, sin dominio público. Código publicado con `SG_DATOS` sin definir: el sitio sigue igual.
2. Secretos (`npx wrangler secret put NOMBRE`): `SG_CUENTAS_LLAVE`, `SG_FIRMA_LLAVE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EUROCOMP_SYNC_ACTIVA=1` y los de Brevo que ya existen. Guarde copia de las dos llaves en el gestor de contraseñas. `SG_PAUSA` y `SG_DATOS` también se ponen como secretos: las variables puestas en el tablero se pierden al publicar.
3. Orden `estado`. `configuracion.faltan` debe ser `[]` y las variables de Google y Brevo, `valida`. Nunca muestra valores.
4. Ensayo: orden `importar` con el sitio abierto. Mida cuánto tarda y revise el informe. `urlsSupabase` dice cuántas direcciones de `supabase.co` quedan dentro de textos y en qué tablas: corríjalas en el panel antes del cambio, porque dejarán de abrir cuando se borre Supabase.
5. Los administradores deben tener el correo confirmado y poder abrirlo ese día.
6. Tenga lista y probada la rama `reversa-durable` (ver «Volver atrás» en `docs/03-cuentas-y-operacion.md`).

### El día del cambio

Cada orden usa un `id` nuevo. Tras cambiar un secreto, espere un minuto y confirme con una orden `estado` que `banderas` muestra lo esperado.

| # | Acción | Comprobación para seguir |
| --- | --- | --- |
| 1 | Desactivar el flujo `eurocomp.yml` en GitHub y esperar a que no haya uno corriendo (escribe directo en Supabase; la pausa no lo alcanza) | Sin ejecuciones activas |
| 2 | `SG_PAUSA` = `1` | Aviso en `/` en los dos idiomas; un intento de compra no avanza |
| 3 | Esperar al menos 30 minutos | En Panel → Pedidos → Tarjeta, ningún pago reciente en curso. Un intento abandonado no impide seguir: se vuelve a consultar al reabrir |
| 4 | En el editor SQL de Supabase: `select sequencename,last_value from pg_sequences where schemaname='public';` | Resultado anotado |
| 5 | Orden `importar` con `"secuencias":{…}` del paso 4 (se suma un margen de 100) | `resultado: "lista"` y 0 diferencias |
| 6 | Orden `comparar` | `resultado: "iguales"` |
| 7 | `SG_DATOS` = `cloudflare` | El sitio dice «Estamos actualizando el sitio»: la base aún no está activa. Dura hasta el paso 8 |
| 8 | Orden `activar`, antes de 2 horas del paso 5. Vuelve a comparar con Supabase antes de activar. Puede subirla antes del paso 7 para acortar la espera | `resultado: "activa"`; la tienda carga con precios y fotos |
| 9 | Orden `credenciales`; cada administrador entra con su contraseña y su código de siempre. Si no se usa, primera persona administradora: `/cuenta` → «¿Olvidó su contraseña?» → contraseña nueva. Orden `permitir-factor` con su uuid. Entrar en `/admin` y registrar el doble factor (30 minutos) | Ve el panel |
| 10 | Revisar en pausa: catálogo, un producto, una foto, un pedido anterior por su enlace y en el panel, usuarios, estadísticas | Todo coincide con lo conocido |
| 11 | **Decidir.** Si algo no convence, vuelva a Supabase (abajo). Si todo está bien, borrar `SG_PAUSA`: `npx wrangler secret delete SG_PAUSA` | Punto de no retorno |
| 12 | Una compra real pequeña por SINPE y otra con tarjeta | Correos, panel y número de pedido nuevo |
| 13 | Tras el minuto 7 de la hora siguiente, revisar `sg-respaldos` | Existe `origen/cloudflare-…` y la carpeta del día. Si había una de Supabase, la nueva termina en `-cloudflare` |
| 14 | Minuto 17: sincronización de Eurocomp. Los demás administradores crean su contraseña; se les autoriza el doble factor desde Usuarios | Catálogo con fecha nueva |

### Volver a Supabase antes de reabrir (pasos 2 a 11)

1. Borrar `SG_DATOS` (o ponerlo en `supabase`) **y solo después** borrar `SG_PAUSA`. En el orden contrario se reabriría con la base nueva.
2. Reactivar `eurocomp.yml`.
3. Comprobar una compra. Las sesiones y contraseñas anteriores siguen sirviendo; las creadas en el paso 9 no pasan a Supabase.

Otro día se empieza de nuevo desde el paso 1: la base puede volver a copiarse mientras nunca se haya abierto, y los administradores repiten el paso 9.

### Recuperar después de reabrir

- **Falla del código:** publicar una versión corregida o anterior que conserve `BaseSG` y lea la base nueva. Con `SG_PAUSA=1` se detienen las ventas mientras tanto. La rama `reversa-durable` ya no sirve en este punto: lee Supabase.
- **Datos dañados o borrados:** poner `SG_PAUSA=1` y usar la recuperación a un punto en el tiempo de Durable Objects (30 días, `getBookmarkForTime` y `onNextSessionRestoreBookmark`). **Pendiente:** no hay todavía una orden que la ejecute; requiere publicar una versión que llame a esas funciones.
- **Base perdida:** restaurar la copia diaria de R2 (`docs/respaldos.md`). Se pierde lo ocurrido desde esa copia, y todos crean contraseña y doble factor de nuevo.

## Cuentas (`datos/cuentas/`)

`src/lib/datos/cuenta-cliente.ts` ofrece `crearAuth` (equivale a `cliente.auth`) y `crearAuthAdmin` (equivale a `clienteGestionUsuarios()`). La aplicación los recibe desde `src/lib/datos/servidor.ts`. La IP de los límites sale solo de `cf-connecting-ip`, que Cloudflare siempre reescribe.

La importación no trae contraseñas ni doble factor. Se traen aparte con la orden `credenciales`, para que cada persona entre como siempre:

1. Crear en Supabase la función temporal, que solo puede llamar la llave de servicio:

```sql
create function public.exportar_credenciales_cuentas() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'clave',u.encrypted_password,'factores',
  (select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'nombre',coalesce(f.friendly_name,''),'secreto',f.secret,'creado_en',f.created_at)),'[]'::jsonb)
   from auth.mfa_factors f where f.user_id=u.id and f.status='verified' and f.factor_type='totp'))),'[]'::jsonb)
 from auth.users u where u.deleted_at is null and u.encrypted_password like '$2%' $$;
revoke all on function public.exportar_credenciales_cuentas() from public,anon,authenticated;
grant execute on function public.exportar_credenciales_cuentas() to service_role;
notify pgrst,'reload schema';
```

2. Orden `{"id":"credenciales-1","accion":"credenciales"}`. El resultado solo trae conteos. Completa lo que falta y nunca reemplaza una contraseña o un factor creados en la base nueva.
3. Borrarla de inmediato: `drop function public.exportar_credenciales_cuentas();`

Las contraseñas llegan como hash bcrypt y se renuevan a scrypt en el primer ingreso correcto; el secreto del doble factor se guarda cifrado con `SG_CUENTAS_LLAVE`. Sin esta orden, cada cuenta usa «¿Olvidó su contraseña?».

Administradores importados: crean su contraseña con «¿Olvidó su contraseña?» en `/cuenta` y luego entran por `/admin`. A la primera persona se le abre el alta del doble factor con la orden `permitir-factor`; a las demás, otro administrador desde Usuarios → Administrar → «Autorizar la configuración».

Reglas que difieren de Supabase: la sesión normal vence a los 30 días sin uso (90 como máximo) y la del panel a 1 día sin uso (7 como máximo); la contraseña solo se cambia desde un enlace de correo reciente o con doble factor; la clave del registro queda pendiente hasta confirmar el código en el mismo navegador; Google se vincula por correo solo si administra ese buzón y nunca a un administrador (hay que importar sus identidades).

Primer factor de un administrador: exige un permiso de un solo uso que dura 30 minutos y se consume al verificar el código. Sin él, `enroll` y `challengeAndVerify` responden `mfa_enrollment_not_allowed`. Se abre de tres formas: al nombrar administrador a alguien (`gestionar_acceso_usuario`), con la RPC `permitir_alta_factor` de otro administrador con doble factor, o con la operación interna, que solo hace falta para la primera persona tras importar. Restablecimiento supervisado: `mfa.deleteFactor` y luego `permitir_alta_factor`.

Límites: cada quien tiene cupo por correo y red (429); el de cada buzón se gasta solo al enviar y, si se agota, no se nota en la respuesta. El panel tiene su propio cupo. Un navegador que ya entró lleva 180 días la cookie firmada `sg-navegador`, que le da cupo propio y no reemplaza ninguna comprobación. Cada ingreso calcula dos `scrypt` (cuenta y registro pendiente) para no revelar si el correo existe.

Pruebas: `node --import tsx --test tests/datos/cuentas-*.mjs`.

## Archivos, importación y operación

- `src/lib/datos/archivos.ts`: `crearArchivos({r2,datos,identidad,registro})` tiene la forma de `supabase.storage` (`upload`, `download`, `remove`, `getPublicUrl`; `createSignedUrl` responde 501: la ruta del panel entrega el archivo con `download`). Las fotos públicas se sirven en `/imagenes/subidas/{ruta}` desde `worker.mjs`.
- `datos/objeto-operacion.ts` es la clase que se publica. Fases: `vacia` → `importando` → `lista` → `activa`. Con `SG_DATOS=cloudflare` solo sirve una base `activa`; las demás responden 503 y nunca se activan solas. `abierta` se anota con la primera llamada sin pausa: desde ahí no se reimporta.
- Órdenes: el cron de 15 minutos lee `sg-archivos/_operacion/orden.json`:

```sh
echo '{"id":"ensayo-1","accion":"importar","permitirDiferencias":true}' > orden.json
npx wrangler r2 object put sg-archivos/_operacion/orden.json --file orden.json --remote
npx wrangler r2 object get sg-archivos/_operacion/estado.json --pipe --remote
```

Cada `id` se ejecuta una sola vez y deja `_operacion/resultados/<id>.json`. Si el estado no permite ejecutarla, la orden **no se gasta**: `estado.json` dice qué falta en `espera` y se prueba de nuevo cada 15 minutos, hasta 24 horas. Para cambiar de idea basta subir otra. Una importación grande se reparte en varias ejecuciones. Los informes solo llevan tabla, llave abreviada y columna.

| `accion` | Hace | Espera si |
| --- | --- | --- |
| `estado` | Fase, conteos, banderas y configuración (`valida`, `formato` o `ausente`) | — |
| `importar` | Vacía la base y copia todo de Supabase. Rechaza administradores sin correo confirmado | Ya se abrió (`BASE_ACTIVA`), o está activa y en servicio sin pausa |
| `comparar` | Compara con Supabase por bloques, sin escribir | No hay copia completa |
| `activar` | Compara de nuevo y pone la base a servir, con versión nueva del catálogo | Falta la pausa, `SG_DATOS=cloudflare`, la copia `lista` con 0 diferencias y de menos de 2 horas, o una llave indispensable |
| `permitir-factor` | `"usuario":"<uuid>"`: abre 30 minutos, por un solo uso, el alta del doble factor de ese administrador | Se está importando |
| `credenciales` | Trae las contraseñas y el doble factor que cada cuenta tenía en Supabase (ver «Cuentas») | Se está importando, o falta `SG_CUENTAS_LLAVE` |
| `restaurar` | Carga una copia de R2; ver `docs/respaldos.md` | Con la base nueva, falta la pausa |

Si `activar` encuentra diferencias termina con `diferencias` y no activa: hay que importar otra vez, sin volver a Supabase.

Secuencias: la API de Supabase no las entrega; por eso se envía `last_value` en la orden (`"secuencias":{"asesoria_numero_seq":123,…}`). Cada una queda en lo más alto entre ese valor y las filas, más 100.

### Configuración de `wrangler.jsonc`

Ya está declarada, salvo `limits`, que **no está en `wrangler.jsonc`**: requiere el plan de pago y conviene decidirlo con el tiempo de CPU del ensayo de importación:

```jsonc
"r2_buckets": [{"binding":"RESPALDOS","bucket_name":"sg-respaldos"},{"binding":"DATOS","bucket_name":"sg-datos"},{"binding":"ARCHIVOS","bucket_name":"sg-archivos"}],
"durable_objects": {"bindings":[{"name":"BASE_SG","class_name":"BaseSG"}]},
"migrations": [{"tag":"v1","new_sqlite_classes":["BaseSG"]}],
"triggers": {"crons": ["*/15 * * * *", "7 * * * *", "17 * * * *"]},
"limits": {"cpu_ms": 300000}
```

La clase se exporta desde `datos/objeto-operacion` (no desde `datos/objeto`); la migración de Durable Objects se declara una sola vez.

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
