'use client';
import {analiticaHabilitada,publicidadHabilitada,leerPreferenciasMedicion} from './preferencias-medicion';
import {enviarPublicidad,sincronizarPublicidad} from './publicidad-cliente';
import {conteoAnonimo} from './estadisticas-agregadas-modelo';
import {rutaPublica,type EventoAnalitica} from './analitica-modelo';
import {tiposActividad,limpiarTermino} from './actividad-modelo';
import {origenCampana} from './campanas-modelo';
type Pixel=((...args:unknown[])=>void)&{queue:unknown[][];loaded:boolean;version:string;callMethod?:(...args:unknown[])=>void};
declare global {interface Window {fbq?:Pixel;_fbq?:Pixel;}}
export function preferenciasMedicion(){const p=leerPreferenciasMedicion();return p?{publicidad:p.publicidad,analitica:p.analitica}:null;}
export function borrarIdentificadoresMedicion(){
 try{sessionStorage.removeItem('sg-medicion-sesion');sessionStorage.removeItem('sg-medicion-actividad');localStorage.removeItem('sg-medicion-visitante');}catch{}
 document.cookie=`sg-analitica=; Path=/; Max-Age=0; SameSite=Lax${location.protocol==='https:'?'; Secure':''}`;
 document.cookie=`sg-visitante=; Path=/; Max-Age=0; SameSite=Lax${location.protocol==='https:'?'; Secure':''}`;
 try{sessionStorage.removeItem('sg-medicion-campana');sessionStorage.removeItem('sg-medicion-vinculo');}catch{}
}
let permisoEnRevision=false;
const uuid=()=>crypto.randomUUID();
/** Identificador anonimo del navegador (30 dias). Solo existe mientras las estadisticas esten permitidas. */
function identidadActividad(){
 try{
  let visitante=localStorage.getItem('sg-medicion-visitante');if(!visitante||!/^[0-9a-f-]{36}$/.test(visitante)){visitante=uuid();localStorage.setItem('sg-medicion-visitante',visitante);}
  let sesion=sessionStorage.getItem('sg-medicion-sesion');if(!sesion||!/^[0-9a-f-]{36}$/.test(sesion)){sesion=uuid();sessionStorage.setItem('sg-medicion-sesion',sesion);}
  // Cookie propia solo para que el servidor asocie un pedido guardado con este recorrido; no contiene datos personales.
  document.cookie=`sg-visitante=${visitante}; Path=/; Max-Age=2592000; SameSite=Lax${location.protocol==='https:'?'; Secure':''}`;
  let campana=sessionStorage.getItem('sg-medicion-campana');
  if(campana===null){const o=origenCampana(location.search,document.referrer&&new URL(document.referrer).origin!==location.origin?document.referrer:'');campana=o.campana||(o.canal!=='directo'&&o.canal!=='externo'?o.canal:'');sessionStorage.setItem('sg-medicion-campana',campana);}
  return {visitante,sesion,campana};
 }catch{return null;}
}
function enviarActividad(tipo:EventoAnalitica['tipo'],detalle:string,permiso:string,extra?:{termino:string;resultados?:number}){
 if(!(tiposActividad as readonly string[]).includes(tipo))return;
 const id=identidadActividad();if(!id)return;
 const ruta=location.pathname;if(!rutaPublica(ruta))return;
 const cuerpo={id:uuid(),sesion:id.sesion,visitante:id.visitante,tipo,ruta,detalle:tipo==='busqueda'?'':detalle,dispositivo:innerWidth<=760?'movil':'escritorio',idioma:document.documentElement.lang==='en'?'en':'es',campana:id.campana,...(extra?{termino:extra.termino,...(extra.resultados===undefined?{}:{resultados:extra.resultados})}:{})};
 void fetch('/api/actividad',{method:'POST',headers:{'Content-Type':'application/json','X-SG-Conteo':permiso},body:JSON.stringify(cuerpo),credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',keepalive:true}).catch(()=>{});
 // Una vez por sesion: si hay cuenta con sesion iniciada, el servidor vincula este navegador a ella.
 if(document.body.dataset.cuentaMedicion==='1'&&sessionStorage.getItem('sg-medicion-vinculo')!==id.visitante){sessionStorage.setItem('sg-medicion-vinculo',id.visitante);void fetch('/api/actividad/cuenta',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({visitante:id.visitante}),credentials:'same-origin',referrerPolicy:'no-referrer',cache:'no-store',keepalive:true}).catch(()=>{});}
}
/** Busqueda del catalogo: el termino se limpia (sin correos, numeros largos ni claves) antes de salir del navegador. */
export function medirBusqueda(texto:string,resultados:number){
 if(permisoEnRevision||navegadorAdministrativo()||document.body.dataset.excluirMedicion==='1')return;
 const termino=limpiarTermino(texto),permiso=document.body.dataset.permisoConteo;
 if(termino&&permiso&&analiticaHabilitada())enviarActividad('busqueda','',permiso,{termino,resultados});
}
export function navegadorAdministrativo(){try{return localStorage.getItem('sg-excluir-medicion')==='1';}catch{return false;}}
export function excluirNavegadorAdministrativo(){
 try{localStorage.setItem('sg-excluir-medicion','1');}catch{}
 document.body.dataset.excluirMedicion='1';delete document.body.dataset.permisoConteo;borrarIdentificadoresMedicion();
 window.fbq?.('consent','revoke');void sincronizarPublicidad(false);
}
export async function comprobarPermisoMedicion(signal:AbortSignal){
 permisoEnRevision=true;
 try{
  if(navegadorAdministrativo()||document.body.dataset.administracionMedicion==='1'){excluirNavegadorAdministrativo();return false;}
  const r=await fetch('/api/medicion/permiso',{credentials:'same-origin',cache:'no-store',referrerPolicy:'no-referrer',signal});
  if(!r.ok)throw new Error('SIN_PERMISO');
  const datos=await r.json();if(signal.aborted)return false;
  if(datos.administracion===true)excluirNavegadorAdministrativo();
  if(datos.excluir!==false||typeof datos.permiso!=='string'){document.body.dataset.excluirMedicion='1';return false;}
  document.body.dataset.excluirMedicion='0';document.body.dataset.permisoConteo=datos.permiso;if(datos.cuenta===true)document.body.dataset.cuentaMedicion='1';else delete document.body.dataset.cuentaMedicion;return true;
 }catch{if(!signal.aborted)document.body.dataset.excluirMedicion='1';return false;}
 finally{if(!signal.aborted)permisoEnRevision=false;}
}
export function medir(tipo:EventoAnalitica['tipo'],detalle='',canales={analitica:true,publicidad:true}){
 if(permisoEnRevision||navegadorAdministrativo()||document.body.dataset.excluirMedicion==='1')return;
 if(!rutaPublica(location.pathname))return;
 const datos=conteoAnonimo.safeParse({tipo,ruta:location.pathname.startsWith('/tienda/')?'/tienda/producto':location.pathname,detalle,dispositivo:innerWidth<=760?'movil':'escritorio',idioma:document.documentElement.lang==='en'?'en':'es'});
 if(!datos.success)return;
 const permiso=document.body.dataset.permisoConteo;
 if(datos.success&&permiso&&canales.analitica&&analiticaHabilitada())enviarActividad(tipo,tipo==='pagina'?'':detalle,permiso);
 if(datos.success&&permiso&&canales.analitica&&analiticaHabilitada())void fetch('/api/estadisticas',{method:'POST',headers:{'Content-Type':'application/json','X-SG-Conteo':permiso},body:JSON.stringify(datos.data),credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',keepalive:true}).catch(()=>{});
 if(canales.publicidad&&publicidadHabilitada()){const nombres:Partial<Record<EventoAnalitica['tipo'],import('./campanas-modelo').EventoPublicidad>>={pagina:'PageView',producto:'ViewContent',carrito:'AddToCart',busqueda:'Search',whatsapp:'WhatsAppClick',correo:'ContactClick',telefono:'ContactClick',pedido_revisado:'InitiateCheckout'};const evento=nombres[tipo];if(evento)enviarPublicidad(evento,location.pathname.startsWith('/tienda/')?'/tienda/producto':location.pathname,['producto','carrito'].includes(tipo)?detalle:undefined);}
}
/** Kept for older imports; advertising uses only the server transport. */
export function iniciarPixel(_id:string){void _id;}
