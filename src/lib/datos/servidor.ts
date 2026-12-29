import 'server-only';
// Clientes de la base nueva para el servidor de Next. Las fábricas de src/lib/supabase y de cada módulo los piden con
// elegirServicio / clienteSesion; las páginas no saben qué origen hay detrás.
import {getCloudflareContext} from '@opennextjs/cloudflare';
import type {SupabaseClient} from '@supabase/supabase-js';
import {cookies,headers} from 'next/headers';
import {after} from 'next/server';
import {cache} from 'react';
import type {Operaciones} from '../../../datos/cuentas';
import {crearServicioCuentas,type ServicioCuentas} from '../../../datos/cuentas/servicio';
import {enviarCorreoCuenta} from '../email/send';
import {clienteGoogleWeb} from '../google-identidad';
import {servicioPruebas} from '../servicio-pruebas';
import {crearArchivos,registroObjeto,type R2} from './archivos';
import {crearClienteDatos,transporteObjeto,type ClienteDatos,type Transporte} from './cliente';
import {crearAuth,crearAuthAdmin} from './cuenta-cliente';
import {usaCloudflare} from './origen';

/** Lo que la app puede usar. Supabase cumple esta forma, así que el compilador avisa si una página usa algo sin equivalente. */
export type ClienteServicio=ClienteDatos&{storage:ReturnType<typeof crearArchivos>};
export type ClienteApp=ClienteServicio&{auth:ReturnType<typeof crearAuth>};
export type ClienteUsuarios={auth:ReturnType<typeof crearAuthAdmin>};
export const comoClienteApp=(cliente:SupabaseClient)=>cliente as unknown as ClienteApp;

type Objeto=Transporte&{cuentas<K extends keyof Operaciones>(nombre:K,args:Parameters<Operaciones[K]>[1]):Promise<ReturnType<Operaciones[K]>>};
type Entorno={BASE_SG?:Parameters<typeof transporteObjeto>[0]&Parameters<typeof registroObjeto>[0];ARCHIVOS?:R2};
const entorno=()=>getCloudflareContext().env as Entorno;
function espacio(){const e=entorno().BASE_SG;if(!e)throw new Error('BASE_SG_SIN_CONFIGURAR');return e;}
// El binding se busca en cada llamada: pertenece a la solicitud, no al módulo. Un fallo llega como {error,status:0}.
const transporte:Transporte={consultar:async(c,i)=>transporteObjeto(espacio()).consultar(c,i),llamar:async(f,a,i)=>transporteObjeto(espacio()).llamar(f,a,i)};
/** Los archivos también se buscan al usarlos; las políticas de cada bucket están en archivos.ts. Sin binding, cada operación devuelve error. */
const conArchivos=<T extends object>(datos:ClienteDatos,identidad:Parameters<typeof crearArchivos>[0]['identidad'],extra:T)=>({...datos,...extra,
 get storage(){return crearArchivos({r2:entorno().ARCHIVOS as R2,datos,identidad,registro:registroObjeto(espacio())});}});
const objeto=()=>{const e=espacio();return e.get(e.idFromName('principal') as never) as Objeto;};

/** Local y solo hacia loopback: las llaves de Google las da el servicio simulado. */
const googlePruebas=():typeof fetch|undefined=>{const destino=servicioPruebas('google');return destino?(url,opciones)=>fetch(destino+new URL(url instanceof Request?url.url:url).pathname,opciones):undefined;};
let cuentas:ServicioCuentas|undefined;
function servicioCuentas(){
 if(cuentas)return cuentas;
 const llave=process.env.SG_CUENTAS_LLAVE,origen=process.env.PEDIDOS_ORIGEN_PUBLICO,clienteId=clienteGoogleWeb();
 if(!llave||!origen)throw new Error('CUENTAS_SIN_CONFIGURAR');
 return cuentas=crearServicioCuentas({llave,origen,llamar:(nombre,args)=>objeto().cuentas(nombre,args),enviar:enviarCorreoCuenta,despues:tarea=>after(tarea),
  google:clienteId?{clienteId,secreto:process.env.GOOGLE_CLIENT_SECRET||undefined,fetch:googlePruebas()}:null});
}

/** Sesión de quien hace la solicitud. Un solo cliente por página: la sesión se valida una vez y no en cada componente. */
export const clienteSesion=cache(async():Promise<ClienteApp>=>{
 const [almacen,cabeceras]=await Promise.all([cookies(),headers()]);
 const auth=crearAuth({servicio:servicioCuentas(),seguro:process.env.SG_ENTORNO!=='local',ip:cabeceras.get('cf-connecting-ip'),
  cookies:{get:n=>almacen.get(n)?.value,set:(n,v,o)=>{almacen.set(n,v,o);}}});
 const datos=crearClienteDatos(transporte,auth.identidad);
 return conArchivos(datos,auth.identidad,{auth});
});
/** Sin cookies ni sesión: lo que lee puede compartirse entre visitantes. */
export const clienteAnonimo=()=>({...crearClienteDatos(transporte,{rol:'anon'})}) as ClienteApp;
const clienteServicio=():ClienteServicio=>conArchivos(crearClienteDatos(transporte,{rol:'servicio'}),{rol:'servicio'},{});
/** Donde hoy se usa la llave de servicio. `supabase` conserva los controles de cada módulo y solo corre con ese origen. */
export function elegirServicio(supabase:()=>SupabaseClient):ClienteServicio;
export function elegirServicio(supabase:()=>SupabaseClient|null):ClienteServicio|null;
export function elegirServicio(supabase:()=>SupabaseClient|null){return usaCloudflare()?clienteServicio():supabase() as ClienteServicio|null;}
/** Gestión de cuentas del panel. Usar solo después de exigirAdminMfa(). */
export const clienteUsuarios=():ClienteUsuarios=>({auth:crearAuthAdmin(servicioCuentas())});
