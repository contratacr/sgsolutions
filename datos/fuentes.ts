// De dónde se lee al importar y comparar: Supabase (REST, Auth y Storage) o una copia descifrada subida a R2.
import {BUCKETS,listarR2,type R2} from '../src/lib/datos/archivos';
import {tablas,type Fila} from './esquema';
import type {Credencial} from './operacion';

export interface Usuario{id:string;email:string|null;raw_user_meta_data:Record<string,unknown>;email_confirmed_at:string|null;last_sign_in_at:string|null;banned_until:string|null;created_at:string}
export interface Identidad{sub:string;user_id:string;email:string|null;created_at:string}
export interface Archivo{bucket:string;ruta:string;tipo:string;bytes:number;version:string}
export interface Fuente{
 filas(tabla:string,desde:number,cantidad:number):Promise<Fila[]>;
 /** Páginas desde 1; fin indica que no hay más. */
 usuarios(pagina:number):Promise<{usuarios:Usuario[];identidades:Identidad[];fin:boolean}>;
 archivos():Promise<Archivo[]>;
 /** null: los archivos ya están en R2 (restauración). */
 descargar:((archivo:Archivo)=>Promise<ArrayBuffer>)|null;
 /** Se llama antes de vaciar la base: falla si la fuente está incompleta. */
 comprobar?():Promise<void>;
 /** Solo Supabase, y solo mientras exista la función temporal de docs/migracion-cloudflare.md. */
 credenciales?():Promise<Credencial[]>;
 /** Tablas con filas que el esquema de SQLite no conoce. */
 desconocidas():Promise<string[]>;
}
const PAGINA_USUARIOS=100;
type UsuarioApi=Record<string,unknown>&{id:string;identities?:{id?:string;provider:string;identity_data?:{sub?:string;email?:string};created_at?:string}[]|null;app_metadata?:{providers?:string[]}};

export function fuenteSupabase(env:{SUPABASE_URL?:string;SUPABASE_SERVICE_ROLE_KEY?:string},pedir:typeof fetch=fetch):Fuente{
 const base=env.SUPABASE_URL,llave=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!base||!llave)throw new Error('CONFIGURACION');
 async function api(ruta:string,opciones:{method?:string;body?:string}={}){
  const r=await pedir(`${base}/${ruta}`,{...opciones,headers:{apikey:llave!,Authorization:`Bearer ${llave}`,'Content-Type':'application/json'},signal:AbortSignal.timeout(60_000)});
  if(!r.ok)throw new Error(`SUPABASE_${r.status}`);
  return r;
 }
 const codificar=(ruta:string)=>ruta.split('/').map(encodeURIComponent).join('/');
 return {
  async filas(tabla,desde,cantidad){
   const orden=tablas[tabla].clave.join(',');
   return await (await api(`rest/v1/${tabla}?select=*&order=${orden}&offset=${desde}&limit=${cantidad}`)).json() as Fila[];
  },
  async usuarios(pagina){
   const {users}=await (await api(`auth/v1/admin/users?page=${pagina}&per_page=${PAGINA_USUARIOS}`)).json() as {users:UsuarioApi[]};
   const usuarios:Usuario[]=[],identidades:Identidad[]=[];
   for(let u of users){
    const usaGoogle=u.app_metadata?.providers?.includes('google'),tiene=(x:UsuarioApi)=>x.identities?.some(i=>i.provider==='google');
    // El listado puede venir sin identidades: se piden por usuario para no perder el «sub».
    if(usaGoogle&&!tiene(u))u=await (await api(`auth/v1/admin/users/${u.id}`)).json() as UsuarioApi;
    if(usaGoogle&&!tiene(u))throw new Error('IDENTIDAD_GOOGLE_FALTANTE');
    const texto=(n:string)=>(u[n] as string|undefined)||null;
    usuarios.push({id:u.id,email:texto('email'),raw_user_meta_data:(u.user_metadata??{}) as Record<string,unknown>,email_confirmed_at:texto('email_confirmed_at'),last_sign_in_at:texto('last_sign_in_at'),banned_until:texto('banned_until'),created_at:String(u.created_at)});
    for(const i of u.identities??[])if(i.provider==='google'){
     const sub=i.identity_data?.sub??i.id;
     if(!sub)throw new Error('IDENTIDAD_GOOGLE_FALTANTE');
     identidades.push({sub,user_id:u.id,email:i.identity_data?.email??null,created_at:i.created_at??String(u.created_at)});
    }
   }
   return {usuarios,identidades,fin:users.length<PAGINA_USUARIOS};
  },
  async archivos(){
   const lista:Archivo[]=[];
   async function recorrer(bucket:string,prefijo=''){
    for(let offset=0;;offset+=100){
     const elementos=await (await api(`storage/v1/object/list/${encodeURIComponent(bucket)}`,{method:'POST',body:JSON.stringify({prefix:prefijo,limit:100,offset,sortBy:{column:'name',order:'asc'}})})).json() as {name:string;id:string|null;updated_at?:string;metadata?:{mimetype?:string;size?:number}}[];
     for(const e of elementos){
      const ruta=prefijo?`${prefijo}/${e.name}`:e.name;
      if(e.id===null){await recorrer(bucket,ruta);continue;}
      // Marcador que crea el panel de Supabase para las carpetas vacías.
      if(e.name==='.emptyFolderPlaceholder')continue;
      lista.push({bucket,ruta,tipo:e.metadata?.mimetype??'',bytes:Number(e.metadata?.size??-1),version:String(e.updated_at??'')});
     }
     if(elementos.length<100)break;
    }
   }
   for(const bucket of await (await api('storage/v1/bucket')).json() as {id:string}[])await recorrer(bucket.id);
   return lista;
  },
  async credenciales(){return await (await api('rest/v1/rpc/exportar_credenciales_cuentas',{method:'POST',body:'{}'})).json() as Credencial[];},
  async descargar(a){return (await api(`storage/v1/object/${encodeURIComponent(a.bucket)}/${codificar(a.ruta)}`)).arrayBuffer();},
  async desconocidas(){
   const {definitions}=await (await api('rest/v1/')).json() as {definitions:Record<string,unknown>};
   const extra:string[]=[];
   for(const t of Object.keys(definitions)){
    if(Object.hasOwn(tablas,t))continue;
    if((await (await api(`rest/v1/${encodeURIComponent(t)}?select=*&limit=1`)).json() as unknown[]).length)extra.push(t);
   }
   return extra;
  }
 };
}

