// Única vía de escritura: convierte valores, pone los de omisión, ejecuta disparadores y restricciones y traduce errores.
// Un error a mitad de una escritura deja cambios parciales: no lo capture, deje que objeto.ts deshaga la llamada completa.
// No revisa permisos (equivale a SECURITY DEFINER); eso lo hace consultas.ts para lo que llega del cliente.
// «donde» es SQL escrito en el código, con ? para cada valor. Nunca componga ahí datos recibidos.
import {aSql,deSql,normalizar} from './conversion';
import {disparar,type Evento} from './disparadores';
import {borrarDocumento,guardarPartes,leerDocumento,marca,partir} from './documentos';
import {cuentas} from './enganche';
import {tablas,type Fila,type Tabla} from './esquema';
import {adelantar} from './secuencias';
import {ErrorDatos,type Contexto,type Valor} from './tipos';

export interface Registro{rowid:number;fila:Fila;crudo:Record<string,Valor>}
export interface OpcionesEscritura{
 /** Importación: conserva números y fechas, sin disparadores ni revisiones que solo rigen para filas nuevas. */
 importar?:boolean;
 /** Comprobación de permisos sobre la fila final, después de los disparadores 'antes'. */
 comprobar?:(fila:Fila)=>void;
}
const definicion=(tabla:string):Tabla=>{if(!Object.hasOwn(tablas,tabla))throw new ErrorDatos('42P01',`relation "public.${tabla.slice(0,80)}" does not exist`);return tablas[tabla];};
const claveDocumento=(t:Tabla,fila:Fila)=>String(fila[t.clave[0]]);

/** Propiedad que se calcula al leerla por primera vez: el catálogo no se carga si nadie lo pide. */
function perezosa(fila:Fila,nombre:string,leer:()=>unknown){
 let valor:unknown,listo=false;
 Object.defineProperty(fila,nombre,{enumerable:true,configurable:true,get:()=>{if(!listo){valor=leer();listo=true;}return valor;},set:v=>{Object.defineProperty(fila,nombre,{enumerable:true,configurable:true,writable:true,value:v});}});
}
const intacta=(fila:Fila,nombre:string)=>Boolean(Object.getOwnPropertyDescriptor(fila,nombre)?.get);
/** Copia que conserva sin cargar los documentos pendientes. */
function copiar(fila:Fila){const copia:Fila={};for(const n of Object.keys(fila)){if(intacta(fila,n))perezosa(copia,n,()=>fila[n]);else copia[n]=fila[n];}return copia;}

/** Filas con su rowid. sufijo: order by / limit fijos del código. solo: columnas que se van a usar, si únicamente se lee. */
export function leerRegistros(ctx:Contexto,tabla:string,donde='1',parametros:Valor[]=[],sufijo='',solo?:string[]):Registro[]{
 const t=definicion(tabla),columnas=solo?[...new Set([...t.clave,...solo])]:Object.keys(t.columnas);
 return ctx.sql.exec<Record<string,Valor>>(`select rowid as _rowid,${[...columnas,...solo?[]:Object.keys(t.derivadas??{})].join(',')} from ${tabla} where ${donde} ${sufijo}`,...parametros).toArray().map(crudo=>{
  const fila:Fila={};
  for(const n of columnas){
   const c=t.columnas[n];
   if(c.enPartes&&crudo[n]!==null)perezosa(fila,n,()=>leerDocumento(ctx.sql,tabla,n,claveDocumento(t,fila)));
   else fila[n]=deSql(c.tipo,crudo[n]);
  }
  return {rowid:Number(crudo._rowid),fila,crudo};
 });
}
export const buscar=(ctx:Contexto,tabla:string,donde='1',...parametros:Valor[])=>leerRegistros(ctx,tabla,donde,parametros).map(r=>r.fila);
export const buscarUna=(ctx:Contexto,tabla:string,donde='1',...parametros:Valor[]):Fila|null=>leerRegistros(ctx,tabla,donde,parametros,'limit 1')[0]?.fila??null;

