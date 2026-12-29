// El circuito completo en workerd (miniflare): orden privada en R2, importación a BaseSG, comparación, ruta pública,
// respaldo desde BaseSG y restauración. Supabase es el simulado, por loopback a través de outboundService.
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {abrir} from '../../scripts/respaldo/abrir.mjs';
import {sembrar,supabaseSimulado} from './importar-ayuda.mjs';

// worker.mjs real; solo se sustituye la aplicación de OpenNext.
const {outputFiles:[codigo]}=await build({entryPoints:[new URL('../../worker.mjs',import.meta.url).pathname],bundle:true,write:false,format:'esm',target:'es2022',conditions:['workerd','worker','browser'],
 external:['cloudflare:workers','node:*'],logLevel:'error',plugins:[{name:'sin-app',setup(b){b.onResolve({filter:/\.open-next/},()=>({path:'app',namespace:'app'}));b.onResolve({filter:/server-reference-manifest/},()=>({path:'acciones',namespace:'acciones'}));b.onLoad({filter:/.*/,namespace:'acciones'},()=>({contents:'export const node={}'}));b.onLoad({filter:/.*/,namespace:'app'},()=>({contents:'export default {fetch:async()=>new Response("app",{status:418})}'}));}}]});
const sonda=`import w,{BaseSG} from './w.js';export {BaseSG};export default {async fetch(req,env,ctx){
 const u=new URL(req.url);
 if(u.pathname==='/__cron'){const tareas=[];w.scheduled({cron:u.searchParams.get('c')},env,{waitUntil:p=>tareas.push(p)});await Promise.all(tareas);return new Response('ok');}
 if(u.pathname==='/__operar'){const {n,a}=await req.json();return Response.json(await env.BASE_SG.get(env.BASE_SG.idFromName('principal')).operar(n,a)??null);}
 return w.fetch(req,env,ctx);}}`;
const s=await supabaseSimulado();sembrar(s);
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const crear=extra=>new Miniflare(convertV4MiniflareOptions({cf:false,modules:[{type:'ESModule',path:'sonda.js',contents:sonda},{type:'ESModule',path:'w.js',contents:codigo.text}],compatibilityDate:'2026-09-09',compatibilityFlags:['nodejs_compat'],
 r2Buckets:['ARCHIVOS','RESPALDOS'],durableObjects:{BASE_SG:{className:'BaseSG',useSQLite:true}},bindings:{SG_ENTORNO:'produccion',SUPABASE_URL:s.url,SUPABASE_SERVICE_ROLE_KEY:'llave-ficticia',...extra},
 outboundService:async req=>{const u=new URL(req.url);assert.equal(u.origin,s.url,'sin red fuera del simulado');const r=await fetch(req.url,{method:req.method,headers:Object.fromEntries(req.headers),body:['GET','HEAD'].includes(req.method)?undefined:await req.text()});return new Response(await r.arrayBuffer(),{status:r.status,headers:{'content-type':r.headers.get('content-type')??'application/octet-stream'}});}}));
