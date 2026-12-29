// Referencia para pruebas diferenciales: PGlite con todas las migraciones reales y un PostgREST mínimo encima.
// transportePostgres(db) tiene la forma de Transporte, así que el mismo cliente corre contra ambas bases.
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
// Lo que Supabase trae antes de las migraciones: roles, privilegios por omisión y esquemas auth y storage.
const previo=`set time zone 'UTC';create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema storage;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
grant usage on schema public,auth,storage to anon,authenticated,service_role;
create table auth.users(id uuid primary key,email text,phone text,encrypted_password text,email_confirmed_at timestamptz,banned_until timestamptz,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}',created_at timestamptz default now(),updated_at timestamptz default now(),last_sign_in_at timestamptz,deleted_at timestamptz);
create table auth.mfa_factors(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id) on delete cascade,factor_type text,status text,created_at timestamptz default now());
create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,created_at timestamptz default now(),updated_at timestamptz,not_after timestamptz,aal text,factor_id uuid);
create table auth.identities(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users(id) on delete cascade,provider text,identity_data jsonb,provider_id text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid,metadata jsonb,created_at timestamptz default now());
alter table storage.objects enable row level security;
create function storage.foldername(n text) returns text[] language sql as $$select string_to_array(n,'/')$$;`;
export async function abrirPostgres(){
 const db=new PGlite(),carpeta=new URL('../../supabase/migrations/',import.meta.url);
 await db.exec(previo);
 for(const archivo of (await readdir(carpeta)).sort())await db.exec(await readFile(new URL(archivo,carpeta),'utf8'));
 return db;
}
const lit=v=>v===null?'null':`'${(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")}'`,ident=n=>`"${n.replaceAll('"','""')}"`;
const ruta=t=>{const [columna,...pasos]=t.split(/(?=->)/);return ident(columna)+pasos.map(p=>p.replace(/^(->>?)(.*)$/,(_,o,k)=>o+(/^\d+$/.test(k)?k:lit(k)))).join('');};
const operadores={eq:'=',neq:'<>',gt:'>',gte:'>=',lt:'<',lte:'<=',like:'like',ilike:'ilike'};
function filtro(f){
 if('o' in f)return `(${f.o.split(',').map(p=>{const [,c,no,op,v]=/^([\w>-]+)\.(not\.)?(\w+)\.(.*)$/.exec(p);return filtro({columna:c,operador:op,valor:op==='in'?v.slice(1,-1).split(';'):v,negado:Boolean(no)});}).join(' or ')})`;
 const c=ruta(f.columna),v=f.valor;
 const sql=f.operador==='is'?`${c} is ${v===null||v==='null'?'null':String(v)}`:f.operador==='in'?`${c} = any(${lit(`{${v.map(x=>`"${x}"`).join(',')}}`)})`:`${c} ${operadores[f.operador]} ${lit(v)}`;
 return f.negado?`not(${sql})`:sql;
}
const columnas=t=>(t??'*').replace(/\s/g,'').split(',').map(p=>{if(p==='*')return '*';const [,alias,origen]=/^(?:(\w+):)?(.+)$/.exec(p);return `${ruta(origen)} as ${ident(alias??origen.split(/->>?/).at(-1))}`;}).join(',');
function armar(q){
 const t=`public.${ident(q.tabla)}`,donde=q.filtros?.length?` where ${q.filtros.map(filtro).join(' and ')}`:'',vuelta=q.columnas===undefined?'':` returning ${columnas(q.columnas)}`;
 if(q.accion==='select'){
  const orden=q.orden?.length?` order by ${q.orden.map(o=>`${ident(o.columna)} ${o.ascendente?'asc':'desc'}${o.nulosPrimero===undefined?'':` nulls ${o.nulosPrimero?'first':'last'}`}`).join(',')}`:'';
  return `select ${columnas(q.columnas)} from ${t}${donde}${orden} limit ${q.limite??1000} offset ${q.desde??0}`;
 }
 if(q.accion==='delete')return `delete from ${t}${donde}${vuelta}`;
 const lista=Array.isArray(q.filas)?q.filas:[q.filas],claves=[...new Set(lista.flatMap(f=>Object.keys(f)))];
 const origen=`select ${claves.map(ident).join(',')} from json_populate_recordset(null::${t},${lit(lista)})`;
 if(q.accion==='update')return `update ${t} set ${claves.map(c=>`${ident(c)}=n.${ident(c)}`).join(',')} from (${origen}) n${donde.replace(/"(\w+)"(?=(->| [=<>il]| any))/g,(m,c)=>`${t}."${c}"`)}${q.columnas===undefined?'':` returning ${q.columnas.replace(/\s/g,'').split(',').map(c=>c==='*'?`${t}.*`:`${t}.${ruta(c)}`).join(',')}`}`;
 const choque=q.accion==='upsert'?` on conflict(${q.enConflicto??'id'}) do ${q.ignorarDuplicados?'nothing':`update set ${claves.map(c=>`${ident(c)}=excluded.${ident(c)}`).join(',')}`}`:'';
 return `insert into ${t}(${claves.map(ident).join(',')}) ${origen}${choque}${vuelta}`;
}
/** Ejecuta como esa identidad, con los reclamos que pondría PostgREST, dentro de una transacción. */
export async function comoIdentidad(db,identidad,accion){
 const rol={anon:'anon',servicio:'service_role',usuario:'authenticated'}[identidad.rol];
 return db.transaction(async tx=>{
  await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[identidad.usuarioId??'',JSON.stringify({role:rol,...(identidad.usuarioId?{sub:identidad.usuarioId,session_id:identidad.sesionId,aal:identidad.aal}:{})})]);
  await tx.exec(`set local role ${rol}`);
  return accion(tx);
 });
}
const error=e=>({data:null,count:null,error:{code:e.code??'?',message:e.message,constraint:e.constraint}});
export function transportePostgres(db){
 return {
  async consultar(q,identidad){
   try{return await comoIdentidad(db,identidad,async tx=>{
    const count=q.contar&&q.accion==='select'?Number((await tx.query(`select count(*)::int n from public.${ident(q.tabla)}${q.filtros?.length?` where ${q.filtros.map(filtro).join(' and ')}`:''}`)).rows[0].n):null;
    const sql=armar(q),con=q.accion==='select'||q.columnas!==undefined?`with x as (${sql}) select coalesce(json_agg(to_json(x)),'[]')::text j from x`:sql;
    const r=(await tx.query(con)).rows,filas=r[0]?.j?JSON.parse(r[0].j):[];
    if(q.soloConteo||q.accion!=='select'&&q.columnas===undefined)return {data:null,count,error:null};
    if(!q.una)return {data:filas,count,error:null};
    if(filas.length===1)return {data:filas[0],count,error:null};
    if(q.una==='single'||filas.length)throw Object.assign(new Error('filas'),{code:'PGRST116'});
    return {data:null,count,error:null};
   });}catch(e){return error(e);}
  },
  async llamar(funcion,args={},identidad){
   try{return await comoIdentidad(db,identidad,async tx=>{
    const nombres=Object.keys(args);
    const {rows}=await tx.query(`select to_json(x)::text j from public.${ident(funcion)}(${nombres.map((n,i)=>`${ident(n)}=>$${i+1}`).join(',')}) x`,nombres.map(n=>args[n]));
    return {data:rows.map(r=>JSON.parse(r.j)),count:null,error:null};
   });}catch(e){return error(e);}
  }
 };
}