const existe=(ctx:Contexto,tabla:string,columna:string,valor:Valor)=>ctx.sql.exec(`select 1 as x from ${tabla} where ${columna}=? limit 1`,valor).toArray().length>0;
/** Convierte el error de SQLite en el que daría Postgres; lo desconocido sigue su curso y objeto.ts lo oculta. */
function traducir(ctx:Contexto,tabla:string,error:unknown,fila?:Record<string,Valor>):unknown{
 const texto=error instanceof Error?error.message:'',t=tablas[tabla];
 const unico=/UNIQUE constraint failed: ([\w., ]+)/.exec(texto);
 if(unico){
  const columnas=unico[1].split(',').map(x=>x.trim().split('.').pop()!);
  const nombre=Object.entries(t.unicos).find(([,c])=>c.length===columnas.length&&c.every(x=>columnas.includes(x)))?.[0]??(columnas[0]==='identificacion_clave'?'soporte_empresa_identificacion_unica':columnas[0]==='numero_serie_clave'?'soporte_equipo_serie_unica':`${tabla}_key`);
  return new ErrorDatos('23505',`duplicate key value violates unique constraint "${nombre}"`);
 }
 const revision=/CHECK constraint failed: (\w+)/.exec(texto);
 if(revision)return violaRevision(tabla,revision[1]);
 if(texto.includes('FOREIGN KEY constraint failed')){
  if(fila)for(const f of t.foraneas)if(f.tabla!=='auth.users'&&fila[f.columna]!==null&&!existe(ctx,f.tabla,f.referida,fila[f.columna]))return violaForanea(tabla,f.nombre);
  return new ErrorDatos('23503',`update or delete on table "${tabla}" violates foreign key constraint`);
 }
 return error;
}
const violaRevision=(tabla:string,nombre:string)=>new ErrorDatos('23514',`new row for relation "${tabla}" violates check constraint "${nombre}"`);
const violaForanea=(tabla:string,nombre:string)=>new ErrorDatos('23503',`insert or update on table "${tabla}" violates foreign key constraint "${nombre}"`);

/** Revisa y convierte la fila final. Los documentos sin cambios quedan fuera de «valores». */
function preparar(tabla:string,t:Tabla,fila:Fila,importar=false){
 const valores:Record<string,Valor>={},documentos:{columna:string;partes:string[]}[]=[];
 for(const [n,c] of Object.entries(t.columnas)){
  if(c.enPartes&&intacta(fila,n))continue;
  const v=aSql(c.tipo,fila[n]);
  if(v===null&&!c.nula)throw new ErrorDatos('23502',`null value in column "${n}" of relation "${tabla}" violates not-null constraint`);
  if(c.enPartes){const partes=v===null?[]:partir(v as string);documentos.push({columna:n,partes});valores[n]=v===null?null:marca(partes);}
  else valores[n]=v;
 }
 for(const r of t.revisiones??[])if(!(importar&&r.soloNuevas)&&!r.cumple(fila))throw violaRevision(tabla,r.nombre);
 for(const [n,derivar] of Object.entries(t.derivadas??{}))valores[n]=derivar(fila);
 return {valores,documentos};
}
function revisarUsuarios(ctx:Contexto,tabla:string,t:Tabla,valores:Record<string,Valor>,antes?:Record<string,Valor>){
 for(const f of t.foraneas)if(f.tabla==='auth.users'&&valores[f.columna]!==null&&valores[f.columna]!==antes?.[f.columna]&&!cuentas().existeUsuario(ctx,String(valores[f.columna])))throw violaForanea(tabla,f.nombre);
}
const desconocida=(tabla:string,columna:string)=>new ErrorDatos('42703',`column "${columna.slice(0,80)}" of relation "${tabla}" does not exist`);