const mf=crear({});
try{
 const r2=await mf.getR2Bucket('ARCHIVOS');
 const cron=()=>mf.dispatchFetch('http://local/__cron?c=*/15+*+*+*+*');
 const operar=async(n,a)=>(await mf.dispatchFetch('http://local/__operar',{method:'POST',body:JSON.stringify({n,a})})).json();
 const ordenar=async orden=>{await r2.put('_operacion/orden.json',JSON.stringify(orden));for(let i=0;i<20;i++){await cron();if(!await r2.head('_operacion/orden.json'))break;}return JSON.parse(await (await r2.get(`_operacion/resultados/${orden.id}.json`)).text());};

 const r=await ordenar({id:'ensayo-1',accion:'importar',secuencias:{asesoria_numero_seq:50}});
 assert.equal(r.resultado,'lista',JSON.stringify(r));
 assert.doesNotMatch(JSON.stringify(r),/ejemplo\.test|Ficticia|llave-ficticia/);
 const estado=await operar('estado');
 assert.deepEqual([estado.fase,estado.usuarios,estado.tablas.estadisticas_diarias],['lista',2,450]);
 // Repetir el id no vuelve a ejecutar.
 s.datos.pedidas.length=0;await r2.put('_operacion/orden.json',JSON.stringify({id:'ensayo-1',accion:'importar'}));await cron();
 assert.equal(s.datos.pedidas.length,0);assert.equal(await r2.head('_operacion/orden.json'),null);
 assert.equal((await ordenar({id:'comparar-1',accion:'comparar'})).resultado,'iguales');
 assert.equal((await ordenar({id:'estado-1',accion:'estado'})).estado.fase,'lista');
 await r2.put('_operacion/orden.json','{"id":"../x","accion":"borrar"}');await cron();
 assert.match(await (await r2.get('_operacion/estado.json')).text(),/ORDEN_INVALIDA/);

 const foto=await mf.dispatchFetch('http://local/imagenes/subidas/foto-0.webp');
 assert.equal(foto.status,200);assert.equal((await foto.arrayBuffer()).byteLength,300);
 assert.equal((await mf.dispatchFetch('http://local/tienda')).status,418);

 // Respaldo desde BaseSG, mismo formato cifrado; restauración por la orden.
 const {respaldar}=await import('../../respaldo/respaldo.mjs');
 const respaldos=await mf.getR2Bucket('RESPALDOS'),namespace=await mf.getDurableObjectNamespace('BASE_SG');
 const env={SG_DATOS:'cloudflare',RESPALDOS:respaldos,ARCHIVOS:r2,BASE_SG:namespace};
 const copiar=(hora='10:00')=>respaldar(env,{ahora:new Date(`2026-12-30T${hora}:00Z`),clave:publicKey.toString('base64'),pedir:()=>{throw new Error('sin red');}});
 assert.equal(await copiar(),'sin-activar');await operar('activar');
 // El día ya tenía la copia de Supabase: la primera tras activar sale aparte y de inmediato; después, una al día como siempre.
 await respaldos.put('base/2026-12-30/manifiesto.cifrado','de supabase');
 assert.equal(await copiar('02:00'),'hecho');assert.equal(await copiar('02:10'),'ya-hecho');
 assert.equal(await (await respaldos.get('base/2026-12-30/manifiesto.cifrado')).text(),'de supabase');assert.ok(await respaldos.head('base/2026-12-30-cloudflare/manifiesto.cifrado'));
 await respaldos.delete('base/2026-12-30/manifiesto.cifrado');assert.equal(await copiar('02:20'),'esperando');assert.equal(await copiar(),'hecho');
 const claro=async llave=>abrir(Buffer.from(await (await respaldos.get(llave)).arrayBuffer()),privateKey);
 const manifiesto=JSON.parse(await claro('base/2026-12-30/manifiesto.cifrado'));
 assert.equal(manifiesto.tablas.estadisticas_diarias,450);assert.equal(manifiesto.usuarios,2);assert.equal(manifiesto.archivos.length,4);
 const usuarios=(await claro('base/2026-12-30/usuarios.cifrado')).toString();
 assert.match(usuarios,/sub-ficticio-1/);assert.doesNotMatch(usuarios,/"clave"|secreto|token|password/);

 for(const t of Object.keys(manifiesto.tablas))await r2.put(`_operacion/restauracion/tablas/${t}.json`,await claro(`base/2026-12-30/tablas/${t}.cifrado`));
 await r2.put('_operacion/restauracion/usuarios.json',usuarios);
 // Subida a medias sobre una base con datos: no se toca nada.
 const antesDeFallar=await operar('estado');
 for(let i=0;i<6;i++){await r2.put('_operacion/orden.json','{"id":"a-medias","accion":"restaurar"}');await cron();}
 assert.match(await (await r2.get('_operacion/resultados/a-medias.json')).text(),/RESTAURACION_INCOMPLETA/);
 assert.deepEqual(await operar('estado'),antesDeFallar);
 await r2.put('_operacion/restauracion/completa.json','{}');
 await r2.delete('_operacion/restauracion/tablas/perfiles.json');
 for(let i=0;i<6;i++){await r2.put('_operacion/orden.json','{"id":"falta-tabla","accion":"restaurar"}');await cron();}
 assert.deepEqual(await operar('estado'),antesDeFallar);
 await r2.put('_operacion/restauracion/tablas/perfiles.json',await claro('base/2026-12-30/tablas/perfiles.cifrado'));
 // La fuente ya no debe hacer falta: cambiarla no afecta a lo restaurado.
 s.datos.tablas={};s.datos.pedidas.length=0;
 const vuelta=await ordenar({id:'restaurar-1',accion:'restaurar'});
 assert.equal(vuelta.resultado,'lista',JSON.stringify(vuelta));assert.equal(s.datos.pedidas.length,0);
 assert.equal((await operar('estado')).tablas.estadisticas_diarias,450);
 assert.equal((await r2.list({prefix:'_operacion/restauracion/'})).objects.length,0,'se borra la copia en claro');
 console.log('Worker completo: orden privada, importación, comparación, ruta pública, respaldo y restauración aprobados.');
}finally{await mf.dispose();}

