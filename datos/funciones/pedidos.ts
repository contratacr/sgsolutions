// Reglas y consultas de pedidos (SINPE, transferencia y tarjeta) y de solicitudes. El inventario está en inventario.ts.
import {hoyCostaRica} from '../conversion';
import {implementarDisparador} from '../disparadores';
import {cuentas} from '../enganche';
import {actualizar,actualizarRegistros,buscarUna,insertar,leerRegistros} from '../escritura';
import type {Contexto} from '../tipos';
import {definirFuncion} from './index';
import {falla,momento} from './inventario';
import {elementos,recortar,texto} from './json';

// Número público estable por operación: una consulta y el pedido que sale de ella comparten referencia.
implementarDisparador('asignar_referencia_pedido',({ctx,tabla,operacion,nueva,vieja})=>{
 if(operacion==='actualizar'){
  if(nueva.referencia_numero!==vieja.referencia_numero||nueva.id!==vieja.id||tabla!=='solicitudes_asesoria'&&nueva.solicitud_asesoria_id!==vieja.solicitud_asesoria_id)throw falla('REFERENCIA_INMUTABLE');
  return;
 }
 const id=(tabla==='solicitudes_asesoria'?null:nueva.solicitud_asesoria_id)??nueva.id;
 nueva.referencia_numero=(buscarUna(ctx,'referencias_pedido','operacion_id=?',id as string|null)??insertar(ctx,'referencias_pedido',{operacion_id:id})).numero;
});

implementarDisparador('validar_archivo_panel',({ctx,tabla,operacion,nueva,vieja})=>{
 if(operacion==='insertar'){if(nueva.archivado_en!==null||nueva.archivado_motivo!==null)throw falla('invalid_archive');return;}
 const asesoria=tabla==='solicitudes_asesoria',estado=String(nueva.estado);
 // Un pago confirmado después del archivo vuelve a la bandeja y conserva el motivo como historial.
 if(!asesoria&&vieja.estado!=='pagado'&&estado==='pagado'){nueva.archivado_en=null;return;}
 if(nueva.archivado_en===null||nueva.archivado_en===vieja.archivado_en){
  if(nueva.archivado_motivo!==vieja.archivado_motivo)throw falla('archive_reason_immutable');
  return;
 }
 const permitido=asesoria?['utilizada','cancelada'].includes(estado)
  :(tabla==='pedidos_manuales'?['revision','pendiente_pago','cancelado']:['iniciado','pendiente','rechazado','error']).includes(estado)||estado==='pagado'&&nueva.estado_entrega==='entregado';
 const motivo=recortar(String(nueva.archivado_motivo??'')),largo=[...motivo].length;
 if(vieja.archivado_en!==null||!permitido||largo<3||largo>1000)throw falla('invalid_archive');
 nueva.archivado_en=momento(ctx);nueva.archivado_motivo=motivo;
});

implementarDisparador('validar_estado_entrega',({ctx,operacion,nueva,vieja})=>{
 const de=vieja.estado_entrega,a=nueva.estado_entrega;
 // Un estado nulo lo rechaza el not null de la columna.
 if(a===null)return;
 if(operacion==='insertar'){if(a!=='pendiente_preparar')throw falla('invalid_delivery_transition');return;}
 if(a===de)return;
 if(vieja.estado!=='pagado'||nueva.estado!=='pagado')throw falla('payment_required');
 const modalidad=texto(nueva.cliente,'modalidad');
 const siguiente=de==='pendiente_preparar'?'preparando'
  :de==='preparando'?modalidad==='digital'?'entregado':modalidad==='envio'||modalidad==='express'?'enviado':'listo_retiro'
  :de==='enviado'||de==='listo_retiro'?'entregado':null;
 if(a!==siguiente)throw falla('invalid_delivery_transition');
 nueva.entrega_actualizada_en=momento(ctx);
});

