// Existencias de productos manuales. Las unidades disponibles viven en el catálogo privado y todo cambio sube su revisión,
// de modo que un editor con una copia vieja recibe CONFLICTO. La transacción única del objeto sustituye al candado 903107.
import {distinto,normalizar} from '../conversion';
import {implementarDisparador} from '../disparadores';
import {actualizar,actualizarRegistros,buscar,insertar,leerRegistros,type Registro} from '../escritura';
import type {Fila} from '../esquema';
import {ErrorDatos,fechaTexto,type Contexto} from '../tipos';
import {definirFuncion} from './index';
import {campo,elementos,esObjeto,texto} from './json';

export const falla=(mensaje:string)=>new ErrorDatos('P0001',mensaje);
/** now() más un desplazamiento en milisegundos, en el formato comparable de la base. */
export const momento=(ctx:Contexto,desplazamiento=0)=>fechaTexto(new Date(ctx.ahora().getTime()+desplazamiento));

/** Producto manual con control de unidades. */
const controlado=(p:unknown)=>texto(p,'origen')==='manual'&&typeof campo(p,'stockManual')==='number';

/**
 * Lee el catálogo una sola vez (pesa unos 3 MB) y acumula los ajustes en memoria; guardar() los escribe juntos.
 * Las reservas sí se escriben de inmediato. Si algo falla, objeto.ts deshace la llamada completa.
 */
class Existencias{
 private registro?:Registro|null;
 private productos:unknown[]=[];
 private cambios=new Map<string,number>();
 private ajustes=0;
 constructor(private readonly ctx:Contexto){}
 private indice(producto:string|null){
  if(this.registro===undefined){
   this.registro=leerRegistros(this.ctx,'catalogo_privado','id=1')[0]??null;
   this.productos=this.registro?elementos(campo(this.registro.fila.contenido,'productos')).slice():[];
  }
  return producto===null?-1:this.productos.findIndex(p=>texto(p,'id')===producto&&controlado(p));
 }
 controla(producto:string|null){return this.indice(producto)>=0;}
 /** false si el producto no lleva control o el resultado sale de 0 a 1 000 000. */
 ajustar(producto:string,diferencia:number){
  const i=this.indice(producto);if(i<0)return false;
  const p=this.productos[i] as Record<string,unknown>;
  const unidades=normalizar('entero',(normalizar('entero',String(p.stockManual)) as number)+diferencia) as number;
  if(unidades<0||unidades>1000000)return false;
  this.productos[i]={...p,stockManual:unidades};
  this.cambios.set(producto,unidades);this.ajustes++;
  return true;
 }
 guardar(){
  if(!this.ajustes||!this.registro)return;
  const privado=this.registro.fila;
  actualizarRegistros(this.ctx,'catalogo_privado',[this.registro],{contenido:{...privado.contenido as object,productos:this.productos},revision:Number(privado.revision)+this.ajustes});
  actualizar(this.ctx,'catalogo_publico',({contenido})=>({contenido:{...contenido as object,productos:elementos(campo(contenido,'productos')).map(p=>{
   const unidades=this.cambios.get(texto(p,'id')??'');
   return unidades===undefined||!esObjeto(p)?p:{...p,stockDisponible:unidades,disponibilidad:unidades===0?'agotado':'proveedor'};
  })}}),'id=1');
  this.registro=undefined;this.cambios.clear();this.ajustes=0;
 }
}
const cerrarReserva=(ctx:Contexto,r:Fila,cambios:Fila)=>actualizar(ctx,'reservas_inventario_manual',cambios,'fuente=? and pedido=? and producto=?',String(r.fuente),String(r.pedido),String(r.producto));
function devolver(ctx:Contexto,existencias:Existencias,r:Fila){
 if(!existencias.ajustar(String(r.producto),Number(r.cantidad)))throw falla('INVENTARIO_NO_DISPONIBLE');
 cerrarReserva(ctx,r,{estado:'liberado',vence_en:null});
}
function liberarVencidas(ctx:Contexto,existencias:Existencias){
 for(const r of buscar(ctx,'reservas_inventario_manual',"estado='reservado' and vence_en<=?",momento(ctx)))devolver(ctx,existencias,r);
}

