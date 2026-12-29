// Reservas, pagos, vencimientos, referencias, archivo y entrega: misma secuencia en Postgres y en SQLite.
import assert from 'node:assert/strict';
import {abrirPar,contenido,cliente,id,manual,servicio,tarjeta,usuario,admin} from './pedidos-ayuda.mjs';
const p=await abrirPar(),falla=(r,mensaje)=>assert.equal(r.error?.message,mensaje),bien=r=>{assert.equal(r.error,undefined);return r.valor;};
const linea=(cantidad,producto='manual-a')=>({id:producto,cantidad,nombre:'x',precio:500}),de=n=>`id='${id(n)}'`;
const u=()=>p.unidades()['manual-a'];
const inicial=contenido(['manual-a',3],['manual-b',5]);
bien(await p.rpc('guardar_catalogo',{...inicial,revision_esperada:0},admin));

// Última unidad y todo o nada.
bien(await p.insertar(...manual(10,[linea(2)])));assert.equal(u(),1);
falla(await p.insertar(...manual(11,[linea(2)])),'STOCK_INSUFICIENTE');
falla(await p.insertar(...manual(11,[linea(1,'manual-b'),linea(2)])),'STOCK_INSUFICIENTE');
assert.deepEqual(p.unidades(),{'manual-a':1,'manual-b':5});assert.equal(p.leer('pedidos_manuales').length,1);assert.equal(p.leer('reservas_inventario_manual').length,1);
await p.compararTablas();
bien(await p.insertar(...manual(12,[linea(1)])));falla(await p.insertar(...tarjeta(13,[linea(1)])),'STOCK_INSUFICIENTE');assert.equal(u(),0);
assert.equal(p.leer('catalogo_publico')[0].contenido.productos[1].disponibilidad,'agotado');
// Pago y cancelación repetidos: una sola vez.
for(let i=0;i<2;i++)bien(await p.actualizar('pedidos_manuales',{estado:'pagado'},de(10)));assert.equal(u(),0);
for(let i=0;i<2;i++)bien(await p.actualizar('pedidos_manuales',{estado:'cancelado'},de(12)));assert.equal(u(),1);
// Líneas repetidas, cantidades inválidas, productos sin control y formas raras.
for(const l of [[linea(1),linea(1)],[linea(0)],[linea(-3)]])falla(await p.insertar(...manual(14,l)),'STOCK_INSUFICIENTE');
for(const articulos of [[linea(1.5)],[linea('dos')],{a:1},'texto',[linea(3e9)],null])assert.ok((await p.insertar(...manual(14,articulos))).error);
bien(await p.insertar(...manual(14,[linea(99,'eurocomp-a'),linea(4,'no-existe'),{cantidad:1},7])));assert.equal(u(),1);
bien(await p.insertar(...manual(15,[linea('1','manual-b')],{estado:'pagado'})));assert.equal(p.leer('reservas_inventario_manual',`pedido='${id(15)}'`)[0].estado,'consumido');
falla(await p.insertar(...manual(15,[])),'duplicate key value violates unique constraint "pedidos_manuales_pkey"');
// Los pedidos de prueba no tocan existencias.
bien(await p.insertar(...tarjeta(16,[linea(99)],{entorno:'pruebas'})));assert.equal(u(),1);
falla(await p.actualizar('pedidos_tilopay',{entorno:'produccion'},de(16)),'ENTORNO_INMUTABLE');
falla(await p.actualizar('pedidos_manuales',{articulos:[]},de(10)),'ARTICULOS_INMUTABLES');
bien(await p.actualizar('pedidos_manuales',{articulos:[{precio:500,nombre:'x',cantidad:2,id:'manual-a'}]},de(10)));

