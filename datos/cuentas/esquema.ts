import type {Migracion} from '../esquema';
// Tablas de identidad (sustituyen al esquema `auth` de Supabase). Las que existían conservan los nombres
// de tabla y columna (auth.users → auth_users) para que portar el SQL sea directo.
// historial_roles_clientes es el archivo sg_archivo.historial_roles_clientes, que aún lee historial_gestion_usuario.
// Nunca se guardan contraseñas, códigos ni tokens en claro: solo resúmenes o texto cifrado.
export const migracionesCuentas:Migracion[]=[{nombre:'cuentas_0001',sql:`
create table auth_users(
 id text primary key,
 email text,
 clave text,
 raw_user_meta_data text not null default '{}' check(json_valid(raw_user_meta_data)),
 email_confirmed_at text,
 last_sign_in_at text,
 banned_until text,
 deleted_at text,
 created_at text not null
) strict;
create unique index auth_users_email on auth_users(lower(email)) where deleted_at is null;
create table auth_identities(
 proveedor text not null check(proveedor='google'),
 sub text not null,
 user_id text not null references auth_users(id) on delete cascade,
 email text,
 created_at text not null,
 primary key(proveedor,sub)
) strict;
create index auth_identities_usuario on auth_identities(user_id);
create table auth_mfa_factors(
 id text primary key,
 user_id text not null references auth_users(id) on delete cascade,
 factor_type text not null default 'totp' check(factor_type='totp'),
 status text not null default 'unverified' check(status in ('unverified','verified')),
 nombre text not null default '',
 secreto text not null,
 ultimo_paso integer not null default 0,
 created_at text not null
) strict;
create index auth_mfa_factors_usuario on auth_mfa_factors(user_id);
create table auth_sessions(
 id text primary key,
 token_hash text not null unique,
 user_id text not null references auth_users(id) on delete cascade,
 aal text not null check(aal in ('aal1','aal2')),
 factor_id text references auth_mfa_factors(id) on delete cascade,
 metodo text not null check(metodo in ('clave','google','codigo','recuperacion','invitacion')),
 creada_en text not null,
 vista_en text not null,
 vence_en text not null,
 limite_en text not null,
 check((aal='aal2')=(factor_id is not null))
) strict;
create index auth_sessions_usuario on auth_sessions(user_id);
create index auth_sessions_factor on auth_sessions(factor_id);
create index auth_sessions_vence on auth_sessions(vence_en);
create table auth_enlaces(
 hash text primary key,
 tipo text not null check(tipo in ('recovery','invite','email_change')),
 user_id text not null references auth_users(id) on delete cascade,
 correo text not null,
 nuevo text,
 lado text check(lado in ('actual','nuevo')),
 confirmado integer not null default 0 check(confirmado in (0,1)),
 vence_en text not null
) strict;
create index auth_enlaces_usuario on auth_enlaces(user_id,tipo);
create index auth_enlaces_vence on auth_enlaces(vence_en);
create table auth_registros(
 secreto_hash text primary key,
 user_id text not null references auth_users(id) on delete cascade,
 clave text,
 metadatos text,
 codigo_hash text not null,
 codigo_vence_en text not null,
 intentos integer not null default 0,
 creado_en text not null,
 vence_en text not null
) strict;
create index auth_registros_usuario on auth_registros(user_id);
create index auth_registros_vence on auth_registros(vence_en);
create table auth_intentos(clave text primary key,cuenta integer not null,vence_en text not null) strict;
create index auth_intentos_vence on auth_intentos(vence_en);
create table auth_usos(hash text primary key,pendiente integer not null default 0,vence_en text not null) strict;
create index auth_usos_vence on auth_usos(vence_en);
create table historial_roles_clientes(
 id integer primary key,
 usuario_id text not null,
 rol_anterior text not null,
 rol_nuevo text not null,
 asignado_por text not null,
 creado_en text not null
) strict;
create index historial_roles_clientes_usuario on historial_roles_clientes(usuario_id);
`},{nombre:'cuentas_0002',sql:`
create table auth_altas_factor(
 user_id text primary key references auth_users(id) on delete cascade,
 abierto_por text not null,
 vence_en text not null
) strict;
create index auth_altas_factor_vence on auth_altas_factor(vence_en);
`}];