/** Inserta varias filas como una sola sentencia. Con conflicto, omite las que ya existan y devuelve null en su lugar. */
export function insertarVarias(ctx:Contexto,tabla:string,filas:Fila[],{importar,comprobar}:OpcionesEscritura={},conflicto?:string[],alChocar?:(propuesta:Fila)=>Fila|null):(Fila|null)[]{
 const t=definicion(tabla),despues:Evento[]=[];
 if(conflicto&&!Object.values(t.unicos).some(u=>u.length===conflicto.length&&u.every(c=>conflicto.includes(c))))throw new ErrorDatos('42P10','there is no unique or exclusion constraint matching the ON CONFLICT specification');
 const resultado=filas.map(entrada=>{
  const nueva:Fila={};
  for(const n of Object.keys(entrada))if(!Object.hasOwn(t.columnas,n))throw desconocida(tabla,n);
  for(const [n,c] of Object.entries(t.columnas)){
   if(entrada[n]!==undefined){
    if(c.siempre&&!importar)throw new ErrorDatos('428C9',`cannot insert a non-DEFAULT value into column "${n}"`);
    nueva[n]=normalizar(c.tipo,entrada[n]);
    if(importar&&c.secuencia&&nueva[n]!==null)adelantar(ctx.sql,c.secuencia,Number(nueva[n]));
   }else nueva[n]=typeof c.defecto==='function'?c.defecto(ctx):c.defecto??null;
  }
  const evento:Evento={ctx,tabla,operacion:'insertar',nueva,vieja:{}};
  if(!importar)disparar('antes',evento);
  comprobar?.(nueva);
  const {valores,documentos}=preparar(tabla,t,nueva,importar),nombres=Object.keys(valores);
  let puesta:number;
  try{puesta=ctx.sql.exec(`insert into ${tabla}(${nombres.join(',')}) values(${nombres.map(()=>'?').join(',')})${conflicto?` on conflict(${conflicto.join(',')}) do nothing`:''} returning rowid as _rowid`,...Object.values(valores)).toArray().length;}
  catch(error){throw traducir(ctx,tabla,error,valores);}
  if(!puesta)return alChocar?alChocar(nueva):null;
  revisarUsuarios(ctx,tabla,t,valores);
  for(const d of documentos)guardarPartes(ctx.sql,tabla,d.columna,claveDocumento(t,nueva),d.partes);
  if(!importar)despues.push(evento);
  return nueva;
 });
 for(const e of despues)disparar('despues',e);
 return resultado;
}
export const insertar=(ctx:Contexto,tabla:string,fila:Fila,opciones?:OpcionesEscritura):Fila=>insertarVarias(ctx,tabla,[fila],opciones)[0]!;
/** insert ... on conflict(...) do nothing. Devuelve null si ya existía. */
export const insertarOIgnorar=(ctx:Contexto,tabla:string,fila:Fila,conflicto=definicion(tabla).clave)=>insertarVarias(ctx,tabla,[fila],{},conflicto)[0];
/** insert ... on conflict(...) do update set. cambios recibe la fila guardada y la propuesta (excluded); por omisión copia lo enviado. */
export function insertarOActualizar(ctx:Contexto,tabla:string,fila:Fila,conflicto=definicion(tabla).clave,cambios?:(guardada:Fila,propuesta:Fila)=>Fila):Fila{
 return insertarVarias(ctx,tabla,[fila],{},conflicto,propuesta=>{
  const [registro]=porClave(ctx,tabla,conflicto,propuesta);
  return actualizarRegistros(ctx,tabla,[registro],cambios?.(registro.fila,propuesta)??Object.fromEntries(Object.keys(fila).filter(c=>fila[c]!==undefined).map(c=>[c,propuesta[c]])))[0];
 })[0]!;
}
export const porClave=(ctx:Contexto,tabla:string,columnas:string[],fila:Fila)=>leerRegistros(ctx,tabla,columnas.map(c=>`${c}=?`).join(' and '),columnas.map(c=>aSql(definicion(tabla).columnas[c].tipo,fila[c])));

