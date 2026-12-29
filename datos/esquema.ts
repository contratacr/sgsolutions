// Esquema SQLite de BaseSG: las 34 tablas del esquema public tal como quedan tras aplicar supabase/migrations/.
// Las migraciones publicadas no se editan: un cambio nuevo es una migración nueva al final de la lista.
import {hoyCostaRica,jsonbTexto} from './conversion';
import {siguiente} from './secuencias';
import {fechaTexto,type Contexto} from './tipos';

export type Tipo='uuid'|'texto'|'entero'|'grande'|'numerico'|'dinero'|'booleano'|'json'|'fecha'|'dia'|'rol';
export type Fila=Record<string,unknown>;
export type Defecto=string|number|boolean|((ctx:Contexto)=>unknown);
/** enPartes: el JSON vive en _sg_partes (documentos.ts). siempre: identity ALWAYS, no admite valor propio. */
export interface Columna{tipo:Tipo;nula:boolean;defecto?:Defecto;enPartes?:true;secuencia?:string;siempre?:boolean}
export interface Foranea{nombre:string;columna:string;tabla:string;referida:string;alBorrar?:'cascade'|'set null'}
/** Restricciones que SQLite no puede expresar (expresiones regulares, tamaño del jsonb). soloNuevas equivale a NOT VALID. */
export interface Revision{nombre:string;cumple:(fila:Fila)=>boolean;soloNuevas?:true}
export interface Tabla{columnas:Record<string,Columna>;clave:string[];unicos:Record<string,string[]>;foraneas:Foranea[];revisiones?:Revision[];derivadas?:Record<string,(fila:Fila)=>string>}

const ahora=(ctx:Contexto)=>fechaTexto(ctx.ahora());
const ahora31=(ctx:Contexto)=>fechaTexto(new Date(ctx.ahora().getTime()+31*86400000));
const hoyCR=(ctx:Contexto)=>hoyCostaRica(ctx.ahora());
const uuidNuevo=()=>crypto.randomUUID();
interface Numerador{(ctx:Contexto):number;secuencia:string;siempre:boolean}
const secuencia=(nombre:string,siempre=false):Numerador=>Object.assign((ctx:Contexto)=>siguiente(ctx.sql,nombre),{secuencia:nombre,siempre});
function columna(tipo:Tipo,nula:boolean,defecto?:Defecto|Numerador):Columna{
 const numerador=typeof defecto==='function'&&'secuencia' in defecto?defecto:null;
 return {tipo,nula,...(defecto===undefined?{}:{defecto}),...(numerador?{secuencia:numerador.secuencia,siempre:numerador.siempre}:{})};
}
/** c: obligatoria; n: admite nulo; documento: JSON grande guardado por partes. */
const c=(tipo:Tipo,defecto?:Defecto|Numerador)=>columna(tipo,false,defecto);
const n=(tipo:Tipo,defecto?:Defecto|Numerador)=>columna(tipo,true,defecto);
const documento=(nula=false):Columna=>({tipo:'json',nula,enPartes:true});
/** Un check de SQL se cumple con nulo. */
const casa=(valor:unknown,patron:RegExp)=>valor==null||patron.test(String(valor));
const largo=(valor:unknown)=>[...String(valor??'')].length;
const esObjeto=(valor:unknown)=>typeof valor==='object'&&valor!==null&&!Array.isArray(valor);
/** lower(btrim(x)) con todo Unicode; el lower() de SQLite solo cubre ASCII. */
const claveUnica=(valor:unknown)=>String(valor??'').replace(/^ +| +$/g,'').toLowerCase();

