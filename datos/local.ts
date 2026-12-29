// Adaptador de node:sqlite para pruebas y desarrollo local. No se incluye en el Worker.
import {DatabaseSync} from 'node:sqlite';
import type {Sql,Valor} from './tipos';
export function abrirLocal(ruta=':memory:'):{sql:Sql;transaccion<T>(accion:()=>T):T;cerrar():void}{
 const db=new DatabaseSync(ruta);
 db.exec('pragma foreign_keys=on');
 const sql:Sql={exec<T extends Record<string,unknown>>(consulta:string,...parametros:Valor[]){
  let filas:T[]=[],escritas=0;
  if(!parametros.length&&/;\s*\S/.test(consulta))db.exec(consulta);
  else{
   const antes=Number(db.prepare('select total_changes() n').get()!.n);
   filas=db.prepare(consulta).all(...parametros.map(p=>p instanceof ArrayBuffer?new Uint8Array(p):p)) as T[];
   escritas=Number(db.prepare('select total_changes() n').get()!.n)-antes;
  }
  return {toArray:()=>filas,one:()=>{if(filas.length!==1)throw new Error('Se esperaba una fila');return filas[0];},rowsWritten:escritas};
 }};
 return {sql,transaccion<T>(accion:()=>T){db.exec('begin immediate');try{const r=accion();db.exec('commit');return r;}catch(error){db.exec('rollback');throw error;}},cerrar:()=>db.close()};
}
