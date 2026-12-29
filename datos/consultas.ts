// Ejecuta las consultas serializadas que arma src/lib/datos/cliente.ts, con el resultado y los códigos de PostgREST.
// Los identificadores se validan contra esquema.ts y todo valor viaja como parámetro enlazado.
import {aSql,jsonbTexto} from './conversion';
import {actualizarRegistros,borrarRegistros,insertarVarias,leerRegistros,porClave} from './escritura';
import {existeColumna,existeTabla,tablas,type Fila} from './esquema';
import {autorizar} from './permisos';
import {ErrorDatos,type Contexto,type Valor} from './tipos';

export type Operador='eq'|'neq'|'gt'|'gte'|'lt'|'lte'|'is'|'in'|'like'|'ilike';
export type Filtro={columna:string;operador:Operador;valor:unknown;negado?:boolean}|{o:string};
export interface Consulta{
 tabla:string;accion:'select'|'insert'|'update'|'upsert'|'delete';
 /** En una escritura, pedir columnas equivale a .select() (returning). */
 columnas?:string;filtros?:Filtro[];orden?:{columna:string;ascendente:boolean;nulosPrimero?:boolean}[];
 limite?:number;desde?:number;contar?:boolean;soloConteo?:boolean;
 /** single exige una fila y deshace la escritura si no la hay; maybeSingle admite ninguna. */
 una?:'single'|'maybeSingle';
 filas?:Fila|Fila[];enConflicto?:string;ignorarDuplicados?:boolean;
}
export interface Salida{data:unknown;count?:number|null;error?:ErrorDatos}
/** max_rows de supabase/config.toml. */
const MAXIMO=1000;
const comparadores:Partial<Record<Operador,string>>={eq:'=',neq:'<>',gt:'>',gte:'>=',lt:'<',lte:'<='};
const noAdmitida=(detalle:string)=>new ErrorDatos('PGRST100',`Consulta no admitida: ${detalle.slice(0,100)}`);

interface Ruta{columna:string;pasos:string[];texto:boolean}
/** columna, columna->clave o columna->>clave. */
function leerRuta(tabla:string,texto:string):Ruta{
 const p=/^(\w+)((?:->>?\w+)*)$/.exec(texto.trim());
 if(!p)throw noAdmitida(texto);
 if(!existeColumna(tabla,p[1]))throw new ErrorDatos('42703',`column ${tabla}.${p[1].slice(0,80)} does not exist`);
 const pasos=[...p[2].matchAll(/->>?(\w+)/g)].map(x=>x[1]);
 if(pasos.length&&tablas[tabla].columnas[p[1]].tipo!=='json')throw new ErrorDatos('42883',`operator does not exist: ${p[1]} ->`);
 if(/->>\w+->/.test(p[2]))throw noAdmitida(texto);
 return {columna:p[1],pasos,texto:p[2].includes('->>')};
}
interface Elegida extends Ruta{nombre:string}
function leerColumnas(tabla:string,texto='*'):Elegida[]{
 return texto.replace(/\s+/g,'').split(',').flatMap((parte):Elegida[]=>{
  if(parte==='*'||parte==='')return Object.keys(tablas[tabla].columnas).map(columna=>({columna,pasos:[],texto:false,nombre:columna}));
  if(/[()]/.test(parte))throw new ErrorDatos('PGRST200',`Could not find a relationship between '${tabla}' and '${parte.replace(/[(].*/,'').slice(0,80)}' in the schema cache`);
  if(parte.includes('::'))throw noAdmitida(parte);
  const [,alias,origen]=/^(?:(\w+):)?(.+)$/.exec(parte)??[],ruta=leerRuta(tabla,origen??parte);
  return [{...ruta,nombre:alias??ruta.pasos.at(-1)??ruta.columna}];
 });
}
function valorDe(fila:Fila,{columna,pasos,texto}:Ruta){
 let v=fila[columna];
 for(const paso of pasos)v=v&&typeof v==='object'?Array.isArray(v)?/^\d+$/.test(paso)?v[Number(paso)]:undefined:Object.hasOwn(v,paso)?(v as Fila)[paso]:undefined:undefined;
 v??=null;
 return texto&&v!==null?typeof v==='object'?jsonbTexto(v,true):String(v):v;
}
const proyectar=(filas:Fila[],elegidas:Elegida[])=>filas.map(f=>Object.fromEntries(elegidas.map(e=>[e.nombre,valorDe(f,e)])));

