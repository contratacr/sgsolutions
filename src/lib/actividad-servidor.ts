import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {elegirServicio} from './datos/servidor';
import {cookies} from 'next/headers';
import {createHash} from 'node:crypto';
import {adminLocalDisponible} from './admin-local';
import {crearClienteServidor} from './supabase/servidor';
import {crearClienteCuenta} from './supabase/cuenta';
import {eventoActividad,limpiarTermino,type EventoActividad,type FiltrosActividad} from './actividad-modelo';
function baseServicio(){return elegirServicio(()=>{
 const url=process.env.SUPABASE_URL,clave=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!clave)throw new Error('ACTIVIDAD_SIN_CONFIGURACION');
 const local=['127.0.0.1','localhost','[::1]'].includes(new URL(url).hostname);
 if(!local&&!['produccion','test'].includes(process.env.SG_ENTORNO??'local'))throw new Error('SUPABASE_REMOTO_BLOQUEADO_EN_LOCAL');
 return createClient(url,clave,{auth:{persistSession:false,autoRefreshToken:false}});
});}
async function insertarActividad(evento:Record<string,unknown>){
 if(await adminLocalDisponible())return;
 const {error}=await baseServicio().rpc('registrar_actividad',{evento});
 if(error){console.error('ACTIVIDAD_REGISTRO_NO_DISPONIBLE',error.code);throw new Error('ACTIVIDAD_NO_DISPONIBLE');}
}
export async function registrarActividad(datos:EventoActividad){await insertarActividad(eventoActividad.parse(datos));}
/** Vincula el navegador con la cuenta que inicio sesion. La cuenta se lee aqui, nunca viaja en el evento. */
export async function vincularVisitanteConCuenta(visitante:string){
 if(await adminLocalDisponible())return false;
 const cuenta=await crearClienteCuenta();if(!cuenta)return false;
 const {data,error}=await cuenta.auth.getUser();if(error||!data.user)return false;
 const r=await baseServicio().rpc('vincular_visitante_cuenta',{p_visitante:visitante,p_usuario:data.user.id});
 return !r.error;
}
/** Tras guardar un pedido: marca el recorrido del navegador como "con compra" y lo vincula a la cuenta si hay sesion. Nunca bloquea el pedido. */
export async function registrarPedidoActividad(tipo:'manual'|'tarjeta',operacion:string,idioma:'es'|'en'){
 try{
  if(await adminLocalDisponible())return;
  const visitante=(await cookies()).get('sg-visitante')?.value;if(!visitante||!/^[0-9a-f-]{36}$/.test(visitante))return;
  const h=createHash('sha256').update('pedido:'+tipo+':'+operacion).digest('hex'),id=`${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;
  await insertarActividad({id,sesion:visitante,visitante,tipo:'pedido',ruta:'/finalizar-compra',detalle:tipo,dispositivo:'escritorio',idioma,campana:''});
  await vincularVisitanteConCuenta(visitante);
 }catch{console.error('ACTIVIDAD_PEDIDO_NO_DISPONIBLE');}
}
export type VisitanteResumen={visitante:string;primera:string;ultima:string;eventos:number;busquedas?:number;campana:string;dispositivo:string;idioma:string;con_compra:boolean;usuario_nombre:string|null;usuario_correo:string|null};
export type EventoRecorrido={id:string;creado_en:string;tipo:string;ruta:string;detalle:string;termino:string|null;resultados:number|null;campana:string};
export type BusquedaReciente={termino:string;cantidad:number;ultima:string;visitantes:number;sin_resultados:number;con_dato:boolean};
const fechaCR=(f:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Costa_Rica',year:'numeric',month:'2-digit',day:'2-digit'}).format(f);
/** Costa Rica no usa horario de verano (UTC-6): la medianoche local es 06:00 UTC. */
const inicioDia=(dia:string)=>new Date(dia+'T06:00:00.000Z');
export function rangoActividad(f:Pick<FiltrosActividad,'periodo'|'desde'|'hasta'>,ahora=new Date()){
 const hoy=fechaCR(ahora),limite=inicioDia(fechaCR(new Date(ahora.getTime()-29*86400000)));
 const fin=new Date(ahora.getTime()+60000);
 if(f.periodo==='hoy')return {desde:inicioDia(hoy),hasta:fin};
 if(f.periodo==='7')return {desde:inicioDia(fechaCR(new Date(ahora.getTime()-6*86400000))),hasta:fin};
 if(f.periodo==='rango'&&f.desde&&f.hasta&&/^\d{4}-\d{2}-\d{2}$/.test(f.desde)&&/^\d{4}-\d{2}-\d{2}$/.test(f.hasta)){
  let d=inicioDia(f.desde),h=new Date(inicioDia(f.hasta).getTime()+86400000);if(d<limite)d=limite;if(h>fin)h=fin;if(h<=d)h=fin;if(d>h)d=limite;return {desde:d,hasta:h};
 }
 return {desde:limite,hasta:fin};
}
export function filtrosDesdeParametros(q:Record<string,string|undefined>):FiltrosActividad{
 const campana=/^[a-z0-9_-]{1,60}$/.test(q.campana??'')?q.campana:undefined,termino=q.termino?limpiarTermino(q.termino)??undefined:undefined;
 return {periodo:q.periodo==='hoy'||q.periodo==='7'||q.periodo==='rango'?q.periodo:'30',desde:q.desde,hasta:q.hasta,campana,
  dispositivo:q.dispositivo==='movil'||q.dispositivo==='escritorio'?q.dispositivo:undefined,idioma:q.idioma==='es'||q.idioma==='en'?q.idioma:undefined,
  compra:q.compra==='1'?true:undefined,cuenta:q.cuenta==='1'?true:undefined,termino,
  visitante:/^[0-9a-f-]{36}$/.test(q.visitante??'')?q.visitante:undefined,cursor:q.cursor};
}
function cursorValido(c?:string){if(!c)return null;const [u,v]=c.split('_');return u&&v&&!Number.isNaN(Date.parse(u))&&/^[0-9a-f-]{36}$/.test(v)?{ultima:u,visitante:v}:null;}
export async function actividadPanel(f:FiltrosActividad,limite=25){
 if(await adminLocalDisponible())return null;
 const db=await crearClienteServidor();if(!db)return null;
 const {desde,hasta}=rangoActividad(f),cursor=cursorValido(f.cursor),filtros={p_desde:desde.toISOString(),p_hasta:hasta.toISOString(),p_campana:f.campana??null,p_dispositivo:f.dispositivo??null,p_idioma:f.idioma??null};
 const [lista,busquedas,recorrido]=await Promise.all([
  db.rpc('visitantes_panel',{...filtros,p_con_compra:f.compra??null,p_con_cuenta:f.cuenta??null,p_termino:f.termino??null,p_cursor_ultima:cursor?.ultima??null,p_cursor_visitante:cursor?.visitante??null,p_limite:limite}),
  db.rpc('busquedas_recientes_panel',{...filtros,p_limite:20}),
  f.visitante?db.rpc('recorrido_visitante',{p_visitante:f.visitante}):Promise.resolve({data:null,error:null})
 ]);
 if(lista.error||busquedas.error||recorrido.error){console.error('ACTIVIDAD_NO_DISPONIBLE',lista.error?.code??busquedas.error?.code??recorrido.error?.code);return null;}
 const ld=lista.data as {filas?:unknown}|null;
 if(!ld||!Array.isArray(ld.filas)||!Array.isArray(busquedas.data)||(f.visitante&&recorrido.data!==null&&!Array.isArray((recorrido.data as {eventos?:unknown}).eventos))){console.error('ACTIVIDAD_RESPUESTA_INVALIDA');return null;}
 return {lista:lista.data as {filas:VisitanteResumen[];hay_mas:boolean},busquedas:busquedas.data as BusquedaReciente[],recorrido:recorrido.data as {resumen:VisitanteResumen;eventos:EventoRecorrido[]}|null};
}
