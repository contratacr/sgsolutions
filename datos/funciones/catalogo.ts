// Publicación del catálogo y del contenido editable: privado y público cambian juntos y con control de revisión.
import {cuentas} from '../enganche';
import {actualizarRegistros,insertar,leerRegistros} from '../escritura';
import type {Fila} from '../esquema';
import type {Contexto} from '../tipos';
import {definirFuncion} from './index';
import {falla} from './inventario';
import {campo} from './json';

export const esServicio=(ctx:Contexto)=>ctx.identidad.rol==='servicio';
export function exigirAdministrador(ctx:Contexto){if(!cuentas().esAdministradorActivo(ctx))throw falla('SIN_PERMISO');}
/** Alta o cambio de la fila única id=1, sin serializar dos veces el documento como haría un upsert. */
export function guardarUnica(ctx:Contexto,tabla:string,cambios:Fila){
 const [registro]=leerRegistros(ctx,tabla,'id=1');
 if(registro)actualizarRegistros(ctx,tabla,[registro],cambios);else insertar(ctx,tabla,{id:1,...cambios});
}
/** Devuelve la revisión nueva. Igual que en Postgres, una revisión esperada nula no se compara. */
export function publicar(ctx:Contexto,prefijo:'catalogo'|'contenido',privado:unknown,visible:unknown,esperada:unknown){
 const actual=ctx.sql.exec<{revision:number}>(`select revision from ${prefijo}_privado where id=1`).toArray()[0]?.revision??0;
 if(esperada!==null&&actual!==esperada)throw falla('CONFLICTO');
 guardarUnica(ctx,`${prefijo}_privado`,{contenido:privado,revision:actual+1});
 guardarUnica(ctx,`${prefijo}_publico`,{contenido:visible});
 return actual+1;
}
definirFuncion('guardar_catalogo',(ctx,{privado,visible,revision_esperada})=>{exigirAdministrador(ctx);return publicar(ctx,'catalogo',privado,visible,revision_esperada);});
definirFuncion('guardar_contenido',(ctx,{privado,visible,revision_esperada})=>{exigirAdministrador(ctx);return publicar(ctx,'contenido',privado,visible,revision_esperada);});
definirFuncion('sincronizar_catalogo',(ctx,{privado,visible,revision_esperada})=>{
 if(!esServicio(ctx))throw falla('SIN_PERMISO');
 if(!Array.isArray(campo(privado,'productos'))||!Array.isArray(campo(visible,'productos')))throw falla('CATALOGO_INVALIDO');
 return publicar(ctx,'catalogo',privado,visible,revision_esperada);
});