const interpretar=(texto:string):unknown=>{try{return JSON.parse(texto);}catch{throw new ErrorDatos('22P02','invalid input syntax for type json');}};
interface Condicion{sql:string;parametros:Valor[]}
function patron(valor:unknown,sinMayusculas:boolean){
 let fuente='';const texto=String(valor);
 for(let i=0;i<texto.length;i++){
  let x=texto[i];
  if(x==='%'||x==='*'){fuente+='[\\s\\S]*';continue;}
  if(x==='_'){fuente+='[\\s\\S]';continue;}
  if(x==='\\'&&i+1<texto.length)x=texto[++i];
  fuente+=x.replace(/[\\^$.*+?()[\]{}|/]/g,'\\$&');
 }
 return new RegExp(`^${fuente}$`,sinMayusculas?'iu':'u');
}
function condicion(ctx:Contexto,tabla:string,filtro:Filtro):Condicion{
 if('o' in filtro){const grupo=separar(filtro.o).map(p=>logica(ctx,tabla,p));return unir(grupo,' or ');}
 const {columna,pasos,texto}=leerRuta(tabla,filtro.columna),definicion=tablas[tabla].columnas[columna],{operador,valor}=filtro;
 let sql=columna,tipo=definicion.tipo;const previos:Valor[]=[];
 if(definicion.enPartes&&operador!=='is'||pasos.length&&(definicion.enPartes||!texto))throw noAdmitida(filtro.columna);
 if(pasos.length){
  const ruta='$'+pasos.map(p=>/^\d+$/.test(p)?`[${p}]`:`."${p}"`).join('');
  sql=`(case json_type(${columna},?) when 'true' then 'true' when 'false' then 'false' else cast(json_extract(${columna},?) as text) end)`;
  previos.push(ruta,ruta);tipo='texto';
 }
 let final:Condicion;
 const comparador=Object.hasOwn(comparadores,operador)?comparadores[operador]:undefined;
 if(comparador){
  if(tipo==='json'&&operador!=='eq'&&operador!=='neq')throw noAdmitida(operador);
  final={sql:`${sql}${comparador}?`,parametros:[...previos,aSql(tipo,valor===null?'null':tipo==='json'&&typeof valor==='string'?interpretar(valor):valor)]};
 }else if(operador==='is'){
  const v=valor===null||valor==='null'?null:valor===true||valor==='true'?1:valor===false||valor==='false'?0:undefined;
  if(v===undefined||v!==null&&tipo!=='booleano')throw noAdmitida('is');
  final={sql:`${sql} is ?`,parametros:[...previos,v]};
 }else if(operador==='in'){
  if(!Array.isArray(valor))throw noAdmitida('in');
  // Un solo parámetro: Durable Objects admite 100 por consulta.
  final={sql:`${sql} in(select value from json_each(?))`,parametros:[...previos,JSON.stringify(valor.map(v=>aSql(tipo,v)))]};
 }else if(operador==='like'||operador==='ilike'){
  if(tipo!=='texto')throw new ErrorDatos('42883',`operator does not exist: ${columna} ~~`);
  // El LIKE de SQLite solo iguala mayúsculas ASCII y Durable Objects limita el patrón a 50 bytes.
  const busca=patron(valor,operador==='ilike');
  const valores=ctx.sql.exec<{v:string|null}>(`select distinct ${sql} as v from ${tabla} where v is not null`,...previos).toArray().flatMap(({v})=>v!==null&&busca.test(v)?[v]:[]);
  final={sql:`${sql} in(select value from json_each(?))`,parametros:[...previos,JSON.stringify(valores)]};
  if(filtro.negado)final={sql:`(${sql} is null or ${final.sql})`,parametros:[...previos,...final.parametros]};
 }else throw noAdmitida(String(operador));
 return filtro.negado?{sql:`not(${final.sql})`,parametros:final.parametros}:final;
}
const unir=(partes:Condicion[],enlace:string):Condicion=>partes.length?{sql:`(${partes.map(p=>p.sql).join(enlace)})`,parametros:partes.flatMap(p=>p.parametros)}:{sql:'1',parametros:[]};
/** Divide por comas fuera de paréntesis y comillas. */
function separar(texto:string){
 const partes:string[]=[];let nivel=0,comillas=false,actual='';
 for(let i=0;i<texto.length;i++){
  const x=texto[i];
  if(comillas){if(x==='\\'&&i+1<texto.length){actual+=x+texto[++i];continue;}if(x==='"')comillas=false;}
  else if(x==='"')comillas=true;else if(x==='(')nivel++;else if(x===')'){if(--nivel<0)throw noAdmitida('or');}
  else if(x===','&&!nivel){partes.push(actual);actual='';continue;}
  actual+=x;
 }
 if(nivel||comillas)throw noAdmitida('or');
 return [...partes,actual].map(p=>p.trim());
}
const sinComillas=(texto:string)=>/^".*"$/s.test(texto)?texto.slice(1,-1).replace(/\\(.)/gs,'$1'):texto;
/** Una condición de .or(): columna.op.valor, columna.not.op.valor, and(...), or(...), not.and(...). */
function logica(ctx:Contexto,tabla:string,texto:string):Condicion{
 const grupo=/^(not\.)?(and|or)\((.*)\)$/s.exec(texto);
 if(grupo){const c=unir(separar(grupo[3]).map(p=>logica(ctx,tabla,p)),` ${grupo[2]} `);return grupo[1]?{...c,sql:`not${c.sql}`}:c;}
 const p=/^([\w>-]+)\.(not\.)?(\w+)\.(.*)$/s.exec(texto);
 if(!p)throw noAdmitida(texto);
 let valor:unknown=sinComillas(p[4]);
 if(p[3]==='in'){if(!/^\(.*\)$/s.test(p[4]))throw noAdmitida(texto);const lista=p[4].slice(1,-1);valor=lista?separar(lista).map(sinComillas):[];}
 return condicion(ctx,tabla,{columna:p[1],operador:p[3] as Operador,valor,negado:Boolean(p[2])});
}