// Vencimiento: SINPE a las 24 h exactas; tarjeta y comprobante nunca por tiempo.
bien(await p.insertar(...manual(20,[linea(1)])));assert.equal(u(),0);
await p.avanzar(24*60-1);bien(await p.rpc('liberar_reservas_inventario'));assert.equal(u(),0);
await p.avanzar(1);for(let i=0;i<2;i++)bien(await p.rpc('liberar_reservas_inventario'));assert.equal(u(),1);
bien(await p.insertar(...tarjeta(21,[linea(1)])));await p.avanzar(60*24*30);bien(await p.rpc('liberar_reservas_inventario'));assert.equal(u(),0);
// Pago tardío de un pedido vencido y sin unidades: se registra con alerta y bloquea la entrega.
const alerta=()=>p.leer('pedidos_manuales',de(20))[0].inventario_alerta;
bien(await p.actualizar('pedidos_manuales',{estado:'pagado'},de(20)));assert.equal(alerta(),true);
falla(await p.actualizar('pedidos_manuales',{estado_entrega:'preparando'},de(20)),'INVENTARIO_REQUIERE_REVISION');
bien(await p.actualizar('pedidos_manuales',{inventario_alerta:false},de(20)));assert.equal(alerta(),true);
bien(await p.actualizar('pedidos_tilopay',{archivado_en:p.ahora().toISOString(),archivado_motivo:'  Intento abandonado '},de(21)));assert.equal(u(),1);
bien(await p.actualizar('pedidos_manuales',{inventario_alerta:false},de(20)));assert.equal(u(),0);assert.equal(alerta(),false);
bien(await p.actualizar('pedidos_manuales',{estado_entrega:'preparando'},de(20)));
// Comprobante recibido: deja de vencer.
bien(await p.insertar(...manual(22,[linea(2,'manual-b')])));bien(await p.actualizar('pedidos_manuales',{estado:'comprobante_recibido'},de(22)));
await p.avanzar(60*48);bien(await p.rpc('liberar_reservas_inventario'));assert.equal(p.unidades()['manual-b'],2);
await p.compararTablas();

// El editor no puede quitar el control con reservas ni guardar con revisión vieja.
const revision=()=>p.leer('catalogo_privado')[0].revision,guardar=(c,r=revision(),quien=admin)=>p.rpc('guardar_catalogo',{...c,revision_esperada:r},quien);
falla(await guardar(contenido(['manual-a',9])),'INVENTARIO_CON_RESERVAS');falla(await guardar(contenido(['manual-a',9],['manual-b',9]),1),'CONFLICTO');
falla(await guardar(inicial,revision(),servicio),'SIN_PERMISO');falla(await guardar(inicial,revision(),usuario(1)),'SIN_PERMISO');
assert.equal((await guardar(inicial,revision(),{rol:'anon'})).error.code,'42501');
bien(await guardar(contenido(['manual-a',0],['manual-b',2])));
const ajustar=(diferencia,producto='manual-a')=>p.rpc('ajustar_existencias_manual',{producto,diferencia});
for(const [diferencia,ok] of [[-1,false],[5,true],[1000000,false],[-5,true]])assert.equal(bien(await ajustar(diferencia)),ok);
assert.equal(bien(await ajustar(1,'eurocomp-a')),false);
falla(await p.rpc('sincronizar_catalogo',{privado:{},visible:{productos:[]},revision_esperada:revision()}),'CATALOGO_INVALIDO');
assert.equal((await p.rpc('sincronizar_catalogo',{privado:{},visible:{},revision_esperada:1},admin)).error.code,'42501');
falla(await p.rpc('sincronizar_catalogo',{privado:{productos:[]},visible:{productos:[]},revision_esperada:revision()}),'INVENTARIO_CON_RESERVAS');
bien(await p.rpc('sincronizar_catalogo',{...contenido(['manual-a',4],['manual-b',2]),revision_esperada:revision()}));
for(const [r,quien,error] of [[0,usuario(1),'SIN_PERMISO'],[1,admin,'CONFLICTO'],[0,admin],[0,admin,'CONFLICTO'],[1,admin]])falla(await p.rpc('guardar_contenido',{privado:{r,b:1,a:'ñ'},visible:{r},revision_esperada:r},quien),error);
await p.compararTablas();

