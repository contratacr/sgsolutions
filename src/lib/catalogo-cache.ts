// El catálogo pesa cerca de 2 MB. Se descarga solo cuando cambia su versión:
// primero memoria del isolate, luego la caché de Cloudflare y por último Supabase.
type Fila={version?:unknown;contenido?:unknown}|null;
type Respuesta=PromiseLike<{data:Fila;error:{code?:string}|null}>;
export type ClienteCatalogo={from(tabla:'catalogo_publico'):{select(columnas:string):{eq(columna:'id',valor:1):{maybeSingle():Respuesta}}}};
type Almacen={match(clave:string):Promise<Response|undefined>;put(clave:string,respuesta:Response):Promise<void>};

let memoria:{version:string;texto:string}|undefined;
const clave=(version:string)=>`https://sgsolutionscr.com/__cache/catalogo-publico/${version}`;
const almacenCloudflare=()=>(globalThis as {caches?:{default?:Almacen}}).caches?.default;

export async function leerContenidoCatalogo(cliente:ClienteCatalogo,almacen:Almacen|undefined=almacenCloudflare()):Promise<{contenido:unknown;error:{code?:string}|null}>{
 const consultar=(columnas:string)=>cliente.from('catalogo_publico').select(columnas).eq('id',1).maybeSingle();
 const actual=await consultar('version');
 const version=actual.data?.version;
 // Sin versión (migración pendiente o fallo) se lee completo, como antes.
 if(actual.error||typeof version!=='string'){const r=await consultar('contenido');return {contenido:r.data?.contenido,error:r.error};}
 if(memoria?.version===version)return {contenido:JSON.parse(memoria.texto),error:null};
 try{
  const guardado=await almacen?.match(clave(version));
  if(guardado){const texto=await guardado.text();const contenido=JSON.parse(texto);memoria={version,texto};return {contenido,error:null};}
 }catch{/* una caché dañada o no disponible no debe impedir la lectura */}
 const r=await consultar('contenido,version');
 if(r.error||!r.data?.contenido||typeof r.data.version!=='string')return {contenido:r.data?.contenido,error:r.error};
 const texto=JSON.stringify(r.data.contenido);
 memoria={version:r.data.version,texto};
 try{await almacen?.put(clave(r.data.version),new Response(texto,{headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=86400'}}));}catch{/* se volverá a intentar */}
 return {contenido:r.data.contenido,error:null};
}
