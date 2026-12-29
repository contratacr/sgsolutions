// Dos bases con el mismo reloj: Postgres (PGlite con TODAS las migraciones reales) y SQLite.
// Ya aplicadas, las funciones y los valores por omisión usan reloj() en lugar de now(): así el tiempo avanza igual en ambos lados.
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {abrirLocal} from '../../datos/local.ts';
import {aplicarMigraciones,tablas} from '../../datos/esquema.ts';
import {registrarCuentas} from '../../datos/enganche.ts';
import {actualizar,buscar,insertar} from '../../datos/escritura.ts';
import {jsonbTexto,normalizar} from '../../datos/conversion.ts';
import {declaradas,llamarFuncion} from '../../datos/funciones/index.ts';
import '../../datos/funciones/inventario.ts';
import '../../datos/funciones/catalogo.ts';
import '../../datos/funciones/eurocomp.ts';
import '../../datos/funciones/pedidos.ts';

export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const servicio={rol:'servicio'},usuario=n=>({rol:'usuario',usuarioId:id(n),sesionId:id(n),aal:'aal2'});
const ADMIN=900;export const admin=usuario(ADMIN);
// 1: confirmada; 2: bloqueada; 3: sin confirmar.
const correos={[id(1)]:' Cliente@Example.test ',[id(2)]:'otro@example.test',[id(3)]:null};
registrarCuentas({existeUsuario:(_,u)=>u in correos||u===id(ADMIN),cuentaHabilitada:c=>c.identidad.rol==='usuario'&&c.identidad.usuarioId!==id(2),
 esAdministradorActivo:c=>c.identidad.rol==='usuario'&&c.identidad.usuarioId===id(ADMIN),esAdministradorIdentificado:()=>false,correoConfirmado:(_,u)=>correos[u]??null});
const TABLAS=['catalogo_privado','catalogo_publico','contenido_privado','contenido_publico','eurocomp_privado','referencias_pedido','reservas_inventario_manual','solicitudes_asesoria','pedidos_manuales','pedidos_tilopay','correos_pago_tarjeta','solicitudes_empresas','medicion_operaciones','productos_vistas_diarias'];
/** gen_random_uuid(): solo se compara si hay valor. */
const azar=new Set(['catalogo_publico.version','pedidos_tilopay.conciliacion_reserva']);
const comparable=(tabla,fila)=>jsonbTexto(Object.fromEntries(Object.entries(tablas[tabla].columnas).map(([c,d])=>[c,azar.has(`${tabla}.${c}`)?fila[c]!=null:normalizar(d.tipo,fila[c])])));

