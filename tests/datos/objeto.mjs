// BaseSG dentro de workerd real (miniflare, sin red): límites de fila, claves foráneas y persistencia del Durable Object.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const entrada=`import {BaseSG} from './datos/objeto';import {crearClienteDatos,transporteObjeto} from './src/lib/datos/cliente';
import {implementarDisparador,disparadoresPendientes} from './datos/disparadores';
for(const f of disparadoresPendientes())implementarDisparador(f,()=>{});
export {BaseSG};
export default {async fetch(req,env){const {rol='servicio',pasos}=await req.json();let c=crearClienteDatos(transporteObjeto(env.BASE_SG),{rol});for(const [m,...a] of pasos)c=c[m](...a);return Response.json(await c);}}`;
const {outputFiles:[codigo]}=await build({stdin:{contents:entrada,resolveDir:new URL('../..',import.meta.url).pathname,loader:'ts'},bundle:true,write:false,format:'esm',target:'es2022',external:['cloudflare:workers'],logLevel:'error'});
const carpeta=await mkdtemp(join(tmpdir(),'base-sg-'));
const abrir=()=>new Miniflare(convertV4MiniflareOptions({cf:false,modules:true,script:codigo.text,compatibilityDate:'2026-09-09',compatibilityFlags:['nodejs_compat'],durableObjects:{BASE_SG:{className:'BaseSG',useSQLite:true}},resourcePersistencePath:carpeta}));
let mf=abrir();
const pedir=async(rol,...pasos)=>(await mf.dispatchFetch('http://local/',{method:'POST',body:JSON.stringify({rol,pasos})})).json();
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
try{
 const contenido={productos:Array.from({length:9000},(_,i)=>({id:`p-${i}`,texto:'ñandú 😀 '.repeat(60)}))},peso=Buffer.byteLength(JSON.stringify(contenido));
 assert.ok(peso>5e6);
 for(const tabla of ['catalogo_privado','catalogo_publico'])assert.equal((await pedir('servicio',['from',tabla],['upsert',{id:1,contenido}])).error,null);
 const uno=await pedir('anon',['from','catalogo_publico'],['select','contenido,version'],['eq','id',1],['single']);assert.deepEqual(uno.data.contenido,contenido);
 assert.equal((await pedir('anon',['from','catalogo_privado'],['select','contenido'])).error.code,'42501');
 assert.equal((await pedir('servicio',['from','catalogo_publico'],['upsert',{id:1,contenido}])).error,null);
 assert.notEqual((await pedir('anon',['from','catalogo_publico'],['select','version'],['single'])).data.version,uno.data.version);
 // Traducción de errores con los mensajes de workerd.
 const contacto={id:id(1),referencia:'abc',fecha:'2026-12-01',canal:'whatsapp',fuente:'sitio',etapa:'recibido'};
 const probar=async(tabla,fila)=>(await pedir('servicio',['from',tabla],['insert',fila])).error;
 assert.equal(await probar('contactos_comerciales',contacto),null);
 assert.match((await probar('contactos_comerciales',{...contacto,id:id(2)})).message,/contactos_comerciales_referencia_key/);
 assert.deepEqual([(await probar('contactos_comerciales',{...contacto,id:id(2),referencia:'otra',canal:'fax'})).code,(await probar('correos_pago_tarjeta',{pedido_id:id(9),destinatario:'cliente'})).code],['23514','23503']);
 const empresa=(await pedir('servicio',['from','soporte_empresas'],['insert',{razon_social:'Ñandú SA',identificacion:'x-1'}],['select','id'],['single'])).data.id;
 assert.equal(await probar('soporte_equipos',{nombre:'Equipo',tipo:'PC',numero_serie:'1',estado:'operativo',empresa_id:empresa}),null);
 assert.match((await pedir('servicio',['from','soporte_empresas'],['delete'],['eq','id',empresa])).error.message,/soporte_equipos_empresa_id_fkey/);
 assert.equal((await pedir('servicio',['from','soporte_empresas'],['select','id'],['ilike','razon_social',`%${'ñ'}%`],['in','id',[empresa,...Array.from({length:500},(_,i)=>id(i))]])).data.length,1);
 assert.equal((await pedir('servicio',['from','contactos_comerciales'],['insert',[{...contacto,id:id(3),referencia:'nueva'},{...contacto,id:id(4)}]])).error.code,'23505');
 assert.equal((await pedir('servicio',['from','contactos_comerciales'],['select','*',{count:'exact',head:true}])).count,1);
 await mf.dispose();mf=abrir();
 assert.equal((await pedir('servicio',['from','catalogo_privado'],['select','revision'],['single'])).data.revision,1);
 console.log(`BaseSG en workerd: documento de ${(peso/1e6).toFixed(1)} MB, restricciones, transacción y persistencia aprobados.`);
}finally{await mf.dispose();await rm(carpeta,{recursive:true,force:true});}