/** Carpeta en R2 con la salida de scripts/respaldo/descargar.mjs (tablas/*.json y usuarios.json), en claro y temporal. */
export const CARPETA_RESTAURACION='_operacion/restauracion/';
/** Lo sube al final subir-restauracion.mjs: sin él la copia está a medias. */
export const MARCA_RESTAURACION='completa.json';
export function fuenteRestauracion(r2:R2):Fuente{
 let memoria:{nombre:string;datos:unknown[]}|null=null;
 async function json(nombre:string){
  if(memoria?.nombre===nombre)return memoria.datos;
  const objeto=await r2.get(CARPETA_RESTAURACION+nombre);
  if(!objeto)throw new Error('RESTAURACION_INCOMPLETA');
  let datos:unknown;try{datos=JSON.parse(await objeto.text());}catch{}
  if(!Array.isArray(datos))throw new Error('RESTAURACION_INCOMPLETA');
  memoria={nombre,datos};
  return datos;
 }
 return {
  async filas(tabla,desde,cantidad){
   return (await json(`tablas/${tabla}.json`) as Fila[]).slice(desde,desde+cantidad);
  },
  async usuarios(pagina){
   const todos=await json('usuarios.json') as (UsuarioApi&Record<string,string>)[],lote=todos.slice((pagina-1)*PAGINA_USUARIOS,pagina*PAGINA_USUARIOS);
   return {fin:pagina*PAGINA_USUARIOS>=todos.length,
    usuarios:lote.map(u=>({id:u.id,email:u.email||null,raw_user_meta_data:(u.user_metadata??{}) as unknown as Record<string,unknown>,email_confirmed_at:u.email_confirmed_at||null,last_sign_in_at:u.last_sign_in_at||null,banned_until:u.banned_until||null,created_at:u.created_at})),
    identidades:lote.flatMap(u=>(u.identities??[]).filter(i=>i.provider==='google').map(i=>({sub:String(i.identity_data?.sub??i.id),user_id:u.id,email:i.identity_data?.email??null,created_at:i.created_at??u.created_at})))};
  },
  async archivos(){
   const lista:Archivo[]=[];
   for(const bucket of Object.keys(BUCKETS))for(const o of await listarR2(r2,`${bucket}/`))lista.push({bucket,ruta:o.key.slice(bucket.length+1),tipo:o.httpMetadata?.contentType??'',bytes:o.size,version:o.etag});
   // list() no devuelve el tipo salvo que se pida: se consulta donde falte.
   for(const a of lista)if(!a.tipo)a.tipo=(await r2.head(`${a.bucket}/${a.ruta}`))?.httpMetadata?.contentType??'';
   return lista;
  },
  descargar:null,
  async comprobar(){
   if(!await r2.head(CARPETA_RESTAURACION+MARCA_RESTAURACION))throw new Error('RESTAURACION_INCOMPLETA');
   await json('usuarios.json');
   // El respaldo escribe también las tablas vacías: deben estar todas.
   for(const tabla of Object.keys(tablas))await json(`tablas/${tabla}.json`);
  },
  async desconocidas(){return [];}
 };
}
