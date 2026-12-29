// Conciliación, historial de la cuenta, solicitudes de empresa, medición de pagos y popularidad.
import assert from 'node:assert/strict';
import {abrirPar,admin,cliente,contenido,id,manual,servicio,tarjeta,usuario} from './pedidos-ayuda.mjs';
const p=await abrirPar(),bien=r=>{assert.equal(r.error,undefined);return r.valor;},hace=min=>new Date(p.ahora().getTime()-min*60000).toISOString();
const alta=async fila=>bien(await p.insertar(...fila)),HORA=60,DIA=1440;
bien(await p.rpc('guardar_catalogo',{...contenido(['manual-a',50]),revision_esperada:0},admin));

// Conciliación: solo producción, de 2 minutos a 7 días (límites exactos incluidos), con espera según antigüedad y tandas de 12.
const edades=[1,2,3,59,60,61,DIA-1,DIA,DIA+1,7*DIA-1,7*DIA,7*DIA+1];let n=1;
for(const edad of edades)for(const estado of ['pendiente','rechazado'])await alta(tarjeta(n++,[],{estado,creado_en:hace(edad),conciliacion_proxima_en:hace(edad)}));
await alta(tarjeta(n++,[],{entorno:'pruebas',creado_en:hace(40),conciliacion_proxima_en:hace(40)}));
for(const enviados of [0,1,2]){await alta(tarjeta(n,[],{estado:'pagado',creado_en:hace(30),conciliacion_proxima_en:hace(30)}));for(const destinatario of ['cliente','equipo'].slice(0,enviados))await alta(['correos_pago_tarjeta',{pedido_id:id(n),destinatario,estado:'enviado'}]);n++;}
await alta(tarjeta(n,[{id:'manual-a',cantidad:1}],{estado:'error',creado_en:hace(20),conciliacion_proxima_en:hace(20),aviso_intento_estado:'enviando'}));
const vistos=new Set();let tanda,total=0;
while((tanda=bien(await p.rpc('reservar_conciliacion_tarjeta'))).length){assert.ok(tanda.length<=12);for(const f of tanda){assert.ok(!vistos.has(f.id));vistos.add(f.id);}total+=tanda.length;}
assert.equal(total,19);assert.equal(p.leer('pedidos_tilopay',`id='${id(n)}'`)[0].aviso_intento_estado,'incierto');
await p.avanzar(15);assert.ok(bien(await p.rpc('reservar_conciliacion_tarjeta')).length);await p.avanzar(6*HORA);bien(await p.rpc('reservar_conciliacion_tarjeta'));
await p.compararTablas();

// Historial: solo con correo confirmado y cuenta habilitada; vincula una vez y no toma pedidos de otra cuenta ni de pruebas.
const correo=c=>({cliente:cliente('retiro',c)});
await alta(manual(200,[],{...correo(' CLIENTE@example.test '),creado_en:hace(1)}));await alta(manual(201,[],{...correo('otro@example.test'),creado_en:hace(2)}));await alta(manual(202,[],{cliente:{nombre:'Sin correo'},creado_en:hace(3)}));
await alta(manual(203,[],{...correo('cliente@example.test'),cliente_usuario_id:id(3),creado_en:hace(4)}));await alta(manual(204,[],{total_cobrar:null,costo_envio:null,estado:'revision',creado_en:hace(5)}));
for(const f of ['mis_pedidos','mis_pedidos_referencias']){for(const quien of [usuario(2),usuario(3),servicio])bien(await p.rpc(f,{},quien));assert.equal((await p.rpc(f,{},{rol:'anon'})).error.code,'42501');}
assert.equal(bien(await p.rpc('mis_pedidos',{},usuario(3))).length,0);
for(let i=0;i<110;i++)await alta(manual(1000+i,[],{creado_en:hace(10*DIA+i*7)}));
const propios=bien(await p.rpc('mis_pedidos_referencias',{},usuario(1)));assert.equal(propios.length,100);assert.ok(propios.every(x=>x.referencia_numero>0));assert.ok(!propios.some(x=>[id(201),id(202),id(203),id(25)].includes(x.id)));
assert.equal(typeof propios.find(x=>x.origen==='tarjeta').total,'number');bien(await p.rpc('mis_pedidos',{},usuario(1)));
await p.compararTablas();