definirFuncion('ajustar_existencias_manual',(ctx,{producto,diferencia})=>{
 const existencias=new Existencias(ctx);
 if(producto===null||!existencias.controla(String(producto)))return false;
 // En Postgres un nulo aquí termina violando el not null del catálogo.
 if(diferencia===null)throw new ErrorDatos('23502','null value in column "contenido" of relation "catalogo_privado" violates not-null constraint');
 const hecho=existencias.ajustar(String(producto),Number(diferencia));
 existencias.guardar();
 return hecho;
});
definirFuncion('liberar_reservas_inventario',ctx=>{const existencias=new Existencias(ctx);liberarVencidas(ctx,existencias);existencias.guardar();});

/** Suma las líneas repetidas antes de reservar: el pedido completo se acepta o se rechaza. */
function lineas(articulos:unknown){
 const suma=new Map<string,number|null>();
 for(const x of elementos(articulos??undefined)){
  const id=texto(x,'id'),cantidad=normalizar('entero',texto(x,'cantidad')) as number|null;
  if(id!==null)suma.set(id,cantidad===null?suma.get(id)??null:(suma.get(id)??0)+cantidad);
 }
 return suma;
}
implementarDisparador('controlar_inventario_pedido',({ctx,tabla,operacion,nueva,vieja})=>{
 const fuente=tabla==='pedidos_manuales'?'manual':'tarjeta',alta=operacion==='insertar';
 if(!alta&&nueva.entorno!==vieja.entorno)throw falla('ENTORNO_INMUTABLE');
 // Los pedidos de prueba nunca consumen existencias reales.
 if(nueva.entorno!=='produccion')return;
 if(!alta){
  if(distinto(nueva.articulos,vieja.articulos))throw falla('ARTICULOS_INMUTABLES');
  if(vieja.inventario_alerta&&nueva.estado_entrega!==vieja.estado_entrega)throw falla('INVENTARIO_REQUIERE_REVISION');
 }
 const existencias=new Existencias(ctx),pagado=nueva.estado==='pagado';
 liberarVencidas(ctx,existencias);
 if(alta)for(const [producto,suma] of lineas(nueva.articulos)){
  if(!existencias.controla(producto))continue;
  const cantidad=normalizar('entero',suma) as number|null;
  if(cantidad===null||cantidad<1||!existencias.ajustar(producto,-cantidad))throw falla('STOCK_INSUFICIENTE');
  // Un enlace de tarjeta sigue pudiendo cobrar: su reserva nunca vence solo por tiempo.
  insertar(ctx,'reservas_inventario_manual',{fuente,pedido:nueva.id,producto,cantidad,estado:pagado?'consumido':'reservado',vence_en:pagado||fuente==='tarjeta'?null:momento(ctx,86400000)});
 }
 if(pagado)nueva.inventario_alerta=false;
 const liberar=nueva.estado==='cancelado'||nueva.archivado_en!==null&&!pagado;
 for(const r of buscar(ctx,'reservas_inventario_manual','fuente=? and pedido=?',fuente,String(nueva.id))){
  if(pagado){
   // Un pago que llega tras liberar las unidades se registra igual; si ya no hay, la entrega queda bloqueada para revisión.
   if(r.estado==='liberado'&&!existencias.ajustar(String(r.producto),-Number(r.cantidad)))nueva.inventario_alerta=true;
   else cerrarReserva(ctx,r,{estado:'consumido',vence_en:null});
  }else if(liberar&&r.estado==='reservado')devolver(ctx,existencias,r);
  else if(nueva.estado==='comprobante_recibido'&&r.estado==='reservado')cerrarReserva(ctx,r,{vence_en:null});
 }
 existencias.guardar();
});

// Ni el editor ni la sincronización pueden quitar el control de unidades mientras haya reservas activas.
implementarDisparador('proteger_reservas_catalogo',({ctx,nueva})=>{
 const reservas=buscar(ctx,'reservas_inventario_manual',"estado='reservado'");
 if(!reservas.length)return;
 const controlados=new Set(elementos(campo(nueva.contenido,'productos')).filter(controlado).map(p=>texto(p,'id')));
 if(reservas.some(r=>!controlados.has(String(r.producto))))throw falla('INVENTARIO_CON_RESERVAS');
});
