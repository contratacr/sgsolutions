// Copia la fuente a BaseSG y R2 por lotes pequeños. Se puede cortar en cualquier punto y volver a llamar con el
// mismo id: el avance se guarda en la misma transacción que cada lote. Solo queda «lista» si la comparación final
// coincide (o si es un ensayo con permitirDiferencias); hasta entonces nadie puede leerla.
import {BUCKETS,esBucket,listarR2,type R2} from '../src/lib/datos/archivos';
import {abreviar,comparar,type BaseRemota,type Informe} from './comparar';
import type {Fila} from './esquema';
import type {Archivo,Fuente} from './fuentes';
import {ORDEN_TABLAS,type Estado} from './operacion';
import {reescritor} from './urls';

export interface OpcionesImportacion{
 base:BaseRemota;fuente:Fuente;r2:R2;id:string;supabaseUrl?:string;
 /** last_value de las secuencias de Postgres: la API no permite leerlos. */
 secuencias?:Record<string,number>;
 permitirDiferencias?:boolean;reemplazarActiva?:boolean;
 /** Pasos (lotes o archivos) antes de ceder hasta la próxima ejecución, para respetar los límites del Worker. */
 pasos?:number;
}
export type Resultado={resultado:'continua'}|{resultado:'rechazada';aviso:string;administradores:string[]}|{resultado:'lista'|'diferencias';informe:Informe;rechazados:{bucket:string;motivo:string}[];reescritas:number};
interface Avance{fase?:'cuentas'|'tablas'|'archivos'|'verificar';pagina?:number;tabla?:number;desde?:number;archivo?:number;rechazados?:{bucket:string;motivo:string}[];reescritas?:number}
const PAGINA=200,LOTE=3_000_000;
/** Trocea por tamaño para no pasar el límite de un mensaje RPC. */
function*trozos(filas:Fila[]){
 let lote:Fila[]=[],largo=0;
 for(const f of filas){const n=JSON.stringify(f).length;if(lote.length&&largo+n>LOTE){yield lote;lote=[];largo=0;}lote.push(f);largo+=n;}
 if(lote.length)yield lote;
}

export async function importar({base,fuente,r2,id,supabaseUrl,secuencias,permitirDiferencias,reemplazarActiva,pasos=400}:OpcionesImportacion):Promise<Resultado>{
 let estado=await base.operar('estado') as Estado;
 if(estado.fase!=='importando'||estado.id!==id){
  await fuente.comprobar?.();
  await base.operar('iniciar',{id,reemplazarActiva});
  estado={fase:'importando',id,avance:{}};
 }
 const avance:Avance={fase:'cuentas',pagina:1,tabla:0,desde:0,archivo:0,rechazados:[],reescritas:0,...estado.avance as Avance};
 let usados=0;const agotado=()=>++usados>=pasos;
 const {cambiar,cuenta}=reescritor(supabaseUrl),previas=avance.reescritas!;

 if(avance.fase==='cuentas'){
  if(secuencias)await base.operar('secuencias',{id,secuencias});
  for(;;){
   const {usuarios,identidades,fin}=await fuente.usuarios(avance.pagina!);
   Object.assign(avance,fin?{fase:'tablas'}:{pagina:avance.pagina!+1});
   await base.operar('cuentas',{id,usuarios,identidades,avance});
   if(fin)break;
   if(agotado())return {resultado:'continua'};
  }
 }
 if(avance.fase==='tablas'){
  while(avance.tabla!<ORDEN_TABLAS.length){
   const tabla=ORDEN_TABLAS[avance.tabla!],lote=await fuente.filas(tabla,avance.desde!,PAGINA);
   const filas=lote.map(f=>Object.fromEntries(Object.entries(f).map(([c,v])=>[c,cambiar(v)])));
   const siguiente:Avance=lote.length<PAGINA?{...avance,tabla:avance.tabla!+1,desde:0}:{...avance,desde:avance.desde!+lote.length};
   siguiente.reescritas=previas+cuenta.reescritas;
   // El avance se guarda con el último trozo: si se corta antes, la página se repite y lo ya puesto se omite.
   const partes=[...trozos(filas)];
   for(let i=0;i<partes.length;i++)await base.operar('filas',{id,tabla,filas:partes[i],avance:i===partes.length-1?siguiente:undefined});
   Object.assign(avance,siguiente);
   if(!partes.length)await base.operar('avanzar',{id,avance});
   if(agotado())return {resultado:'continua'};
  }
  avance.fase='archivos';await base.operar('avanzar',{id,avance});
 }
 if(avance.fase==='archivos'){
  const lista=(await fuente.archivos()).sort((a,b)=>`${a.bucket}/${a.ruta}`<`${b.bucket}/${b.ruta}`?-1:1);
  while(avance.archivo!<lista.length){
   const a=lista[avance.archivo!],motivo=await copiar(a);
   if(motivo)avance.rechazados!.push({bucket:a.bucket,motivo});
   else if(a.bucket==='soporte-privado')await base.operar('archivo_registrar',{bucket:a.bucket,ruta:a.ruta,bytes:a.bytes,tipo:a.tipo});
   avance.archivo!++;
   await base.operar('avanzar',{id,avance});
   if(avance.archivo!<lista.length&&agotado())return {resultado:'continua'};
  }
  // Lo que ya no existe en el origen se quita de R2: solo dentro de los tres buckets.
  if(fuente.descargar){
   const vigentes=new Set(lista.map(a=>`${a.bucket}/${a.ruta}`));
   for(const bucket of Object.keys(BUCKETS)){
    const sobran=(await listarR2(r2,`${bucket}/`)).map(o=>o.key).filter(k=>!vigentes.has(k));
    if(sobran.length)await r2.delete(sobran.slice(0,1000));
   }
  }
  avance.fase='verificar';await base.operar('avanzar',{id,avance});
 }
 // Un administrador sin correo confirmado no podría entrar: ni el ensayo lo da por bueno.
 const sinConfirmar=await base.operar('administradores_sin_confirmar') as string[];
 if(sinConfirmar.length)return {resultado:'rechazada',aviso:'ADMINISTRADOR_SIN_CORREO_CONFIRMADO: confirme esos correos en Supabase y repita la importación.',administradores:sinConfirmar.map(abreviar)};
 const informe=await comparar({base,fuente,r2,supabaseUrl,archivos:'lista'});
 const iguales=informe.iguales&&!avance.rechazados!.length;
 if(iguales||permitirDiferencias)await base.operar('terminar',{id,diferencias:informe.total});
 return {resultado:iguales?'lista':'diferencias',informe,rechazados:avance.rechazados!,reescritas:avance.reescritas!};

 /** Copia un archivo si falta o cambió. Devuelve el motivo si no se admite. */
 async function copiar(a:Archivo):Promise<string|null>{
  if(!esBucket(a.bucket))return 'BUCKET_DESCONOCIDO';
  const reglas=BUCKETS[a.bucket],llave=`${a.bucket}/${a.ruta}`;
  if(!(reglas.tipos as readonly string[]).includes(a.tipo))return 'TIPO';
  if(a.bytes>reglas.maximo)return 'TAMANO';
  if(!fuente.descargar)return null;
  const previo=await r2.head(llave);
  if(previo&&previo.customMetadata?.origen===a.version&&previo.size===a.bytes)return null;
  const datos=await fuente.descargar(a);
  if(datos.byteLength>reglas.maximo)return 'TAMANO';
  await r2.put(llave,datos,{httpMetadata:{contentType:a.tipo},customMetadata:{origen:a.version}});
  return null;
 }
}