interface PedidoPropio{id:unknown;origen:'manual'|'tarjeta';creado_en:unknown;estado:unknown;total:unknown;articulos:unknown;referencia_numero:unknown}
/** Vincula a la cuenta los pedidos hechos con su correo confirmado y devuelve los 100 más recientes. */
function pedidosPropios(ctx:Contexto):PedidoPropio[]{
 if(ctx.identidad.rol!=='usuario'||!cuentas().cuentaHabilitada(ctx))return [];
 const usuario=ctx.identidad.usuarioId,confirmado=cuentas().correoConfirmado(ctx,usuario);
 if(confirmado===null)return [];
 const correo=recortar(confirmado).toLowerCase(),sinDueno="cliente_usuario_id is null and lower(trim(cliente->>'$.correo'))=?";
 actualizar(ctx,'pedidos_manuales',{cliente_usuario_id:usuario},sinDueno,correo);
 actualizar(ctx,'pedidos_tilopay',{cliente_usuario_id:usuario},`${sinDueno} and entorno='produccion'`,correo);
 const leer=(tabla:string,origen:PedidoPropio['origen'],total:string,filtro:string)=>leerRegistros(ctx,tabla,`cliente_usuario_id=?${filtro}`,[usuario],'order by creado_en desc,id limit 100')
  .map(({fila:p}):PedidoPropio=>({id:p.id,origen,creado_en:p.creado_en,estado:p.estado,total:p[total],articulos:p.articulos,referencia_numero:p.referencia_numero}));
 return [...leer('pedidos_manuales','manual','total_cobrar',''),...leer('pedidos_tilopay','tarjeta','total'," and entorno='produccion'")]
  .sort((a,b)=>String(a.creado_en)<String(b.creado_en)?1:String(a.creado_en)>String(b.creado_en)?-1:0).slice(0,100);
}
definirFuncion('mis_pedidos_referencias',pedidosPropios);
definirFuncion('mis_pedidos',ctx=>pedidosPropios(ctx).map(({id,origen,creado_en,estado,total,articulos})=>({id,origen,creado_en,estado,total,articulos})));

const MINUTO=60000,HORA=60*MINUTO,DIA=24*HORA;
// Cada intento de tarjeta queda reservado al adelantar su próxima revisión: dos procesos no toman el mismo.
definirFuncion('reservar_conciliacion_tarjeta',ctx=>{
 const registros=leerRegistros(ctx,'pedidos_tilopay',`entorno='produccion'
  and (estado in ('iniciado','pendiente','rechazado','error') or estado='pagado' and (select count(*) from correos_pago_tarjeta c where c.pedido_id=pedidos_tilopay.id and c.estado='enviado')<2)
  and creado_en>? and creado_en<? and conciliacion_proxima_en<=?`,[momento(ctx,-7*DIA),momento(ctx,-2*MINUTO),momento(ctx)],'order by conciliacion_proxima_en,id limit 12');
 return actualizarRegistros(ctx,'pedidos_tilopay',registros,p=>({
  aviso_intento_estado:p.aviso_intento_estado==='enviando'?'incierto':p.aviso_intento_estado,
  conciliacion_reserva:crypto.randomUUID(),
  conciliacion_proxima_en:momento(ctx,String(p.creado_en)>momento(ctx,-HORA)?15*MINUTO:String(p.creado_en)>momento(ctx,-DIA)?HORA:6*HORA)}));
});

definirFuncion('medicion_pagos_pendientes',ctx=>leerRegistros(ctx,'medicion_operaciones',`excluir=0 and conversion_registrada=0 and creado_en>? and (
  tipo='manual' and exists(select 1 from pedidos_manuales p where p.id=operacion and p.estado='pagado' and p.entorno='produccion')
  or tipo='tarjeta' and exists(select 1 from pedidos_tilopay p where p.id=operacion and p.estado='pagado' and p.entorno='produccion'))`,[momento(ctx,-30*DIA)],'order by creado_en limit 8').map(r=>r.fila));

definirFuncion('reservar_solicitud_empresa',(ctx,{identificador})=>actualizar(ctx,'solicitudes_empresas',s=>({estado:'notificando',reservado_en:momento(ctx),intentos:Number(s.intentos)+1}),
 "id=? and intentos<5 and proximo_en<=? and (estado='recibida' or estado='notificando' and reservado_en<?)",identificador as string|null,momento(ctx),momento(ctx,-10*MINUTO)));

// Un punto por vista diaria (fecha de Costa Rica) y diez por unidad pagada en los últimos 30 días.
definirFuncion('popularidad_catalogo',ctx=>{
 const puntos=new Map<string|null,number>(),sumar=(id:string|null,n:number)=>puntos.set(id,(puntos.get(id)??0)+n);
 for(const v of ctx.sql.exec<{producto_id:string;puntos:number}>('select producto_id,sum(cantidad) puntos from productos_vistas_diarias where fecha>=? group by producto_id',hoyCostaRica(new Date(ctx.ahora().getTime()-30*DIA))).toArray())sumar(v.producto_id,v.puntos);
 for(const [tabla,filtro] of [['pedidos_manuales',''],['pedidos_tilopay'," and entorno='produccion'"]])for(const {articulos} of ctx.sql.exec<{articulos:string}>(`select articulos from ${tabla} where estado='pagado' and creado_en>=?${filtro}`,momento(ctx,-30*DIA)).toArray())
  for(const articulo of elementos(JSON.parse(articulos))){const cantidad=texto(articulo,'cantidad')??'';if(/^[1-9][0-9]?$/.test(cantidad))sumar(texto(articulo,'id'),Number(cantidad)*10);}
 return [...puntos].map(([producto_id,puntuacion])=>({producto_id,puntuacion}));
});
