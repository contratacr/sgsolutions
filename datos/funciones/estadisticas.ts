// Estadísticas del panel y contadores anónimos. Última definición: migraciones 20261017000100 (registrar_evento),
// 20261020000100 (registrar_conteo_anonimo) y 20261106000100 (paneles). «Hoy» es siempre el día de Costa Rica.
// acumular_vista_producto no se porta: 20261214000100 eliminó el disparador y contaría dos veces las vistas.
import {hoyCostaRica,jsonbTexto,normalizar} from '../conversion';
import {leerDocumento} from '../documentos';
import {cuentas} from '../enganche';
import {borrar,insertarOActualizar,insertarOIgnorar} from '../escritura';
import {ErrorDatos,fechaTexto,type Contexto,type Sql,type Valor} from '../tipos';
import {definirFuncion} from './index';

export type Objeto=Record<string,unknown>;
export const esObjeto=(v:unknown):v is Objeto=>typeof v==='object'&&v!==null&&!Array.isArray(v);
export const consulta=<T extends Objeto=Objeto>(ctx:Contexto,sql:string,...p:Valor[])=>ctx.sql.exec<T>(sql,...p).toArray();
/** objeto->>'clave' */
export function campo(o:unknown,clave:string):string|null{
 if(!esObjeto(o)||!Object.hasOwn(o,clave))return null;
 const v=o[clave];
 return v===null||v===undefined?null:typeof v==='object'?jsonbTexto(v,true):String(v);
}
/** (texto)::tipo, con nulo. */
interface Convertido{uuid:string;fecha:string;numerico:number;booleano:boolean;grande:number}
export const convertir=<T extends keyof Convertido>(tipo:T,v:string|null)=>v===null?null:normalizar(tipo,v) as Convertido[T];
export const sumarDias=(dia:string,dias:number)=>new Date(Date.parse(`${dia}T00:00:00Z`)+dias*86400000).toISOString().slice(0,10);
/** Medianoche de Costa Rica (UTC-6) como texto de fecha y hora. */
export const inicioDia=(dia:string)=>`${dia}T06:00:00.000000+00:00`;
export const hace=(ctx:Contexto,milisegundos:number)=>fechaTexto(new Date(ctx.ahora().getTime()-milisegundos));
export const largo=(v:string)=>[...v].length;
export function exigirAdministrador(ctx:Contexto,mensaje='forbidden',code='P0001'){
 if(!cuentas().esAdministradorActivo(ctx))throw new ErrorDatos(code,mensaje);
}
/** exists(perfiles where id=auth.uid() and rol='administrador') */
export const sesionAdministradora=(ctx:Contexto)=>ctx.identidad.rol==='usuario'&&consulta(ctx,"select 1 as x from perfiles where id=? and rol='administrador'",ctx.identidad.usuarioId).length>0;

/** pg_column_size de un jsonb: cabeceras, entradas de 4 bytes y contenido alineado. */
export function tamanoJsonb(valor:unknown){
 const bytes=(t:string)=>new TextEncoder().encode(t).length;
 const alinear=(n:number)=>(n+3)&~3;
 const numero=(n:number)=>{
  const [entera,decimal='']=String(Math.abs(n)).split('.'),izquierda=entera.replace(/^0+/,'');
  const grupos=(izquierda.padStart(Math.ceil(izquierda.length/4)*4,'0')+decimal.padEnd(Math.ceil(decimal.length/4)*4,'0')).match(/.{4}/g)??[];
  while(grupos.length&&grupos[0]==='0000')grupos.shift();
  while(grupos.length&&grupos.at(-1)==='0000')grupos.pop();
  return 6+2*grupos.length;
 };
 const escribir=(v:unknown,desde:number):number=>{
  if(typeof v==='string')return desde+bytes(v);
  if(typeof v==='number')return alinear(desde)+numero(v);
  if(typeof v!=='object'||v===null)return desde;
  const lista=Array.isArray(v),claves=lista?[]:Object.keys(v).sort((a,b)=>bytes(a)-bytes(b)||(a<b?-1:a>b?1:0));
  const hijos=lista?v:claves.map(k=>(v as Objeto)[k]);
  let fin=alinear(desde)+4+4*(claves.length+hijos.length);
  for(const k of claves)fin+=bytes(k);
  for(const h of hijos)fin=escribir(h,fin);
  return fin;
 };
 return escribir(valor,4);
}

