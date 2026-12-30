// Cómo se opera sin exponer nada: el cron lee una orden del objeto privado _operacion/orden.json de ARCHIVOS, que solo
// puede escribir quien tiene la cuenta de Cloudflare (la app solo alcanza los tres buckets). Sin secretos nuevos.
//   wrangler r2 object put sg-archivos/_operacion/orden.json --file orden.json --remote
// Una orden que la base aún no puede cumplir queda en espera (estado.json dice qué falta) y se prueba otra vez en 15 minutos.
// El resultado queda en _operacion/estado.json y _operacion/resultados/{id}.json, sin datos personales.
import type {R2} from '../src/lib/datos/archivos';
import {abreviar,comparar,type BaseRemota} from './comparar';
import {CARPETA_RESTAURACION,fuenteRestauracion,fuenteSupabase} from './fuentes';
import {crearLlaves} from './cuentas/cripto';
import {revisarConfiguracion} from './configuracion';
import {importar} from './importar';
import {VIGENCIA_COPIA,type Estado} from './operacion';

export const ORDEN='_operacion/orden.json';
export interface Orden{id:string;accion:'importar'|'comparar'|'activar'|'estado'|'restaurar'|'permitir-factor'|'credenciales';
 /** uuid del administrador para permitir-factor; nunca su correo. */
 usuario?:string;secuencias?:Record<string,number>;permitirDiferencias?:boolean;confirmar?:string}
export interface EntornoOrdenes{ARCHIVOS:R2;BASE_SG:{idFromName(n:string):unknown;get(id:never):unknown};SG_DATOS?:string;SG_PAUSA?:string;SUPABASE_URL?:string;SUPABASE_SERVICE_ROLE_KEY?:string;SG_CUENTAS_LLAVE?:string}
const INTENTOS=5;
/** Una orden que espera un estado que no llega se descarta: que no se ejecute sola días después. */
const VENCE_ORDEN=24*3600_000;
const ACCIONES=['importar','comparar','activar','estado','restaurar','permitir-factor','credenciales'];
const UUID=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Rechazos por el estado de la base, no por la orden: la orden se conserva y se vuelve a probar en el próximo cron. */
const DE_ESTADO=['BASE_ACTIVA','BASE_NO_LISTA','BASE_CON_DIFERENCIAS','COPIA_VENCIDA','BASE_EN_IMPORTACION'];

/** Lo que falta para poder ejecutar la orden, o null. */
function falta(env:EntornoOrdenes,orden:Orden,e:Estado,ahora:Date){
 const cloudflare=env.SG_DATOS==='cloudflare',pausa=env.SG_PAUSA==='1',{fase}=e;
 switch(orden.accion){
  // Con la pausa puesta y sin ventas nuevas se puede volver a copiar cuantas veces haga falta, sin regresar a Supabase.
  case 'importar':return e.abierta?'BASE_ACTIVA':cloudflare&&fase==='activa'&&!pausa?'PAUSA_REQUERIDA':null;
  case 'restaurar':return cloudflare&&!pausa?'PAUSA_REQUERIDA':null;
  case 'comparar':return fase==='vacia'||fase==='importando'?'BASE_NO_LISTA':null;
  case 'credenciales':return !env.SG_CUENTAS_LLAVE?'CONFIGURACION_INCOMPLETA':fase==='vacia'||fase==='importando'?'BASE_EN_IMPORTACION':null;
  case 'permitir-factor':return fase==='importando'?'BASE_EN_IMPORTACION':null;
  case 'activar':
   if(!pausa)return 'PAUSA_REQUERIDA';
   // Con la bandera en supabase un pago podría confirmarse allá después de activar.
   if(!cloudflare)return 'SG_DATOS_REQUERIDA';
   if(fase!=='lista')return 'BASE_NO_LISTA';
   if(e.diferencias!==0)return 'BASE_CON_DIFERENCIAS';
   if(!e.terminada||ahora.getTime()-Date.parse(e.terminada)>=VIGENCIA_COPIA)return 'COPIA_VENCIDA';
   return revisarConfiguracion(env as unknown as Record<string,unknown>).faltan.length?'CONFIGURACION_INCOMPLETA':null;
  default:return null;
 }
}