export function actualizarRegistros(ctx:Contexto,tabla:string,registros:Registro[],cambios:Fila|((vieja:Fila)=>Fila),{comprobar}:Pick<OpcionesEscritura,'comprobar'>={}):Fila[]{
 const t=definicion(tabla),despues:Evento[]=[];
 const resultado=registros.map(({rowid,fila:vieja,crudo})=>{
  const nueva=copiar(vieja),entrada=typeof cambios==='function'?cambios(vieja):cambios;
  for(const n of Object.keys(entrada)){
   if(!Object.hasOwn(t.columnas,n))throw desconocida(tabla,n);
   if(entrada[n]===undefined)continue;
   if(t.columnas[n].siempre)throw new ErrorDatos('428C9',`column "${n}" can only be updated to DEFAULT`);
   nueva[n]=normalizar(t.columnas[n].tipo,entrada[n]);
  }
  const evento:Evento={ctx,tabla,operacion:'actualizar',nueva,vieja};
  disparar('antes',evento);comprobar?.(nueva);
  const {valores,documentos}=preparar(tabla,t,nueva),distintas=Object.keys(valores).filter(n=>valores[n]!==crudo[n]);
  if(distintas.length)try{ctx.sql.exec(`update ${tabla} set ${distintas.map(n=>`${n}=?`).join(',')} where rowid=?`,...distintas.map(n=>valores[n]),rowid);}
  catch(error){throw traducir(ctx,tabla,error,valores);}
  revisarUsuarios(ctx,tabla,t,valores,crudo);
  for(const d of documentos)guardarPartes(ctx.sql,tabla,d.columna,claveDocumento(t,nueva),d.partes);
  despues.push(evento);
  return nueva;
 });
 for(const e of despues)disparar('despues',e);
 return resultado;
}
/** Devuelve las filas ya modificadas. */
export const actualizar=(ctx:Contexto,tabla:string,cambios:Fila|((vieja:Fila)=>Fila),donde:string,...parametros:Valor[])=>actualizarRegistros(ctx,tabla,leerRegistros(ctx,tabla,donde,parametros),cambios);

export function borrarRegistros(ctx:Contexto,tabla:string,registros:Registro[]):Fila[]{
 const t=definicion(tabla),despues:Evento[]=[];
 for(const {rowid,fila:vieja} of registros){
  const evento:Evento={ctx,tabla,operacion:'borrar',nueva:{},vieja};
  disparar('antes',evento);
  aplicarReferencias(ctx,tabla,vieja);
  // La fila devuelta conserva sus documentos aunque ya no estén guardados.
  for(const [n,c] of Object.entries(t.columnas))if(c.enPartes){void vieja[n];borrarDocumento(ctx.sql,tabla,n,claveDocumento(t,vieja));}
  try{ctx.sql.exec(`delete from ${tabla} where rowid=?`,rowid);}
  catch(error){
   if(!(error instanceof Error&&error.message.includes('FOREIGN KEY')))throw traducir(ctx,tabla,error);
   for(const [hija,d] of Object.entries(tablas))for(const f of d.foraneas)if(f.tabla===tabla&&!f.alBorrar&&existe(ctx,hija,f.columna,vieja[f.referida] as Valor))throw new ErrorDatos('23503',`update or delete on table "${tabla}" violates foreign key constraint "${f.nombre}" on table "${hija}"`);
   throw traducir(ctx,tabla,error);
  }
  despues.push(evento);
 }
 for(const e of despues)disparar('despues',e);
 return registros.map(r=>r.fila);
}
/** Devuelve las filas eliminadas. */
export const borrar=(ctx:Contexto,tabla:string,donde:string,...parametros:Valor[])=>borrarRegistros(ctx,tabla,leerRegistros(ctx,tabla,donde,parametros));
/** ON DELETE CASCADE / SET NULL en JavaScript, para que también corran los disparadores de las tablas hijas. */
function aplicarReferencias(ctx:Contexto,tabla:string,vieja:Fila){
 for(const [hija,d] of Object.entries(tablas))for(const f of d.foraneas){
  if(f.tabla!==tabla||!f.alBorrar)continue;
  const registros=leerRegistros(ctx,hija,`${f.columna}=?`,[vieja[f.referida] as Valor]);
  if(!registros.length)continue;
  if(f.alBorrar==='cascade')borrarRegistros(ctx,hija,registros);else actualizarRegistros(ctx,hija,registros,{[f.columna]:null});
 }
}
/** Lo que Postgres hace en public al borrar una fila de auth.users. */
export const alBorrarUsuario=(ctx:Contexto,id:string)=>aplicarReferencias(ctx,'auth.users',{id});
