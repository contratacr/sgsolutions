// Operación de BaseSG: estado de la importación, carga por lotes, exportación para el respaldo y registro de archivos.
// Solo la llaman el Worker (cron y archivos) por RPC; nada de esto se alcanza con from() ni rpc().
// Fases: vacia → importando (nadie lee) → lista (ensayo o esperando el cambio) → activa (ya no se reimporta).
import {operacionesCuentas,permitirAltaFactor} from './cuentas/operaciones';
import {insertarVarias,leerRegistros} from './escritura';
import {tablas,type Fila,type Migracion} from './esquema';
import type {Base,Respuesta} from './motor';
import {adelantar} from './secuencias';
import {registrarArchivosSoporte} from './funciones/soporte';
import {ErrorDatos,type Contexto} from './tipos';

export const migracionesOperacion:Migracion[]=[{nombre:'operacion_0001',sql:`
create table _sg_operacion(clave text primary key,valor text not null) strict;
create table _sg_archivos(bucket text not null,ruta text not null,bytes integer not null,tipo text not null,primary key(bucket,ruta)) strict;
`}];
registrarArchivosSoporte((ctx,bucket,ruta)=>ctx.sql.exec('select 1 as x from _sg_archivos where bucket=? and ruta=?',bucket,ruta).toArray().length>0);

/** Padres antes que hijos, según las claves foráneas del esquema. */
export const ORDEN_TABLAS:string[]=(()=>{
 const orden:string[]=[];
 const poner=(t:string)=>{if(orden.includes(t))return;for(const f of tablas[t].foraneas)if(f.tabla!=='auth.users'&&f.tabla!==t)poner(f.tabla);orden.push(t);};
 Object.keys(tablas).forEach(poner);return orden;
})();

export type Fase='vacia'|'importando'|'lista'|'activa';
export interface Estado{fase:Fase;id?:string;avance?:Record<string,unknown>;diferencias?:number}
const leer=<T>(ctx:Contexto,clave:string):T|null=>{const f=ctx.sql.exec<{valor:string}>('select valor from _sg_operacion where clave=?',clave).toArray()[0];return f?JSON.parse(f.valor) as T:null;};
const guardar=(ctx:Contexto,clave:string,valor:unknown)=>void ctx.sql.exec('insert into _sg_operacion(clave,valor) values(?,?) on conflict(clave) do update set valor=excluded.valor',clave,JSON.stringify(valor));
const estadoDe=(ctx:Contexto)=>leer<Estado>(ctx,'estado')??{fase:'vacia' as Fase};
const error=(codigo:string)=>new ErrorDatos('P0001',codigo);
/** La importación en curso con ese identificador; cualquier otra escritura de carga se rechaza. */
function enCurso(ctx:Contexto,id:unknown){const e=estadoDe(ctx);if(e.fase!=='importando'||e.id!==id)throw error('IMPORTACION_NO_VIGENTE');return e;}
const avanzar=(ctx:Contexto,e:Estado,avance:unknown)=>{if(avance)guardar(ctx,'estado',{...e,avance});};
const contar=(ctx:Contexto,tabla:string)=>Number(ctx.sql.exec<{n:number}>(`select count(*) as n from ${tabla}`).one().n);
const tablaValida=(t:unknown)=>{if(typeof t!=='string'||!Object.hasOwn(tablas,t))throw error('TABLA_DESCONOCIDA');return t;};
/** Máximo aproximado de texto por respuesta RPC. */
const LOTE=4_000_000;