// El cambio por órdenes: cada una espera el estado que necesita, sin gastarse, y la base se corrige sin volver a supabase.
{
 const {atenderOrden}=await import('../../datos/ordenes'),{abrirR2,baseLocal}=await import('./importar-ayuda.mjs');
 const {r2,cerrar}=await abrirR2(),b=baseLocal();sembrar(s);
 const llaves={SG_CUENTAS_LLAVE:Buffer.alloc(32,1).toString('base64'),SG_FIRMA_LLAVE:'f'.repeat(32),PEDIDOS_ORIGEN_PUBLICO:'https://ejemplo.test'};
 const env={...s.env,ARCHIVOS:r2,BASE_SG:{idFromName:()=>1,get:()=>b}},leer=async k=>JSON.parse(await (await r2.get('_operacion/'+k)).text());
 const subir=o=>r2.put('_operacion/orden.json',JSON.stringify(o)),queda=async()=>Boolean(await r2.head('_operacion/orden.json'));
 const espera=async(extra,codigo)=>{assert.equal(await atenderOrden({...env,...extra}),'en-espera');assert.equal((await leer('estado.json')).espera,codigo);assert.ok(await queda(),'la orden se conserva');};
 const CF={SG_DATOS:'cloudflare'},P={SG_PAUSA:'1'};
 await subir({id:'a-1',accion:'activar'});
 await espera(CF,'PAUSA_REQUERIDA');await espera(P,'SG_DATOS_REQUERIDA');await espera({...CF,...P},'BASE_NO_LISTA');
 // Bandera adelantada con la base vacía: se importa sin regresar a supabase.
 await subir({id:'i-1',accion:'importar',permitirDiferencias:true});s.datos.extra={tabla_nueva:[{a:1}]};
 while(await queda())await atenderOrden({...env,...CF,...P});assert.equal((await leer('resultados/i-1.json')).resultado,'diferencias');
 await subir({id:'a-1',accion:'activar'});await espera({...CF,...P,...llaves},'BASE_CON_DIFERENCIAS');
 s.datos.extra={};await subir({id:'i-2',accion:'importar'});while(await queda())await atenderOrden({...env,...CF,...P});
 await subir({id:'a-1',accion:'activar'});await espera({...CF,...P},'CONFIGURACION_INCOMPLETA');
 const luego=new Date(Date.now()+2*3600_000+1000);
 assert.equal(await atenderOrden({...env,...CF,...P,...llaves},{ahora:()=>luego}),'en-espera');assert.equal((await leer('estado.json')).espera,'COPIA_VENCIDA');
 // Un cambio en Supabase después de copiar se detecta al activar.
 const nombre=s.datos.tablas.perfiles[0].nombre;s.datos.tablas.perfiles[0].nombre='Otro nombre';
 await atenderOrden({...env,...CF,...P,...llaves});assert.equal((await leer('resultados/a-1.json')).resultado,'diferencias');assert.equal(await b.operar('fase'),'lista');s.datos.tablas.perfiles[0].nombre=nombre;
 await subir({id:'a-2',accion:'activar'});assert.equal(await atenderOrden({...env,...CF,...P,...llaves}),'hecho');assert.equal((await leer('resultados/a-2.json')).resultado,'activa');
 // Activa y en servicio: importar espera la pausa; abierta, ni con pausa.
 await subir({id:'i-3',accion:'importar'});await espera(CF,'PAUSA_REQUERIDA');await b.operar('abrir');await espera({...CF,...P},'BASE_ACTIVA');
 // Una orden subida mientras corre otra no se pierde, y una olvidada vence.
 await subir({id:'e-1',accion:'estado'});let cambiada=false;const r2Lento={...Object.fromEntries(['get','head','list','delete'].map(m=>[m,(...a)=>r2[m](...a)])),put:async(k,...a)=>{if(!cambiada&&k.endsWith('e-1.json')){cambiada=true;await subir({id:'e-2',accion:'estado'});}return r2.put(k,...a);}};
 assert.equal(await atenderOrden({...env,ARCHIVOS:r2Lento}),'hecho');assert.equal((await leer('orden.json')).id,'e-2');
 assert.equal(await atenderOrden({...env,...llaves,SG_FIRMA_LLAVE:'corta-secreta',BREVO_API_KEY:'valor-privado'}),'hecho');
 const e2=await leer('resultados/e-2.json');assert.deepEqual([e2.configuracion.variables.SG_CUENTAS_LLAVE,e2.configuracion.variables.SG_FIRMA_LLAVE,e2.configuracion.variables.GOOGLE_CLIENT_ID,e2.configuracion.variables.ARCHIVOS],['valida','formato','ausente','valida']);
 assert.doesNotMatch(JSON.stringify(e2),/corta-secreta|valor-privado|ejemplo\.test/);
 await subir({id:'i-4',accion:'importar'});assert.equal(await atenderOrden(env,{ahora:()=>new Date(Date.now()+25*3600_000)}),'vencida');assert.equal(await queda(),false);
 b.cerrar();await cerrar();await s.cerrar();
 console.log('Órdenes: esperan su estado, se corrigen sin volver a supabase, no se pisan y vencen.');
}
// Orden del permiso de doble factor sobre la base real: valida el uuid, abre un solo permiso y no escribe datos personales.
{
 const {atenderOrden}=await import('../../datos/ordenes'),{operar,migracionesOperacion}=await import('../../datos/operacion');
 const {migraciones}=await import('../../datos/esquema'),{migracionesCuentas}=await import('../../datos/cuentas');
 const {transporteLocal}=await import('../../src/lib/datos/local');
 const local=transporteLocal(':memory:',[...migraciones,...migracionesCuentas,...migracionesOperacion]),guardado=new Map();
 const r2={get:async k=>guardado.has(k)?{text:async()=>guardado.get(k)}:null,head:async k=>guardado.has(k)?{}:null,put:async(k,v)=>void guardado.set(k,v),delete:async k=>void guardado.delete(k)};
 const env={ARCHIVOS:r2,BASE_SG:{idFromName:()=>1,get:()=>({operar:async(n,a)=>operar(local.base,n,a)})}};
 const admin='00000000-0000-4000-8000-000000000001',cliente='00000000-0000-4000-8000-000000000002',sql=local.base.sql;
 for(const u of [admin,cliente])sql.exec('insert into auth_users(id,email,email_confirmed_at,created_at) values(?,?,?,?)',u,u.slice(-1)+'@ejemplo.test',...Array(2).fill('2026-12-01T00:00:00.000000+00:00'));
 sql.exec("insert into perfiles(id,nombre,rol,activo,creado_en) values(?,'Prueba','administrador',1,'2026-12-01T00:00:00.000000+00:00')",admin);
 const permisos=()=>sql.exec('select user_id from auth_altas_factor').toArray().map(f=>f.user_id);
 const pedir=async(id,usuario)=>{guardado.set('_operacion/orden.json',JSON.stringify({id,accion:'permitir-factor',usuario}));return atenderOrden(env);};
 assert.equal(await pedir('f-1',admin),'hecho');assert.deepEqual(permisos(),[admin]);
 assert.doesNotMatch(guardado.get('_operacion/resultados/f-1.json'),new RegExp(admin+'|ejemplo'));
 assert.equal(await pedir('f-2','admin@ejemplo.test'),'rechazada');assert.doesNotMatch(guardado.get('_operacion/resultados/f-2.json'),/ejemplo/);
 assert.equal(await pedir('f-3',cliente),'rechazada');assert.match(guardado.get('_operacion/resultados/f-3.json'),/USUARIO_NO_EXISTE/);
 assert.deepEqual(permisos(),[admin]);local.cerrar();
 console.log('Permiso de doble factor: solo administradores, por uuid y sin datos personales.');
}
