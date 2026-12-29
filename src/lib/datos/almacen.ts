// Archivos con la forma de supabase.storage que usa la app: solo estas cinco operaciones.
// PUNTO DE CONEXIÓN para la rama migracion-archivos: que src/lib/datos/archivos.ts cumpla `Almacen` y sustituya crearAlmacen en servidor.ts.
export type Deposito='imagenes-admin'|'comprobantes-pedidos'|'soporte-privado';
export interface ErrorArchivo{message:string;statusCode:string}
type Respuesta<T>=Promise<{data:T;error:null}|{data:null;error:ErrorArchivo}>;
export interface Archivos{
 upload(ruta:string,bytes:Uint8Array,opciones:{contentType:string;upsert:false}):Respuesta<{path:string}>;
 remove(rutas:string[]):Respuesta<unknown>;
 download(ruta:string):Respuesta<Blob>;
 createSignedUrl(ruta:string,segundos:number):Respuesta<{signedUrl:string}>;
 getPublicUrl(ruta:string):{data:{publicUrl:string}};
}
export interface Almacen{from(deposito:Deposito):Archivos}
interface Cubo{
 put(clave:string,bytes:Uint8Array,opciones:{httpMetadata:{contentType:string};onlyIf:{etagDoesNotMatch:string}}):Promise<unknown>;
 get(clave:string):Promise<{arrayBuffer():Promise<ArrayBuffer>;httpMetadata?:{contentType?:string}}|null>;
 delete(claves:string[]):Promise<void>;
}
const fallo=(message:string,statusCode='503')=>({data:null,error:{message,statusCode}});
/** Mínimo para probar la app: guarda, lee y borra en R2. Las direcciones públicas y firmadas las aporta migracion-archivos. */
export function crearAlmacen(cubo:()=>Cubo|undefined,autorizado:(deposito:Deposito)=>Promise<boolean>):Almacen{
 return {from:deposito=>{
  const clave=(ruta:string)=>`${deposito}/${ruta}`;
  async function con<T>(accion:(c:Cubo)=>Promise<T>):Respuesta<T>{
   try{
    if(!await autorizado(deposito))return fallo('SIN_PERMISO','403');
    const c=cubo();return c?{data:await accion(c),error:null}:fallo('ARCHIVOS_SIN_CONFIGURAR');
   }catch(e){return fallo(e instanceof Error&&e.message==='NO_EXISTE'?'NO_EXISTE':'ARCHIVOS_NO_DISPONIBLES',e instanceof Error&&e.message==='NO_EXISTE'?'404':'503');}
  }
  return {
   upload:(ruta,bytes,{contentType})=>con(async c=>{if(!await c.put(clave(ruta),bytes,{httpMetadata:{contentType},onlyIf:{etagDoesNotMatch:'*'}}))throw new Error('YA_EXISTE');return {path:ruta};}),
   remove:rutas=>con(c=>c.delete(rutas.map(clave))),
   download:ruta=>con(async c=>{const o=await c.get(clave(ruta));if(!o)throw new Error('NO_EXISTE');return new Blob([await o.arrayBuffer()],{type:o.httpMetadata?.contentType});}),
   createSignedUrl:async()=>fallo('ENLACES_SIN_CONECTAR'),
   getPublicUrl:ruta=>({data:{publicUrl:`/archivos/${clave(ruta)}`}})
  };
 }};
}