export const tablas:Record<string,Tabla>={
 catalogo_privado:{
  columnas:{id:c('entero'),contenido:documento(),revision:c('entero',1)},
  clave:['id'],unicos:{catalogo_privado_pkey:['id']},foraneas:[]},
 catalogo_publico:{
  columnas:{id:c('entero'),contenido:documento(),version:c('uuid',uuidNuevo)},
  clave:['id'],unicos:{catalogo_publico_pkey:['id']},foraneas:[]},
 contactos_comerciales:{
  columnas:{id:c('uuid'),referencia:c('texto'),fecha:c('dia'),canal:c('texto'),fuente:c('texto'),etapa:c('texto'),prueba:c('booleano',false),revision:c('entero',1),actualizado_en:c('fecha',ahora)},
  revisiones:[
   {nombre:'contactos_comerciales_referencia_check',cumple:f=>casa(f.referencia,/^[A-Za-z0-9_-]{3,40}$/)}],
  clave:['id'],unicos:{contactos_comerciales_referencia_key:['referencia'],contactos_comerciales_pkey:['id']},foraneas:[]},
 contenido_privado:{
  columnas:{id:c('entero'),contenido:c('json'),revision:c('entero',1)},
  clave:['id'],unicos:{contenido_privado_pkey:['id']},foraneas:[]},
 contenido_publico:{
  columnas:{id:c('entero'),contenido:c('json')},
  clave:['id'],unicos:{contenido_publico_pkey:['id']},foraneas:[]},
 estadisticas_diarias:{
  columnas:{fecha:c('dia'),tipo:c('texto'),ruta:c('texto'),detalle:c('texto',''),dispositivo:c('texto'),idioma:c('texto'),cantidad:c('grande',0)},
  clave:['fecha','tipo','ruta','detalle','dispositivo','idioma'],unicos:{estadisticas_diarias_pkey:['fecha','tipo','ruta','detalle','dispositivo','idioma']},foraneas:[]},
 estadisticas_embudo:{
  columnas:{fecha:c('dia'),tipo:c('texto'),canal:c('texto'),medio:c('texto'),campana:c('texto',''),primer_canal:c('texto'),primera_campana:c('texto',''),idioma:c('texto'),cantidad:c('grande',1)},
  clave:['fecha','tipo','canal','medio','campana','primer_canal','primera_campana','idioma'],unicos:{estadisticas_embudo_pkey:['fecha','tipo','canal','medio','campana','primer_canal','primera_campana','idioma']},foraneas:[]},
 estado_cuentas_usuario:{
  columnas:{usuario_id:c('uuid'),estado:c('texto','activo'),version:c('grande',0)},
  clave:['usuario_id'],unicos:{estado_cuentas_usuario_pkey:['usuario_id']},foraneas:[{nombre:'estado_cuentas_usuario_usuario_id_fkey',columna:'usuario_id',tabla:'auth.users',referida:'id',alBorrar:'cascade'}]},
 eurocomp_privado:{
  columnas:{id:c('entero'),catalogo:documento(true),intento:n('fecha'),token:n('uuid'),copia_token:n('uuid'),publicado_token:n('uuid'),publicado_revision:n('entero'),publicado_en:n('fecha')},
  clave:['id'],unicos:{eurocomp_privado_pkey:['id']},foraneas:[]},
 eventos_analitica:{
  columnas:{id:c('uuid'),sesion:c('uuid'),creado_en:c('fecha',ahora),tipo:c('texto'),ruta:c('texto'),detalle:c('texto'),dispositivo:c('texto'),idioma:c('texto'),campana:c('texto'),visitante:n('uuid'),termino:n('texto'),resultados:n('entero')},
  revisiones:[
   {nombre:'eventos_analitica_campana_check',cumple:f=>casa(f.campana,/^[a-zA-Z0-9_-]*$/)&&largo(f.campana)<=80},
   {nombre:'eventos_analitica_detalle_check',cumple:f=>casa(f.detalle,/^[a-zA-Z0-9_.:\/-]*$/)&&largo(f.detalle)<=100},
   {nombre:'eventos_analitica_ruta_check',cumple:f=>casa(f.ruta,/^\/(|tienda(\/[a-z0-9-]{1,100})?|soporte|empresas|casos-de-exito|nosotros|contacto|pagar|finalizar-compra|terminos|privacidad)$/),soloNuevas:true},
   {nombre:'eventos_analitica_tipo_check',cumple:f=>['pagina','producto','busqueda_producto','carrito','plan','whatsapp','correo','telefono','mapa','red_social','galeria','pedido_revisado','plan_revisado','scroll','busqueda','pedido'].includes(String(f.tipo)),soloNuevas:true}],
  clave:['id'],unicos:{eventos_analitica_pkey:['id']},foraneas:[]},
 favoritos:{
  columnas:{usuario_id:c('uuid'),producto_id:c('texto'),creado_en:c('fecha',ahora)},
  revisiones:[
   {nombre:'favoritos_producto_id_check',cumple:f=>casa(f.producto_id,/^((eurocomp|empresa-intcomex)-[a-z0-9-]{1,60}|manual-[a-z0-9-]{1,52}|software-intcomex-se027mse92)$/)}],
  clave:['usuario_id','producto_id'],unicos:{favoritos_pkey:['usuario_id','producto_id']},foraneas:[{nombre:'favoritos_usuario_id_fkey',columna:'usuario_id',tabla:'auth.users',referida:'id',alBorrar:'cascade'}]},
 gestiones_usuarios:{
  columnas:{id:c('grande',secuencia('gestiones_usuarios_id_seq',true)),usuario_id:c('uuid'),actor_id:c('uuid'),accion:c('texto'),creado_en:c('fecha',ahora)},
  clave:['id'],unicos:{gestiones_usuarios_pkey:['id']},foraneas:[]},
 medicion_hitos:{
  columnas:{clave:c('texto'),fecha:c('dia',hoyCR)},
  clave:['clave'],unicos:{medicion_hitos_pkey:['clave']},foraneas:[]},
 medicion_operaciones:{
  columnas:{clave:c('texto'),tipo:c('texto'),operacion:c('uuid'),excluir:c('booleano'),contexto:n('json'),idioma:c('texto'),creado_en:c('fecha',ahora),conversion_registrada:c('booleano',false)},
  revisiones:[
   {nombre:'medicion_operaciones_clave_check',cumple:f=>casa(f.clave,/^[A-Za-z0-9_-]{43}$/)}],
  clave:['clave'],unicos:{medicion_operaciones_tipo_operacion_key:['tipo','operacion'],medicion_operaciones_pkey:['clave']},foraneas:[]},
 perfiles:{
  columnas:{id:c('uuid'),nombre:c('texto'),rol:c('rol','comercial'),activo:c('booleano',false),creado_en:c('fecha',ahora)},
  clave:['id'],unicos:{perfiles_pkey:['id']},foraneas:[{nombre:'perfiles_id_fkey',columna:'id',tabla:'auth.users',referida:'id',alBorrar:'cascade'}]},
 perfiles_compra_clientes:{
  columnas:{usuario_id:c('uuid'),datos:c('json')},
  revisiones:[
   {nombre:'perfiles_compra_clientes_datos_check',cumple:f=>esObjeto(f.datos)&&new TextEncoder().encode(jsonbTexto(f.datos,true)).length<=10000}],
  clave:['usuario_id'],unicos:{perfiles_compra_clientes_pkey:['usuario_id']},foraneas:[{nombre:'perfiles_compra_clientes_usuario_id_fkey',columna:'usuario_id',tabla:'auth.users',referida:'id',alBorrar:'cascade'}]},
 productos_vistas_diarias:{
  columnas:{fecha:c('dia'),producto_id:c('texto'),cantidad:c('grande')},
  revisiones:[
   {nombre:'productos_vistas_diarias_producto_id_check',cumple:f=>casa(f.producto_id,/^[a-z0-9-]{1,60}$/)}],
  clave:['fecha','producto_id'],unicos:{productos_vistas_diarias_pkey:['fecha','producto_id']},foraneas:[]},
 publicidad_cola:{
  columnas:{id:c('texto'),contexto:c('uuid'),evento:c('texto'),ruta:c('texto'),producto:n('texto'),valor:n('numerico'),fbp:n('texto'),fbc:n('texto'),estado:c('texto','pendiente'),intentos:c('entero',0),reserva:n('uuid'),creado_en:c('fecha',ahora),vence_en:c('fecha'),proximo_en:c('fecha',ahora),reservado_en:n('fecha'),codigo:n('texto')},
  revisiones:[
   {nombre:'publicidad_cola_fbc_check',cumple:f=>casa(f.fbc,/^fb\.1\.[0-9]{10,13}\.[A-Za-z0-9_-]{1,300}$/)},
   {nombre:'publicidad_cola_fbp_check',cumple:f=>casa(f.fbp,/^fb\.1\.[0-9]{10,13}\.[0-9]{1,20}$/)},
   {nombre:'publicidad_cola_id_check',cumple:f=>casa(f.id,/^[A-Za-z0-9_-]{43}$/)},
   {nombre:'publicidad_cola_producto_check',cumple:f=>casa(f.producto,/^[a-z0-9-]{1,100}$/)}],
  clave:['id'],unicos:{publicidad_cola_pkey:['id']},foraneas:[]},
 publicidad_revocaciones:{
  columnas:{id:c('uuid'),vence_en:c('fecha',ahora31)},
  clave:['id'],unicos:{publicidad_revocaciones_pkey:['id']},foraneas:[]},
 referencias_pedido:{
  columnas:{operacion_id:c('uuid'),numero:c('grande',secuencia('referencia_pedido_seq'))},
  clave:['operacion_id'],unicos:{referencias_pedido_numero_key:['numero'],referencias_pedido_pkey:['operacion_id']},foraneas:[]},
 reservas_inventario_manual:{
  columnas:{fuente:c('texto'),pedido:c('uuid'),producto:c('texto'),cantidad:c('entero'),estado:c('texto'),vence_en:n('fecha')},
  clave:['fuente','pedido','producto'],unicos:{reservas_inventario_manual_pkey:['fuente','pedido','producto']},foraneas:[]},
 solicitudes_asesoria:{
  columnas:{id:c('uuid'),creado_en:c('fecha',ahora),estado:c('texto','solicitada'),idioma:c('texto'),articulos:c('json'),token:n('texto'),vence_en:n('fecha'),pedido_id:n('uuid'),contacto:n('json'),numero:n('grande',secuencia('asesoria_numero_seq')),eliminado_en:n('fecha'),origen:c('texto','asesoria'),archivado_en:n('fecha'),referencia_numero:c('grande'),archivado_motivo:n('texto')},
  clave:['id'],unicos:{solicitudes_asesoria_numero_key:['numero'],solicitudes_asesoria_token_key:['token'],solicitudes_asesoria_pkey:['id']},foraneas:[{nombre:'solicitudes_asesoria_referencia_numero_fkey',columna:'referencia_numero',tabla:'referencias_pedido',referida:'numero'}]},
 solicitudes_empresas:{
  columnas:{id:c('uuid'),creado_en:c('fecha',ahora),estado:c('texto','recibida'),idioma:c('texto'),plan:c('entero'),datos:c('json'),clave_solicitud:c('uuid'),intentos:c('entero',0),reservado_en:n('fecha'),proximo_en:c('fecha',ahora)},
  clave:['id'],unicos:{solicitudes_empresas_clave_solicitud_key:['clave_solicitud'],solicitudes_empresas_pkey:['id']},foraneas:[]},
 soporte_empresas:{
  columnas:{id:c('uuid',uuidNuevo),numero:c('grande',secuencia('soporte_empresas_numero_seq',true)),version:c('entero',1),archivado:c('booleano',false),creado_en:c('fecha',ahora),actualizado_en:c('fecha',ahora),razon_social:c('texto'),identificacion:c('texto'),telefono:c('texto',''),correo:c('texto',''),direccion:c('texto','')},
  derivadas:{identificacion_clave:f=>claveUnica(f.identificacion)},
  clave:['id'],unicos:{soporte_empresas_identificacion_key:['identificacion'],soporte_empresas_pkey:['id']},foraneas:[]},
 soporte_equipos:{
  columnas:{id:c('uuid',uuidNuevo),numero:c('grande',secuencia('soporte_equipos_numero_seq',true)),version:c('entero',1),archivado:c('booleano',false),creado_en:c('fecha',ahora),actualizado_en:c('fecha',ahora),nombre:c('texto'),tipo:c('texto'),marca:c('texto',''),modelo:c('texto',''),numero_serie:c('texto'),estado:c('texto'),empresa_id:n('uuid'),cliente_nombre:c('texto','')},
  derivadas:{numero_serie_clave:f=>claveUnica(f.numero_serie)},
  clave:['id'],unicos:{soporte_equipos_numero_serie_key:['numero_serie'],soporte_equipos_pkey:['id']},foraneas:[{nombre:'soporte_equipos_empresa_id_fkey',columna:'empresa_id',tabla:'soporte_empresas',referida:'id'}]},
 soporte_historial:{
  columnas:{id:c('grande',secuencia('soporte_historial_id_seq',true)),entidad:c('texto'),registro_id:c('uuid'),accion:c('texto'),version:c('entero'),actor:n('uuid'),fecha:c('fecha',ahora)},
  clave:['id'],unicos:{soporte_historial_pkey:['id']},foraneas:[{nombre:'soporte_historial_actor_fkey',columna:'actor',tabla:'auth.users',referida:'id',alBorrar:'set null'}]},
 soporte_tickets:{
  columnas:{id:c('uuid',uuidNuevo),numero:c('grande',secuencia('soporte_tickets_numero_seq',true)),version:c('entero',1),archivado:c('booleano',false),creado_en:c('fecha',ahora),actualizado_en:c('fecha',ahora),asunto:c('texto'),descripcion:c('texto'),categoria:c('texto',''),prioridad:c('texto'),estado:c('texto'),solucion:c('texto',''),empresa_id:n('uuid'),equipo_id:n('uuid'),tecnico_id:n('uuid')},
  clave:['id'],unicos:{soporte_tickets_pkey:['id']},foraneas:[{nombre:'soporte_tickets_empresa_id_fkey',columna:'empresa_id',tabla:'soporte_empresas',referida:'id'},{nombre:'soporte_tickets_equipo_id_fkey',columna:'equipo_id',tabla:'soporte_equipos',referida:'id'},{nombre:'soporte_tickets_tecnico_id_fkey',columna:'tecnico_id',tabla:'perfiles',referida:'id',alBorrar:'set null'}]},
 visitantes_actividad:{
  columnas:{visitante:c('uuid'),primera:c('fecha',ahora),ultima:c('fecha',ahora),eventos:c('entero',0),busquedas:c('entero',0),campana:c('texto',''),dispositivo:c('texto'),idioma:c('texto'),con_compra:c('booleano',false)},
  clave:['visitante'],unicos:{visitantes_actividad_pkey:['visitante']},foraneas:[]},
 visitantes_cuentas:{
  columnas:{visitante:c('uuid'),usuario:c('uuid'),vinculado_en:c('fecha',ahora)},
  clave:['visitante'],unicos:{visitantes_cuentas_pkey:['visitante']},foraneas:[{nombre:'visitantes_cuentas_usuario_fkey',columna:'usuario',tabla:'auth.users',referida:'id',alBorrar:'cascade'}]},
 pedidos_manuales:{
  columnas:{id:c('uuid'),creado_en:c('fecha',ahora),actualizado_en:c('fecha',ahora),estado:c('texto','revision'),metodo:c('texto'),moneda:c('texto','CRC'),total_productos:c('dinero'),costo_envio:n('dinero'),total_cobrar:n('dinero'),cliente:c('json'),articulos:c('json'),comprobante_path:n('texto'),comprobante_en:n('fecha'),verificado_en:n('fecha'),correo_cliente_en:n('fecha'),correo_equipo_en:n('fecha'),correo_pago_en:n('fecha'),cliente_usuario_id:n('uuid'),estado_entrega:c('texto','pendiente_preparar'),entrega_actualizada_en:n('fecha'),archivado_en:n('fecha'),solicitud_asesoria_id:n('uuid'),referencia_numero:c('grande'),archivado_motivo:n('texto'),entorno:c('texto','produccion'),inventario_alerta:c('booleano',false)},
  clave:['id'],unicos:{pedidos_manuales_pkey:['id']},foraneas:[{nombre:'pedidos_manuales_cliente_usuario_id_fkey',columna:'cliente_usuario_id',tabla:'auth.users',referida:'id',alBorrar:'set null'},{nombre:'pedidos_manuales_referencia_numero_fkey',columna:'referencia_numero',tabla:'referencias_pedido',referida:'numero'},{nombre:'pedidos_manuales_solicitud_asesoria_id_fkey',columna:'solicitud_asesoria_id',tabla:'solicitudes_asesoria',referida:'id'}]},
 pedidos_tilopay:{
  columnas:{id:c('uuid'),creado_en:c('fecha',ahora),actualizado_en:c('fecha',ahora),estado:c('texto'),entorno:c('texto'),moneda:c('texto','CRC'),total:c('dinero'),cliente:c('json'),articulos:c('json'),transaccion_tilopay:n('texto'),resultado_tilopay:n('texto'),cliente_usuario_id:n('uuid'),estado_entrega:c('texto','pendiente_preparar'),entrega_actualizada_en:n('fecha'),archivado_en:n('fecha'),solicitud_asesoria_id:n('uuid'),referencia_numero:c('grande'),archivado_motivo:n('texto'),conciliacion_proxima_en:c('fecha',ahora),conciliacion_reserva:n('uuid'),aviso_intento_elegible:c('booleano',true),aviso_intento_en:n('fecha'),aviso_intento_estado:c('texto','pendiente'),inventario_alerta:c('booleano',false)},
  clave:['id'],unicos:{pedidos_tilopay_pkey:['id']},foraneas:[{nombre:'pedidos_tilopay_cliente_usuario_id_fkey',columna:'cliente_usuario_id',tabla:'auth.users',referida:'id',alBorrar:'set null'},{nombre:'pedidos_tilopay_referencia_numero_fkey',columna:'referencia_numero',tabla:'referencias_pedido',referida:'numero'},{nombre:'pedidos_tilopay_solicitud_asesoria_id_fkey',columna:'solicitud_asesoria_id',tabla:'solicitudes_asesoria',referida:'id'}]},
 soporte_adjuntos:{
  columnas:{id:c('uuid',uuidNuevo),ticket_id:c('uuid'),ruta:c('texto'),nombre:c('texto'),tipo:c('texto'),bytes:c('entero'),creado_en:c('fecha',ahora)},
  clave:['id'],unicos:{soporte_adjuntos_ruta_key:['ruta'],soporte_adjuntos_pkey:['id']},foraneas:[{nombre:'soporte_adjuntos_ticket_id_fkey',columna:'ticket_id',tabla:'soporte_tickets',referida:'id'}]},
 soporte_mantenimientos:{
  columnas:{id:c('uuid',uuidNuevo),numero:c('grande',secuencia('soporte_mantenimientos_numero_seq',true)),version:c('entero',1),archivado:c('booleano',false),creado_en:c('fecha',ahora),actualizado_en:c('fecha',ahora),equipo_id:c('uuid'),ticket_id:n('uuid'),tecnico_id:n('uuid'),tipo:c('texto'),fecha:c('dia'),descripcion:c('texto'),observaciones:c('texto',''),completado:c('booleano')},
  clave:['id'],unicos:{soporte_mantenimientos_pkey:['id']},foraneas:[{nombre:'soporte_mantenimientos_equipo_id_fkey',columna:'equipo_id',tabla:'soporte_equipos',referida:'id'},{nombre:'soporte_mantenimientos_tecnico_id_fkey',columna:'tecnico_id',tabla:'perfiles',referida:'id',alBorrar:'set null'},{nombre:'soporte_mantenimientos_ticket_id_fkey',columna:'ticket_id',tabla:'soporte_tickets',referida:'id'}]},
 correos_pago_tarjeta:{
  columnas:{pedido_id:c('uuid'),destinatario:c('texto'),estado:c('texto','pendiente'),actualizado_en:c('fecha',ahora),intentos:c('entero',0)},
  clave:['pedido_id','destinatario'],unicos:{correos_pago_tarjeta_pkey:['pedido_id','destinatario']},foraneas:[{nombre:'correos_pago_tarjeta_pedido_id_fkey',columna:'pedido_id',tabla:'pedidos_tilopay',referida:'id'}]}
};
export const existeTabla=(nombre:string)=>Object.hasOwn(tablas,nombre);
export const existeColumna=(tabla:string,nombre:string)=>existeTabla(tabla)&&Object.hasOwn(tablas[tabla].columnas,nombre);

