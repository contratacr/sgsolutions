// Numeración que nunca reutiliza un número entregado, aunque se borre su fila.
import type {Sql} from './tipos';
export function siguiente(sql:Sql,nombre:string){
 return Number(sql.exec<{ultimo:number}>('insert into _sg_secuencias(nombre,ultimo) values(?,1) on conflict(nombre) do update set ultimo=ultimo+1 returning ultimo',nombre).one().ultimo);
}
/** Para importar: deja la secuencia en ese número si va atrasada. Nunca retrocede. */
export function adelantar(sql:Sql,nombre:string,numero:number){
 sql.exec('insert into _sg_secuencias(nombre,ultimo) values(?,?) on conflict(nombre) do update set ultimo=max(ultimo,excluded.ultimo)',nombre,numero);
}
