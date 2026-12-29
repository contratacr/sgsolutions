// Base en node:sqlite para desarrollo y pruebas. No la importe desde código que llegue al Worker.
import {aplicarMigraciones,migraciones} from '../../../datos/esquema';
import {abrirLocal} from '../../../datos/local';
import {consultar,llamar,type Base} from '../../../datos/motor';
import type {Transporte} from './cliente';
export function transporteLocal(ruta=':memory:',lista=migraciones,ahora=()=>new Date()):Transporte&{base:Base;cerrar():void}{
 const {cerrar,...local}=abrirLocal(ruta),base:Base={...local,ahora};
 base.transaccion(()=>aplicarMigraciones({sql:base.sql,ahora},lista));
 return {base,cerrar,consultar:async(c,i)=>structuredClone(consultar(base,c,i)),llamar:async(f,a,i)=>structuredClone(llamar(base,f,a,i))};
}