const operaciones={
 fase(ctx:Contexto){return estadoDe(ctx).fase;},
 activar(ctx:Contexto){guardar(ctx,'estado',{fase:'activa'});},
 estado(ctx:Contexto){
  return {...estadoDe(ctx),usuarios:contar(ctx,'auth_users'),tablas:Object.fromEntries(ORDEN_TABLAS.map(t=>[t,contar(ctx,t)]))};
 },
 /** Candado entre ejecuciones del cron; vence solo por si una se corta. */
 bloquear(ctx:Contexto,a:{dueno:string;segundos:number}){
  const actual=leer<{dueno:string;hasta:number}>(ctx,'candado'),ya=ctx.ahora().getTime();
  if(actual&&actual.dueno!==a.dueno&&actual.hasta>ya)return false;
  guardar(ctx,'candado',{dueno:a.dueno,hasta:ya+a.segundos*1000});return true;
 },
 liberar(ctx:Contexto,a:{dueno:string}){if(leer<{dueno:string}>(ctx,'candado')?.dueno===a.dueno)ctx.sql.exec("delete from _sg_operacion where clave='candado'");},
 /** Vacía la base y empieza. Las secuencias no se borran: un número entregado no se reutiliza. */
 iniciar(ctx:Contexto,a:{id:string;reemplazarActiva?:boolean}){
  if(estadoDe(ctx).fase==='activa'&&!a.reemplazarActiva)throw error('BASE_ACTIVA');
  for(const t of [...ORDEN_TABLAS].reverse())ctx.sql.exec(`delete from ${t}`);
  for(const t of ['_sg_partes','_sg_archivos','historial_roles_clientes','auth_intentos','auth_usos','auth_sessions','auth_enlaces','auth_registros','auth_altas_factor','auth_mfa_factors','auth_identities','auth_users'])ctx.sql.exec(`delete from ${t}`);
  guardar(ctx,'estado',{fase:'importando',id:a.id,avance:{}});
 },
 cuentas(ctx:Contexto,a:{id:string;usuarios:unknown[];identidades:unknown[];avance?:unknown}){
  const e=enCurso(ctx,a.id);
  operacionesCuentas.cuentas_importar(ctx,{usuarios:a.usuarios,identidades:a.identidades});
  avanzar(ctx,e,a.avance);
 },
 /** Conserva números y fechas, sin disparadores. Una fila repetida (la tabla cambió) se omite; la comparación lo detecta. */
 filas(ctx:Contexto,a:{id:string;tabla:string;filas:Fila[];avance?:unknown}){
  const e=enCurso(ctx,a.id),tabla=tablaValida(a.tabla);
  if(a.filas.length)insertarVarias(ctx,tabla,a.filas,{importar:true},tablas[tabla].clave);
  avanzar(ctx,e,a.avance);
 },
 avanzar(ctx:Contexto,a:{id:string;avance:unknown}){avanzar(ctx,enCurso(ctx,a.id),a.avance);},
 secuencias(ctx:Contexto,a:{id:string;secuencias:Record<string,number>}){
  enCurso(ctx,a.id);
  const conocidas=new Set(Object.values(tablas).flatMap(t=>Object.values(t.columnas).map(c=>c.secuencia).filter(Boolean)));
  for(const [nombre,ultimo] of Object.entries(a.secuencias)){if(!conocidas.has(nombre)||!Number.isSafeInteger(ultimo)||ultimo<0)throw error('SECUENCIA_DESCONOCIDA');adelantar(ctx.sql,nombre,ultimo);}
 },
 administradores_sin_confirmar(ctx:Contexto){
  return ctx.sql.exec<{id:string}>("select p.id from perfiles p left join auth_users u on u.id=p.id where p.rol='administrador' and u.email_confirmed_at is null order by p.id").toArray().map(f=>f.id);
 },
 terminar(ctx:Contexto,a:{id:string;diferencias:number}){enCurso(ctx,a.id);guardar(ctx,'estado',{fase:'lista',id:a.id,diferencias:a.diferencias});},
 exportar_filas(ctx:Contexto,a:{tabla:string;despuesDe?:number;limite?:number}){
  const registros=leerRegistros(ctx,tablaValida(a.tabla),'rowid>?',[a.despuesDe??Number.MIN_SAFE_INTEGER],`order by rowid limit ${Math.min(500,Math.max(1,Math.trunc(a.limite??500)))}`);
  const filas:Fila[]=[];let largo=0,ultimo=a.despuesDe??null;
  for(const r of registros){
   const fila={...r.fila};largo+=JSON.stringify(fila).length;
   filas.push(fila);ultimo=r.rowid;
   if(largo>LOTE)break;
  }
  return {filas,siguiente:filas.length?ultimo:null};
 },
 /** Lista cerrada de columnas: nunca contraseñas, sesiones, enlaces ni factores. */
 exportar_usuarios(ctx:Contexto,a:{despuesDe?:string}){
  const usuarios=ctx.sql.exec<Record<string,string|null>>('select id,email,raw_user_meta_data,email_confirmed_at,last_sign_in_at,banned_until,created_at from auth_users where deleted_at is null and id>? order by id limit 500',a.despuesDe??'').toArray();
  return usuarios.map(u=>({...u,raw_user_meta_data:JSON.parse(u.raw_user_meta_data as string) as Record<string,unknown>,
   identidades:ctx.sql.exec<{sub:string;email:string|null;created_at:string}>('select sub,email,created_at from auth_identities where user_id=? order by sub',u.id).toArray()}));
 },
 exportar_historial(ctx:Contexto){return ctx.sql.exec('select id,usuario_id,rol_anterior,rol_nuevo,asignado_por,creado_en from historial_roles_clientes order by id').toArray();},
 /** Abre 30 minutos, por un solo uso, el alta del primer factor de un administrador (tras importar no hay otro que pueda). */
 permitir_factor(ctx:Contexto,a:{usuario:string}){if(estadoDe(ctx).fase==='importando')throw error('BASE_EN_IMPORTACION');permitirAltaFactor(ctx,{usuario:a.usuario});return true;},
 archivo_registrar(ctx:Contexto,a:{bucket:string;ruta:string;bytes:number;tipo:string}){ctx.sql.exec('insert or replace into _sg_archivos values(?,?,?,?)',a.bucket,a.ruta,a.bytes,a.tipo);},
 archivo_olvidar(ctx:Contexto,a:{bucket:string;rutas:string[]}){for(const r of a.rutas)ctx.sql.exec('delete from _sg_archivos where bucket=? and ruta=?',a.bucket,r);}
};
export type Operaciones=typeof operaciones;
/** Una operación = una transacción. */
export function operar(base:Base,nombre:string,args:unknown={}):unknown{
 if(!Object.hasOwn(operaciones,nombre))throw error('OPERACION_DESCONOCIDA');
 const inicio=(base.ahora??(()=>new Date()))(),ctx:Contexto={sql:base.sql,identidad:{rol:'servicio'},ahora:()=>new Date(inicio)};
 return base.transaccion(()=>(operaciones as unknown as Record<string,(c:Contexto,a:unknown)=>unknown>)[nombre](ctx,args));
}
const OCUPADA:Respuesta={data:null,error:{code:'BASE_EN_IMPORTACION',message:'BASE_EN_IMPORTACION',details:null,hint:null},count:null,status:503};
/**
 * Puerta de las llamadas de la app. Mientras se importa devuelve la respuesta de rechazo; con SG_DATOS=cloudflare,
 * la primera escritura marca la base como activa, aunque después se vuelva a supabase.
 */
export function puerta(base:Base,modo:string|undefined,escribe:boolean):Respuesta|null{
 const fase=(operar(base,'fase') as Fase);
 if(fase==='importando')return OCUPADA;
 if(modo==='cloudflare'&&escribe&&fase!=='activa')operar(base,'activar');
 return null;
}
