// Arnés diferencial: Postgres (PGlite con todas las migraciones reales) y BaseSG (SQLite) con las mismas llamadas.
// El reloj es el mismo en ambos lados. Lo único sustituido en Postgres: now(), la comprobación de doble factor
// (cuentas tiene sus propias pruebas) y, a pedido, fragmentos como random().
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {abrirLocal} from '../../datos/local.ts';
import {aplicarMigraciones} from '../../datos/esquema.ts';
import {registrarCuentas} from '../../datos/enganche.ts';
import {buscar,insertar} from '../../datos/escritura.ts';
import {normalizarFecha} from '../../datos/conversion.ts';
import {llamarFuncion} from '../../datos/funciones/index.ts';
const {PGlite}=await import(process.env.SG_PGLITE_MODULE??'@electric-sql/pglite');

export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const ADMIN=id(1),CLIENTE=id(2),ADMIN_INACTIVO=id(3),BLOQUEADO=id(4),BORRADO=id(5);
const firmas={};

async function abrirPostgres(reemplazos){
 const db=new PGlite();
 await db.exec(`set timezone='UTC';create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',created_at timestamptz default now(),last_sign_in_at timestamptz,deleted_at timestamptz,banned_until timestamptz,email_confirmed_at timestamptz);
 create table auth.mfa_factors(id uuid primary key,user_id uuid,factor_type text,status text);
 create table auth.sessions(id uuid primary key,user_id uuid,factor_id uuid,aal text,not_after timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.role() returns text language sql stable as $$select current_user::text$$;
 create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;
 create sequence public.uuid_prueba_seq;
 create function public.uuid_prueba() returns uuid language sql security definer as $$select ('00000000-0000-4000-8000-'||lpad((900000+nextval('public.uuid_prueba_seq'))::text,12,'0'))::uuid$$;
 create function public.limpiar_prueba() returns boolean language sql volatile as $$select coalesce(current_setting('prueba.limpiar',true),'')='si'$$;
 create function public.ahora_prueba() returns timestamptz language sql stable as $$select coalesce(nullif(current_setting('prueba.ahora',true),''),'2026-12-29T18:00:00Z')::timestamptz$$;
 grant usage on schema public,auth,storage to anon,authenticated,service_role;
 alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
 alter default privileges in schema public grant all on tables to anon,authenticated,service_role;`);
 for(const archivo of (await readdir('supabase/migrations')).sort()){
  let sql=(await readFile(`supabase/migrations/${archivo}`,'utf8')).replace(/\bnow\(\)/g,'public.ahora_prueba()');
  // Guardia de huella de 20261031000100: el reloj sustituido cambia el texto de la función anterior.
  sql=sql.replace("raise exception 'MEDICION_FUNCION_MODIFICADA'",'null');
  sql=sql.replace('random()<0.02','public.limpiar_prueba()');
  for(const [de,a] of reemplazos)sql=sql.replaceAll(de,a);
  try{await db.exec(sql);}catch(error){throw new Error(`${archivo}: ${error.message}`);}
 }
 await db.exec(`create or replace function public.es_administrador_activo() returns boolean language sql stable security definer set search_path='' as $$select coalesce(current_setting('prueba.admin',true),'')='si'$$;`);
 return db;
}