const colador=new Intl.Collator('en-US');
/** Orden de Supabase (en_US.UTF-8) para texto; el de SQLite pone las mayúsculas y las tildes aparte. */
const compararTexto=(a:string,b:string)=>colador.compare(a,b)||(a<b?-1:a>b?1:0);
function ordenar(consulta:Consulta){
 return (consulta.orden??[]).map(o=>{
  if(!existeColumna(consulta.tabla,o.columna))throw o.columna.includes('->')?noAdmitida('orden'):new ErrorDatos('42703',`column ${consulta.tabla}.${o.columna.slice(0,80)} does not exist`);
  const {tipo,nula}=tablas[consulta.tabla].columnas[o.columna];
  if(tipo==='json')throw noAdmitida('orden');
  return {columna:o.columna,tipo,nula,signo:o.ascendente?1:-1,nulosPrimero:o.nulosPrimero??!o.ascendente};
 });
}
function seleccionar(ctx:Contexto,consulta:Consulta):Salida{
 const {tabla}=consulta,elegidas=leerColumnas(tabla,consulta.columnas),orden=ordenar(consulta),permiso=autorizar(ctx,tabla,'select');
 const filtro=unir([{sql:permiso.donde,parametros:permiso.parametros},...(consulta.filtros??[]).map(f=>condicion(ctx,tabla,f))],' and ');
 const entero=(v:unknown,omision:number)=>{if(v===undefined||v===null)return omision;if(!Number.isSafeInteger(v)||Number(v)<0)throw noAdmitida('límite');return Number(v);};
 const limite=Math.min(entero(consulta.limite,MAXIMO),MAXIMO),desde=entero(consulta.desde,0);
 const count=consulta.contar?Number(ctx.sql.exec<{n:number}>(`select count(*) as n from ${tabla} where ${filtro.sql}`,...filtro.parametros).one().n):null;
 if(count!==null&&desde>count)throw new ErrorDatos('PGRST103','Requested range not satisfiable');
 if(consulta.soloConteo)return {data:null,count};
 const necesarias=[...elegidas,...orden].map(e=>e.columna);
 let filas:Fila[];
 if(orden.some(o=>o.tipo==='texto')){
  filas=leerRegistros(ctx,tabla,filtro.sql,filtro.parametros,'',necesarias).map(r=>r.fila).sort((a,b)=>{
   for(const o of orden){
    const x=a[o.columna] as string|number|null,y=b[o.columna] as string|number|null;if(x===y)continue;
    if(x===null||y===null)return (x===null)===o.nulosPrimero?-1:1;
    return o.signo*(o.tipo==='texto'?compararTexto(String(x),String(y)):x<y?-1:1);
   }
   return 0;
  }).slice(desde,desde+limite);
 }else{
  const clausula=orden.map(o=>`${o.columna}${o.signo<0?' desc':''}${o.nula?` nulls ${o.nulosPrimero?'first':'last'}`:''}`).join(',');
  filas=leerRegistros(ctx,tabla,filtro.sql,[...filtro.parametros,limite,desde],`${clausula?`order by ${clausula} `:''}limit ? offset ?`,necesarias).map(r=>r.fila);
 }
 return {data:proyectar(filas,elegidas),count};
}
/** Un lote usa la unión de columnas: la que falte en una fila va nula, como en PostgREST. */
function lote(tabla:string,filas:Consulta['filas']):Fila[]{
 const varias=Array.isArray(filas),lista=varias?filas:[filas];
 if(!lista.every(f=>f&&typeof f==='object'&&!Array.isArray(f)))throw noAdmitida('filas');
 const columnas=[...new Set(lista.flatMap(f=>Object.keys(f as Fila)))];
 for(const c of columnas)if(!existeColumna(tabla,c))throw new ErrorDatos('PGRST204',`Could not find the '${c.slice(0,80)}' column of '${tabla}' in the schema cache`);
 return lista.map(f=>varias?Object.fromEntries(columnas.map(c=>[c,(f as Fila)[c]??null])):f as Fila);
}
function escribir(ctx:Contexto,consulta:Consulta):Salida{
 const {tabla,accion}=consulta,elegidas=consulta.columnas===undefined?null:leerColumnas(tabla,consulta.columnas);
 let filas:Fila[];
 if(accion==='insert'||accion==='upsert'){
  const entradas=lote(tabla,consulta.filas),alta=autorizar(ctx,tabla,'insert'),lectura=elegidas||accion==='upsert'?autorizar(ctx,tabla,'select'):null;
  const comprobar=(f:Fila)=>{alta.exigir(f);lectura?.exigir(f);};
  if(accion==='insert')filas=insertarVarias(ctx,tabla,entradas,{comprobar}) as Fila[];
  else{
   const conflicto=consulta.enConflicto?consulta.enConflicto.split(',').map(c=>leerRuta(tabla,c).columna):tablas[tabla].clave;
   if(consulta.ignorarDuplicados)filas=insertarVarias(ctx,tabla,entradas,{comprobar},conflicto).filter(f=>f!==null);
   else{
    const cambio=autorizar(ctx,tabla,'update'),tocadas=new Set<string>();
    const unaVez=(f:Fila)=>{const clave=JSON.stringify(conflicto.map(c=>f[c]));if(tocadas.has(clave))throw new ErrorDatos('21000','ON CONFLICT DO UPDATE command cannot affect row a second time');tocadas.add(clave);};
    filas=insertarVarias(ctx,tabla,entradas,{comprobar:f=>{comprobar(f);unaVez(f);}},conflicto,propuesta=>{
     const registros=porClave(ctx,tabla,conflicto,propuesta);
     for(const r of registros)cambio.exigir(r.fila);
     return actualizarRegistros(ctx,tabla,registros,Object.fromEntries(Object.keys(entradas[0]).map(c=>[c,propuesta[c]])),{comprobar:cambio.exigir})[0];
    }) as Fila[];
   }
  }
 }else{
  const cambios=accion==='update'?lote(tabla,consulta.filas)[0]:null;
  if(Array.isArray(consulta.filas))throw noAdmitida('filas');
  const permiso=autorizar(ctx,tabla,accion),lectura=autorizar(ctx,tabla,'select');
  // Igual que pg-safeupdate en Supabase: nunca una tabla completa por olvidar el filtro.
  if(!consulta.filtros?.length)throw new ErrorDatos('21000',`${accion.toUpperCase()} requires a WHERE clause`);
  const filtro=unir([{sql:permiso.donde,parametros:permiso.parametros},{sql:lectura.donde,parametros:lectura.parametros},...consulta.filtros.map(f=>condicion(ctx,tabla,f))],' and ');
  const registros=leerRegistros(ctx,tabla,filtro.sql,filtro.parametros);
  filas=!cambios?borrarRegistros(ctx,tabla,registros):Object.keys(cambios).length?actualizarRegistros(ctx,tabla,registros,cambios,{comprobar:permiso.exigir}):[];
 }
 return {data:elegidas?proyectar(filas,elegidas):null,count:consulta.contar?filas.length:null};
}
export function ejecutarConsulta(ctx:Contexto,consulta:Consulta):Salida{
 if(typeof consulta?.tabla!=='string'||!existeTabla(consulta.tabla))throw new ErrorDatos('PGRST205',`Could not find the table 'public.${String(consulta?.tabla).slice(0,80)}' in the schema cache`);
 if(!['select','insert','update','upsert','delete'].includes(consulta.accion))throw noAdmitida(String(consulta.accion));
 const salida=consulta.accion==='select'?seleccionar(ctx,consulta):escribir(ctx,consulta);
 if(!consulta.una||!Array.isArray(salida.data))return salida;
 const filas=salida.data;
 if(filas.length===1)return {...salida,data:filas[0]};
 if(consulta.una==='single')throw new ErrorDatos('PGRST116','Cannot coerce the result to a single JSON object');
 // supabase-js detecta el exceso en el cliente: la escritura ya quedó hecha.
 return filas.length?{data:null,error:new ErrorDatos('PGRST116','JSON object requested, multiple (or no) rows returned')}:{...salida,data:null};
}
