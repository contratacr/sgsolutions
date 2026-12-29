// Políticas RLS y GRANT de supabase/migrations/ como reglas por tabla, operación e identidad. Lo que no está aquí se niega.
// No hay permisos por columna vigentes en las migraciones. 'servicio' es service_role: omite RLS, no los GRANT.
import {cuentas} from './enganche';
import type {Fila} from './esquema';
import {ErrorDatos,type Contexto} from './tipos';
export type Accion='select'|'insert'|'update'|'delete';
/** true: todas las filas; false: ninguna; {columna,valor}: solo las que coincidan. */
type Alcance=boolean|{columna:string;valor:string};
type Regla=(ctx:Contexto,usuario:string)=>Alcance;
const todas:Regla=()=>true;
const administrador:Regla=ctx=>cuentas().esAdministradorActivo(ctx);
const propias:Regla=(ctx,usuario)=>cuentas().cuentaHabilitada(ctx)&&{columna:'usuario_id',valor:usuario};
const lecturaAdministrador={usuario:{select:administrador}};
const publica={anon:{select:todas},usuario:{select:todas}};
const reglas:Record<string,{anon?:Partial<Record<Accion,Regla>>;usuario?:Partial<Record<Accion,Regla>>}>={
 catalogo_publico:publica,contenido_publico:publica,
 catalogo_privado:lecturaAdministrador,contenido_privado:lecturaAdministrador,eurocomp_privado:lecturaAdministrador,solicitudes_empresas:lecturaAdministrador,
 soporte_adjuntos:lecturaAdministrador,soporte_empresas:lecturaAdministrador,soporte_equipos:lecturaAdministrador,soporte_historial:lecturaAdministrador,soporte_mantenimientos:lecturaAdministrador,soporte_tickets:lecturaAdministrador,
 perfiles:{usuario:{select:(ctx,usuario)=>cuentas().esAdministradorActivo(ctx)||{columna:'id',valor:usuario}}},
 favoritos:{usuario:{select:propias,insert:propias,delete:propias}},
 perfiles_compra_clientes:{usuario:{select:propias,insert:propias,update:propias,delete:propias}}
};
/** Las referencias solo las crea su disparador: ni service_role las escribe. */
const soloLecturaServicio=new Set(['referencias_pedido']);
export function autorizar(ctx:Contexto,tabla:string,accion:Accion){
 const {identidad}=ctx,negado=()=>new ErrorDatos('42501',`permission denied for table ${tabla}`);
 let alcance:Alcance;
 if(identidad.rol==='servicio'){if(accion!=='select'&&soloLecturaServicio.has(tabla))throw negado();alcance=true;}
 else{
  const regla=Object.hasOwn(reglas,tabla)?reglas[tabla][identidad.rol]?.[accion]:undefined;
  if(!regla)throw negado();
  alcance=regla(ctx,identidad.rol==='usuario'?identidad.usuarioId:'');
 }
 return {
  donde:alcance===true?'1':alcance===false?'0':`${alcance.columna}=?`,
  parametros:typeof alcance==='object'?[alcance.valor]:[],
  exigir(fila:Fila){if(alcance===true||typeof alcance==='object'&&fila[alcance.columna]===alcance.valor)return;throw new ErrorDatos('42501',`new row violates row-level security policy for table "${tabla}"`);}
 };
}
