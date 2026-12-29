// Eurocomp como tarea del Worker: catálogo ficticio de tamaño real (~1.600 artículos, XML de ~33 MiB, catálogo
// privado de ~4 MB). Mide en Node y repite el cron «17 * * * *» dentro de workerd.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {crearClienteDatos} from '../../src/lib/datos/cliente';
import {consultarEurocomp} from '../../src/lib/eurocomp-protocolo';
import {sincronizarEurocomp} from '../../datos/eurocomp-programado';
import base from '../../src/lib/catalogo-base.json' with {type:'json'};
import {baseLocal} from './importar-ayuda.mjs';

const N=1600,relleno='x'.repeat(19500),nombre=i=>`Artículo ficticio ${i} `+'detalle técnico '.repeat(45);
// La memoria se mide en una pasada aparte forzando la recolección: cuenta lo vivo, no la basura pendiente.
const fila=i=>`<item xsi:type="tns:items_Row"><codigo>SKU-${i}</codigo><parte>P-${i}</parte><descripcion>${nombre(i)}</descripcion><marca>Marca</marca><familia>TECLADOS</familia><FamiliaPadre>PERIFERICOS</FamiliaPadre><precio>${10+i%90}.50</precio><currency_code>USD</currency_code><stock>50</stock><image_url>https://eurocompcr.com/upload/${i}.jpg</image_url><ficha>${relleno}</ficha></item>`;
const xml=new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?><e:Envelope xmlns:e="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:tns="urn:server"><e:Body><r><result>0</result><items>${Array.from({length:N},(_,i)=>fila(i)).join('')}</items></r></e:Body></e:Envelope>`);
let pico=0;let forzar=false;const medir=()=>{if(forzar)globalThis.gc?.();const m=process.memoryUsage();pico=Math.max(pico,m.heapUsed+m.arrayBuffers);};
const proveedor=async()=>{let i=0;return new Response(new ReadableStream({pull(c){medir();if(i>=xml.length)return c.close();c.enqueue(xml.subarray(i,i+=64*1024));}}));};
const env={SG_DATOS:'cloudflare',EUROCOMP_SYNC_ACTIVA:'1',EUROCOMP_WEB_SERVICE_ID:'1',EUROCOMP_PASSWORD:'clave-ficticia'};

const b=baseLocal();let enBase=0;
const contar=f=>async(...a)=>{medir();const antes=process.cpuUsage();try{return await f(...a);}finally{const d=process.cpuUsage(antes);enBase+=(d.user+d.system)/1000;medir();}};
const espacio={idFromName:()=>1,get:()=>({consultar:contar(b.consultar),llamar:contar(b.llamar)})};
assert.equal((await crearClienteDatos({consultar:b.consultar,llamar:b.llamar},{rol:'servicio'}).from('catalogo_privado').insert({id:1,contenido:base,revision:0})).error,null);
const reloj=()=>b.base.ahora=()=>new Date(Date.now()+desfase);let desfase=0;reloj();
try{
 assert.equal(await sincronizarEurocomp({...env,SG_DATOS:'supabase'},proveedor),'apagado');
 assert.equal(await sincronizarEurocomp({...env,BASE_SG:espacio},proveedor),'hecho');
 const cpu=()=>{const u=process.cpuUsage();return (u.user+u.system)/1000;};
 desfase=3700_000;
 let antes=cpu();await consultarEurocomp({id:'1',clave:'clave-ficticia',bodega:0},proveedor);const analisis=cpu()-antes;
 enBase=0;antes=cpu();const t=Date.now();
 assert.equal(await sincronizarEurocomp({...env,BASE_SG:espacio},proveedor),'hecho');
 const total=cpu()-antes,ms=Date.now()-t;
 const privado=(await b.consultar({tabla:'catalogo_privado',accion:'select',columnas:'contenido,revision'},{rol:'servicio'})).data[0];
 assert.ok(privado.contenido.productos.length>=N);assert.equal(privado.revision,2);
 assert.equal(await sincronizarEurocomp({...env,BASE_SG:espacio},proveedor),'espera');
 desfase=7400_000;forzar=true;pico=0;medir();const vivo=pico;
 assert.equal(await sincronizarEurocomp({...env,BASE_SG:espacio},proveedor),'hecho');forzar=false;
 const extra=(pico-vivo)/2**20;
 console.log(`Eurocomp en Node: XML ${(xml.length/2**20).toFixed(1)} MiB, catálogo privado ${(Buffer.byteLength(JSON.stringify(privado.contenido))/1e6).toFixed(1)} MB; segunda pasada ${ms} ms, CPU ${total.toFixed(0)} ms (análisis XML ${analisis.toFixed(0)}, dentro de la base ${enBase.toFixed(0)}); memoria viva adicional máxima (Worker y base juntos) ${extra.toFixed(0)} MiB.`);
}finally{b.cerrar();}

// El mismo cron dentro de workerd, con el proveedor simulado.
const {outputFiles:[codigo]}=await build({stdin:{resolveDir:new URL('../..',import.meta.url).pathname,loader:'ts',contents:`
import {BaseSG} from './datos/objeto-operacion';import {sincronizarEurocomp} from './datos/eurocomp-programado';export {BaseSG};
export default {async fetch(req,env){const base=env.BASE_SG.get(env.BASE_SG.idFromName('principal'));
 if(req.method==='PUT'){await base.operar('iniciar',{id:'x'});await base.operar('terminar',{id:'x',diferencias:0});return Response.json(await base.operar('activar'));}
 if(req.method==='POST')return Response.json(await base.consultar(await req.json(),{rol:'servicio'}));
 return new Response(await sincronizarEurocomp(env));}}`},bundle:true,write:false,format:'esm',target:'es2022',conditions:['workerd','worker','browser'],external:['cloudflare:workers','node:*'],logLevel:'error'});
const mf=new Miniflare(convertV4MiniflareOptions({cf:false,modules:true,script:codigo.text,compatibilityDate:'2026-09-09',compatibilityFlags:['nodejs_compat'],durableObjects:{BASE_SG:{className:'BaseSG',useSQLite:true}},bindings:env,
 outboundService:async req=>{assert.equal(new URL(req.url).hostname,'eurocompcr.com');return new Response(xml);}}));
try{
 const pedir=async consulta=>(await mf.dispatchFetch('http://local/',{method:'POST',body:JSON.stringify(consulta)})).json();
 await mf.dispatchFetch('http://local/',{method:'PUT'});
 assert.equal((await pedir({tabla:'catalogo_privado',accion:'insert',filas:{id:1,contenido:base,revision:0}})).error,null);
 const t=Date.now();assert.equal(await (await mf.dispatchFetch('http://local/')).text(),'hecho');
 assert.ok((await pedir({tabla:'catalogo_privado',accion:'select',columnas:'contenido'})).data[0].contenido.productos.length>=N);
 console.log(`Eurocomp en workerd: sincronización completa en ${Date.now()-t} ms.`);
}finally{await mf.dispose();}