// Referencias: la consulta y su pedido comparten número; no se puede cambiar.
bien(await p.insertar('solicitudes_asesoria',{id:id(50),idioma:'es',articulos:[]}));bien(await p.insertar(...manual(51,[],{solicitud_asesoria_id:id(50),referencia_numero:99999})));
assert.equal(p.leer('pedidos_manuales',de(51))[0].referencia_numero,p.leer('solicitudes_asesoria',de(50))[0].referencia_numero);
for(const cambio of [{referencia_numero:1},{solicitud_asesoria_id:null}])falla(await p.actualizar('pedidos_manuales',cambio,de(51)),'REFERENCIA_INMUTABLE');
falla(await p.actualizar('solicitudes_asesoria',{referencia_numero:1},de(50)),'REFERENCIA_INMUTABLE');

// Entrega: matriz completa por modalidad, y archivo según el estado.
const estados=['pendiente_preparar','preparando','listo_retiro','enviado','entregado'];let n=100;
const archivar=(tabla,cual,motivo)=>p.actualizar(tabla,{archivado_en:'2027-03-01',archivado_motivo:motivo},de(cual));
for(const [crear,tabla] of [[manual,'pedidos_manuales'],[tarjeta,'pedidos_tilopay']])for(const modalidad of ['retiro','envio','express','digital',undefined]){
 bien(await p.insertar(...crear(++n,[],{cliente:cliente(modalidad)})));const actual=()=>p.leer(tabla,de(n))[0].estado_entrega;
 falla(await p.actualizar(tabla,{estado_entrega:'preparando'},de(n)),'payment_required');bien(await p.actualizar(tabla,{estado:'pagado'},de(n)));
 while(actual()!=='entregado'){
  falla(await archivar(tabla,n,'Pedido en curso'),'invalid_archive');
  const antes=actual();let avances=0;
  for(const destino of estados)if(destino!==antes&&!avances&&!(await p.actualizar(tabla,{estado_entrega:destino},de(n))).error)avances++;
  assert.equal(avances,1);
 }
 for(const destino of estados.slice(0,4))falla(await p.actualizar(tabla,{estado_entrega:destino},de(n)),'invalid_delivery_transition');
 bien(await archivar(tabla,n,'Entregado'));falla(await p.actualizar(tabla,{archivado_en:'2027-04-01'},de(n)),'invalid_archive');
}
falla(await p.insertar(...manual(200,[],{estado_entrega:'enviado'})),'invalid_delivery_transition');falla(await p.insertar(...manual(200,[],{archivado_motivo:'abc'})),'invalid_archive');
bien(await p.insertar(...tarjeta(201,[linea(1)],{estado:'pendiente'})));
for(const motivo of [null,'  a ','x'.repeat(1001)])falla(await archivar('pedidos_tilopay',201,motivo),'invalid_archive');
bien(await archivar('pedidos_tilopay',201,' Demostración 😀 '));
falla(await p.actualizar('pedidos_tilopay',{archivado_motivo:'Otro motivo'},de(201)),'archive_reason_immutable');
bien(await p.actualizar('pedidos_tilopay',{estado:'pagado'},de(201)));assert.equal(p.leer('pedidos_tilopay',de(201))[0].archivado_en,null);
bien(await p.insertar(...manual(202,[],{estado:'comprobante_recibido'})));falla(await archivar('pedidos_manuales',202,'Sin revisar'),'invalid_archive');
for(const [estado,error] of [['solicitada','invalid_archive'],['aprobada','invalid_archive'],['procesando','invalid_archive'],['utilizada']]){bien(await p.actualizar('solicitudes_asesoria',{estado},de(50)));falla(await archivar('solicitudes_asesoria',50,'Consulta lista'),error);}
await p.compararTablas();
// Restricción que falla después de los disparadores: nada queda a medias.
assert.equal((await p.insertar(...manual(203,[linea(1)],{total_cobrar:0}))).error.code,'23514');
assert.equal((await p.insertar(...manual(203,[linea(1)],{solicitud_asesoria_id:id(999)}))).error.code,'23503');
await p.compararTablas();await p.cerrar();
console.log('Inventario, referencias, archivo y entrega: mismos resultados, errores y tablas que Postgres.');
