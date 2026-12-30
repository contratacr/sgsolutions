// Operación de BaseSG: estado de la importación, carga por lotes, exportación para el respaldo y registro de archivos.
// Solo la llaman el Worker (cron y archivos) por RPC; nada de esto se alcanza con from() ni rpc().
// Fases: vacia → importando (nadie lee) → lista (copia completa, nadie la usa) → activa (solo con la orden «activar»).
// Aparte, «abierta» se anota con la primera escritura sin pausa: desde ahí hay datos que Supabase no tiene y no se reimporta.
import {operacionesCuentas,permitirAltaFactor} from './cuentas/operaciones';
import {FORMATO_ANTERIOR} from './cuentas/cripto';
import {normalizar,normalizarFecha} from './conversion';
import {insertarVarias,leerRegistros,porClave} from './escritura';
import {tablas,type Fila,type Migracion} from './esquema';
import type {Base,Respuesta} from './motor';
import {adelantar} from './secuencias';
import {registrarArchivosSoporte} from './funciones/soporte';
import {ErrorDatos,type Contexto,type Sql,type Valor} from './tipos';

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

export interface Credencial{id:string;clave:string|null;factores:{id:string;nombre:string;secreto:string;creado_en:string}[]}
export type Fase='vacia'|'importando'|'lista'|'activa';
export interface Estado{fase:Fase;id?:string;avance?:Record<string,unknown>;diferencias?:number;/** ISO */terminada?:string;activada?:string;origen?:'supabase'|'restauracion';abierta?:boolean}
/** Una copia más vieja no se activa: hay que importar de nuevo. */
export const VIGENCIA_COPIA=2*3600_000;
/** Números que se saltan al importar, por si Supabase entregó alguno que la copia no muestra. */
export const MARGEN_SECUENCIAS=100;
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
 /**
  * Pone la base a servir. Repite aquí las condiciones de la orden para que valgan dentro de la transacción. La versión nueva
  * del catálogo descarta las copias en caché que aún llevan direcciones de Supabase.
  */
 activar(ctx:Contexto){
  const e=estadoDe(ctx),ya=ctx.ahora();
  if(e.fase!=='lista')throw error('BASE_NO_LISTA');
  if(e.diferencias!==0)throw error('BASE_CON_DIFERENCIAS');
  if(!e.terminada||ya.getTime()-Date.parse(e.terminada)>=VIGENCIA_COPIA)throw error('COPIA_VENCIDA');
  ctx.sql.exec('update catalogo_publico set version=?',crypto.randomUUID());
  const activada=ya.toISOString();guardar(ctx,'estado',{fase:'activa',id:e.id,origen:e.origen,terminada:e.terminada,activada});return activada;
 },
 abrir(ctx:Contexto){if(!leer(ctx,'abierta'))guardar(ctx,'abierta',ctx.ahora().toISOString());},
 estado(ctx:Contexto){
  return {...estadoDe(ctx),abierta:Boolean(leer(ctx,'abierta')),usuarios:contar(ctx,'auth_users'),tablas:Object.fromEntries(ORDEN_TABLAS.map(t=>[t,contar(ctx,t)]))};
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
  if(leer(ctx,'abierta')&&!a.reemplazarActiva)throw error('BASE_ACTIVA');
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
 /** Deja cada secuencia en lo más alto entre las filas y el last_value recibido, más el margen. Repetirla no vuelve a sumarlo. */
 secuencias(ctx:Contexto,a:{id:string;secuencias?:Record<string,number>}){
  enCurso(ctx,a.id);
  const altas=new Map<string,number>();
  for(const [tabla,t] of Object.entries(tablas))for(const [columna,c] of Object.entries(t.columnas))if(c.secuencia)
   altas.set(c.secuencia,Math.max(altas.get(c.secuencia)??0,Number(ctx.sql.exec<{n:number|null}>(`select max(${columna}) as n from ${tabla}`).one().n??0)));
  for(const [nombre,ultimo] of Object.entries(a.secuencias??{})){if(!altas.has(nombre)||!Number.isSafeInteger(ultimo)||ultimo<0)throw error('SECUENCIA_DESCONOCIDA');altas.set(nombre,Math.max(altas.get(nombre)!,ultimo));}
  for(const [nombre,ultimo] of altas)adelantar(ctx.sql,nombre,ultimo+MARGEN_SECUENCIAS);
 },
 administradores_sin_confirmar(ctx:Contexto){
  return ctx.sql.exec<{id:string}>("select p.id from perfiles p left join auth_users u on u.id=p.id where p.rol='administrador' and u.email_confirmed_at is null order by p.id").toArray().map(f=>f.id);
 },
 terminar(ctx:Contexto,a:{id:string;diferencias:number;origen?:'supabase'|'restauracion'}){enCurso(ctx,a.id);guardar(ctx,'estado',{fase:'lista',id:a.id,diferencias:a.diferencias,origen:a.origen??'supabase',terminada:ctx.ahora().toISOString()});},
 contar(ctx:Contexto,a:{tabla:string}){return contar(ctx,tablaValida(a.tabla));},
 /** Para comparar por bloques: las filas con esas llaves (en el orden de la clave primaria); la que falta se omite. */
 filas_por_clave(ctx:Contexto,a:{tabla:string;claves:unknown[][]}){
  const tabla=tablaValida(a.tabla),{clave}=tablas[tabla];
  return a.claves.flatMap(v=>porClave(ctx,tabla,clave,Object.fromEntries(clave.map((c,i)=>[c,normalizar(tablas[tabla].columnas[c].tipo,v[i])]))).map(r=>({...r.fila})));
 },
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
 /**
  * Contraseña (hash bcrypt) y doble factor (ya cifrado con SG_CUENTAS_LLAVE) que cada cuenta tenía en Supabase.
  * Solo completa lo que falta: nunca reemplaza una contraseña o un factor creados aquí. Devuelve conteos, sin valores.
  */
 credenciales(ctx:Contexto,a:{cuentas:Credencial[]}){
  if(estadoDe(ctx).fase==='importando')throw error('BASE_EN_IMPORTACION');
  let claves=0,factores=0,desconocidas=0;
  for(const c of a.cuentas){
   if(!ctx.sql.exec('select 1 as x from auth_users where id=? and deleted_at is null',c.id).toArray().length){desconocidas++;continue;}
   if(c.clave){
    if(!FORMATO_ANTERIOR.test(c.clave))throw error('CLAVE_FORMATO');
    claves+=ctx.sql.exec('update auth_users set clave=? where id=? and clave is null returning 1 as x',c.clave,c.id).toArray().length;
   }
   if(!c.factores.length||ctx.sql.exec("select 1 as x from auth_mfa_factors where user_id=? and status='verified'",c.id).toArray().length)continue;
   ctx.sql.exec('delete from auth_mfa_factors where user_id=?',c.id);
   for(const f of c.factores){ctx.sql.exec("insert into auth_mfa_factors(id,user_id,status,nombre,secreto,created_at) values(?,?,'verified',?,?,?)",f.id,c.id,f.nombre,f.secreto,normalizarFecha(f.creado_en) as string);factores++;}
   ctx.sql.exec('delete from auth_altas_factor where user_id=?',c.id);
  }
  return {claves,factores,desconocidas};
 },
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
const rechazo=(code:string):Respuesta=>({data:null,error:{code,message:code,details:null,hint:null},count:null,status:503});
/**
 * Puerta de las llamadas de la app: respuesta de rechazo, o null si puede pasar. Con SG_DATOS=cloudflare solo sirve una base
 * activada por orden; una vacía, a medias o sin activar se rechaza y nunca se activa sola. La primera escritura sin pausa la abre.
 */
export function puerta(base:Base,modo:string|undefined,escribe:boolean,pausa=false):Respuesta|null{
 const fase=operar(base,'fase') as Fase;
 if(fase==='importando'||modo==='cloudflare'&&fase!=='activa')return rechazo('BASE_EN_IMPORTACION');
 if(modo==='cloudflare'&&escribe&&!pausa)operar(base,'abrir');
 return null;
}

/** Con la pausa puesta, la misma base pero sin poder escribir: cualquier sentencia que no sea de lectura deshace la llamada. */
export function soloLectura(base:Base):Base{
 const sql:Sql={exec<T extends Record<string,unknown>>(consulta:string,...parametros:Valor[]){
  // Los textos van aparte como parámetros o entre comillas simples: se quitan antes de buscar verbos.
  if(!/^\s*(select|with)\b/i.test(consulta)||/\b(insert|update|delete|replace\s+into)\b/i.test(consulta.replace(/'[^']*'/g,"''")))throw new ErrorDatos(PAUSA,PAUSA);
  return base.sql.exec<T>(consulta,...parametros);
 }};
 return {...base,sql};
}
export const PAUSA='SG_PAUSA';
/** Funciones que sí corren en pausa: un administrador con doble factor autoriza el alta de otro. Solo escriben datos de cuentas. */
export const FUNCIONES_EN_PAUSA=['permitir_alta_factor'];
const CUENTAS_EN_PAUSA=['cuentas_consumir','cuentas_sesion','cuentas_salir','cuentas_preparar_ingreso','cuentas_completar_ingreso','cuentas_crear_enlace','cuentas_usar_enlace','cuentas_autorizar_clave','cuentas_cambiar_clave','cuentas_crear_factor','cuentas_preparar_factor','cuentas_verificar_factor','cuentas_quitar_factor','cuentas_admin_ver'];
/**
 * Cuentas durante la pausa: los administradores crean su contraseña, entran y registran su doble factor; nadie más cambia nada.
 * Para un correo que no es de administrador la solicitud corre igual pero sin cupo de envío: la respuesta no lo distingue.
 */
export function cuentasEnPausa<T>(base:Base,nombre:string,args:T):T{
 if(!CUENTAS_EN_PAUSA.includes(nombre))throw new Error(PAUSA);
 const a=args as {correo?:string;tipo?:string;sesion?:string|null;usuario?:string};
 const administrador=(donde:string,valor:string)=>base.transaccion(()=>base.sql.exec(`select 1 as x from auth_users u join perfiles p on p.id=u.id where p.rol='administrador' and p.activo=1 and u.deleted_at is null and ${donde}`,valor).toArray().length>0);
 if(nombre==='cuentas_crear_enlace'){
  if(a.tipo!=='recovery')throw new Error(PAUSA);
  return administrador('lower(u.email)=?',a.correo??'')?args:{...args,envio:{todas:[],alguna:[]}};
 }
 if(nombre==='cuentas_completar_ingreso'&&!administrador('u.id=?',a.usuario??''))throw new Error(PAUSA);
 if(['cuentas_cambiar_clave','cuentas_crear_factor','cuentas_quitar_factor'].includes(nombre)&&!administrador('u.id=(select user_id from auth_sessions where token_hash=?)',a.sesion??''))throw new Error(PAUSA);
 return args;
}
