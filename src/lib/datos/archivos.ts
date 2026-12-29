// Los tres buckets de Supabase Storage sobre el bucket privado de R2 ARCHIVOS (llaves {bucket}/{ruta}), con la forma
// de supabase.storage y las políticas que hoy imponen las migraciones. Irá tras SG_DATOS:
//   cliente.storage=crearArchivos({r2:env.ARCHIVOS,datos:cliente,identidad,registro:registroObjeto(env.BASE_SG)})
// Sin `next`, `server-only` ni alias «@/»: también lo empaqueta worker.mjs.
import type {Identidad} from '../../../datos/tipos';
import type {ClienteDatos} from './cliente';

export const BUCKETS={
 'imagenes-admin':{publico:true,maximo:8*1024*1024,tipos:['image/jpeg','image/png','image/webp']},
 'comprobantes-pedidos':{publico:false,maximo:5*1024*1024,tipos:['image/jpeg','image/png','application/pdf']},
 'soporte-privado':{publico:false,maximo:5*1024*1024,tipos:['image/jpeg','image/png','image/webp']}
} as const;
export type Bucket=keyof typeof BUCKETS;
export const esBucket=(nombre:string):nombre is Bucket=>Object.hasOwn(BUCKETS,nombre);
/** Ruta pública del sitio. Empieza por /imagenes/ porque los validadores de catálogo y contenido solo admiten eso o https. */
export const RUTA_PUBLICA='/imagenes/subidas/';
/** Segmentos que no empiezan por punto: no hay «..», barras invertidas, «%» ni barras repetidas. */
const RUTA=/^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;
export const rutaValida=(ruta:string)=>ruta.length<=300&&RUTA.test(ruta);
export const llave=(bucket:Bucket,ruta:string)=>`${bucket}/${ruta}`;

export interface ObjetoR2{key:string;size:number;etag:string;httpEtag:string;uploaded:Date;httpMetadata?:{contentType?:string};customMetadata?:Record<string,string>}
export interface CuerpoR2 extends ObjetoR2{body:ReadableStream<Uint8Array>;arrayBuffer():Promise<ArrayBuffer>;text():Promise<string>}
/** Parte de R2Bucket que se usa. */
export interface R2{
 head(llave:string):Promise<ObjetoR2|null>;
 get(llave:string):Promise<CuerpoR2|null>;
 put(llave:string,valor:ArrayBuffer|Uint8Array|string,opciones?:{httpMetadata?:{contentType:string};customMetadata?:Record<string,string>;onlyIf?:Headers}):Promise<unknown>;
 delete(llaves:string|string[]):Promise<void>;
 list(opciones:{prefix?:string;cursor?:string;limit?:number}):Promise<{objects:ObjetoR2[];truncated:boolean;cursor?:string}>;
}
export async function listarR2(r2:R2,prefijo:string){
 const objetos:ObjetoR2[]=[];let cursor:string|undefined;
 do{const pagina=await r2.list({prefix:prefijo,cursor});objetos.push(...pagina.objects);cursor=pagina.truncated?pagina.cursor:undefined;}while(cursor);
 return objetos;
}

/** El objeto anota qué archivos existen: sus funciones son síncronas y no pueden preguntarle a R2. */
export interface Registro{registrar(bucket:Bucket,ruta:string,bytes:number,tipo:string):Promise<unknown>;olvidar(bucket:Bucket,rutas:string[]):Promise<unknown>}
interface Espacio{idFromName(nombre:string):unknown;get(id:never):unknown}
export function registroObjeto(espacio:Espacio):Registro{
 const operar=(nombre:string,args:Record<string,unknown>)=>(espacio.get(espacio.idFromName('principal') as never) as {operar(n:string,a:unknown):Promise<unknown>}).operar(nombre,args);
 return {registrar:(bucket,ruta,bytes,tipo)=>operar('archivo_registrar',{bucket,ruta,bytes,tipo}),olvidar:(bucket,rutas)=>operar('archivo_olvidar',{bucket,rutas})};
}

export type ErrorArchivo={message:string;statusCode:string;error:string};
type Respuesta<T>={data:T;error:null}|{data:null;error:ErrorArchivo};
const fallo=(statusCode:string,message:string):{data:null;error:ErrorArchivo}=>({data:null,error:{statusCode,message,error:message}});
const NEGADO=()=>fallo('403','new row violates row-level security policy');
const NO_EXISTE=()=>fallo('404','Object not found');

