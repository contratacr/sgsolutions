// JSON grande por partes: una fila de SQLite en Durable Objects admite 2 MB y el catálogo privado pesa unos 3 MB.
// La columna guarda {"$partes":n}; el texto vive en _sg_partes. escritura.ts y consultas.ts lo resuelven solos;
// solo quien lea esas columnas con SQL directo debe usar leerDocumento.
import type {Sql} from './tipos';
/** Tres bytes por unidad en el peor caso: 1,8 MB por parte. */
const TAMANO=600_000;
export function partir(texto:string){
 const partes:string[]=[];
 for(let i=0;i<texto.length;){
  let fin=Math.min(i+TAMANO,texto.length);
  // No separar un par sustituto: cada parte se guarda como UTF-8 independiente.
  if(fin<texto.length&&/[\ud800-\udbff]/.test(texto[fin-1]))fin--;
  partes.push(texto.slice(i,fin));i=fin;
 }
 return partes;
}
export const marca=(partes:string[])=>`{"$partes":${partes.length}}`;
export function guardarPartes(sql:Sql,tabla:string,columna:string,clave:string,partes:string[]){
 borrarDocumento(sql,tabla,columna,clave);
 partes.forEach((texto,indice)=>sql.exec('insert into _sg_partes(tabla,columna,clave,indice,texto) values(?,?,?,?,?)',tabla,columna,clave,indice,texto));
}
export function borrarDocumento(sql:Sql,tabla:string,columna:string,clave:string){
 sql.exec('delete from _sg_partes where tabla=? and columna=? and clave=?',tabla,columna,clave);
}
/** Documento completo ya interpretado, o null si no existe. */
export function leerDocumento(sql:Sql,tabla:string,columna:string,clave:string|number=1):unknown{
 const partes=sql.exec<{texto:string}>('select texto from _sg_partes where tabla=? and columna=? and clave=? order by indice',tabla,columna,String(clave)).toArray();
 return partes.length?JSON.parse(partes.map(p=>p.texto).join('')):null;
}
