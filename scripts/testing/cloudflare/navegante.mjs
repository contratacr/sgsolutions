import {readFileSync} from 'node:fs';
import path from 'node:path';
import {RAIZ,SITIO} from './arnes-worker.mjs';
const manifiestos={};
const idAccion=(raiz,n)=>{manifiestos[raiz]??=JSON.parse(readFileSync(path.join(raiz,'.next/server/server-reference-manifest.json')));return Object.entries(manifiestos[raiz].node).find(([,x])=>x.exportedName===n)[0];};
export const png=readFileSync(path.join(RAIZ,'public/imagenes/logo-principal.png'));
export const MANUAL='manual-qa-equipo-propio';
/** Una persona con su navegador: guarda cookies y tiene su propia red. */
export class Nav{constructor(w,ip){this.w=w;this.c=new Map();this.ip=ip;}
 async ir(ruta,o={}){if(o.body instanceof FormData){const x=new Response(o.body);o={...o,body:Buffer.from(await x.arrayBuffer()),headers:{...o.headers,'content-type':x.headers.get('content-type')}};}const r=await this.w.pedir(ruta,{...o,headers:{'cf-connecting-ip':this.ip,cookie:[...this.c].map(([k,v])=>k+'='+v).join('; '),...(o.headers??{})}});for(const s of r.headers.getSetCookie()){const [p,...a]=s.split('; '),i=p.indexOf('=');if(/max-age=0|1970/i.test(s))this.c.delete(p.slice(0,i));else this.c.set(p.slice(0,i),p.slice(i+1));}return r;}
 post(ruta,d){return this.ir(ruta,{method:'POST',body:JSON.stringify(d),headers:{'content-type':'application/json',origin:SITIO}});}
 poner(c){const i=c.indexOf('=');this.c.set(c.slice(0,i),c.slice(i+1));return this;}
 /** Accion de servidor como la envia el navegador (encodeReply). previo===undefined: accion de un solo argumento. */
 async accion(ruta,nombre,campos,previo){const f=new FormData();for(const [n,v] of Object.entries(campos))f.append('_1_'+n,v);f.append('0',JSON.stringify(previo===undefined?['$K1']:[previo,'$K1']));return this.ir(ruta,{method:'POST',body:f,headers:{origin:SITIO,'next-action':idAccion(this.w.raiz,nombre),accept:'text/x-component'}});}
 /** Acción sin argumentos, llamada desde un componente. */
 accionSimple(ruta,nombre){return this.ir(ruta,{method:'POST',body:'[]',headers:{origin:SITIO,'content-type':'text/plain;charset=UTF-8','next-action':idAccion(this.w.raiz,nombre),accept:'text/x-component'}});}
}
export const datosCompra={nombre:'Ana',apellidos:'Ficticia',correo:'cliente@ejemplo.test',telefono:'+50688888888',modalidad:'retiro',factura:'tiquete',consentimiento:'on',contacto:'whatsapp'};
export async function verificar(n,cantidad=1){const r=await n.post('/api/compra/verificar',{idioma:'es',articulos:[{id:MANUAL,cantidad,precio:25000}]});return {st:r.status,...await r.json()};}
export async function sinpe(n,cantidad=1){const a=await verificar(n,cantidad),r=await n.post('/api/pedidos/manual',{asesoria:a.id,acceso:a.token,idioma:'es',datos:datosCompra,metodo:'sinpe',articulos:[{id:MANUAL,cantidad}]});return {st:r.status,v:a.st,...await r.json()};}
export async function tarjeta(n){const a=await verificar(n),{nombre,apellidos,correo,telefono}=datosCompra,r=await n.post('/api/pagos/tilopay/iniciar',{asesoria:a.id,acceso:a.token,nombre,apellidos,correo,telefono,consentimiento:true,idioma:'es',datos:datosCompra,articulos:[{id:MANUAL,cantidad:1}]});return {st:r.status,v:a.st,...await r.json()};}
export async function comprobante(n,url){const u=new URL(url,SITIO),f=new FormData();f.set('pedido',u.searchParams.get('pedido'));f.set('acceso',u.searchParams.get('acceso'));f.set('archivo',new File([png],'c.png',{type:'image/png'}));const r=await n.ir('/api/pedidos/manual/comprobante',{method:'POST',body:f,headers:{origin:SITIO}});return r.status+' '+await r.text();}
