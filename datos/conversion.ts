// Conversión de valores entre JavaScript y SQLite con las reglas y códigos de error de Postgres.
import {ErrorDatos,type Valor} from './tipos';
import type {Tipo} from './esquema';

const codificador=new TextEncoder();
const bytes=(texto:string)=>/^[\x00-\x7f]*$/.test(texto)?texto.length:codificador.encode(texto).length;
function compararBytes(a:string,b:string){
 const x=codificador.encode(a),y=codificador.encode(b);
 for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];
 return x.length-y.length;
}
/** Orden de claves de jsonb: primero por largo en bytes y luego por contenido. */
const ordenClaves=(a:string,b:string)=>bytes(a)-bytes(b)||(a===b?0:compararBytes(a,b));
const cadena=(texto:string)=>{if(texto.includes('\0'))throw new ErrorDatos('22P05','unsupported Unicode escape sequence');return JSON.stringify(texto);};
/** Texto canónico, como jsonb: dos valores iguales producen el mismo texto. separado imita jsonb::text. */
export function jsonbTexto(valor:unknown,separado=false):string{
 const coma=separado?', ':',',dosPuntos=separado?': ':':';
 const escribir=(v:unknown):string|undefined=>{
  if(v===null)return 'null';
  if(typeof v==='string')return cadena(v);
  if(typeof v==='number')return Number.isFinite(v)?String(Object.is(v,-0)?0:v):'null';
  if(typeof v==='boolean')return v?'true':'false';
  if(typeof v!=='object')return undefined;
  if('toJSON' in v&&typeof v.toJSON==='function')return escribir(v.toJSON());
  if(Array.isArray(v))return `[${v.map(x=>escribir(x)??'null').join(coma)}]`;
  const partes:string[]=[];
  for(const clave of Object.keys(v).sort(ordenClaves)){const texto=escribir((v as Record<string,unknown>)[clave]);if(texto!==undefined)partes.push(cadena(clave)+dosPuntos+texto);}
  return `{${partes.join(coma)}}`;
 };
 return escribir(valor)??'null';
}
/** IS DISTINCT FROM: compara valores ya convertidos; el JSON por contenido, no por referencia. */
export const distinto=(a:unknown,b:unknown)=>{
 const x=a??null,y=b??null;if(x===y)return false;
 return typeof x==='object'&&typeof y==='object'&&x&&y?jsonbTexto(x)!==jsonbTexto(y):true;
};
/** Fecha YYYY-MM-DD en Costa Rica (UTC-6 todo el año). */
export const hoyCostaRica=(fecha:Date)=>new Date(fecha.getTime()-6*3600000).toISOString().slice(0,10);

