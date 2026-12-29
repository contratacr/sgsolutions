// Contrasta la fuente con BaseSG y R2: conteo y huella por fila y columna, cuentas, y tamaño y huella por archivo.
// El informe solo lleva tabla, llave abreviada y columna: nunca valores.
import {createHash} from 'node:crypto';
import {esBucket,listarR2,BUCKETS,type R2} from '../src/lib/datos/archivos';
import {jsonbTexto,normalizar} from './conversion';
import {tablas,type Fila} from './esquema';
import type {Fuente,Identidad,Usuario} from './fuentes';
import {ORDEN_TABLAS} from './operacion';
import {reescritor} from './urls';

export interface BaseRemota{operar(nombre:string,args?:unknown):Promise<unknown>|unknown}
export interface Diferencia{tabla:string;llave:string;columna:string}
export interface Informe{iguales:boolean;total:number;diferencias:Diferencia[];tablas:Record<string,{fuente:number;base:number}>;usuarios:{fuente:number;base:number};archivos:{fuente:number;base:number};sinReescribir:number}
const huella=(dato:string|Uint8Array)=>createHash('sha256').update(dato).digest('hex');
/** uuid: primeros ocho; número: entero; cualquier otro texto (correos, claves) se sustituye por su huella. */
export function abreviar(valor:unknown){
 const t=String(valor);
 return /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(t)?t.slice(0,8):/^\d{1,12}$/.test(t)?t:`#${huella(t).slice(0,8)}`;
}
const MAXIMO=200,PAGINA=500;

export async function comparar({base,fuente,r2,supabaseUrl,archivos='huella'}:{base:BaseRemota;fuente:Fuente;r2:R2;supabaseUrl?:string;archivos?:'huella'|'lista'}):Promise<Informe>{
 const informe:Informe={iguales:false,total:0,diferencias:[],tablas:{},usuarios:{fuente:0,base:0},archivos:{fuente:0,base:0},sinReescribir:0};
 const anotar=(tabla:string,llave:string,columna:string)=>{informe.total++;if(informe.diferencias.length<MAXIMO)informe.diferencias.push({tabla,llave,columna});};
 const {cambiar,cuenta}=reescritor(supabaseUrl);
 /** Huella de cada columna de una fila, con el valor en la forma en que se guarda. */
 const huellas=(tabla:string,fila:Fila,origen:boolean)=>Object.fromEntries(Object.entries(tablas[tabla].columnas).map(([c,{tipo}])=>{
  const v=normalizar(tipo,origen?cambiar(fila[c]):fila[c]);
  return [c,huella(v===null?'\0':tipo==='json'?jsonbTexto(v):String(v))];
 }));
 const clave=(tabla:string,fila:Fila)=>JSON.stringify(tablas[tabla].clave.map(c=>String(normalizar(tablas[tabla].columnas[c].tipo,fila[c]))));
 const corta=(k:string)=>(JSON.parse(k) as string[]).map(abreviar).join('/');

 for(const tabla of ORDEN_TABLAS){
  const origen=new Map<string,Record<string,string>>();let leidas=0;
  for(;;){
   const lote=await fuente.filas(tabla,leidas,PAGINA);leidas+=lote.length;
   for(const f of lote){
    const k=clave(tabla,f);
    if(origen.has(k))anotar(tabla,corta(k),'(repetida)');
    for(const c of Object.keys(f))if(!Object.hasOwn(tablas[tabla].columnas,c))anotar(tabla,corta(k),`${c} (columna desconocida)`);
    origen.set(k,huellas(tabla,f,true));
   }
   if(lote.length<PAGINA)break;
  }
  let desde:number|undefined,total=0;
  const esperadas=origen.size;
  for(;;){
   const {filas,siguiente}=await base.operar('exportar_filas',{tabla,despuesDe:desde}) as {filas:Fila[];siguiente:number|null};
   if(siguiente===null)break;
   desde=siguiente;total+=filas.length;
   for(const f of filas){
    const k=clave(tabla,f),esperada=origen.get(k);
    if(!esperada){anotar(tabla,corta(k),'(sobra en BaseSG)');continue;}
    const actual=huellas(tabla,f,false);
    for(const [c,h] of Object.entries(esperada))if(actual[c]!==h)anotar(tabla,corta(k),c);
    origen.delete(k);
   }
  }
  for(const k of origen.keys())anotar(tabla,corta(k),'(falta en BaseSG)');
  informe.tablas[tabla]={fuente:esperadas,base:total};
 }
 for(const t of await fuente.desconocidas())anotar(t,'-','(tabla desconocida con filas)');

 const fecha=(v:unknown)=>v?String(normalizar('fecha',v)):'';
 const resumen=(u:Usuario,ids:{sub:string}[])=>({email:u.email?.toLowerCase()??'',email_confirmed_at:fecha(u.email_confirmed_at),banned_until:fecha(u.banned_until),created_at:fecha(u.created_at),raw_user_meta_data:jsonbTexto(u.raw_user_meta_data??{}),google:ids.map(i=>i.sub).sort().join()});
 const cuentas=new Map<string,Record<string,string>>();
 for(let pagina=1;;pagina++){
  const {usuarios,identidades,fin}=await fuente.usuarios(pagina);
  for(const u of usuarios)cuentas.set(u.id,resumen(u,identidades.filter((i:Identidad)=>i.user_id===u.id)));
  if(fin)break;
 }
 informe.usuarios.fuente=cuentas.size;
 for(let despuesDe='';;){
  const lote=await base.operar('exportar_usuarios',{despuesDe}) as (Usuario&{identidades:{sub:string}[]})[];
  if(!lote.length)break;
  despuesDe=lote.at(-1)!.id;informe.usuarios.base+=lote.length;
  for(const u of lote){
   const esperada=cuentas.get(u.id);
   if(!esperada){anotar('auth_users',abreviar(u.id),'(sobra en BaseSG)');continue;}
   for(const [c,v] of Object.entries(resumen(u,u.identidades)))if((esperada as Record<string,string>)[c]!==v)anotar('auth_users',abreviar(u.id),c);
   cuentas.delete(u.id);
  }
 }
 for(const id of cuentas.keys())anotar('auth_users',abreviar(id),'(falta en BaseSG)');

 const origen=await fuente.archivos(),presentes=new Map<string,number>();
 for(const bucket of Object.keys(BUCKETS))for(const o of await listarR2(r2,`${bucket}/`))presentes.set(o.key,o.size);
 informe.archivos={fuente:origen.length,base:presentes.size};
 for(const a of origen){
  const k=`${a.bucket}/${a.ruta}`,donde=`archivos:${a.bucket}`;
  if(!esBucket(a.bucket)){anotar(donde,abreviar(a.ruta),'(bucket desconocido)');continue;}
  const bytes=presentes.get(k);presentes.delete(k);
  if(bytes===undefined){anotar(donde,abreviar(a.ruta),'(falta en R2)');continue;}
  if(a.bytes>=0&&bytes!==a.bytes){anotar(donde,abreviar(a.ruta),'tamaño');continue;}
  if(archivos==='huella'&&fuente.descargar){
   const objeto=await r2.get(k);
   if(!objeto||huella(new Uint8Array(await objeto.arrayBuffer()))!==huella(new Uint8Array(await fuente.descargar(a))))anotar(donde,abreviar(a.ruta),'huella');
  }
 }
 for(const k of presentes.keys())anotar(`archivos:${k.split('/')[0]}`,abreviar(k.slice(k.indexOf('/')+1)),'(sobra en R2)');
 informe.sinReescribir=cuenta.sinReescribir;
 informe.iguales=informe.total===0;
 return informe;
}
