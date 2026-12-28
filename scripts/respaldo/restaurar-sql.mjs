// Genera el SQL que carga un respaldo descargado en una base vacía con las migraciones aplicadas.
// Uso: node scripts/respaldo/restaurar-sql.mjs CARPETA > restaurar.sql  (nunca directamente sobre producción)
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

const carpeta=process.argv[2];
const leer=ruta=>JSON.parse(readFileSync(join(carpeta,ruta),'utf8'));
const literal=valor=>{let marca='$sg$';for(let n=0;valor.includes(marca.slice(0,-1));n++)marca=`$sg${n}$`;return marca+valor+marca;};
const tablas=readdirSync(join(carpeta,'tablas')).map(f=>f.replace(/\.json$/,''));
console.log('begin;\nset local session_replication_role=replica;');
console.log(`truncate ${tablas.map(t=>`public."${t}"`).join(',')} cascade;`);
// Las cuentas conservan su identificador; la contraseña y el doble factor se vuelven a configurar.
console.log(`insert into auth.users(instance_id,id,aud,role,email,phone,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new)
select '00000000-0000-0000-0000-000000000000',u.id,u.aud,u.role,u.email,nullif(u.phone,''),u.email_confirmed_at,u.app_metadata,u.user_metadata,u.created_at,u.updated_at,'','','',''
from jsonb_to_recordset(${literal(JSON.stringify(leer('usuarios.json')))}::jsonb) u(id uuid,aud text,role text,email text,phone text,email_confirmed_at timestamptz,app_metadata jsonb,user_metadata jsonb,created_at timestamptz,updated_at timestamptz)
on conflict (id) do nothing;`);
for(const tabla of tablas){
  const filas=leer(`tablas/${tabla}.json`);
  if(!filas.length)continue;
  // Solo las columnas presentes; las generadas se recalculan y se omiten desde el catálogo de la base.
  console.log(`do $carga$ declare columnas text; begin
select string_agg(quote_ident(column_name),',') into columnas from information_schema.columns where table_schema='public' and table_name='${tabla}' and is_generated='NEVER' and column_name = any(array[${Object.keys(filas[0]).map(c=>`'${c}'`).join(',')}]);
execute format('insert into public.%I(%s) overriding system value select %s from jsonb_populate_recordset(null::public.%I,%L::jsonb)','${tabla}',columnas,columnas,'${tabla}',${literal(JSON.stringify(filas))});
end $carga$;`);
}
console.log('commit;');