// El catálogo público se interpreta una vez por versión; cada vista de producto no vuelve a leer todo el documento.
const indices=new WeakMap<Sql,{version:string;productos:Map<string,string|null>}>();
/** select p->>'id' ... where p->>'id'=detalle or p->>'slug'=detalle limit 1 */
function productoPublicado(ctx:Contexto,detalle:string):string|null{
 const [catalogo]=consulta<{version:string}>(ctx,'select version from catalogo_publico where id=1');
 if(!catalogo)return null;
 let indice=indices.get(ctx.sql);
 if(indice?.version!==catalogo.version){
  const documento=leerDocumento(ctx.sql,'catalogo_publico','contenido',1) as Objeto|null,productos=new Map<string,string|null>();
  for(const p of Array.isArray(documento?.productos)?documento.productos:[])
   for(const clave of [campo(p,'id'),campo(p,'slug')])if(clave!==null&&!productos.has(clave))productos.set(clave,campo(p,'id'));
  indices.set(ctx.sql,indice={version:catalogo.version,productos});
 }
 return indice.productos.get(detalle)??null;
}

export const depurarEventos=(ctx:Contexto)=>borrar(ctx,'eventos_analitica','creado_en<?',hace(ctx,30*86400000));
export function limitarSesion(ctx:Contexto,sesion:string|null){
 const [{n}]=consulta<{n:number}>(ctx,'select count(*) as n from eventos_analitica where sesion=? and creado_en>?',sesion,hace(ctx,60000));
 if(n>=120)throw new ErrorDatos('P0001','rate_limit');
}

definirFuncion('registrar_evento',(ctx,{evento})=>{
 if(sesionAdministradora(ctx))return;
 if(evento!==null&&tamanoJsonb(evento)>2048)throw new ErrorDatos('P0001','invalid_event');
 const sesion=convertir('uuid',campo(evento,'sesion'));
 limitarSesion(ctx,sesion);
 const fila=Object.fromEntries(['id','sesion','visitante','tipo','ruta','detalle','dispositivo','idioma','campana'].map(c=>[c,campo(evento,c)]));
 insertarOIgnorar(ctx,'eventos_analitica',fila,['id']);
 depurarEventos(ctx);
});

const TIPOS=['pagina','producto','busqueda_producto','carrito','plan','whatsapp','correo','telefono','mapa','red_social','galeria','pedido_revisado','plan_revisado','scroll','busqueda','busqueda_vacia','filtro','formulario_inicio','formulario_error','formulario_abandono'];
const RUTAS=['/','/tienda','/tienda/producto','/soporte','/empresas','/casos-de-exito','/nosotros','/contacto','/pagar','/finalizar-compra','/terminos','/privacidad'];
const DETALLES:Record<string,string[]>={plan:['1','2','3'],plan_revisado:['1','2','3'],formulario_inicio:['compra','empresa','asesoria'],formulario_error:['compra','empresa','asesoria'],formulario_abandono:['compra','empresa','asesoria'],filtro:['categoria','subcategoria','marca','precio','orden'],scroll:['25','50','75','100'],whatsapp:['','footer','flotante','contenido'],red_social:['www.instagram.com','www.facebook.com']};
const CLAVES=['tipo','ruta','detalle','dispositivo','idioma'];

definirFuncion('registrar_conteo_anonimo',(ctx,{evento})=>{
 if(sesionAdministradora(ctx))return;
 const invalido=()=>new ErrorDatos('P0001','invalid_event');
 if(evento!==null&&!esObjeto(evento))throw invalido();
 if(evento===null||tamanoJsonb(evento)>2048||Object.keys(evento).length!==5||!CLAVES.every(c=>Object.hasOwn(evento,c)))throw invalido();
 const tipo=campo(evento,'tipo'),ruta=campo(evento,'ruta');let detalle=campo(evento,'detalle');
 // Un nulo en SQL no activa «not in», por eso tipo y ruta nulos siguen hasta la restricción not null.
 if(tipo!==null&&!TIPOS.includes(tipo)||ruta!==null&&!RUTAS.includes(ruta)||detalle===null||largo(detalle)>100)throw invalido();
 if(tipo!==null&&['producto','busqueda_producto','carrito'].includes(tipo)){
  const producto=productoPublicado(ctx,detalle);
  if(producto===null)return;
  detalle=producto;
 }else if(tipo!==null&&Object.hasOwn(DETALLES,tipo)){if(!DETALLES[tipo].includes(detalle))throw invalido();}
 else if(detalle!=='')throw invalido();
 const fecha=hoyCostaRica(ctx.ahora()),sumar=(guardada:Objeto)=>({cantidad:Number(guardada.cantidad)+1});
 insertarOActualizar(ctx,'estadisticas_diarias',{fecha,tipo,ruta,detalle,dispositivo:campo(evento,'dispositivo'),idioma:campo(evento,'idioma'),cantidad:1},undefined,sumar);
 if(tipo==='producto')insertarOActualizar(ctx,'productos_vistas_diarias',{fecha,producto_id:detalle,cantidad:1},undefined,sumar);
 borrar(ctx,'estadisticas_diarias','fecha<?',sumarDias(fecha,-30));
 depurarEventos(ctx);
});