// Solicitudes de empresa: cinco intentos, espera y rescate tras diez minutos exactos.
const pedir=()=>p.rpc('reservar_solicitud_empresa',{identificador:id(300)}).then(bien);
assert.equal((await pedir()).length,0);await alta(['solicitudes_empresas',{id:id(300),idioma:'es',plan:1,datos:{correo:'a@example.test'},clave_solicitud:id(301)}]);
assert.equal((await pedir())[0].intentos,1);assert.equal((await pedir()).length,0);await p.avanzar(10);assert.equal((await pedir()).length,0);await p.avanzar(1);assert.equal((await pedir()).length,1);
bien(await p.actualizar('solicitudes_empresas',{estado:'recibida',proximo_en:hace(-5)},`id='${id(300)}'`));assert.equal((await pedir()).length,0);await p.avanzar(5);assert.equal((await pedir())[0].intentos,3);
for(let i=0;i<2;i++){await p.avanzar(11);assert.equal((await pedir()).length,1);}await p.avanzar(11);assert.equal((await pedir()).length,0);

// Medición: ocho por tanda, solo pagos reales y dentro de 30 días.
bien(await p.actualizar('pedidos_manuales',{estado:'pagado'},`creado_en<'${hace(10*DIA)}'`));
let k=0;const medir=(tipo,operacion,mas={})=>alta(['medicion_operaciones',{clave:String(++k).padStart(43,'A'),tipo,operacion,excluir:false,contexto:{vence:k},idioma:'es',creado_en:hace(100-k),...mas}]);
for(let i=0;i<10;i++)await medir('manual',id(1080+i));await medir('manual',id(200));await medir('manual',id(1070),{excluir:true});await medir('manual',id(1071),{conversion_registrada:true});await medir('manual',id(1072),{creado_en:hace(30*DIA)});
await medir('tarjeta',id(26),{creado_en:hace(5000)});await medir('tarjeta',id(25),{creado_en:hace(5001)});await medir('empresa',id(300),{creado_en:hace(5002)});
const pagos=bien(await p.rpc('medicion_pagos_pendientes'));assert.equal(pagos.length,8);assert.equal(pagos[0].operacion,id(26));

// Popularidad: el corte de vistas es por día de Costa Rica; probar a ambos lados de la medianoche local (06:00 UTC).
const L=(producto,cantidad)=>({id:producto,cantidad});
await alta(manual(400,[L('eurocomp-a',2),L('eurocomp-b','7'),L('eurocomp-b',100),L('eurocomp-c',0),{cantidad:3}],{estado:'pagado'}));await alta(tarjeta(401,[L('eurocomp-a',99)],{estado:'pagado'}));await alta(tarjeta(402,[L('eurocomp-a',99)],{estado:'pagado',entorno:'pruebas'}));
for(const [fecha,cantidad] of [['2026-11-28',1],['2026-11-29',10],['2026-11-30',100],['2026-12-01',1000]])await alta(['productos_vistas_diarias',{fecha,producto_id:'eurocomp-a',cantidad}]);
const puntos=async()=>Object.fromEntries(bien(await p.rpc('popularidad_catalogo')).map(x=>[x.producto_id,x.puntuacion]));
const antes=await puntos();assert.equal(antes['eurocomp-a']%10000,1010+1110);assert.equal(antes['eurocomp-b'],70);
const hasta=async iso=>p.avanzar((Date.parse(iso)-p.ahora().getTime())/60000);
await hasta('2026-12-31T05:59:59.999Z');assert.equal((await puntos())['eurocomp-a'],1010+1100);await hasta('2026-12-31T06:00:00Z');assert.equal((await puntos())['eurocomp-a'],1010+1000);
await p.compararTablas();await p.cerrar();
console.log('Conciliación, historial, solicitudes, medición y popularidad: iguales a Postgres.');
