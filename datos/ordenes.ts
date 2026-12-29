// Cómo se opera sin exponer nada: el cron lee una orden del objeto privado _operacion/orden.json de ARCHIVOS, que solo
// puede escribir quien tiene la cuenta de Cloudflare (la app solo alcanza los tres buckets). Sin secretos nuevos.
//   wrangler r2 object put sg-archivos/_operacion/orden.json --file orden.json --remote
// El resultado queda en _operacion/estado.json y _operacion/resultados/{id}.json, sin datos personales.
import type {R2} from '../src/lib/datos/archivos';
import {abreviar,comparar,type BaseRemota} from './comparar';
import {CARPETA_RESTAURACION,fuenteRestauracion,fuenteSupabase} from './fuentes';
import {importar} from './importar';

export const ORDEN='_operacion/orden.json';
export interface Orden{id:string;accion:'importar'|'comparar'|'estado'|'restaurar'|'permitir-factor';
 /** uuid del administrador para permitir-factor; nunca su correo. */
 usuario?:string;secuencias?:Record<string,number>;permitirDiferencias?:boolean;confirmar?:string}
export interface EntornoOrdenes{ARCHIVOS:R2;BASE_SG:{idFromName(n:string):unknown;get(id:never):unknown};SG_DATOS?:string;SUPABASE_URL?:string;SUPABASE_SERVICE_ROLE_KEY?:string}
const INTENTOS=5;
const ACCIONES=['importar','comparar','estado','restaurar','permitir-factor'];
/** Operación interna de datos/cuentas que abre, por un solo uso, el alta del doble factor de un administrador. */
export const OPERACION_PERMISO_FACTOR='cuentas_permitir_alta_factor';
const UUID=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export async function atenderOrden(env:EntornoOrdenes,{pedir=fetch,ahora=()=>new Date(),pasos}:{pedir?:typeof fetch;ahora?:()=>Date;pasos?:number}={}){
 const r2=env.ARCHIVOS,objeto=await r2.get(ORDEN);
 if(!objeto)return 'sin-orden';
 const escribir=(nombre:string,valor:unknown)=>r2.put(nombre,JSON.stringify(valor),{httpMetadata:{contentType:'application/json'}});
 let orden:Orden;
 try{orden=JSON.parse(await objeto.text()) as Orden;}catch{orden={} as Orden;}
 if(!/^[A-Za-z0-9_-]{1,60}$/.test(orden.id??'')||!ACCIONES.includes(orden.accion)){
  await escribir('_operacion/estado.json',{error:'ORDEN_INVALIDA',fecha:ahora().toISOString()});await r2.delete(ORDEN);return 'invalida';
 }
 const {id,accion}=orden,destino=`_operacion/resultados/${id}.json`;
 // Un id ya resuelto no se repite, aunque vuelvan a subir la orden.
 if(await r2.head(destino)){await r2.delete(ORDEN);return 'repetida';}
 const base={operar:(nombre:string,args?:unknown)=>(env.BASE_SG.get(env.BASE_SG.idFromName('principal') as never) as BaseRemota).operar(nombre,args)};
 const dueno=crypto.randomUUID();
 if(!await base.operar('bloquear',{dueno,segundos:900}))return 'ocupado';
 const informar=(datos:Record<string,unknown>)=>escribir('_operacion/estado.json',{id,accion,fecha:ahora().toISOString(),...datos});
 const terminar=async(datos:Record<string,unknown>)=>{await escribir(destino,{id,accion,fecha:ahora().toISOString(),...datos});await informar(datos);await r2.delete(ORDEN);await r2.delete(`_operacion/intentos/${id}`);};
 try{
  if(accion==='estado'){await terminar({estado:await base.operar('estado')});return 'hecho';}
  if(accion==='comparar'){
   const marca=`_operacion/intentos/${id}`;
   const antes=Number(await (await r2.get(marca))?.text()??0);
   if(antes>=INTENTOS){await terminar({error:'SIN_AVANCE'});return 'fallo';}
   await r2.put(marca,String(antes+1));
   const informe=await comparar({base,fuente:fuenteSupabase(env,pedir),r2,supabaseUrl:env.SUPABASE_URL});
   await terminar({resultado:informe.iguales?'iguales':'diferencias',informe});return 'hecho';
  }
  if(accion==='permitir-factor'){
   const usuario=String(orden.usuario??'');
   if(!UUID.test(usuario)){await terminar({error:'USUARIO_INVALIDO'});return 'rechazada';}
   const cuentas=env.BASE_SG.get(env.BASE_SG.idFromName('principal') as never) as {cuentas(n:string,a:unknown):Promise<{error?:string}|undefined>};
   const r=await cuentas.cuentas(OPERACION_PERMISO_FACTOR,{usuario,segundos:1800});
   await terminar(r?.error?{error:codigoSeguro(new Error(String(r.error).toUpperCase()))}:{resultado:'permiso-abierto',usuario:abreviar(usuario),minutos:30});
   return r?.error?'rechazada':'hecho';
  }
  const restaurar=accion==='restaurar',reemplazar=restaurar&&orden.confirmar==='REEMPLAZAR-BASE-ACTIVA';
  // Importar nunca pisa la base que ya sirve la tienda; restaurar solo con la frase de confirmación.
  if(env.SG_DATOS==='cloudflare'&&!reemplazar){await terminar({error:'BASE_ACTIVA'});return 'rechazada';}
  // Se anota antes de correr: si el Worker muere (CPU o memoria) no se reintenta para siempre.
  const marca=`_operacion/intentos/${id}`,previos=Number(await (await r2.get(marca))?.text()??0);
  if(previos>=INTENTOS){await terminar({error:'SIN_AVANCE'});return 'fallo';}
  await r2.put(marca,String(previos+1));
  const r=await importar({base,r2,id,pasos,fuente:restaurar?fuenteRestauracion(r2):fuenteSupabase(env,pedir),supabaseUrl:env.SUPABASE_URL,secuencias:orden.secuencias,permitirDiferencias:orden.permitirDiferencias,reemplazarActiva:reemplazar});
  if(r.resultado==='continua'){await r2.delete(marca);await informar({resultado:'continua'});return 'continua';}
  await terminar({...r});
  // La copia en claro contiene datos personales: se borra al terminar bien.
  if(restaurar&&r.resultado==='lista'){
   let cursor:string|undefined;
   do{const p=await r2.list({prefix:CARPETA_RESTAURACION,cursor});if(p.objects.length)await r2.delete(p.objects.map(o=>o.key));cursor=p.truncated?p.cursor:undefined;}while(cursor);
  }
  return 'hecho';
 }catch(error){
  const codigo=codigoSeguro(error),marca=`_operacion/intentos/${id}`;
  console.error('OPERACION_FALLIDA',codigo);
  const previos=Number(await (await r2.get(marca))?.text()??0);
  if(previos>=INTENTOS||codigo==='BASE_ACTIVA'||codigo==='RESTAURACION_INCOMPLETA'){await terminar({error:codigo});return 'fallo';}
  await r2.put(marca,String(previos));await informar({error:codigo,intento:previos});
  return 'reintentara';
 }finally{await base.operar('liberar',{dueno});}
}
/** Solo códigos y nombres de restricción: los mensajes pueden traer valores con datos personales. */
export function codigoSeguro(error:unknown){
 const texto=error instanceof Error?error.message:'';
 if(/^[A-Z][A-Z0-9_]{2,60}$/.test(texto))return texto;
 const restriccion=/(?:constraint|column|relation) "([\w.]{1,80})"/.exec(texto);
 return restriccion?`DATOS_${restriccion[1]}`:'ERROR_INTERNO';
}