// ---- Paneles
/** null: sin límite inferior (dias=0, todo el historial). */
function periodo(ctx:Contexto,dias:unknown){
 if(dias!==0&&dias!==7&&dias!==30)throw new ErrorDatos('P0001','invalid_period');
 return dias===0?null:sumarDias(hoyCostaRica(ctx.ahora()),1-dias);
}
const json=<T=Objeto>(v:unknown)=>(typeof v==='string'?JSON.parse(v):v) as T|null;
/** Correos (en minúsculas) de las cuentas con rol de administrador. */
export function correosAdministradores(ctx:Contexto){
 return new Set(consulta<{email:string|null}>(ctx,"select u.email from auth_users u join perfiles p on p.id=u.id where p.rol='administrador'").filter(u=>u.email!==null).map(u=>u.email!.toLowerCase()));
}
interface Pedido{origen:'manual'|'tarjeta';id:string;estado:string;total:number;articulos:unknown}
/** Pedidos de producción desde la fecha, sin los del equipo administrador ni los marcados para excluir. */
function pedidosMedibles(ctx:Contexto,desde:string|null,soloPagados:boolean):Pedido[]{
 const admin=correosAdministradores(ctx);
 const excluidos=new Set(consulta<{tipo:string;operacion:string}>(ctx,'select tipo,operacion from medicion_operaciones where excluir=1').map(m=>`${m.tipo}:${m.operacion}`));
 const filtro=`entorno='produccion'${desde?' and creado_en>=?':''}${soloPagados?" and estado='pagado'":''}`,p=desde?[desde]:[];
 const leer=(origen:Pedido['origen'],sql:string)=>consulta(ctx,sql,...p).flatMap((f):Pedido[]=>{
  const cliente=json(f.cliente),correo=campo(cliente,'correo');
  if((campo(cliente,'excluir_medicion')??'false')==='true'||correo!==null&&admin.has(correo.toLowerCase())||excluidos.has(`${origen}:${f.id}`))return [];
  const total=origen==='tarjeta'?f.total:f.total_cobrar??(f.costo_envio===null?f.total_productos:(Math.round(Number(f.total_productos)*100)+Math.round(Number(f.costo_envio)*100))/100);
  return [{origen,id:String(f.id),estado:String(f.estado),total:Number(total),articulos:json(f.articulos)}];
 });
 const articulos=soloPagados?',articulos':'';
 return [...leer('manual',`select id,estado,total_cobrar,total_productos,costo_envio,cliente${articulos} from pedidos_manuales where ${filtro}`),
  ...leer('tarjeta',`select id,estado,total,cliente${articulos} from pedidos_tilopay where ${filtro}`)];
}

