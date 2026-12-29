// Almacén sobre R2: límites y tipos por bucket, políticas por identidad, registro de soporte y ruta pública.
import assert from 'node:assert/strict';
import {crearArchivos,servirImagenPublica} from '../../src/lib/datos/archivos';
import {crearClienteDatos} from '../../src/lib/datos/cliente';
import {abrirR2,baseLocal,bytes,id} from './importar-ayuda.mjs';

const b=baseLocal(),{r2,cerrar}=await abrirR2();
const registro={registrar:(bucket,ruta,n,tipo)=>b.operar('archivo_registrar',{bucket,ruta,bytes:n,tipo}),olvidar:(bucket,rutas)=>b.operar('archivo_olvidar',{bucket,rutas})};
const almacen=(identidad,datos=crearClienteDatos(b,identidad))=>crearArchivos({r2,datos,identidad,registro});
/** Administrador o no, sin montar sesiones: las políticas solo preguntan la función y el caso. */
const simulado=(admin,abierto=true)=>({rpc:async()=>({data:admin}),from:()=>({select(){return this;},eq(){return this;},async maybeSingle(){return {data:abierto?{id:1}:null,error:null};}})});
try{
 const servicio=almacen({rol:'servicio'}),usuario={rol:'usuario',usuarioId:id(1),sesionId:'s',aal:'aal2'};
 const admin=almacen(usuario,simulado(true)),cliente=almacen(usuario,simulado(false)),anonimo=almacen({rol:'anon'});
 const foto={contentType:'image/webp',upsert:false};

 assert.equal((await admin.from('imagenes-admin').upload('a.webp',bytes(300),foto)).error,null);
 assert.equal((await admin.from('imagenes-admin').upload('a.webp',bytes(301),foto)).error.statusCode,'409');
 assert.equal((await r2.head('imagenes-admin/a.webp')).size,300,'no se sobrescribe');
 assert.equal(admin.from('imagenes-admin').getPublicUrl('a.webp').data.publicUrl,'/imagenes/subidas/a.webp');
 for(const quien of [cliente,anonimo])assert.equal((await quien.from('imagenes-admin').upload('b.webp',bytes(300),foto)).error.statusCode,'403');
 assert.equal((await admin.from('imagenes-admin').upload('a.webp',bytes(300),{...foto,upsert:true})).error.statusCode,'403');
 assert.equal((await admin.from('imagenes-admin').remove(['a.webp'])).error.statusCode,'403');
 for(const [bucket,maximo,tipo] of [['imagenes-admin',8388608,'image/webp'],['comprobantes-pedidos',5242880,'application/pdf'],['soporte-privado',5242880,'image/png']]){
  assert.equal((await servicio.from(bucket).upload('grande',bytes(maximo+1,'png'),{contentType:tipo})).error.statusCode,'413');
  assert.equal((await servicio.from(bucket).upload('tipo',bytes(300,'png'),{contentType:'image/svg+xml'})).error.statusCode,'415');
 }
 assert.equal((await servicio.from('imagenes-admin').upload('x.pdf',bytes(300,'pdf'),{contentType:'application/pdf'})).error.statusCode,'415');
 for(const mala of ['../x','a/../b','/a','a//b','.oculto','a\\b','a%2fb',''])assert.equal((await servicio.from('imagenes-admin').upload(mala,bytes(300),foto)).error.statusCode,'400',mala);
 assert.throws(()=>servicio.from('_operacion'),/Bucket desconocido/);

 // Comprobantes: solo el servicio, también para administradores.
 const comprobante=`${id(30)}/${id(31)}.pdf`;
 assert.equal((await servicio.from('comprobantes-pedidos').upload(comprobante,bytes(600,'pdf'),{contentType:'application/pdf'})).error,null);
 for(const quien of [admin,cliente,anonimo])assert.equal((await quien.from('comprobantes-pedidos').download(comprobante)).error.statusCode,'404');
 const bajado=(await servicio.from('comprobantes-pedidos').download(comprobante)).data;
 assert.deepEqual([bajado.size,bajado.type],[600,'application/pdf']);
 assert.equal((await servicio.from('comprobantes-pedidos').createSignedUrl(comprobante,60)).error.statusCode,'501');

 // Soporte: administrador con caso abierto; queda registrado y el borrado lo olvida.
 const ruta=`${id(22)}/${id(24)}.png`,contar=()=>b.base.sql.exec('select count(*) n from _sg_archivos where bucket=? and ruta=?','soporte-privado',ruta).one().n;
 assert.equal((await almacen(usuario,simulado(true,false)).from('soporte-privado').upload(ruta,bytes(500,'png'),{contentType:'image/png'})).error.statusCode,'403');
 assert.equal((await admin.from('soporte-privado').upload(ruta,bytes(500,'png'),{contentType:'image/png'})).error,null);
 assert.equal(contar(),1);
 assert.equal((await admin.from('soporte-privado').download(ruta)).data.size,500);
 assert.equal((await cliente.from('soporte-privado').download(ruta)).error.statusCode,'404');
 assert.equal((await admin.from('soporte-privado').remove([ruta])).error,null);
 assert.equal(contar(),0);assert.equal(await r2.head(`soporte-privado/${ruta}`),null);
 // Si no se puede registrar, no queda el archivo suelto.
 const roto=crearArchivos({r2,datos:simulado(true),identidad:{rol:'servicio'},registro:{registrar:async()=>{throw new Error();},olvidar:async()=>{}}});
 assert.equal((await roto.from('soporte-privado').upload('x/y.png',bytes(500,'png'),{contentType:'image/png'})).error.statusCode,'500');
 assert.equal(await r2.head('soporte-privado/x/y.png'),null);

 // Ruta pública.
 const pedir=(camino,init)=>servirImagenPublica(new Request(`https://sg.test${camino}`,init),r2);
 const ok=await pedir('/imagenes/subidas/a.webp');
 assert.equal(ok.status,200);assert.equal((await ok.arrayBuffer()).byteLength,300);
 assert.equal(ok.headers.get('content-type'),'image/webp');assert.equal(ok.headers.get('x-content-type-options'),'nosniff');
 assert.match(ok.headers.get('cache-control'),/immutable/);
 const igual=await pedir('/imagenes/subidas/a.webp',{headers:{'If-None-Match':ok.headers.get('etag')}});
 assert.equal(igual.status,304);
 assert.equal((await pedir('/imagenes/subidas/a.webp',{method:'HEAD'})).headers.get('content-length'),'300');
 assert.equal((await pedir('/imagenes/subidas/a.webp',{method:'POST'})).status,405);
 // Un tipo fuera de la lista no se entrega aunque esté guardado.
 await r2.put('imagenes-admin/pagina.html','<script>',{httpMetadata:{contentType:'text/html'}});
 await r2.put('_operacion/estado.json','{}',{httpMetadata:{contentType:'image/png'}});
 for(const camino of ['/imagenes/subidas/pagina.html','/imagenes/subidas/','/imagenes/subidas/no.webp','/imagenes/subidas/..%2F_operacion%2Festado.json','/imagenes/subidas/%2e%2e%2fcomprobantes-pedidos/'+comprobante,
  `/imagenes/subidas/..%5Ccomprobantes-pedidos%5C${id(30)}`,`/imagenes/subidas//comprobantes-pedidos/${comprobante}`,`/imagenes/subidas/comprobantes-pedidos/${comprobante}`,'/imagenes/subidas/%00'])
  assert.equal((await pedir(camino))?.status,404,camino);
 // La normalización de la URL saca de la ruta los «..»: esas solicitudes ni llegan aquí.
 for(const camino of ['/imagenes/subidas/../../_operacion/estado.json','/imagenes/subidas/%2e%2e/_operacion/estado.json','/imagenes/oficina.webp','/panel'])assert.equal(await pedir(camino),null,camino);
 console.log('Archivos: límites, tipos, políticas, registro de soporte y ruta pública aprobados.');
}finally{b.cerrar();await cerrar();}
