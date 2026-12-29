// Reglas que en Postgres eran triggers. escritura.ts las ejecuta en toda escritura, también desde funciones.
// Para portar una: implementarDisparador('validar_archivo_panel',e=>{...}). «nueva» se puede modificar en 'antes'.
import {ErrorDatos,type Contexto} from './tipos';
import type {Fila} from './esquema';
export type Operacion='insertar'|'actualizar'|'borrar';
/** nueva no existe al borrar; vieja no existe al insertar. Compare JSON con distinto() de conversion.ts. */
export interface Evento{ctx:Contexto;tabla:string;operacion:Operacion;nueva:Fila;vieja:Fila}
export type Disparador=(evento:Evento)=>void;
interface Enlace{nombre:string;tabla:string;momento:'antes'|'despues';operaciones:Operacion[];funcion:string}
const altaYCambio:Operacion[]=['insertar','actualizar'];
const enlaces:Enlace[]=[
 {tabla:'catalogo_publico',nombre:'renovar_version',momento:'antes',operaciones:['actualizar'],funcion:'renovar_version_catalogo_publico'},
 {tabla:'catalogo_privado',nombre:'proteger_reservas_catalogo',momento:'antes',operaciones:['actualizar'],funcion:'proteger_reservas_catalogo'},
 ...[['pedidos_manuales','manual'],['pedidos_tilopay','tarjeta']].flatMap(([tabla,sufijo]):Enlace[]=>[
  {tabla,nombre:`inventario_${sufijo}_pedido`,momento:'antes',operaciones:altaYCambio,funcion:'controlar_inventario_pedido'},
  {tabla,nombre:`referencia_${sufijo}`,momento:'antes',operaciones:altaYCambio,funcion:'asignar_referencia_pedido'},
  {tabla,nombre:`validar_archivo_${sufijo}`,momento:'antes',operaciones:altaYCambio,funcion:'validar_archivo_panel'},
  {tabla,nombre:`validar_entrega_${sufijo}`,momento:'antes',operaciones:altaYCambio,funcion:'validar_estado_entrega'}]),
 {tabla:'solicitudes_asesoria',nombre:'referencia_asesoria',momento:'antes',operaciones:altaYCambio,funcion:'asignar_referencia_pedido'},
 {tabla:'solicitudes_asesoria',nombre:'validar_archivo_asesoria',momento:'antes',operaciones:altaYCambio,funcion:'validar_archivo_panel'},
 {tabla:'soporte_equipos',nombre:'relaciones',momento:'antes',operaciones:altaYCambio,funcion:'validar_relaciones_soporte'},
 {tabla:'soporte_tickets',nombre:'relaciones',momento:'antes',operaciones:altaYCambio,funcion:'validar_relaciones_soporte'},
 {tabla:'soporte_mantenimientos',nombre:'relaciones',momento:'antes',operaciones:altaYCambio,funcion:'validar_mantenimiento_soporte'},
 ...['empresas','equipos','tickets','mantenimientos'].map((entidad):Enlace=>({tabla:`soporte_${entidad}`,nombre:'historial',momento:'despues',operaciones:altaYCambio,funcion:'auditar_soporte'}))
];
// Postgres ejecuta los triggers de un mismo momento por orden alfabético de nombre.
enlaces.sort((a,b)=>a.nombre<b.nombre?-1:a.nombre>b.nombre?1:0);
const implementados=new Map<string,Disparador>();
export function implementarDisparador(funcion:string,disparador:Disparador){
 if(!enlaces.some(e=>e.funcion===funcion))throw new Error(`Disparador desconocido: ${funcion}`);
 implementados.set(funcion,disparador);
}
export const funcionesDisparador=[...new Set(enlaces.map(e=>e.funcion))];
export const disparadoresPendientes=()=>funcionesDisparador.filter(f=>!implementados.has(f));
export function disparar(momento:Enlace['momento'],evento:Evento){
 for(const e of enlaces){
  if(e.tabla!==evento.tabla||e.momento!==momento||!e.operaciones.includes(evento.operacion))continue;
  const disparador=implementados.get(e.funcion);
  if(!disparador)throw new ErrorDatos('NO_PORTADO',`Disparador sin portar: ${e.funcion}`);
  disparador(evento);
 }
}
implementarDisparador('renovar_version_catalogo_publico',({nueva})=>{nueva.version=crypto.randomUUID();});