function resumenEstadisticas(ctx:Contexto,dias:unknown):Objeto{
 exigirAdministrador(ctx);
 const dia=periodo(ctx,dias),desde=dia&&inicioDia(dia),p=desde?[desde]:[];
 const recientes=`with recientes as (select *,date(creado_en,'-6 hours') as dia from eventos_analitica${desde?' where creado_en>=?':''}) `;
 const ver=(sql:string)=>consulta(ctx,recientes+sql,...p);
 const porSesion=(columna:string)=>ver(`select ${columna} as detalle,count(distinct sesion) as cantidad from recientes where tipo='pagina' group by 1 order by 2 desc,1`);
 const [totales]=ver('select count(*) as total,count(distinct sesion) as sesiones,count(distinct coalesce(visitante,sesion)) as visitantes from recientes');
 const resultado={...totales,
  filas:ver(`select * from (select tipo,case when tipo='pagina' then ruta else detalle end as detalle,count(*) as cantidad from recientes group by 1,2
   union all select 'campana',campana,count(*) from recientes where tipo='pagina' and campana<>'' group by campana) order by cantidad desc,tipo,detalle`),
  diario:ver("select dia as fecha,count(distinct sesion) as visitas,count(*) as paginas from recientes where tipo='pagina' group by 1 order by 1"),
  dispositivos:porSesion('dispositivo'),idiomas:porSesion('idioma')};
 // Solo conteos; ni identificadores ni correos salen de aquí.
 const [clientes]=consulta(ctx,`select count(*) as total,count(*) filter(where ? is null or u.created_at>=?) as nuevos,count(*) filter(where u.last_sign_in_at is not null and (? is null or u.last_sign_in_at>=?)) as activos
  from auth_users u where u.deleted_at is null and not exists(select 1 from perfiles p where p.id=u.id and p.rol='administrador')`,desde,desde,desde,desde);
 const pedidos=pedidosMedibles(ctx,desde,false),pagados=pedidos.filter(x=>x.estado==='pagado');
 // En céntimos enteros para que sumar y promediar coincida con numeric.
 const centimos=pagados.reduce((s,x)=>s+Math.round(x.total*100),0);
 const compras={total:pedidos.length,pagados:pagados.length,pendientes:pedidos.filter(x=>['revision','pendiente_pago','comprobante_recibido','iniciado','pendiente'].includes(x.estado)).length,
  ingresos:centimos/100,promedio:pagados.length?centimos/(pagados.length*100):0};
 return {...resultado,clientes,compras};
}

function popularidadProductos(ctx:Contexto,dias:unknown):Objeto{
 exigirAdministrador(ctx);
 const dia=periodo(ctx,dias);
 const vistas=consulta(ctx,`select producto_id as id,sum(cantidad) as cantidad from productos_vistas_diarias${dia?' where fecha>=?':''} group by producto_id order by 2 desc,1`,...(dia?[dia]:[]));
 const totales=new Map<string,{id:string;nombre:string|null;cantidad:number;pedidos:Set<string>}>();
 for(const pedido of pedidosMedibles(ctx,dia&&inicioDia(dia),true)){
  for(const a of pedido.articulos as unknown[]){
   const id=campo(a,'id'),texto=campo(a,'cantidad'),nombre=campo(a,'nombre');
   const cantidad=texto!==null&&/^[1-9][0-9]?$/.test(texto)?Number(texto):0;
   if(id===null||!/^[a-z0-9-]{1,60}$/.test(id)||cantidad<=0)continue;
   const t=totales.get(id)??{id,nombre:null,cantidad:0,pedidos:new Set<string>()};
   if(nombre!==null&&(t.nombre===null||nombre>t.nombre))t.nombre=nombre;
   t.cantidad+=cantidad;t.pedidos.add(`${pedido.origen}-${pedido.id}`);totales.set(id,t);
  }
 }
 const compras=[...totales.values()].sort((a,b)=>b.cantidad-a.cantidad||(a.id<b.id?-1:1)).map(t=>({...t,pedidos:t.pedidos.size}));
 return {vistas,compras};
}

definirFuncion('resumen_estadisticas_panel',(ctx,{dias})=>resumenEstadisticas(ctx,dias));
definirFuncion('popularidad_productos_panel',(ctx,{dias})=>popularidadProductos(ctx,dias));

definirFuncion('resumen_estadisticas_agregadas_panel',(ctx,{dias})=>{
 const base=resumenEstadisticas(ctx,dias),dia=periodo(ctx,dias),p=dia?[dia]:[];
 const ver=(sql:string)=>consulta(ctx,`with recientes as (select * from estadisticas_diarias${dia?' where fecha>=?':''}) ${sql}`,...p);
 const paginasPor=(columna:string)=>ver(`select ${columna} as detalle,sum(cantidad) as cantidad from recientes where tipo='pagina' group by 1 order by 1`);
 return {...base,modo:'agregado',sesiones:null,visitantes:null,total:ver('select coalesce(sum(cantidad),0) as total from recientes')[0].total,
  filas:ver("select tipo,case when tipo='pagina' then ruta else detalle end as detalle,sum(cantidad) as cantidad from recientes group by 1,2 order by 3 desc,1,2"),
  diario:ver("select fecha,sum(cantidad) as visitas,sum(cantidad) as paginas from recientes where tipo='pagina' group by 1 order by 1"),
  dispositivos:paginasPor('dispositivo'),idiomas:paginasPor('idioma')};
});

