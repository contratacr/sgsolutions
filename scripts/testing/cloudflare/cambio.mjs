// Ensayo del día del cambio (docs/migracion-cloudflare.md) con el Worker compilado y todos los servicios simulados:
// pausa → tarjeta en curso que termina → copia → comparación → activación → ingreso de un administrador → vuelta a Supabase
// sin pérdida → segundo intento → reapertura.   npm run test:cambio [-- --sin-compilar]
import {hashSync} from 'bcryptjs';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {ORDEN_TABLAS} from '../../../datos/operacion.ts';
import {codigoTotp} from '../../../tests/ayudas/totp.mjs';
import {abrir,compilar,cookieSesion,crearMundo,id,SITIO} from './arnes-worker.mjs';
import {MANUAL,Nav,comprobante,sinpe,tarjeta} from './navegante.mjs';

const temporal=mkdtempSync(path.join(tmpdir(),'sg-cambio-')),datos=path.join(temporal,'datos');
const LLAVES={SG_FIRMA_LLAVE:'f'.repeat(40),SG_CUENTAS_LLAVE:Buffer.alloc(32,7).toString('base64'),GOOGLE_CLIENT_ID:'x.apps.googleusercontent.com'};
const PAUSA={SG_PAUSA:'1'},CF={SG_DATOS:'cloudflare'};
let w,m;
try{
 const compilado=compilar(path.join(temporal,'paquete'),{reutilizar:process.argv.includes('--sin-compilar')});
 m=await crearMundo();
 const paso=t=>console.log(`· ${t}`),personas=[];
 const persona=ip=>{const n=new Nav(w,ip);personas.push(n);return n;};
 /** Cambia las variables como lo haría `wrangler secret put`: nueva versión, mismos datos. */
 const publicar=async vars=>{await w?.cerrar();w=await abrir(m,compilado,{...LLAVES,...vars},datos);for(const n of personas)n.w=w;};
 const r2=()=>w.mf.getR2Bucket('ARCHIVOS'),json=async k=>{const o=await (await r2()).get('_operacion/'+k);return o&&JSON.parse(await o.text());};
 const cron=()=>w.cron('*/15 * * * *');
 /** Sube la orden y espera el resultado; si queda en espera devuelve el motivo. */
 const orden=async o=>{await (await r2()).put('_operacion/orden.json',JSON.stringify(o));for(let i=0;i<10;i++){await cron();const r=await json(`resultados/${o.id}.json`);if(r)return r;const e=await json('estado.json');if(e?.espera)return {espera:e.espera};}throw new Error('orden sin resultado '+o.id);};
 const nueva=async(tabla,columnas='*',filtros=[])=>(await w.base('consultar',{tabla,accion:'select',columnas,filtros},{rol:'servicio'})).data;
 const supabase=()=>JSON.stringify(ORDEN_TABLAS.map(t=>[t,m.sql.exec(`select * from ${t}`).toArray()]));
 const retorno=(n,p)=>n.ir('/api/pagos/tilopay/resultado?returnData='+btoa(p));
 const donde=r=>[r.status,(r.headers.get('location')??'').replace(SITIO,'')];
 const compras=desde=>m.meta.slice(desde).flatMap(x=>x.data).filter(d=>d.event_name==='Purchase').map(d=>d.event_id);
 const aSupabase=desde=>m.registro.slice(desde).filter(x=>x.u.startsWith('SB'));
 const texto=async(n,ruta)=>(await n.ir(ruta)).text();
 const AVISO=/class="aviso-pausa"[^>]*>Estamos en mantenimiento/,NOTICE=/class="aviso-pausa"[^>]*>We are under maintenance/;

 // 1. Tienda abierta en Supabase, con una tarjeta pagada y dos a medias.
 await publicar({});
 const v=persona('2.2.2.2'),v2=persona('2.2.2.5'),cliente=persona('2.2.2.3').poner(cookieSesion(m,2)),admin=persona('2.2.2.4').poner(cookieSesion(m,1));
 for(const n of [v,v2])assert.equal((await n.post('/api/publicidad/contexto',{permitir:true,version:'2026-10-20-campanas-v1',adquisicion:{canal:'facebook',medio:'pago',campana:'sg_ventas_tienda_20261028'}})).status,200);
 const s1=await sinpe(cliente);assert.equal(s1.st,201,JSON.stringify(s1));await comprobante(v,s1.url);
 m.tarjeta='aprobada';const t0=await tarjeta(v);assert.match(donde(await retorno(v,t0.pedido))[1],/estado=pagado/);
 m.tarjeta='sin';const t1=await tarjeta(v),t2=await tarjeta(v2);assert.ok(t1.pedido&&t2.pedido);
 await cron();assert.equal(compras(0).length,1);
 assert.doesNotMatch(await texto(v,'/'),AVISO);

 // 2. Pausa: la tienda se ve, con aviso; nada se guarda salvo el final de las tarjetas ya iniciadas.
 await publicar(PAUSA);
 const cerrada=async nombre=>{
  const n=persona('4.4.4.'+personas.length);
  for(const ruta of ['/','/tienda','/tienda/'+MANUAL,'/pagar','/cuenta','/admin']){let r=await n.ir(ruta);if(r.status===308)r=await n.ir(donde(r)[1]);assert.equal(r.status,200,`${nombre} ${ruta}`);assert.match(await r.text(),AVISO,`${nombre} ${ruta}`);}
  n.poner('NEXT_LOCALE=en');const ingles=await n.accion('/','cambiarIdioma',{idioma:'en'});assert.ok(ingles.status<400);assert.match(await texto(n,'/'),NOTICE);
  const antes=supabase(),propios=JSON.stringify((await w.base('operar','estado')).tablas);
  for(const ruta of ['/api/compra/verificar','/api/pedidos/manual','/api/pedidos/manual/comprobante','/api/pagos/tilopay/iniciar','/api/asesoria','/api/empresas'])assert.equal((await n.post(ruta,{})).status,503,ruta);
  for(const ruta of ['/api/estadisticas','/api/actividad','/api/publicidad/evento'])assert.equal((await n.post(ruta,{})).status,204,ruta);
  for(const [q,ruta,accion] of [[cliente,'/cuenta','guardarDatosCompra'],[admin,'/panel/pedidos','actualizarPedidoManual']])assert.equal((await q.accion(ruta,accion,{id:'x'})).headers.get('x-action-redirect'),ruta+';push');
  assert.equal(supabase(),antes);assert.equal(JSON.stringify((await w.base('operar','estado')).tablas),propios);
 };
 await cerrada('supabase');assert.equal((await admin.ir('/panel/pedidos')).status,200,'el panel se consulta');
 assert.deepEqual(await w.cron('17 * * * *'),['fulfilled:apagado']);
 // Una vuelve con el navegador; la otra lo cerró y la termina el cron.
 m.tarjeta='aprobada';let correos=m.correos.length;
 assert.match(donde(await retorno(v,t1.pedido))[1],/estado=pagado/);
 m.sql.exec("update pedidos_tilopay set creado_en='2026-12-28T00:00:00.000000+00:00',conciliacion_proxima_en='2026-12-28T00:00:00.000000+00:00' where id=?",t2.pedido);
 await cron();
 assert.deepEqual(m.sql.exec('select estado from pedidos_tilopay').toArray().map(x=>x.estado),['pagado','pagado','pagado']);
 assert.equal(m.correos.length-correos,4,'cliente y equipo, por cada tarjeta');assert.equal(compras(0).length,1,'la conversión espera a la reapertura');
 paso('pausa en Supabase: tienda visible con aviso ES/EN, escrituras cerradas y dos tarjetas terminadas');

 // 3. Copia, comparación y activación. Cada orden espera su estado sin gastarse.
 const secuencias={asesoria_numero_seq:340};let final=supabase();
 const copiar=async n=>{
  const r=await orden({id:`copia-${n}`,accion:'importar',secuencias});assert.equal(r.resultado,'lista',JSON.stringify(r));
  assert.equal((await orden({id:`comparar-${n}`,accion:'comparar'})).resultado,'iguales');
  assert.deepEqual(await orden({id:`activar-${n}`,accion:'activar'}),{espera:'SG_DATOS_REQUERIDA'});
  await publicar({...PAUSA,...CF});
  const visita=persona('5.5.5.'+n);assert.ok((await visita.ir('/api/catalogo?q=QA')).status>=500,'sin activar no sirve datos');assert.match(await texto(visita,'/tienda'),/>Estamos actualizando el sitio/);
  await cron();const a=await json(`resultados/activar-${n}.json`);assert.equal(a?.resultado,'activa',JSON.stringify(a??await json('estado.json')));
  assert.equal(supabase(),final,'copiar y activar no escriben en Supabase');
 };
 const prueba=await orden({id:'estado-1',accion:'estado'});assert.deepEqual(prueba.configuracion.faltan,[]);assert.equal(prueba.configuracion.banderas.SG_PAUSA,'puesta');
 await copiar(1);
 paso('copia, comparación y activación por órdenes');

 // 4. En pausa con la base nueva: mismas puertas cerradas; un administrador crea contraseña, doble factor y revisa.
 let inicio=m.registro.length;
 await cerrada('cloudflare');
 for(const p of [t0,t1])assert.match(donde(await retorno(v,p.pedido))[1],/estado=pagado/);
 assert.match(await texto(persona('9.9.9.1'),s1.urlCorta),new RegExp(s1.numero));
 const entrar=async(n,clave)=>n.accion('/admin','iniciarSesion',{correo:'admin@ejemplo.test',clave},'');
 const ingresar=async k=>{
  const jefe=persona('6.6.6.'+k),otro=persona('6.6.7.'+k),clave='Nueva!Clave'+k;correos=m.correos.length;
  // Sin traer las credenciales: el mismo aviso para una cuenta importada y para un correo que no existe.
  const ingreso=(correo,ruta,accion,extra={})=>otro.accion(ruta,accion,{correo,clave:'Vieja!2345',...extra},'').then(r=>r.text());
  for(const c of ['admin@ejemplo.test','nadie@ejemplo.test'])assert.match(await ingreso(c,'/admin','iniciarSesion'),/:"error"/);
  for(const c of ['cliente@ejemplo.test','nadie@ejemplo.test'])assert.match(await ingreso(c,'/cuenta','accederCliente',{modo:'login'}),/:"credenciales"/);
  // Recuperar: igual respuesta; en pausa solo llega el correo del administrador.
  for(const correo of ['cliente@ejemplo.test','nadie@ejemplo.test','admin@ejemplo.test'])assert.match(await (await jefe.accion('/cuenta','accederCliente',{modo:'recuperar',correo},'')).text(),/recuperacionEnviada/);
  const enviados=m.correos.slice(correos);assert.deepEqual(enviados.map(c=>c.to[0].email),['admin@ejemplo.test']);
  const enlace=/https:\/\/sgsolutionscr\.com(\/cuenta\/confirmar\?[^"\s<]+)/.exec(enviados[0].textContent??enviados[0].htmlContent)[1].replaceAll('&amp;','&');
  assert.deepEqual(donde(await jefe.ir(enlace)),[307,'/cuenta/recuperar']);
  const guardada=await jefe.accion('/cuenta/recuperar','actualizarClaveCliente',{clave,confirmar:clave},'');assert.match(guardada.headers.get('x-action-redirect')??await guardada.text(),/clave=actualizada/);
  const nuevo=persona('6.6.8.'+k);assert.match((await entrar(nuevo,clave)).headers.get('x-action-redirect')??'',/doble-factor/);
  // El primer doble factor necesita la orden privada; el siguiente ya lo autoriza otro administrador.
  assert.match(await (await nuevo.accionSimple('/admin/doble-factor','prepararAutenticador')).text(),/altaSinPermiso/);
  assert.equal((await orden({id:'factor-'+k,accion:'permitir-factor',usuario:id(1)})).resultado,'permiso-abierto');
  const alta=await (await nuevo.accionSimple('/admin/doble-factor','prepararAutenticador')).text(),factor=/"factor":"([^"]+)"/.exec(alta)?.[1],secreto=/"secreto":"([^"]+)"/.exec(alta)?.[1];assert.ok(factor&&secreto,alta.slice(0,300));
  const listo=await nuevo.accion('/admin/doble-factor','verificarAutenticador',{factor,codigo:codigoTotp(secreto)},'');assert.match(listo.headers.get('x-action-redirect')??await listo.text(),/\/panel/);
  const panel=await nuevo.ir('/panel/pedidos');assert.equal(panel.status,200);assert.match(await panel.text(),new RegExp(s1.numero));
  assert.equal((await nuevo.accion('/panel/pedidos','actualizarPedidoManual',{id:'x',estado:'pagado'})).headers.get('x-action-redirect'),'/panel/pedidos;push');
  return nuevo;
 };
 await ingresar(1);
 assert.equal((await w.base('operar','estado')).abierta,false,'probar en pausa no abre la base');
 assert.deepEqual(aSupabase(inicio),[],'con la base nueva no hay tráfico a Supabase');
 paso('administrador con contraseña y doble factor nuevos; panel de solo consulta; sin tráfico a Supabase');

 // 5. Vuelta a Supabase antes de reabrir: nada perdido y la tienda vende.
 await publicar({});assert.equal(supabase(),final);
 assert.equal((await cliente.ir('/api/favoritos')).status,200,'las sesiones anteriores siguen');assert.equal((await admin.ir('/panel/pedidos')).status,200);
 const s2=await sinpe(persona('7.7.7.1'));assert.equal(s2.st,201);
 await cron();let hechas=compras(0);assert.equal(hechas.length,3,'las dos tarjetas de la pausa registran su conversión');assert.equal(new Set(hechas).size,3);
 paso('vuelta a Supabase antes de reabrir: mismos datos, sesiones y ventas');

 // 6. Segundo intento con lo vendido entretanto, y reapertura.
 await publicar(PAUSA);final=supabase();
 // Activa pero nunca abierta: se copia de nuevo sin más.
 await copiar(2);
 // Contraseña y doble factor que ya tenía en Supabase: entra igual que siempre, sin crear nada.
 const previa='Anterior!2026',secretoPrevio='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',factorPrevio='00000000-0000-4000-8000-0000000000f1';
 m.credenciales=[{id:id(1),clave:hashSync(previa,10).replace('$2b$','$2a$'),factores:[{id:factorPrevio,nombre:'SG Solutions',secreto:secretoPrevio,creado_en:'2026-10-01T10:00:00.123456+00:00'}]}];
 const traidas=await orden({id:'credenciales-1',accion:'credenciales'});assert.deepEqual([traidas.resultado,traidas.recibidas,traidas.claves,traidas.factores,traidas.desconocidas],['credenciales',1,1,1,0]);
 assert.doesNotMatch(JSON.stringify(traidas),/\$2a|JBSW|ejemplo/);
 const jefe=persona('6.6.8.2');assert.match(await (await entrar(jefe,'Otra!Clave9')).text(),/:"error"/);
 assert.match((await entrar(jefe,previa)).headers.get('x-action-redirect')??'',/doble-factor/);
 assert.match(await texto(jefe,'/admin/doble-factor'),new RegExp(factorPrevio));
 const conCodigo=await jefe.accion('/admin/doble-factor','verificarAutenticador',{factor:factorPrevio,codigo:codigoTotp(secretoPrevio)},'');assert.match(conCodigo.headers.get('x-action-redirect')??await conCodigo.text(),/\/panel/);
 assert.match((await entrar(persona('6.6.8.3'),previa)).headers.get('x-action-redirect')??'',/doble-factor/,'también después de renovar el hash');
 paso('contraseña y doble factor anteriores: el administrador entra sin crear nada');
 correos=m.correos.length;await publicar(CF);inicio=m.registro.length;
 assert.doesNotMatch(await texto(v,'/'),AVISO);
 const s3=await sinpe(persona('7.7.7.2'));assert.equal(s3.st,201,JSON.stringify(s3));
 const numero=s=>Number(s.numero.replace(/\D/g,''));assert.ok(numero(s3)>numero(s2)+99,`${s2.numero} → ${s3.numero}`);
 const t3=await tarjeta(persona('7.7.7.3'));assert.match(donde(await retorno(v,t3.pedido))[1],/estado=pagado/);
 assert.match(await texto(persona('9.9.9.2'),s3.urlCorta),new RegExp(s3.numero));
 for(const p of [t0,t1,t2])assert.match(donde(await retorno(v,p.pedido))[1],/estado=pagado/);
 for(let i=0;i<2;i++)await cron();
 assert.deepEqual(compras(0),hechas,'ninguna conversión anterior se repite');
 assert.ok((await nueva('correos_pago_tarjeta','pedido_id,estado')).every(c=>c.estado==='enviado'));
 assert.equal((await jefe.ir('/panel/pedidos')).status,200);
 assert.deepEqual(aSupabase(inicio),[]);assert.equal(supabase(),final);
 assert.equal((await w.base('operar','estado')).abierta,true);
 assert.deepEqual(await w.cron('7 * * * *'),['fulfilled:hecho']);assert.ok((await (await w.mf.getR2Bucket('RESPALDOS')).list({prefix:'origen/cloudflare-'})).objects.length);
 assert.deepEqual(await orden({id:'copia-3',accion:'importar'}),{espera:'BASE_ACTIVA'});
 paso('reapertura: numeración con margen, pagos, respaldo inmediato y base protegida contra otra importación');
 const sinSimular=m.registro.filter(x=>x.s===501);assert.deepEqual(sinSimular,[]);
 console.log('Día del cambio: aprobado.');
}catch(e){console.error((m?.log??[]).join('').split('\n').filter(x=>x.trim()&&!/^\s+at /.test(x)).slice(-15).join('\n'));throw e;}
finally{await w?.cerrar();rmSync(temporal,{recursive:true,force:true});}
