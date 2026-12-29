// Una llamada = una transacción. Lo comparten objeto.ts (Durable Object) y la variante local; no depende de Cloudflare.
import {ejecutarConsulta,type Consulta,type Salida} from './consultas';
import {llamarFuncion} from './funciones';
import {ErrorDatos,type Contexto,type Identidad,type Sql} from './tipos';
import './funciones/todas';
export interface Base{sql:Sql;transaccion<T>(accion:()=>T):T;ahora?:()=>Date}
export interface ErrorRespuesta{code:string;message:string;details:null;hint:null}
export interface Respuesta{data:unknown;error:ErrorRespuesta|null;count:number|null;status:number}
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function validarIdentidad(i:Identidad):Identidad{
 if(i?.rol==='anon'||i?.rol==='servicio')return {rol:i.rol};
 if(i?.rol==='usuario'&&uuid.test(i.usuarioId)&&typeof i.sesionId==='string'&&(i.aal==='aal1'||i.aal==='aal2'))return {rol:'usuario',usuarioId:i.usuarioId,sesionId:i.sesionId,aal:i.aal};
 throw new ErrorDatos('PGRST301','Identidad inválida');
}
/** Estado HTTP que daría PostgREST; la app distingue 0 y 50x para reintentar. */
function estado(code:string,identidad:Identidad){
 if(code==='42501')return identidad?.rol==='anon'?401:403;
 return ({'23505':409,'23503':409,'42P01':404,'42883':404,PGRST116:406,PGRST202:404,PGRST205:404,PGRST103:416,PGRST301:401,NO_PORTADO:501,INTERNO:500,SG_PAUSA:503} as Record<string,number>)[code]??400;
}
function fallo(error:unknown,identidad:Identidad):Respuesta{
 const conocido=error instanceof ErrorDatos;
 // Ni el mensaje interno ni los datos salen de aquí; la traza solo indica el lugar.
 if(!conocido)console.error('BASE_SG_ERROR',error instanceof Error?`${error.name} ${error.stack?.split('\n').find(l=>/^\s+at /.test(l))?.trim()??''}`:'');
 const code=conocido?error.code:'INTERNO';
 return {data:null,error:{code,message:conocido?error.message:'ERROR_INTERNO',details:null,hint:null},count:null,status:estado(code,identidad)};
}
/** Lee ahora los documentos pendientes, mientras la transacción sigue abierta. */
const completar=(dato:unknown):unknown=>Array.isArray(dato)?dato.map(completar):dato&&typeof dato==='object'&&Object.values(Object.getOwnPropertyDescriptors(dato)).some(d=>d.get)?{...dato}:dato;
function correr(base:Base,identidad:Identidad,accion:(ctx:Contexto)=>Salida):Respuesta{
 try{
  // now() de Postgres es fijo durante la transacción.
  const inicio=(base.ahora??(()=>new Date()))(),ctx:Contexto={sql:base.sql,identidad:validarIdentidad(identidad),ahora:()=>new Date(inicio)};
  const {data,count=null,error}=base.transaccion(()=>{const s=accion(ctx);return {...s,data:completar(s.data)};});
  return error?fallo(error,identidad):{data,error:null,count,status:200};
 }catch(error){return fallo(error,identidad);}
}
export const consultar=(base:Base,consulta:Consulta,identidad:Identidad)=>correr(base,identidad,ctx=>ejecutarConsulta(ctx,consulta));
export const llamar=(base:Base,funcion:string,args:Record<string,unknown>|undefined,identidad:Identidad)=>correr(base,identidad,ctx=>({data:llamarFuncion(ctx,funcion,args)}));