export async function abrirPar({reemplazos=[]}={}){
 Math.random=()=>0.5;
 const pg=await abrirPostgres(reemplazos);
 let ahora=new Date('2026-12-29T18:00:00.000Z');
 const base=abrirLocal(),ctx={sql:base.sql,identidad:{rol:'servicio'},ahora:()=>ahora};
 aplicarMigraciones(ctx);
 base.sql.exec('create table auth_users(id text primary key,email text,raw_user_meta_data text not null default \'{}\',email_confirmed_at text,last_sign_in_at text,banned_until text,deleted_at text,created_at text not null) strict');
 let admin=false;
 registrarCuentas({existeUsuario:(c,u)=>c.sql.exec('select 1 from auth_users where id=?',u).toArray().length>0,cuentaHabilitada:()=>true,esAdministradorIdentificado:()=>admin,esAdministradorActivo:()=>admin});
 const par={pg,ctx,base,
  async reloj(texto){ahora=new Date(texto);await pg.query("select set_config('prueba.ahora',$1,false)",[ahora.toISOString()]);},
  get ahora(){return ahora;},
  /** La limpieza ocasional (2 %) se fuerza o se apaga en ambos lados. */
  async limpiar(si){Math.random=()=>si?0:0.5;await pg.query("select set_config('prueba.limpiar',$1,false)",[si?'si':'no']);},
  async usuario(uid,{email=null,creado=ahora,ultimo=null,borrado=null,perfil=null}={}){
   const t=v=>v===null?null:normalizarFecha(v);
   await pg.query('insert into auth.users(id,email,created_at,last_sign_in_at,deleted_at) values($1,$2,$3,$4,$5)',[uid,email,t(creado),t(ultimo),t(borrado)]);
   base.sql.exec('insert into auth_users(id,email,created_at,last_sign_in_at,deleted_at) values(?,?,?,?,?)',uid,email,t(creado),t(ultimo),t(borrado));
   if(perfil)await par.sembrar('perfiles',{id:uid,...perfil});
  },
  /** La misma fila en ambos lados, sin pasar por las funciones. */
  async sembrar(tabla,fila,{disparadores=true}={}){
   const guardada=base.transaccion(()=>insertar(ctx,tabla,fila,disparadores?undefined:{importar:true}));
   const nombres=Object.keys(fila);
   await pg.query(`insert into public.${tabla}(${nombres}) values(${nombres.map((_,i)=>`$${i+1}`)})`,nombres.map(n=>fila[n]!==null&&typeof fila[n]==='object'?JSON.stringify(fila[n]):fila[n]));
   return guardada;
  },
  /** quien: 'servicio' | 'anon' | 'admin' | 'usuario' (sesión sin permisos). */
  async llamar(quien,nombre,args={}){
   const uid=quien==='admin'?ADMIN:quien==='usuario'?CLIENTE:'';
   const rol=quien==='servicio'?'service_role':quien==='anon'?'anon':'authenticated';
   admin=quien==='admin';
   ctx.identidad=rol==='authenticated'?{rol:'usuario',usuarioId:uid,sesionId:id(900),aal:'aal2'}:{rol:rol==='anon'?'anon':'servicio'};
   let lite,posgres;
   try{lite={ok:base.transaccion(()=>llamarFuncion(ctx,nombre,args))??null};}
   catch(error){if(!error.code)throw error;lite={error:[error.code,error.message]};}
   await pg.query("select set_config('request.jwt.claim.sub',$1,false),set_config('prueba.admin',$2,false)",[uid,admin?'si':'no']);
   const nombres=Object.keys(args).filter(n=>args[n]!==undefined);
   const llamada=`public.${nombre}(${nombres.map((n,i)=>`${n}=>$${i+1}`)})`;
   firmas[nombre]??=(await pg.query('select proretset from pg_proc where proname=$1',[nombre])).rows[0]?.proretset??false;
   const valores=nombres.map(n=>args[n]!==null&&(typeof args[n]==='object'||['evento','entrada','datos'].includes(n))?JSON.stringify(args[n]):args[n]);
   await pg.exec(`set role ${rol}`);
   try{
    const r=await pg.query(firmas[nombre]?`select coalesce(jsonb_agg(to_jsonb(f)),'[]') as r from ${llamada} f`:`select to_jsonb(${llamada}) as r`,valores);
    const valor=r.rows[0].r;posgres={ok:valor===''?null:valor};
   }catch(error){posgres={error:[error.code,error.message]};}
   finally{await pg.exec('reset role');}
   return {lite,pg:posgres};
  },
  /** Compara y devuelve el resultado de SQLite. */
  async igual(quien,nombre,args={},{orden=x=>x,etiqueta=''}={}){
   const r=await par.llamar(quien,nombre,args);
   const limpio=x=>'error' in x?x:{ok:orden(normal(x.ok))};
   assert.deepEqual(limpio(r.lite),limpio(r.pg),`${etiqueta||nombre} ${quien} ${JSON.stringify(args).slice(0,400)}`);
   return r.lite;
  },
  async filas(tabla){
   const lite=base.transaccion(()=>buscar(ctx,tabla)).map(f=>({...f}));
   const posgres=(await pg.query(`select to_jsonb(t) as f from public.${tabla} t`)).rows.map(r=>r.f);
   return {lite:normal(lite),pg:normal(posgres)};
  },
  async estado(tablas,{quitar=[],etiqueta=''}={}){
   for(const tabla of tablas){
    const r=await par.filas(tabla);
    const limpia=lista=>ordenar(lista.map(f=>Object.fromEntries(Object.entries(f).filter(([k])=>!quitar.includes(k)))));
    assert.deepEqual(limpia(r.lite),limpia(r.pg),`${etiqueta} tabla ${tabla}`);
   }
  },
  async cerrar(){base.cerrar();await pg.close();}
 };
 await par.reloj(ahora.toISOString());
 return par;
}
const FECHA=/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d+)?([+-]\d\d(:\d\d)?|Z)$/;
/** Postgres recorta los ceros de la fracción; el contrato los conserva. */
export function normal(v){
 if(typeof v==='string')return FECHA.test(v)?normalizarFecha(v):v;
 if(Array.isArray(v))return v.map(normal);
 if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,normal(x)]));
 return v;
}
const texto=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);
export const ordenar=lista=>[...lista].sort((a,b)=>texto(a)<texto(b)?-1:1);
