// Operadores de jsonb con la semántica de Postgres para valores que ya vienen de JSON.parse.
import {jsonbTexto} from '../conversion';
import {ErrorDatos} from '../tipos';
type Objeto=Record<string,unknown>;
export const esObjeto=(v:unknown):v is Objeto=>typeof v==='object'&&v!==null&&!Array.isArray(v);
/** v->clave; undefined equivale a NULL de SQL y null al null de JSON. */
export const campo=(v:unknown,clave:string):unknown=>esObjeto(v)&&Object.hasOwn(v,clave)?v[clave]:undefined;
/** v->>clave */
export function texto(v:unknown,clave:string):string|null{
 const x=campo(v,clave);
 return x===undefined||x===null?null:typeof x==='object'?jsonbTexto(x,true):String(x);
}
/** jsonb_array_elements(v) */
export function elementos(v:unknown):unknown[]{
 if(v===undefined)return [];
 if(Array.isArray(v))return v;
 throw new ErrorDatos('22023',`cannot extract elements from ${esObjeto(v)?'an object':'a scalar'}`);
}
/** v ? clave */
export const contiene=(v:unknown,clave:string)=>Array.isArray(v)?v.includes(clave):v===clave||campo(v,clave)!==undefined;
/** btrim(x): solo espacios. */
export const recortar=(x:string)=>x.replace(/^ +| +$/g,'');
