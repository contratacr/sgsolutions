// Secuencia aleatoria con semilla fija: la misma vida de pedidos en Postgres y en SQLite, con invariantes de inventario.
// SG_SEMILLA y SG_PASOS permiten repetir o alargar la corrida.
import assert from 'node:assert/strict';
import {abrirPar,admin,cliente,contenido,id,manual,semilla,tarjeta,usuario} from './pedidos-ayuda.mjs';
const numero=Number(process.env.SG_SEMILLA??20261229),pasos=Number(process.env.SG_PASOS??1500),azar=semilla(numero),entero=n=>Math.floor(azar()*n),uno=l=>l[entero(l.length)];
const p=await abrirPar(),ids=['manual-a','manual-b','manual-c','manual-d'],cuenta={},errores={};
// Unidades puestas por el editor, para comprobar que las vendidas y reservadas nunca superan las que hubo.
let revisionLeida=0,puestas={};
const inicial=ids.map((x,i)=>[x,2+i*2]);await p.rpc('guardar_catalogo',{...contenido(...inicial),revision_esperada:0},admin);puestas=Object.fromEntries(inicial);
const pedidos=[];let n=0,token=0;
const este=x=>`id='${id(x.n)}'`,cambiar=(x,c)=>p.actualizar(x.tabla,c,este(x));
const acciones={
 alta:async()=>{
  const lineas=Array.from({length:1+entero(3)},()=>({id:uno([...ids,'eurocomp-a']),cantidad:azar()<.04?0:1+entero(3),precio:500})),crear=uno([manual,tarjeta]);n++;await p.avanzar(1/60000);
  const mas={cliente:cliente(uno(['retiro','envio','express','digital']),uno(['cliente@example.test','ajeno@example.test'])),...(azar()<.1?{estado:'pagado'}:{}),...(azar()<.08?{entorno:'pruebas'}:{}),...(azar()<.04?{[crear===manual?'total_cobrar':'total']:-1}:{})};
  const [tabla,fila]=crear(n,lineas,mas),r=await p.insertar(tabla,fila);if(!r.error)pedidos.push({n,tabla});return r;},
 pagar:()=>cambiar(uno(pedidos),{estado:'pagado'}),
 cancelar:()=>{const x=uno(pedidos);return cambiar(x,{estado:x.tabla==='pedidos_manuales'?'cancelado':'rechazado'});},
 comprobante:()=>{const x=uno(pedidos.filter(x=>x.tabla==='pedidos_manuales'));return p.actualizar(x.tabla,{estado:'comprobante_recibido'},`${este(x)} and estado='pendiente_pago'`);},
 archivar:()=>cambiar(uno(pedidos),{archivado_en:p.ahora().toISOString(),archivado_motivo:uno(['Abandonado','x',null])}),
 restaurar:()=>cambiar(uno(pedidos),{archivado_en:null}),
 // Una fila por vez, como el panel: si varias compiten por la última unidad, Postgres no define cuál va primero.
 resolver:()=>{const {tabla}=uno(pedidos),pendientes=p.leer(tabla,"estado='pagado' and inventario_alerta");return pendientes.length?p.actualizar(tabla,{inventario_alerta:false},`id='${uno(pendientes).id}'`):{};},
 entrega:()=>cambiar(uno(pedidos),{estado_entrega:uno(['preparando','listo_retiro','enviado','entregado'])}),
 tiempo:async()=>{await p.avanzar(uno([1,7,60,600,1440]));return {};},
 vencer:()=>p.rpc('liberar_reservas_inventario'),
 leerEditor:async()=>{revisionLeida=p.leer('catalogo_privado')[0].revision;return {};},
 editar:async()=>{
  // El editor guarda con la revisión que leyó: si hubo una venta en medio debe perder.
  const actuales=p.unidades(),nuevas=ids.filter(()=>azar()<.95).map(x=>[x,azar()<.3?entero(12):actuales[x]??0]);
  const r=await p.rpc('guardar_catalogo',{...contenido(...nuevas),revision_esperada:azar()<.6?p.leer('catalogo_privado')[0].revision:revisionLeida},admin);
  if(!r.error)for(const x of ids)puestas[x]+=(Object.fromEntries(nuevas)[x]??0)-(actuales[x]??0);return r;},
 publicar:async()=>{
  await p.avanzar(60);const t=id(800000+ ++token);assert.equal((await p.rpc('iniciar_eurocomp_programado',{nuevo_token:t})).valor,true);await p.rpc('preparar_publicacion_eurocomp',{token_esperado:t,nuevo_catalogo:{fecha:'x',articulos:[{codigo:'a'}]}});
  const c=contenido(...Object.entries(p.unidades())),revision_esperada=p.leer('catalogo_privado')[0].revision-(azar()<.2?1:0),args={token_esperado:t,nuevo_catalogo:null,...c,revision_esperada};
  const r=await p.rpc('publicar_eurocomp',args);if(!r.error)assert.deepEqual(await p.rpc('publicar_eurocomp',args),r);return r;},
 conciliar:()=>p.rpc('reservar_conciliacion_tarjeta'),
 cuenta:()=>p.rpc('mis_pedidos_referencias',{},usuario(1))
};
const pesos={alta:30,pagar:14,cancelar:10,comprobante:6,archivar:8,restaurar:3,resolver:4,entrega:8,tiempo:8,vencer:4,leerEditor:4,editar:8,publicar:2,conciliar:3,cuenta:1},bolsa=Object.entries(pesos).flatMap(([a,k])=>Array(k).fill(a));
/** Unidades disponibles + reservadas + vendidas = unidades que puso el editor. */
function invariante(paso){
 const disponibles=p.unidades(),fuera=Object.fromEntries(ids.map(x=>[x,0]));
 for(const r of p.leer('reservas_inventario_manual',"estado<>'liberado'"))fuera[r.producto]+=r.cantidad;
 for(const x of ids){assert.ok((disponibles[x]??0)>=0);assert.equal((disponibles[x]??0)+fuera[x],puestas[x],`semilla ${numero}, paso ${paso}: ${x}`);}
}
for(let paso=1;paso<=pasos;paso++){
 const accion=paso<10?'alta':uno(bolsa);if(accion==='comprobante'&&!pedidos.some(x=>x.tabla==='pedidos_manuales'))continue;
 let r;try{r=await acciones[accion]();}catch(e){e.message=`semilla ${numero}, paso ${paso}, ${accion}: ${e.message}`;throw e;}
 cuenta[accion]=(cuenta[accion]??0)+1;if(r.error)errores[r.error.message.slice(0,60)]=(errores[r.error.message.slice(0,60)]??0)+1;
 invariante(paso);if(paso%50===0||paso===pasos)await p.compararTablas();
}
const alertas=p.leer('pedidos_manuales','inventario_alerta').length+p.leer('pedidos_tilopay','inventario_alerta').length;
await p.cerrar();
console.log(`Secuencia aleatoria (semilla ${numero}, ${pasos} pasos): estado idéntico a Postgres. ${pedidos.length} pedidos, ${alertas} con alerta al final.`);
console.log(JSON.stringify({acciones:cuenta,errores_iguales:errores}));