const nombres:Record<Tipo,string>={uuid:'uuid',texto:'text',entero:'integer',grande:'bigint',numerico:'numeric',dinero:'numeric',booleano:'boolean',json:'jsonb',fecha:'timestamp with time zone',dia:'date',rol:'enum rol_equipo'};
const invalido=(tipo:Tipo,valor:unknown,code='22P02')=>new ErrorDatos(code,`invalid input ${tipo==='rol'?'value':'syntax'} for ${tipo==='rol'?'':'type '}${nombres[tipo]}: "${String(typeof valor==='object'?JSON.stringify(valor):valor).slice(0,100)}"`);
function diaTexto(anio:string,mes:string,dia:string,original:string){
 const texto=`${anio}-${mes}-${dia}`,fecha=new Date(`${texto}T00:00:00.000Z`);
 if(anio==='0000'||Number.isNaN(fecha.getTime())||fecha.toISOString().slice(0,10)!==texto)throw new ErrorDatos('22008',`date/time field value out of range: "${original.slice(0,100)}"`);
 return texto;
}
/** Formato único YYYY-MM-DDTHH:MM:SS.ffffff+00:00; conserva los microsegundos recibidos. */
export function normalizarFecha(valor:unknown){
 const original=valor instanceof Date?valor.toISOString():String(valor).trim();
 const p=/^(\d{4})-(\d\d)-(\d\d)(?:[Tt ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?\s*([Zz]|[+-]\d\d(?::?\d\d)?)?)?$/.exec(original);
 if(!p)throw invalido('fecha',original,'22007');
 const base=diaTexto(p[1],p[2],p[3],original),[h,m,s]=[p[4],p[5],p[6]].map(x=>Number(x??0));
 if(h>23||m>59||s>59)throw new ErrorDatos('22008',`date/time field value out of range: "${original.slice(0,100)}"`);
 const micros=Math.round(Number(`0.${p[7]??0}`)*1e6),zona=p[8]&&!/z/i.test(p[8])?p[8]:null;
 const minutos=zona?(zona[0]==='-'?-1:1)*(Number(zona.slice(1,3))*60+Number(zona.slice(3).replace(':','')||0)):0;
 const fecha=new Date(Date.parse(`${base}T00:00:00.000Z`)+(h*3600+m*60+s)*1000-minutos*60000+Math.floor(micros/1000));
 if(fecha.getTime()<Date.parse('0001-01-01T00:00:00Z')||fecha.getTime()>=Date.parse('+010000-01-01T00:00:00Z'))throw new ErrorDatos('22008',`timestamp out of range: "${original.slice(0,100)}"`);
 return fecha.toISOString().replace('Z',`${String(micros%1000).padStart(3,'0')}+00:00`);
}
function numero(tipo:Tipo,valor:unknown){
 const texto=typeof valor==='string'?valor.trim():typeof valor==='number'?String(valor):'';
 if(!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(texto))throw invalido(tipo,valor);
 return Number(texto);
}
/** Redondeo decimal de numeric(12,2): la mitad se aleja de cero, sin arrastrar el error binario. */
function redondear(valor:number){const [m,e='0']=String(Math.abs(valor)).split('e');return Math.sign(valor)*Number(`${Math.round(Number(`${m}e${Number(e)+2}`))}e-2`)||0;}
/** Deja el valor como lo devolvería una lectura. El JSON se conserva tal cual. */
export function normalizar(tipo:Tipo,valor:unknown):unknown{
 if(valor===null||valor===undefined)return null;
 switch(tipo){
  case 'json':return valor;
  case 'uuid':{const h=String(valor).trim().replace(/^\{(.*)\}$/,'$1').replace(/-/g,'').toLowerCase();if(!/^[0-9a-f]{32}$/.test(h))throw invalido(tipo,valor);return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;}
  case 'texto':{const t=typeof valor==='object'?jsonbTexto(valor):String(valor);if(t.includes('\0'))throw new ErrorDatos('22P05','unsupported Unicode escape sequence');return t;}
  case 'rol':if(valor!=='administrador'&&valor!=='comercial')throw invalido(tipo,valor);return valor;
  case 'booleano':{if(typeof valor==='boolean')return valor;const t=String(valor).trim().toLowerCase();if(['true','t','yes','y','on','1'].includes(t))return true;if(['false','f','no','n','off','0'].includes(t))return false;throw invalido(tipo,valor);}
  case 'entero':case 'grande':{
   const v=numero(tipo,valor);if(!Number.isInteger(v)||typeof valor==='string'&&!/^\s*[+-]?\d+\s*$/.test(valor))throw invalido(tipo,valor);
   if(tipo==='entero'?v>2147483647||v< -2147483648:!Number.isSafeInteger(v))throw new ErrorDatos('22003',`value "${String(valor).slice(0,40)}" is out of range for type ${nombres[tipo]}`);
   return v||0;}
  case 'numerico':return numero(tipo,valor);
  case 'dinero':{const v=redondear(numero(tipo,valor));if(Math.abs(v)>=1e10)throw new ErrorDatos('22003','numeric field overflow');return v;}
  case 'fecha':return normalizarFecha(valor);
  case 'dia':{const t=valor instanceof Date?valor.toISOString():String(valor).trim(),p=/^(\d{4})-(\d\d)-(\d\d)(?:[Tt ].*)?$/.exec(t);if(!p)throw invalido(tipo,valor,'22007');return diaTexto(p[1],p[2],p[3],t);}
 }
}
export function aSql(tipo:Tipo,valor:unknown):Valor{
 const v=normalizar(tipo,valor);
 if(v===null)return null;
 return tipo==='json'?jsonbTexto(v):typeof v==='boolean'?Number(v):v as string|number;
}
export function deSql(tipo:Tipo,valor:unknown):unknown{
 if(valor===null||valor===undefined)return null;
 return tipo==='booleano'?Boolean(valor):tipo==='json'?JSON.parse(valor as string):valor;
}