const interno=`create table _sg_secuencias(nombre text primary key,ultimo integer not null) strict;
create table _sg_partes(tabla text not null,columna text not null,clave text not null,indice integer not null,texto text not null,primary key(tabla,columna,clave,indice)) strict;`;
const inicial=`create table catalogo_privado(
 id integer not null,
 contenido text not null,
 revision integer not null default 1,
 constraint catalogo_privado_pkey primary key(id),
 constraint catalogo_privado_id_check check(id = 1)
) strict;
create table catalogo_publico(
 id integer not null,
 contenido text not null,
 version text not null,
 constraint catalogo_publico_pkey primary key(id),
 constraint catalogo_publico_id_check check(id = 1)
) strict;
create table contactos_comerciales(
 id text not null,
 referencia text not null,
 fecha text not null,
 canal text not null,
 fuente text not null,
 etapa text not null,
 prueba integer not null default 0 check(prueba in(0,1)),
 revision integer not null default 1,
 actualizado_en text not null,
 constraint contactos_comerciales_referencia_key unique(referencia),
 constraint contactos_comerciales_pkey primary key(id),
 constraint contactos_comerciales_canal_check check(canal in('whatsapp','formulario','telefono','correo')),
 constraint contactos_comerciales_etapa_check check(etapa in('recibido','calificado','cotizado','cerrado')),
 constraint contactos_comerciales_fuente_check check(fuente in('sin_confirmar','sitio','sg_video_20261023','sg_ventas_tienda_20261028','sg_lenovo_82xm_20261105','otro')),
 constraint contactos_comerciales_revision_check check(revision > 0)
) strict;
create index contactos_comerciales_fecha on contactos_comerciales(fecha);
create table contenido_privado(
 id integer not null,
 contenido text not null,
 revision integer not null default 1,
 constraint contenido_privado_pkey primary key(id),
 constraint contenido_privado_id_check check(id = 1)
) strict;
create table contenido_publico(
 id integer not null,
 contenido text not null,
 constraint contenido_publico_pkey primary key(id),
 constraint contenido_publico_id_check check(id = 1)
) strict;
create table estadisticas_diarias(
 fecha text not null,
 tipo text not null,
 ruta text not null,
 detalle text not null default '',
 dispositivo text not null,
 idioma text not null,
 cantidad integer not null default 0,
 constraint estadisticas_diarias_pkey primary key(fecha,tipo,ruta,detalle,dispositivo,idioma),
 constraint estadisticas_diarias_cantidad_check check(cantidad >= 0),
 constraint estadisticas_diarias_dispositivo_check check(dispositivo in('movil','escritorio')),
 constraint estadisticas_diarias_idioma_check check(idioma in('es','en'))
) strict;
create table estadisticas_embudo(
 fecha text not null,
 tipo text not null,
 canal text not null,
 medio text not null,
 campana text not null default '',
 primer_canal text not null,
 primera_campana text not null default '',
 idioma text not null,
 cantidad integer not null default 1,
 constraint estadisticas_embudo_pkey primary key(fecha,tipo,canal,medio,campana,primer_canal,primera_campana,idioma),
 constraint estadisticas_embudo_idioma_check check(idioma in('es','en'))
) strict;
create table estado_cuentas_usuario(
 usuario_id text not null,
 estado text not null default 'activo',
 version integer not null default 0,
 constraint estado_cuentas_usuario_pkey primary key(usuario_id),
 constraint estado_cuentas_usuario_estado_check check(estado in('activo','bloqueado','eliminando'))
) strict;
create table eurocomp_privado(
 id integer not null,
 catalogo text,
 intento text,
 token text,
 copia_token text,
 publicado_token text,
 publicado_revision integer,
 publicado_en text,
 constraint eurocomp_privado_pkey primary key(id),
 constraint eurocomp_privado_id_check check(id = 1)
) strict;
create table eventos_analitica(
 id text not null,
 sesion text not null,
 creado_en text not null,
 tipo text not null,
 ruta text not null,
 detalle text not null,
 dispositivo text not null,
 idioma text not null,
 campana text not null,
 visitante text,
 termino text,
 resultados integer,
 constraint eventos_analitica_pkey primary key(id),
 constraint eventos_analitica_dispositivo_check check(dispositivo in('movil','escritorio')),
 constraint eventos_analitica_idioma_check check(idioma in('es','en')),
 constraint eventos_analitica_resultados_check check((resultados is null) or (resultados >= 0)),
 constraint eventos_analitica_termino_check check((termino is null) or (length(termino) <= 60))
) strict;
create index eventos_analitica_fecha_idx on eventos_analitica(creado_en);
create index eventos_analitica_sesion_fecha_idx on eventos_analitica(sesion,creado_en);
create index eventos_analitica_visitante_fecha_idx on eventos_analitica(visitante,creado_en desc) where (visitante is not null);
create index eventos_analitica_busqueda_idx on eventos_analitica(creado_en desc) where (tipo = 'busqueda');
create table favoritos(
 usuario_id text not null,
 producto_id text not null,
 creado_en text not null,
 constraint favoritos_pkey primary key(usuario_id,producto_id)
) strict;
create table gestiones_usuarios(
 id integer not null,
 usuario_id text not null,
 actor_id text not null,
 accion text not null,
 creado_en text not null,
 constraint gestiones_usuarios_pkey primary key(id),
 constraint gestiones_usuarios_accion_check check(accion in('perfil','correo','recuperacion','confirmacion','rol','bloquear','desbloquear','eliminacion_solicitada','eliminado'))
) strict;
create table medicion_hitos(
 clave text not null,
 fecha text not null,
 constraint medicion_hitos_pkey primary key(clave)
) strict;
create table medicion_operaciones(
 clave text not null,
 tipo text not null,
 operacion text not null,
 excluir integer not null check(excluir in(0,1)),
 contexto text,
 idioma text not null,
 creado_en text not null,
 conversion_registrada integer not null default 0 check(conversion_registrada in(0,1)),
 constraint medicion_operaciones_tipo_operacion_key unique(tipo,operacion),
 constraint medicion_operaciones_pkey primary key(clave),
 constraint medicion_operaciones_idioma_check check(idioma in('es','en'))
) strict;
create table perfiles(
 id text not null,
 nombre text not null,
 rol text not null default 'comercial',
 activo integer not null default 0 check(activo in(0,1)),
 creado_en text not null,
 constraint perfiles_pkey primary key(id),
 constraint perfiles_nombre_check check((length(nombre) >= 1) and (length(nombre) <= 150))
) strict;
create table perfiles_compra_clientes(
 usuario_id text not null,
 datos text not null,
 constraint perfiles_compra_clientes_pkey primary key(usuario_id)
) strict;
create table productos_vistas_diarias(
 fecha text not null,
 producto_id text not null,
 cantidad integer not null,
 constraint productos_vistas_diarias_pkey primary key(fecha,producto_id),
 constraint productos_vistas_diarias_cantidad_check check(cantidad >= 0)
) strict;
create index productos_vistas_fecha_idx on productos_vistas_diarias(fecha);
create table publicidad_cola(
 id text not null,
 contexto text not null,
 evento text not null,
 ruta text not null,
 producto text,
 valor real,
 fbp text,
 fbc text,
 estado text not null default 'pendiente',
 intentos integer not null default 0,
 reserva text,
 creado_en text not null,
 vence_en text not null,
 proximo_en text not null,
 reservado_en text,
 codigo text,
 constraint publicidad_cola_pkey primary key(id),
 constraint publicidad_cola_check check((evento <> 'Purchase') or (valor is not null)),
 constraint publicidad_cola_codigo_check check(length(codigo) <= 20),
 constraint publicidad_cola_estado_check check(estado in('pendiente','enviando','aceptado','suprimido','expirado')),
 constraint publicidad_cola_evento_check check(evento in('PageView','ViewContent','AddToCart','Search','WhatsAppClick','ContactClick','InitiateCheckout','Lead','Purchase')),
 constraint publicidad_cola_ruta_check check(ruta in('/','/tienda','/tienda/producto','/soporte','/empresas','/casos-de-exito','/nosotros','/contacto','/pagar','/finalizar-compra','/terminos','/privacidad')),
 constraint publicidad_cola_valor_check check((valor > 0) and (valor <= 100000000))
) strict;
create index publicidad_pendiente on publicidad_cola(proximo_en) where (estado in('pendiente','enviando'));
create table publicidad_revocaciones(
 id text not null,
 vence_en text not null,
 constraint publicidad_revocaciones_pkey primary key(id)
) strict;
create table referencias_pedido(
 operacion_id text not null,
 numero integer not null,
 constraint referencias_pedido_numero_key unique(numero),
 constraint referencias_pedido_pkey primary key(operacion_id),
 constraint referencia_pedido_positiva check(numero > 0)
) strict;
create table reservas_inventario_manual(
 fuente text not null,
 pedido text not null,
 producto text not null,
 cantidad integer not null,
 estado text not null,
 vence_en text,
 constraint reservas_inventario_manual_pkey primary key(fuente,pedido,producto),
 constraint reservas_inventario_manual_cantidad_check check(cantidad > 0),
 constraint reservas_inventario_manual_estado_check check(estado in('reservado','consumido','liberado')),
 constraint reservas_inventario_manual_fuente_check check(fuente in('manual','tarjeta'))
) strict;
create table solicitudes_asesoria(
 id text not null,
 creado_en text not null,
 estado text not null default 'solicitada',
 idioma text not null,
 articulos text not null,
 token text,
 vence_en text,
 pedido_id text,
 contacto text,
 numero integer,
 eliminado_en text,
 origen text not null default 'asesoria',
 archivado_en text,
 referencia_numero integer not null,
 archivado_motivo text,
 constraint solicitudes_asesoria_numero_key unique(numero),
 constraint solicitudes_asesoria_token_key unique(token),
 constraint solicitudes_asesoria_pkey primary key(id),
 constraint solicitudes_asesoria_referencia_numero_fkey foreign key(referencia_numero) references referencias_pedido(numero),
 constraint solicitudes_asesoria_archivado_motivo_check check((archivado_motivo is null) or ((length(trim(archivado_motivo)) >= 3) and (length(trim(archivado_motivo)) <= 1000))),
 constraint solicitudes_asesoria_articulos_check check(json_type(articulos) = 'array'),
 constraint solicitudes_asesoria_contacto_check check((contacto is null) or (json_type(contacto) = 'object')),
 constraint solicitudes_asesoria_estado_check check(estado in('solicitada','aprobada','procesando','utilizada','cancelada')),
 constraint solicitudes_asesoria_idioma_check check(idioma in('es','en')),
 constraint solicitudes_asesoria_origen_check check(origen in('asesoria','tienda'))
) strict;
create index solicitudes_asesoria_creado_idx on solicitudes_asesoria(creado_en desc);
create index solicitudes_asesoria_pendientes_idx on solicitudes_asesoria(creado_en) where (estado = 'solicitada');
create index solicitudes_asesoria_origen_creado_idx on solicitudes_asesoria(origen,creado_en desc);
create table solicitudes_empresas(
 id text not null,
 creado_en text not null,
 estado text not null default 'recibida',
 idioma text not null,
 plan integer not null,
 datos text not null,
 clave_solicitud text not null,
 intentos integer not null default 0,
 reservado_en text,
 proximo_en text not null,
 constraint solicitudes_empresas_clave_solicitud_key unique(clave_solicitud),
 constraint solicitudes_empresas_pkey primary key(id),
 constraint solicitudes_empresas_estado_check check(estado in('recibida','notificando','notificada','archivada')),
 constraint solicitudes_empresas_idioma_check check(idioma in('es','en')),
 constraint solicitudes_empresas_plan_check check((plan >= 0) and (plan <= 2))
) strict;
create table soporte_empresas(
 id text not null,
 numero integer not null,
 version integer not null default 1,
 archivado integer not null default 0 check(archivado in(0,1)),
 creado_en text not null,
 actualizado_en text not null,
 razon_social text not null,
 identificacion text not null,
 identificacion_clave text not null,
 telefono text not null default '',
 correo text not null default '',
 direccion text not null default '',
 constraint soporte_empresas_identificacion_key unique(identificacion),
 constraint soporte_empresas_pkey primary key(id),
 constraint soporte_empresas_correo_check check(length(correo) <= 254),
 constraint soporte_empresas_direccion_check check(length(direccion) <= 200),
 constraint soporte_empresas_identificacion_check check((length(identificacion) >= 3) and (length(identificacion) <= 30)),
 constraint soporte_empresas_razon_social_check check((length(razon_social) >= 2) and (length(razon_social) <= 150)),
 constraint soporte_empresas_telefono_check check(length(telefono) <= 30)
) strict;
create index soporte_empresas_archivado_actualizado_en_idx on soporte_empresas(archivado,actualizado_en desc);
create unique index soporte_empresa_identificacion_unica on soporte_empresas(identificacion_clave);
create table soporte_equipos(
 id text not null,
 numero integer not null,
 version integer not null default 1,
 archivado integer not null default 0 check(archivado in(0,1)),
 creado_en text not null,
 actualizado_en text not null,
 nombre text not null,
 tipo text not null,
 marca text not null default '',
 modelo text not null default '',
 numero_serie text not null,
 numero_serie_clave text not null,
 estado text not null,
 empresa_id text,
 cliente_nombre text not null default '',
 constraint soporte_equipos_numero_serie_key unique(numero_serie),
 constraint soporte_equipos_pkey primary key(id),
 constraint soporte_equipos_empresa_id_fkey foreign key(empresa_id) references soporte_empresas(id),
 constraint soporte_equipos_check check((empresa_id is not null) <> (length(trim(cliente_nombre)) > 0)),
 constraint soporte_equipos_cliente_nombre_check check(length(cliente_nombre) <= 150),
 constraint soporte_equipos_estado_check check(estado in('operativo','mantenimiento','fuera_servicio')),
 constraint soporte_equipos_marca_check check(length(marca) <= 80),
 constraint soporte_equipos_modelo_check check(length(modelo) <= 80),
 constraint soporte_equipos_nombre_check check((length(nombre) >= 2) and (length(nombre) <= 100)),
 constraint soporte_equipos_numero_serie_check check((length(numero_serie) >= 1) and (length(numero_serie) <= 100)),
 constraint soporte_equipos_tipo_check check((length(tipo) >= 2) and (length(tipo) <= 50))
) strict;
create index soporte_equipos_archivado_actualizado_en_idx on soporte_equipos(archivado,actualizado_en desc);
create unique index soporte_equipo_serie_unica on soporte_equipos(numero_serie_clave);
create table soporte_historial(
 id integer not null,
 entidad text not null,
 registro_id text not null,
 accion text not null,
 version integer not null,
 actor text,
 fecha text not null,
 constraint soporte_historial_pkey primary key(id)
) strict;
create index soporte_historial_registro_id_fecha_idx on soporte_historial(registro_id,fecha desc);
create table soporte_tickets(
 id text not null,
 numero integer not null,
 version integer not null default 1,
 archivado integer not null default 0 check(archivado in(0,1)),
 creado_en text not null,
 actualizado_en text not null,
 asunto text not null,
 descripcion text not null,
 categoria text not null default '',
 prioridad text not null,
 estado text not null,
 solucion text not null default '',
 empresa_id text,
 equipo_id text,
 tecnico_id text,
 constraint soporte_tickets_pkey primary key(id),
 constraint soporte_tickets_empresa_id_fkey foreign key(empresa_id) references soporte_empresas(id),
 constraint soporte_tickets_equipo_id_fkey foreign key(equipo_id) references soporte_equipos(id),
 constraint soporte_tickets_tecnico_id_fkey foreign key(tecnico_id) references perfiles(id) on delete set null,
 constraint soporte_tickets_asunto_check check((length(asunto) >= 3) and (length(asunto) <= 150)),
 constraint soporte_tickets_categoria_check check(length(categoria) <= 50),
 constraint soporte_tickets_check check((estado not in('resuelto','cerrado')) or (length(trim(solucion)) >= 5)),
 constraint soporte_tickets_descripcion_check check((length(descripcion) >= 5) and (length(descripcion) <= 2000)),
 constraint soporte_tickets_estado_check check(estado in('pendiente','en_proceso','resuelto','cerrado')),
 constraint soporte_tickets_prioridad_check check(prioridad in('baja','media','alta')),
 constraint soporte_tickets_solucion_check check(length(solucion) <= 2000)
) strict;
create index soporte_tickets_archivado_actualizado_en_idx on soporte_tickets(archivado,actualizado_en desc);
create table visitantes_actividad(
 visitante text not null,
 primera text not null,
 ultima text not null,
 eventos integer not null default 0,
 busquedas integer not null default 0,
 campana text not null default '',
 dispositivo text not null,
 idioma text not null,
 con_compra integer not null default 0 check(con_compra in(0,1)),
 constraint visitantes_actividad_pkey primary key(visitante),
 constraint visitantes_actividad_campana_check check(length(campana) <= 80),
 constraint visitantes_actividad_dispositivo_check check(dispositivo in('movil','escritorio')),
 constraint visitantes_actividad_idioma_check check(idioma in('es','en'))
) strict;
create index visitantes_actividad_ultima_idx on visitantes_actividad(ultima desc,visitante desc);
create table visitantes_cuentas(
 visitante text not null,
 usuario text not null,
 vinculado_en text not null,
 constraint visitantes_cuentas_pkey primary key(visitante)
) strict;
create index visitantes_cuentas_usuario_idx on visitantes_cuentas(usuario);
create table pedidos_manuales(
 id text not null,
 creado_en text not null,
 actualizado_en text not null,
 estado text not null default 'revision',
 metodo text not null,
 moneda text not null default 'CRC',
 total_productos real not null,
 costo_envio real,
 total_cobrar real,
 cliente text not null,
 articulos text not null,
 comprobante_path text,
 comprobante_en text,
 verificado_en text,
 correo_cliente_en text,
 correo_equipo_en text,
 correo_pago_en text,
 cliente_usuario_id text,
 estado_entrega text not null default 'pendiente_preparar',
 entrega_actualizada_en text,
 archivado_en text,
 solicitud_asesoria_id text,
 referencia_numero integer not null,
 archivado_motivo text,
 entorno text not null default 'produccion',
 inventario_alerta integer not null default 0 check(inventario_alerta in(0,1)),
 constraint pedidos_manuales_pkey primary key(id),
 constraint pedidos_manuales_referencia_numero_fkey foreign key(referencia_numero) references referencias_pedido(numero),
 constraint pedidos_manuales_solicitud_asesoria_id_fkey foreign key(solicitud_asesoria_id) references solicitudes_asesoria(id),
 constraint pedidos_manuales_archivado_motivo_check check((archivado_motivo is null) or ((length(trim(archivado_motivo)) >= 3) and (length(trim(archivado_motivo)) <= 1000))),
 constraint pedidos_manuales_costo_envio_check check(costo_envio >= 0),
 constraint pedidos_manuales_entorno_check check(entorno in('produccion','pruebas')),
 constraint pedidos_manuales_estado_check check(estado in('revision','pendiente_pago','comprobante_recibido','pagado','cancelado')),
 constraint pedidos_manuales_estado_entrega_check check(estado_entrega in('pendiente_preparar','preparando','listo_retiro','enviado','entregado')),
 constraint pedidos_manuales_metodo_check check(metodo in('sinpe','transferencia')),
 constraint pedidos_manuales_moneda_check check(moneda = 'CRC'),
 constraint pedidos_manuales_total_cobrar_check check(total_cobrar > 0),
 constraint pedidos_manuales_total_productos_check check(total_productos > 0)
) strict;
create index pedidos_manuales_creado_en_idx on pedidos_manuales(creado_en desc);
create index pedidos_manuales_usuario_idx on pedidos_manuales(cliente_usuario_id,creado_en desc);
create index pedidos_manuales_correo_cliente_idx on pedidos_manuales(lower(trim(cliente->>'$.correo')));
create table pedidos_tilopay(
 id text not null,
 creado_en text not null,
 actualizado_en text not null,
 estado text not null,
 entorno text not null,
 moneda text not null default 'CRC',
 total real not null,
 cliente text not null,
 articulos text not null,
 transaccion_tilopay text,
 resultado_tilopay text,
 cliente_usuario_id text,
 estado_entrega text not null default 'pendiente_preparar',
 entrega_actualizada_en text,
 archivado_en text,
 solicitud_asesoria_id text,
 referencia_numero integer not null,
 archivado_motivo text,
 conciliacion_proxima_en text not null,
 conciliacion_reserva text,
 aviso_intento_elegible integer not null default 1 check(aviso_intento_elegible in(0,1)),
 aviso_intento_en text,
 aviso_intento_estado text not null default 'pendiente',
 inventario_alerta integer not null default 0 check(inventario_alerta in(0,1)),
 constraint pedidos_tilopay_pkey primary key(id),
 constraint pedidos_tilopay_referencia_numero_fkey foreign key(referencia_numero) references referencias_pedido(numero),
 constraint pedidos_tilopay_solicitud_asesoria_id_fkey foreign key(solicitud_asesoria_id) references solicitudes_asesoria(id),
 constraint pedidos_tilopay_archivado_motivo_check check((archivado_motivo is null) or ((length(trim(archivado_motivo)) >= 3) and (length(trim(archivado_motivo)) <= 1000))),
 constraint pedidos_tilopay_aviso_intento_estado_check check(aviso_intento_estado in('pendiente','enviando','enviado','incierto')),
 constraint pedidos_tilopay_entorno_check check(entorno in('pruebas','produccion')),
 constraint pedidos_tilopay_estado_check check(estado in('iniciado','pendiente','pagado','rechazado','error')),
 constraint pedidos_tilopay_estado_entrega_check check(estado_entrega in('pendiente_preparar','preparando','listo_retiro','enviado','entregado')),
 constraint pedidos_tilopay_moneda_check check(moneda = 'CRC'),
 constraint pedidos_tilopay_total_check check(total > 0)
) strict;
create index pedidos_tilopay_creado_en_idx on pedidos_tilopay(creado_en desc);
create index pedidos_tilopay_usuario_idx on pedidos_tilopay(cliente_usuario_id,creado_en desc);
create index pedidos_tilopay_correo_cliente_idx on pedidos_tilopay(lower(trim(cliente->>'$.correo')));
create index pedidos_tarjeta_conciliacion on pedidos_tilopay(conciliacion_proxima_en) where (estado in('iniciado','pendiente','rechazado','error'));
create table soporte_adjuntos(
 id text not null,
 ticket_id text not null,
 ruta text not null,
 nombre text not null,
 tipo text not null,
 bytes integer not null,
 creado_en text not null,
 constraint soporte_adjuntos_ruta_key unique(ruta),
 constraint soporte_adjuntos_pkey primary key(id),
 constraint soporte_adjuntos_ticket_id_fkey foreign key(ticket_id) references soporte_tickets(id),
 constraint soporte_adjuntos_bytes_check check((bytes >= 100) and (bytes <= 5242880)),
 constraint soporte_adjuntos_nombre_check check((length(nombre) >= 1) and (length(nombre) <= 180)),
 constraint soporte_adjuntos_tipo_check check(tipo in('image/jpeg','image/png','image/webp'))
) strict;
create index soporte_adjuntos_ticket_id_idx on soporte_adjuntos(ticket_id);
create table soporte_mantenimientos(
 id text not null,
 numero integer not null,
 version integer not null default 1,
 archivado integer not null default 0 check(archivado in(0,1)),
 creado_en text not null,
 actualizado_en text not null,
 equipo_id text not null,
 ticket_id text,
 tecnico_id text,
 tipo text not null,
 fecha text not null,
 descripcion text not null,
 observaciones text not null default '',
 completado integer not null check(completado in(0,1)),
 constraint soporte_mantenimientos_pkey primary key(id),
 constraint soporte_mantenimientos_equipo_id_fkey foreign key(equipo_id) references soporte_equipos(id),
 constraint soporte_mantenimientos_tecnico_id_fkey foreign key(tecnico_id) references perfiles(id) on delete set null,
 constraint soporte_mantenimientos_ticket_id_fkey foreign key(ticket_id) references soporte_tickets(id),
 constraint soporte_mantenimientos_descripcion_check check((length(descripcion) >= 5) and (length(descripcion) <= 1000)),
 constraint soporte_mantenimientos_fecha_check check((fecha >= '2000-01-01') and (fecha <= '2100-12-31')),
 constraint soporte_mantenimientos_observaciones_check check(length(observaciones) <= 1000),
 constraint soporte_mantenimientos_tipo_check check(tipo in('preventivo','correctivo'))
) strict;
create index soporte_mantenimientos_archivado_actualizado_en_idx on soporte_mantenimientos(archivado,actualizado_en desc);
create table correos_pago_tarjeta(
 pedido_id text not null,
 destinatario text not null,
 estado text not null default 'pendiente',
 actualizado_en text not null,
 intentos integer not null default 0,
 constraint correos_pago_tarjeta_pkey primary key(pedido_id,destinatario),
 constraint correos_pago_tarjeta_pedido_id_fkey foreign key(pedido_id) references pedidos_tilopay(id),
 constraint correos_pago_tarjeta_destinatario_check check(destinatario in('cliente','equipo')),
 constraint correos_pago_tarjeta_estado_check check(estado in('pendiente','enviando','enviado'))
) strict;`;
export interface Migracion{nombre:string;sql:string}
export const migraciones:Migracion[]=[{nombre:'0001_interno',sql:interno},{nombre:'0002_tablas_public',sql:inicial}];
/** Aplica en orden las que falten. Debe correr dentro de una transacción. Otras partes agregan su propia lista (cuentas). */
export function aplicarMigraciones(ctx:Pick<Contexto,'sql'|'ahora'>,lista:Migracion[]=migraciones){
 ctx.sql.exec('create table if not exists _sg_migraciones(nombre text primary key,aplicada_en text not null)');
 const hechas=new Set(ctx.sql.exec<{nombre:string}>('select nombre from _sg_migraciones').toArray().map(m=>m.nombre));
 for(const m of lista){
  if(hechas.has(m.nombre))continue;
  ctx.sql.exec(m.sql);
  ctx.sql.exec('insert into _sg_migraciones(nombre,aplicada_en) values(?,?)',m.nombre,fechaTexto(ctx.ahora()));
 }
}