export async function atenderOrden(env:EntornoOrdenes,{pedir=fetch,ahora=()=>new Date(),pasos}:{pedir?:typeof fetch;ahora?:()=>Date;pasos?:number}={}){
 const r2=env.ARCHIVOS,objeto=await r2.get(ORDEN);
 if(!objeto)return 'sin-orden';
 const escribir=(nombre:string,valor:unknown)=>r2.put(nombre,JSON.stringify(valor),{httpMetadata:{contentType:'application/json'}});
 /** Quita la orden atendida, salvo que mientras tanto hayan subido otra. */
 const retirar=async()=>{if((await r2.head(ORDEN))?.etag===objeto.etag)await r2.delete(ORDEN);};
 let orden:Orden;
 try{orden=JSON.parse(await objeto.text()) as Orden;}catch{orden={} as Orden;}
 if(!/^[A-Za-z0-9_-]{1,60}$/.test(orden.id??'')||!ACCIONES.includes(orden.accion)){
  await escribir('_operacion/estado.json',{error:'ORDEN_INVALIDA',fecha:ahora().toISOString()});await retirar();return 'invalida';
 }
 const {id,accion}=orden,destino=`_operacion/resultados/${id}.json`,marca=`_operacion/intentos/${id}`;
 // Un id ya resuelto no se repite, aunque vuelvan a subir la orden.
 if(await r2.head(destino)){await retirar();return 'repetida';}
 const base={operar:(nombre:string,args?:unknown)=>(env.BASE_SG.get(env.BASE_SG.idFromName('principal') as never) as BaseRemota).operar(nombre,args)};
 const dueno=crypto.randomUUID();
 if(!await base.operar('bloquear',{dueno,segundos:900}))return 'ocupado';
 const informar=(datos:Record<string,unknown>)=>escribir('_operacion/estado.json',{id,accion,fecha:ahora().toISOString(),...datos});
 const terminar=async(datos:Record<string,unknown>)=>{await escribir(destino,{id,accion,fecha:ahora().toISOString(),...datos});await informar(datos);await retirar();await r2.delete(marca);};
 const esperar=async(codigo:string)=>{
  if(objeto.uploaded&&ahora().getTime()-new Date(objeto.uploaded).getTime()>=VENCE_ORDEN){await terminar({error:'ORDEN_VENCIDA',falta:codigo});return 'vencida';}
  await r2.delete(marca);await informar({espera:codigo});return 'en-espera';
 };
 const intentos=async()=>Number(await (await r2.get(marca))?.text()??0);
 try{
  const estado=await base.operar('estado') as Estado;
  if(accion==='estado'){await terminar({estado,configuracion:revisarConfiguracion(env as unknown as Record<string,unknown>)});return 'hecho';}
  if(accion==='permitir-factor'&&!UUID.test(String(orden.usuario??''))){await terminar({error:'USUARIO_INVALIDO'});return 'rechazada';}
  const restaurar=accion==='restaurar',reemplazar=restaurar&&orden.confirmar==='REEMPLAZAR-BASE-ACTIVA';
  // Restaurar sobre una base con ventas propias solo con la frase de confirmación: eso lo corrige otra orden, no la espera.
  if(restaurar&&estado.abierta&&!reemplazar){await terminar({error:'BASE_ACTIVA'});return 'rechazada';}
  const codigo=falta(env,orden,estado,ahora());
  if(codigo)return await esperar(codigo);
  if(accion==='permitir-factor'){
   const usuario=String(orden.usuario);
   try{await base.operar('permitir_factor',{usuario});}
   catch(e){const c=codigoSeguro(e);if(DE_ESTADO.includes(c))return await esperar(c);await terminar({error:c});return 'rechazada';}
   await terminar({resultado:'permiso-abierto',usuario:abreviar(usuario),minutos:30});return 'hecho';
  }
  // Se anota antes de correr: si el Worker muere (CPU o memoria) no se reintenta para siempre.
  const previos=await intentos();
  if(previos>=INTENTOS){await terminar({error:'SIN_AVANCE'});return 'fallo';}
  await r2.put(marca,String(previos+1));
  if(accion==='credenciales'){
   const llaves=crearLlaves(env.SG_CUENTAS_LLAVE!),cuentas=(await fuenteSupabase(env,pedir).credenciales!()).map(c=>({...c,factores:c.factores.map(f=>{
    const secreto=f.secreto.replace(/=+$/,'');if(!/^[A-Z2-7]{16,128}$/.test(secreto))throw new Error('FACTOR_FORMATO');
    return {...f,secreto:llaves.cifrar(secreto,`totp:${f.id}`)};
   })}));
   await terminar({resultado:'credenciales',recibidas:cuentas.length,...await base.operar('credenciales',{cuentas}) as object});return 'hecho';
  }
  if(accion==='comparar'||accion==='activar'){
   // Lo restaurado ya se comparó con su copia; Supabase no lo conoce.
   const informe=accion==='activar'&&estado.origen==='restauracion'?null:await comparar({base,fuente:fuenteSupabase(env,pedir),r2,supabaseUrl:env.SUPABASE_URL,...(accion==='activar'?{archivos:'lista' as const}:{})});
   if(accion==='comparar'||informe&&!informe.iguales){await terminar({resultado:informe!.iguales?'iguales':'diferencias',informe});return 'hecho';}
   await terminar({resultado:'activa',activada:await base.operar('activar'),...(informe?{informe}:{})});return 'hecho';
  }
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
  const codigo=codigoSeguro(error);
  if(DE_ESTADO.includes(codigo))return await esperar(codigo);
  console.error('OPERACION_FALLIDA',codigo);
  const previos=await intentos();
  if(previos>=INTENTOS||codigo==='RESTAURACION_INCOMPLETA'){await terminar({error:codigo});return 'fallo';}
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
