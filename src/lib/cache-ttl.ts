import 'server-only';
// Cache en memoria del isolate del Worker, compartido entre solicitudes.
// Si el valor venció, una sola solicitud lo recarga y las demás esperan esa misma carga.
// Si la recarga falla, se sigue sirviendo el último valor bueno.
const guardado=new Map<string,{valor:unknown;hora:number}>();
const cargando=new Map<string,Promise<unknown>>();
export async function conTtl<T>(clave:string,ttlMs:number,leer:()=>Promise<T>):Promise<T>{
 const e=guardado.get(clave);
 if(e&&Date.now()-e.hora<ttlMs)return e.valor as T;
 const enCurso=cargando.get(clave);
 if(enCurso)return enCurso as Promise<T>;
 const carga=leer().then(valor=>{guardado.set(clave,{valor,hora:Date.now()});return valor;}).catch(error=>{
  if(e)return e.valor as T;
  throw error;
 }).finally(()=>{cargando.delete(clave);});
 cargando.set(clave,carga);
 return carga;
}