export function crearArchivos({r2,datos,identidad,registro}:{r2:R2;datos:Pick<ClienteDatos,'from'|'rpc'>;identidad:Identidad|(()=>Identidad|Promise<Identidad>);registro:Registro}){
 const quien=async()=>typeof identidad==='function'?identidad():identidad;
 /** Políticas de storage.objects: el servicio las omite; a una persona solo se le abre lo que abre una política. */
 async function puede(bucket:Bucket,accion:'leer'|'subir'|'borrar',ruta:string){
  const {rol}=await quien();
  if(rol==='servicio')return true;
  if(rol!=='usuario')return false;
  if(bucket==='comprobantes-pedidos'||bucket==='imagenes-admin'&&accion!=='subir')return false;
  if((await datos.rpc('es_administrador_activo')).data!==true)return false;
  if(bucket!=='soporte-privado'||accion!=='subir')return true;
  const ticket=await datos.from('soporte_tickets').select('id').eq('id',ruta.split('/')[0]).eq('archivado',false).maybeSingle();
  return !ticket.error&&Boolean(ticket.data);
 }
 return {from(nombre:string){
  if(!esBucket(nombre))throw new Error('Bucket desconocido');
  const bucket=nombre,reglas=BUCKETS[bucket];
  return {
   async upload(ruta:string,cuerpo:ArrayBuffer|Uint8Array|Blob,{contentType,upsert=false}:{contentType?:string;upsert?:boolean}={}):Promise<Respuesta<{path:string}>>{
    try{
     const tipo=contentType??(cuerpo instanceof Blob?cuerpo.type:'');
     if(!rutaValida(ruta))return fallo('400','Invalid key');
     if(!(reglas.tipos as readonly string[]).includes(tipo))return fallo('415','mime type not supported');
     const bytes=cuerpo instanceof Blob?new Uint8Array(await cuerpo.arrayBuffer()):cuerpo;
     if(bytes.byteLength>reglas.maximo)return fallo('413','The object exceeded the maximum allowed size');
     if(!await puede(bucket,'subir',ruta))return NEGADO();
     // Reemplazar exige permiso de actualización, que ninguna persona tiene hoy.
     if(upsert&&(await quien()).rol!=='servicio')return NEGADO();
     const puesto=await r2.put(llave(bucket,ruta),bytes,{httpMetadata:{contentType:tipo},...(upsert?{}:{onlyIf:new Headers({'If-None-Match':'*'})})});
     if(puesto===null)return fallo('409','The resource already exists');
     try{await registro.registrar(bucket,ruta,bytes.byteLength,tipo);}
     catch{await r2.delete(llave(bucket,ruta));return fallo('500','Storage unavailable');}
     return {data:{path:ruta},error:null};
    }catch{return fallo('500','Storage unavailable');}
   },
   async download(ruta:string):Promise<Respuesta<Blob>>{
    try{
     if(!rutaValida(ruta)||!await puede(bucket,'leer',ruta))return NO_EXISTE();
     const objeto=await r2.get(llave(bucket,ruta));
     if(!objeto)return NO_EXISTE();
     return {data:new Blob([await objeto.arrayBuffer()],{type:objeto.httpMetadata?.contentType??'application/octet-stream'}),error:null};
    }catch{return fallo('500','Storage unavailable');}
   },
   async remove(rutas:string[]):Promise<Respuesta<{name:string}[]>>{
    try{
     if(rutas.some(r=>!rutaValida(r)))return fallo('400','Invalid key');
     for(const r of rutas)if(!await puede(bucket,'borrar',r))return NEGADO();
     await registro.olvidar(bucket,rutas);
     await r2.delete(rutas.map(r=>llave(bucket,r)));
     return {data:rutas.map(name=>({name})),error:null};
    }catch{return fallo('500','Storage unavailable');}
   },
   /** No hay enlaces firmados: la ruta del panel, ya autenticada, entrega el archivo con download(). */
   async createSignedUrl(ruta:string,segundos:number):Promise<Respuesta<{signedUrl:string}>>{void ruta;void segundos;return fallo('501','Use download()');},
   getPublicUrl(ruta:string){return {data:{publicUrl:`${RUTA_PUBLICA}${ruta}`}};}
  };
 }};
}

/** GET/HEAD de las fotos de imagenes-admin. Devuelve null si la solicitud no es para esta ruta. No lista nada. */
export async function servirImagenPublica(solicitud:Request,r2:R2|undefined):Promise<Response|null>{
 const {pathname}=new URL(solicitud.url);
 if(!r2||!pathname.startsWith(RUTA_PUBLICA))return null;
 const base={'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Strict-Transport-Security':'max-age=31536000'};
 const vacia=(status:number,extra:Record<string,string>={})=>new Response(null,{status,headers:{...base,'Cache-Control':'no-store',...extra}});
 if(solicitud.method!=='GET'&&solicitud.method!=='HEAD')return vacia(405,{Allow:'GET, HEAD'});
 const ruta=pathname.slice(RUTA_PUBLICA.length);
 if(!rutaValida(ruta))return vacia(404);
 const clave=llave('imagenes-admin',ruta),soloCabeceras=solicitud.method==='HEAD';
 const objeto=soloCabeceras?await r2.head(clave):await r2.get(clave);
 const tipo=objeto?.httpMetadata?.contentType??'';
 if(!objeto||!(BUCKETS['imagenes-admin'].tipos as readonly string[]).includes(tipo))return vacia(404);
 const cabeceras={...base,'Content-Type':tipo,ETag:objeto.httpEtag,'Cache-Control':'public, max-age=31536000, immutable'};
 const conocidas=(solicitud.headers.get('if-none-match')??'').split(',').map(e=>e.trim().replace(/^W\//,''));
 if(conocidas.includes(objeto.httpEtag)){if('body' in objeto)await (objeto as CuerpoR2).body.cancel().catch(()=>{});return new Response(null,{status:304,headers:cabeceras});}
 return new Response(soloCabeceras?null:(objeto as CuerpoR2).body,{headers:{...cabeceras,'Content-Length':String(objeto.size)}});
}
