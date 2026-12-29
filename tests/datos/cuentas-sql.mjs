// Diferencial: el mismo caso contra las migraciones reales en PostgreSQL (PGlite) y contra el puerto en SQLite.
import {describe,test,before,after} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {PGlite} from '@electric-sql/pglite';
import {base,id} from './ayuda-cuentas.mjs';
import {fechaTexto} from '../../datos/tipos.ts';import {llamarFuncion} from '../../datos/funciones/index.ts';import {insertar} from '../../datos/escritura.ts';
let pg,lite;const reloj={t:Date.now()},ahora=()=>new Date(reloj.t),F=id(500),S=id(600);
before(async()=>{
 pg=new PGlite();
 await pg.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz,email_confirmed_at timestamptz,banned_until timestamptz,deleted_at timestamptz);
 create table auth.mfa_factors(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,factor_type text,status text);create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,factor_id uuid,aal text,not_after timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 grant usage on schema auth,public,storage to anon,authenticated;create table storage.objects(id integer,bucket_id text);alter table storage.objects enable row level security;grant insert on storage.objects to authenticated;create policy administradores_suben_imagenes on storage.objects for insert to authenticated with check(true);`);
 for(const f of ['20260909000100_perfiles','20261012000100_usuarios_panel','20261012000200_gestion_usuarios','20261012000300_perfiles_compra_clientes','20261012000400_autogestion_cuenta','20261013000100_seguridad_y_archivo_roles','20261019000400_mfa_administradores','20261111000100_filtro_usuarios_panel'])await pg.exec(await readFile(`supabase/migrations/${f}.sql`,'utf8'));
});
after(()=>pg.close());
/** Mismas filas en ambos lados. `dias` mide desde ahora. */
async function sembrar(usuarios,{perfiles=[],estados=[],factores=[],sesiones=[]}={}){
 await pg.exec('reset role;truncate auth.users,public.gestiones_usuarios,sg_archivo.historial_roles_clientes cascade');lite=base();
 const f=d=>d==null?null:fechaTexto(new Date(reloj.t+d*86400000));
 for(const u of usuarios){const v=[id(u.n),u.email??null,JSON.stringify(u.meta??{}),f(u.creado??-u.n),f(u.acceso),f('confirmado' in u?u.confirmado:-1),f(u.veto),f(u.borrado)];
  await pg.query('insert into auth.users(id,email,raw_user_meta_data,created_at,last_sign_in_at,email_confirmed_at,banned_until,deleted_at) values($1,$2,$3::text::jsonb,$4,$5,$6,$7,$8)',v);lite.sql.exec('insert into auth_users(id,email,raw_user_meta_data,created_at,last_sign_in_at,email_confirmed_at,banned_until,deleted_at) values(?,?,?,?,?,?,?,?)',...v);}
 for(const [n,nombre,rol,activo] of perfiles){await pg.query('insert into public.perfiles(id,nombre,rol,activo) values($1,$2,$3,$4)',[id(n),nombre,rol,activo]);lite.sql.exec('insert into perfiles values(?,?,?,?,?)',id(n),nombre,rol,+activo,f(0));}
 for(const [n,estado,version] of estados){await pg.query('insert into public.estado_cuentas_usuario values($1,$2,$3)',[id(n),estado,version]);lite.sql.exec('insert into estado_cuentas_usuario values(?,?,?)',id(n),estado,version);}
 for(const [k,n,status] of factores){await pg.query("insert into auth.mfa_factors values($1,$2,'totp',$3)",[k,id(n),status]);lite.sql.exec("insert into auth_mfa_factors(id,user_id,status,secreto,created_at) values(?,?,?,'x',?)",k,id(n),status,f(0));}
 for(const [k,n,factor,aal,vence=1] of sesiones){await pg.query('insert into auth.sessions values($1,$2,$3,$4,$5)',[k,id(n),factor,aal,f(vence)]);lite.sql.exec("insert into auth_sessions values(?,?,?,?,?,'clave',?,?,?,?)",k,k,id(n),aal,factor,f(0),f(0),f(vence),f(vence));}
}
const FECHA=/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d/;
/** Fechas a milisegundos; las escritas durante la prueba se comparan como «recientes». */
const normal=v=>v instanceof Date?normal(v.toISOString()):Array.isArray(v)?v.map(normal):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort().map(([k,x])=>[k,normal(x)])):typeof v==='string'&&FECHA.test(v)?(t=>Math.abs(t-reloj.t)<120000?'reciente':t)(Date.parse(v)):v;
const tabla=['historial_gestion_usuario'];
async function igual(quien,nombre,args={},{aal='aal2',sesion=S,rol='usuario'}={}){
 reloj.t=Math.max(reloj.t,Date.now());
 await pg.exec('reset role');await pg.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[quien?id(quien):'',JSON.stringify({aal,session_id:sesion})]);await pg.exec('set role '+(rol==='anon'?'anon':'authenticated'));
 const k=Object.keys(args),llamada=`public.${nombre}(${k.map((x,i)=>`${x}=>$${i+1}`).join(',')})`;let a,b;
 try{const r=(await pg.query(tabla.includes(nombre)?`select * from ${llamada}`:`select ${llamada} r`,Object.values(args))).rows;a={ok:tabla.includes(nombre)?r:r[0].r===''?null:r[0].r};}catch(e){a={error:[e.code,e.message]};}
 await pg.exec('reset role');
 const identidad=rol==='anon'?{rol:'anon'}:{rol:'usuario',usuarioId:id(quien),sesionId:sesion,aal};
 try{b={ok:lite.transaccion(()=>llamarFuncion({sql:lite.sql,identidad,ahora},nombre,args))};}catch(e){b={error:[e.code,e.message]};}
 assert.deepEqual(normal(b),normal(a),`${nombre} ${JSON.stringify(args)}`);
 for(const [t,q] of [['perfiles','id,nombre,rol,activo'],['estado_cuentas_usuario','usuario_id,estado,version'],['gestiones_usuarios','usuario_id,actor_id,accion']])
  assert.deepEqual(lite.sql.exec(`select ${q} from ${t} order by ${t==='gestiones_usuarios'?'id':1}`).toArray().map(f=>({...f,...('activo' in f?{activo:!!f.activo}:{})})),(await pg.query(`select ${q} from public.${t} order by ${t==='gestiones_usuarios'?'id':1}`)).rows,`${t} tras ${nombre}`);
 return b;
}
const listo={factores:[[F,1,'verified']],sesiones:[[S,1,F,'aal2']]};
describe('diferencial',()=>{
test('permisos: rol, estado, veto, borrado, factor y sesión',async()=>{
 const tres=async(o)=>{const r=[];for(const f of ['es_administrador_identificado','es_administrador_activo','cuenta_habilitada'])r.push((await igual(1,f,{},o)).ok);await igual(1,'estado_mfa_administradores',{},o);return r;};
 const p={perfiles:[[1,'Admin','administrador',true],[2,'Otra','administrador',true],[3,'Baja','administrador',false]]},u=x=>[{n:1,email:'a@example.com',...x},{n:2,email:'b@example.com'},{n:3,email:'c@example.com'}];
 await sembrar(u(),{...p,...listo});assert.deepEqual(await tres(),[true,true,true]);assert.deepEqual(await tres({aal:'aal1'}),[true,false,true]);assert.deepEqual(await tres({sesion:id(601)}),[true,false,true]);
 for(const f of ['es_administrador_identificado','es_administrador_activo','cuenta_habilitada','estado_mfa_administradores','desactivar_mi_cuenta','listar_usuarios_panel'])await igual(null,f,{},{rol:'anon'});
 for(const [extra,x] of [[{estados:[[1,'bloqueado',1]]}],[{estados:[[1,'eliminando',1]]}],[{estados:[[1,'activo',4]]}],[{},{veto:1}],[{},{veto:-1}],[{},{borrado:-1}],[{perfiles:[[1,'A','administrador',false]]}],[{perfiles:[[1,'A','comercial',true]]}],[{perfiles:[]}],[{factores:[[F,1,'unverified']]}],[{sesiones:[]}],[{sesiones:[[S,1,F,'aal2',-1]]}],[{sesiones:[[S,2,F,'aal2']]}],[{factores:[[F,2,'verified']]}]]){await sembrar(u(x),{...p,...listo,...extra});await tres();}
});
test('listar_usuarios_panel: vistas, tildes, comodines, páginas y errores',async()=>{
 const us=[{n:1,email:'admin@example.com',meta:{nombre_completo:'Admin'}},{n:2,email:'ana@example.com',meta:{full_name:'Ana Úrsula'},acceso:-1},{n:3,email:'SIN@Example.com',confirmado:null},{n:4,email:'v@example.com',veto:9},{n:5,email:'com@example.com',meta:{nombre_completo:''},creado:-2},{n:6,borrado:-1,email:'x@example.com'},{n:7,email:null,meta:{nombre_completo:'😀'.repeat(160)}},{n:8,email:'n@example.com',meta:{nombre_completo:123,full_name:'Otro'}},...Array.from({length:22},(_,i)=>({n:20+i,email:`f${i}_%@example.com`}))];
 await sembrar(us,{perfiles:[[1,'Admin','administrador',true],[5,'Com','comercial',true],[4,'Ex','administrador',false]],estados:[[2,'eliminando',3]],...listo});
 assert.equal((await igual(1,'listar_usuarios_panel')).ok.total,29);
 for(const filtro of ['todos','administradores','clientes','bloqueados','sin_confirmar',null,'otro'])await igual(1,'listar_usuarios_panel',{filtro});
 for(const busqueda of ['ANA','  úrsula ','ÚRSULA','%','_','sin@','zzz','123',null,'\t','a'.repeat(200)])await igual(1,'listar_usuarios_panel',{busqueda});
 for(const pagina of [1,2,3,100000,0,-1,100001,null])await igual(1,'listar_usuarios_panel',{busqueda:'',pagina});
 await igual(2,'listar_usuarios_panel');
});
test('gestionar_acceso_usuario: cada acción, conflicto y protección',async()=>{
 const us=[1,2,3,4,5,6,7].map(n=>({n,email:n===6?null:`u${n}@example.com`,...(n===4?{confirmado:null}:{}),...(n===5?{veto:5}:{}),...(n===7?{borrado:-1}:{}),meta:n===3?{nombre_completo:'',full_name:'Nombre '.repeat(40)}:{}}));
 const g=(usuario,accion,nuevo_rol,version_esperada)=>igual(1,'gestionar_acceso_usuario',{usuario:typeof usuario==='number'?id(usuario):usuario,accion,nuevo_rol,version_esperada});
 await sembrar(us,{perfiles:[[1,'Admin','administrador',true]],...listo});
 for(const a of [[1,'bloquear',null,0],[1,'eliminar',null,0],[1,'rol','sin_acceso',0],[1,'rol','administrador',0],[2,'rol','administrador',0],[2,'rol','sin_acceso',0],[2,'rol','sin_acceso',1],[2,'rol','administrador',2],[2,'bloquear',null,3],[2,'rol','administrador',4],[2,'desbloquear',null,4],[2,'eliminar',null,5],[2,'desbloquear',null,6],[2,'eliminar',null,6],[3,'rol','administrador',0],[6,'rol','administrador',0],[4,'rol','administrador',0],[4,'rol','sin_acceso',0],[5,'rol','administrador',0],[7,'bloquear',null,0],[99,'bloquear',null,0],[null,'bloquear',null,0],[3,'otra',null,1],[3,null,null,1],[3,'rol',null,1],[3,'rol','comercial',1],[3,'bloquear',null,null],['no-uuid','bloquear',null,0],[id(3).toUpperCase(),'bloquear',null,1]])await g(...a);
 await igual(3,'gestionar_acceso_usuario',{usuario:id(2),accion:'bloquear',nuevo_rol:null,version_esperada:7});
});
test('registrar e historial',async()=>{
 await sembrar([{n:1,email:'a@example.com',meta:{nombre_completo:'Admin'}},{n:2,email:'b@example.com'}],{perfiles:[[1,'Admin','administrador',true]],...listo});
 for(const accion of ['perfil','correo','rol','bloquear',null])await igual(1,'registrar_gestion_usuario',{usuario:id(2),accion});await igual(1,'registrar_gestion_usuario',{usuario:null,accion:'perfil'});await igual(2,'registrar_gestion_usuario',{usuario:id(2),accion:'perfil'});
 const hace=m=>fechaTexto(new Date(reloj.t-m*60000-3600000));
 for(let i=0;i<23;i++){const f={usuario_id:id(2),actor_id:i%3?id(1):id(77),accion:'perfil',creado_en:hace(i*10)};await pg.query('insert into public.gestiones_usuarios(usuario_id,actor_id,accion,creado_en) values($1,$2,$3,$4)',Object.values(f));insertar({sql:lite.sql,identidad:{rol:'servicio'},ahora},'gestiones_usuarios',f);}
 {const v=[id(2),id(1),hace(5)];await pg.query("insert into sg_archivo.historial_roles_clientes(usuario_id,rol_anterior,rol_nuevo,asignado_por,creado_en) values($1,'particular','empresa',$2,$3)",v);lite.sql.exec("insert into historial_roles_clientes(usuario_id,rol_anterior,rol_nuevo,asignado_por,creado_en) values(?,'particular','empresa',?,?)",...v);}
 await pg.exec("delete from public.gestiones_usuarios where creado_en>now()-interval '10 minutes'");lite.sql.exec('delete from gestiones_usuarios where creado_en>?',fechaTexto(new Date(reloj.t-600000)));
 const r=await igual(1,'historial_gestion_usuario',{usuario:id(2)});assert.equal(r.ok.length,20);assert.equal(r.ok[1].accion,'tipo_cliente');await igual(1,'historial_gestion_usuario',{usuario:id(50)});await igual(1,'historial_gestion_usuario',{usuario:null});await igual(2,'historial_gestion_usuario',{usuario:id(2)});
});
test('desactivar_mi_cuenta',async()=>{
 await sembrar([{n:1,email:'a@example.com',acceso:0},{n:2,email:'b@example.com',acceso:0},{n:3,email:'c@example.com',acceso:-1},{n:4,email:'d@example.com',confirmado:null,acceso:0},{n:5,email:'e@example.com',acceso:0,veto:3},{n:6,email:'f@example.com',acceso:0},{n:7,email:'g@example.com'},{n:8,email:'h@example.com',acceso:-14/1440},{n:9,email:'i@example.com',acceso:-16/1440}],{perfiles:[[1,'Admin','administrador',true],[2,'Com','comercial',true]],estados:[[6,'activo',7]]});
 for(const n of [1,2,3,4,5,6,7,8,9,10,2])await igual(n,'desactivar_mi_cuenta',{},{aal:'aal1'});
});
test('no hay disparadores sobre auth.users: crear, confirmar o borrar no inventa perfiles',async()=>{
 await sembrar([{n:1,email:'a@example.com'}]);assert.equal((await pg.query("select count(*)::int n from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal")).rows[0].n,0);assert.equal(lite.sql.exec('select count(*) n from perfiles').one().n,0);
});
});
