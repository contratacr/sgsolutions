// Contrato común de la capa de datos. Ver docs/migracion-cloudflare.md.
export type Valor=string|number|null|ArrayBuffer|Uint8Array;
/** Subconjunto de SqlStorage de Durable Objects; en Node lo implementa datos/local.ts. */
export interface Sql{exec<T extends Record<string,unknown>=Record<string,unknown>>(consulta:string,...parametros:Valor[]):{toArray():T[];one():T;readonly rowsWritten:number}}
export type Identidad={rol:'anon'|'servicio'}|{rol:'usuario';usuarioId:string;sesionId:string;aal:'aal1'|'aal2'};
export interface Contexto{sql:Sql;identidad:Identidad;ahora:()=>Date}
/** Síncrona a propósito: cada llamada corre completa dentro de una transacción. */
export type Funcion=(ctx:Contexto,args:Record<string,unknown>)=>unknown;
export class ErrorDatos extends Error{constructor(public readonly code:string,message:string){super(message);this.name='ErrorDatos';}}
/** Formato único de fecha y hora: se compara como texto. */
export const fechaTexto=(fecha:Date)=>fecha.toISOString().replace('Z','000+00:00');