definirFuncion('popularidad_productos_agregada_panel',(ctx,{dias})=>{
 const base=popularidadProductos(ctx,dias),dia=periodo(ctx,dias);
 const vistas=consulta(ctx,`select detalle as id,sum(cantidad) as cantidad from estadisticas_diarias where tipo='producto'${dia?' and fecha>=?':''} group by detalle order by 2 desc,1`,...(dia?[dia]:[]));
 return {...base,vistas};
});

definirFuncion('resumen_campanas_panel',(ctx,{dias})=>{
 exigirAdministrador(ctx,'SIN_PERMISO','42501');
 const dia=periodo(ctx,dias),donde=dia?' where fecha>=?':'',p=dia?[dia]:[];
 const limite=dia?hace(ctx,(dias as number)*86400000):null;
 return {embudo:consulta(ctx,`select tipo,sum(cantidad) as cantidad from estadisticas_embudo${donde} group by tipo order by tipo`,...p),
  campanas:consulta(ctx,`select canal,medio,campana,primer_canal,primera_campana,tipo,sum(cantidad) as cantidad from estadisticas_embudo${donde} group by 1,2,3,4,5,6 order by sum(cantidad) desc,1,2,3,4,5,6 limit 100`,...p),
  meta:consulta(ctx,`select estado,count(*) as cantidad from publicidad_cola${limite?' where creado_en>=?':''} group by estado order by estado`,...(limite?[limite]:[]))};
});

definirFuncion('busquedas_recientes_panel',(ctx,{p_desde,p_hasta,p_campana,p_dispositivo,p_idioma,p_limite})=>{
 const limite=Math.min(Math.max(Number(p_limite??20),1),50);
 exigirAdministrador(ctx);
 exigirRango(ctx,p_desde,p_hasta);
 const donde=["e.tipo='busqueda'",'e.termino is not null','e.creado_en>=?','e.creado_en<?'],p:Valor[]=[p_desde as string,p_hasta as string];
 for(const [columna,valor] of [['campana',p_campana],['dispositivo',p_dispositivo],['idioma',p_idioma]] as const)if(valor){donde.push(`e.${columna}=?`);p.push(valor as string);}
 const grupos=new Map<string,{termino:string;cantidad:number;ultima:string;visitantes:Set<string>;sin_resultados:number;conDato:number}>();
 // Se agrupa en JavaScript: lower() de SQLite solo cubre ASCII.
 for(const e of consulta<{termino:string;creado_en:string;visitante:string|null;resultados:number|null}>(ctx,`select e.termino,e.creado_en,e.visitante,e.resultados from eventos_analitica e where ${donde.join(' and ')}
   and not exists(select 1 from visitantes_cuentas c join perfiles x on x.id=c.usuario where c.visitante=e.visitante and x.rol='administrador')`,...p)){
  const termino=e.termino.toLowerCase(),g=grupos.get(termino)??{termino,cantidad:0,ultima:'',visitantes:new Set<string>(),sin_resultados:0,conDato:0};
  g.cantidad++;if(e.creado_en>g.ultima)g.ultima=e.creado_en;
  if(e.visitante!==null)g.visitantes.add(e.visitante);
  if(e.resultados!==null){g.conDato++;if(e.resultados===0)g.sin_resultados++;}
  grupos.set(termino,g);
 }
 return [...grupos.values()].sort((a,b)=>a.ultima<b.ultima?1:a.ultima>b.ultima?-1:0).slice(0,limite)
  .map(({visitantes,conDato,...g})=>({...g,visitantes:visitantes.size,con_dato:conDato>0}));
});

/** Rango de lectura del recorrido: solo los días conservados. */
export function exigirRango(ctx:Contexto,desde:unknown,hasta:unknown){
 if(desde===null||hasta===null||(desde as string)<hace(ctx,31*86400000)||(hasta as string)<(desde as string))throw new ErrorDatos('P0001','invalid_period');
}