export async function abrirPar({postgres=true}={}){
 const local=abrirLocal();let hora=new Date('2026-12-29T18:00:00.123Z');
 const ctx=(identidad=servicio)=>({sql:local.sql,identidad,ahora:()=>hora});
 local.transaccion(()=>aplicarMigraciones(ctx()));
 const pg=postgres?new PGlite():null;
 if(pg){
  await pg.exec(`create role anon;create role authenticated;create role service_role bypassrls;
  alter default privileges in schema public grant all on tables to service_role;alter default privileges in schema public grant execute on functions to service_role;
  create schema auth;create schema storage;grant usage on schema auth to anon,authenticated,service_role;
  create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz,last_sign_in_at timestamptz,created_at timestamptz,raw_user_meta_data jsonb);
  create table auth.sessions(id uuid primary key,user_id uuid,aal text,factor_id uuid,not_after timestamptz);create table auth.mfa_factors(id uuid primary key,user_id uuid,factor_type text,status text);
  create table auth.identities(id uuid,user_id uuid,provider text);
  create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
  create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;create function auth.role() returns text language sql stable as $$select auth.jwt()->>'role'$$;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid,bucket_id text,name text);alter table storage.objects enable row level security;
  create function public.reloj() returns timestamptz language sql stable as $$select current_setting('qa.ahora')::timestamptz$$;`);
  await pg.query("select set_config('qa.ahora',$1,false)",[hora.toISOString()]);
  for(const f of (await readdir('supabase/migrations')).sort())await pg.exec((await readFile('supabase/migrations/'+f,'utf8')));
  await pg.exec("reset search_path");
  for(const {d} of (await pg.query("select pg_get_functiondef(p.oid) d from pg_proc p where pronamespace='public'::regnamespace and prokind='f' and prosrc ~ '\\mnow\\(\\)'")).rows)await pg.exec(d.replace(/\bnow\(\)/g,'public.reloj()'));
  for(const {o} of (await pg.query("select format('alter table %s alter column %I set default %s',a.attrelid::regclass,a.attname,replace(pg_get_expr(d.adbin,d.adrelid),'now()','public.reloj()')) o from pg_attrdef d join pg_attribute a on a.attrelid=d.adrelid and a.attnum=d.adnum join pg_class c on c.oid=d.adrelid where c.relnamespace='public'::regnamespace and pg_get_expr(d.adbin,d.adrelid) like '%now()%'")).rows)await pg.exec(o);
  // Las cuentas se prueban aparte: aquí basta la misma respuesta en ambos lados.
  await pg.exec(`create or replace function public.es_administrador_activo() returns boolean language sql stable security definer set search_path='' as $$select coalesce(auth.uid()='${id(ADMIN)}',false)$$;
  create or replace function public.cuenta_habilitada() returns boolean language sql stable security definer set search_path='' as $$select coalesce(auth.uid()<>'${id(2)}',false)$$;`);
  for(const [u,c] of Object.entries(correos))await pg.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,$3)',[u,c??'sin@example.test',c?'2026-01-01':null]);
  await pg.query('insert into auth.users(id) values($1)',[id(ADMIN)]);
 }
 async function enPostgres(accion){try{return {valor:await accion()};}catch(e){if(!e.code)throw e;return {error:{code:e.code,message:e.message}};}}
 function enLocal(accion){try{return {valor:local.transaccion(accion)};}catch(e){if(!/^[0-9A-Z]{5}$/.test(e.code??''))throw e;return {error:{code:e.code,message:e.message}};}}
 function iguales(que,a,b,forma=x=>jsonbTexto(x)){
  assert.deepEqual(b.error,a.error,`${que}: error distinto`);
  if(!a.error)assert.deepEqual([b.valor].flat().map(forma),[a.valor].flat().map(forma),`${que}: resultado distinto`);
 }
 const tipos={json:'jsonb',texto:'text',entero:'integer',uuid:'uuid'};
 return {
  local,ctx,ahora:()=>hora,
  async avanzar(minutos){hora=new Date(hora.getTime()+minutos*60000);await pg?.query("select set_config('qa.ahora',$1,false)",[hora.toISOString()]);},
  /** Llama la misma RPC en ambos lados y exige igual resultado o igual error. */
  async rpc(nombre,args={},identidad=servicio){
   const b=enLocal(()=>llamarFuncion(ctx(identidad),nombre,args));if(!pg)return b;
   const d=declaradas[nombre],nombres=Object.keys(args),rol=identidad.rol==='servicio'?'service_role':identidad.rol==='anon'?'anon':'authenticated';
   await pg.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({role:rol,...(identidad.usuarioId?{sub:identidad.usuarioId}:{})})]);
   await pg.exec(`set role ${rol}`);
   const tipo=a=>tipos[[d.args[a]].flat()[0]];
   const a=await enPostgres(async()=>{
    const filas=(await pg.query(`select ${d.resultado==='filas'?'to_jsonb(r)':'r'} r from public.${nombre}(${nombres.map((n,i)=>`${n}=>$${i+1}::${tipo(n)}`).join(',')}) r`,nombres.map(n=>args[n]))).rows.map(f=>f.r);
    return d.resultado==='filas'?filas:d.resultado==='vacio'?null:filas[0];
   });
   await pg.exec("reset role;select set_config('request.jwt.claims','',false)");
   const tabla={reservar_conciliacion_tarjeta:'pedidos_tilopay',medicion_pagos_pendientes:'medicion_operaciones',reservar_solicitud_empresa:'solicitudes_empresas'}[nombre];
   const forma=f=>tabla?comparable(tabla,f):jsonbTexto(f?.creado_en?{...f,creado_en:normalizar('fecha',f.creado_en)}:f);
   // Postgres no define el orden de estas dos, ni el de pedidos creados en el mismo instante.
   const sinOrden=v=>!Array.isArray(v)?v:['reservar_conciliacion_tarjeta','popularidad_catalogo'].includes(nombre)?[...v].sort((x,y)=>forma(x)<forma(y)?-1:1)
    :nombre.startsWith('mis_pedidos')?[...v].sort((x,y)=>Date.parse(y.creado_en)-Date.parse(x.creado_en)||(x.id<y.id?-1:1)):v;
   if(nombre.startsWith('mis_pedidos')&&!b.error)assert.ok(b.valor.every((f,i)=>!i||f.creado_en<=b.valor[i-1].creado_en));
   iguales(nombre,{...a,valor:sinOrden(a.valor)},{...b,valor:sinOrden(b.valor)},forma);return b;
  },
  async insertar(tabla,fila){
   const b=enLocal(()=>insertar(ctx(),tabla,fila)),cs=Object.keys(fila);
   if(pg)iguales(`insertar ${tabla}`,await enPostgres(async()=>{await pg.query(`insert into public.${tabla}(${cs}) select ${cs} from jsonb_populate_record(null::public.${tabla},$1::jsonb)`,[fila]);return null;}),b.error?b:{valor:null});
   // Diferencia conocida: un alta fallida gasta número en Postgres; en SQLite se deshace con la transacción.
   if(pg&&b.error)await pg.exec("select setval('public.referencia_pedido_seq',greatest(1,(select max(numero) from public.referencias_pedido)),exists(select 1 from public.referencias_pedido)),setval('public.asesoria_numero_seq',greatest(1,(select max(numero) from public.solicitudes_asesoria)),exists(select 1 from public.solicitudes_asesoria))");
   return b;
  },
  /** donde: condición simple válida en ambos dialectos. Devuelve cuántas filas cambiaron. */
  async actualizar(tabla,cambios,donde){
   const b=enLocal(()=>actualizar(ctx(),tabla,cambios,donde).length),cs=Object.keys(cambios);
   if(pg)iguales(`actualizar ${tabla}`,await enPostgres(async()=>(await pg.query(`update public.${tabla} set (${cs})=(select ${cs.map(c=>'n.'+c)} from jsonb_populate_record(null::public.${tabla},$1::jsonb) n) where ${donde}`,[cambios])).affectedRows),b);
   return b;
  },
  leer:(tabla,donde='1')=>buscar(ctx(),tabla,donde),
  unidades:()=>Object.fromEntries((buscar(ctx(),'catalogo_privado')[0]?.contenido.productos??[]).filter(p=>typeof p.stockManual==='number').map(p=>[p.id,p.stockManual])),
  /** Estado final completo de las tablas, fila por fila. */
  async compararTablas(){
   if(!pg)return;
   for(const t of TABLAS){
    const {clave}=tablas[t],clavear=f=>clave.map(c=>String(f[c])).join('\u0001'),ordenar=l=>l.map(f=>[clavear(f),comparable(t,f)]).sort((x,y)=>x[0]<y[0]?-1:1);
    assert.deepEqual(ordenar(buscar(ctx(),t)),ordenar((await pg.query(`select to_jsonb(t) f from public.${t} t`)).rows.map(r=>r.f)),`tabla ${t}`);
   }
  },
  async cerrar(){local.cerrar();await pg?.close();}
 };
}
export const contenido=(...unidades)=>{
 const productos=unidades.map(([id,stockManual])=>({id,origen:'manual',stockManual,publicado:true,precioManual:25000.5,nombre:{es:'Artículo '+id,en:'Item'}}));
 return {privado:{ajustes:{iva:13},productos:[{id:'eurocomp-a',eurocomp:{stock:20,precio:10.25}},...productos]},
  visible:{productos:[{id:'eurocomp-a',stockDisponible:20},...productos.map(({precioManual,stockManual,...p})=>({...p,precio:precioManual,stockDisponible:stockManual,disponibilidad:stockManual?'proveedor':'agotado'}))]}};
};
export const cliente=(modalidad='retiro',correo='cliente@example.test')=>({modalidad,correo,nombre:'Prueba'});
export const manual=(n,articulos,mas={})=>['pedidos_manuales',{id:id(n),estado:'pendiente_pago',metodo:'sinpe',total_productos:1000,costo_envio:0,total_cobrar:1000,cliente:cliente(),articulos,...mas}];
export const tarjeta=(n,articulos,mas={})=>['pedidos_tilopay',{id:id(n),estado:'iniciado',entorno:'produccion',total:2500.5,cliente:cliente(),articulos,...mas}];
/** Generador con semilla fija (mulberry32). */
export function semilla(s){return()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
