// Registro de RPC: permisos y argumentos según las migraciones. Cada función se porta en su archivo con definirFuncion.
//   definirFuncion('guardar_contenido',(ctx,{privado,visible,revision_esperada})=>...)
// Son SECURITY DEFINER: escriben con escritura.ts sin pasar por permisos.ts, así que validan ctx.identidad por su cuenta.
// Los argumentos llegan convertidos a su tipo y con los valores por defecto puestos; un error de negocio es ErrorDatos('P0001','CONFLICTO').
import {normalizar} from '../conversion';
import {cuentas} from '../enganche';
import type {Tipo} from '../esquema';
import {ErrorDatos,type Contexto,type Funcion} from '../tipos';
type Argumento=Tipo|[Tipo,string|number|null];
/** minimo 'usuario': authenticated y service_role; 'servicio': solo service_role. Ninguna admite anon. */
interface Declaracion{minimo:'usuario'|'servicio';args:Record<string,Argumento>;resultado:'valor'|'filas'|'vacio'}
const f=(minimo:Declaracion['minimo'],args:Record<string,Argumento>,resultado:Declaracion['resultado']='valor'):Declaracion=>({minimo,args,resultado});
export const declaradas:Record<string,Declaracion>={
 ajustar_existencias_manual:f('servicio',{producto:'texto',diferencia:'entero'}),
 archivar_soporte:f('usuario',{entidad:'texto',registro:'uuid',version_esperada:'entero',archivar:'booleano'},'vacio'),
 busquedas_recientes_panel:f('usuario',{p_desde:'fecha',p_hasta:'fecha',p_campana:['texto',null],p_dispositivo:['texto',null],p_idioma:['texto',null],p_limite:['entero',20]}),
 consultar_eurocomp:f('usuario',{busqueda:['texto',''],pagina_solicitada:['entero',1]}),
 cuenta_habilitada:f('usuario',{}),
 depurar_medicion:f('servicio',{},'vacio'),
 desactivar_mi_cuenta:f('usuario',{},'vacio'),
 encolar_publicidad:f('servicio',{entrada:'json'},'vacio'),
 es_administrador_activo:f('usuario',{}),
 es_administrador_identificado:f('usuario',{}),
 estado_mfa_administradores:f('usuario',{}),
 gestionar_acceso_usuario:f('usuario',{usuario:'uuid',accion:'texto',nuevo_rol:'texto',version_esperada:'grande'},'vacio'),
 guardar_catalogo:f('usuario',{privado:'json',visible:'json',revision_esperada:'entero'}),
 guardar_contenido:f('usuario',{privado:'json',visible:'json',revision_esperada:'entero'}),
 guardar_eurocomp:f('usuario',{token_esperado:'uuid',nuevo_catalogo:'json'},'vacio'),
 guardar_soporte:f('usuario',{entidad:'texto',datos:'json',registro:['uuid',null],version_esperada:['entero',0]}),
 historial_gestion_usuario:f('usuario',{usuario:'uuid'},'filas'),
 iniciar_eurocomp:f('usuario',{nuevo_token:'uuid'}),
 iniciar_eurocomp_programado:f('servicio',{nuevo_token:'uuid'}),
 liberar_reservas_inventario:f('servicio',{},'vacio'),
 listar_usuarios_panel:f('usuario',{busqueda:['texto',''],pagina:['entero',1],filtro:['texto','todos']}),
 medicion_operacion_elegible:f('servicio',{tipo_operacion:'texto',id_operacion:'uuid'}),
 medicion_pagos_pendientes:f('servicio',{},'filas'),
 mis_pedidos:f('usuario',{},'filas'),
 mis_pedidos_referencias:f('usuario',{},'filas'),
 /** Propia de Cloudflare: permiso de un solo uso para que un administrador registre su primer factor. */
 permitir_alta_factor:f('usuario',{usuario:'uuid'},'vacio'),
 popularidad_catalogo:f('servicio',{},'filas'),
 popularidad_productos_agregada_panel:f('usuario',{dias:['entero',30]}),
 popularidad_productos_panel:f('usuario',{dias:['entero',30]}),
 preparar_publicacion_eurocomp:f('usuario',{token_esperado:'uuid',nuevo_catalogo:'json'}),
 publicar_eurocomp:f('usuario',{token_esperado:'uuid',nuevo_catalogo:'json',privado:'json',visible:'json',revision_esperada:'entero'}),
 recorrido_visitante:f('usuario',{p_visitante:'uuid',p_limite:['entero',300]}),
 registrar_actividad:f('servicio',{evento:'json'},'vacio'),
 registrar_adjunto_soporte:f('usuario',{ticket:'uuid',ruta_archivo:'texto',nombre_archivo:'texto',tipo_archivo:'texto',tamano:'entero'}),
 registrar_conteo_anonimo:f('servicio',{evento:'json'},'vacio'),
 registrar_evento:f('servicio',{evento:'json'},'vacio'),
 registrar_gestion_usuario:f('usuario',{usuario:'uuid',accion:'texto'},'vacio'),
 registrar_hito_negocio:f('servicio',{entrada:'json'}),
 reservar_conciliacion_tarjeta:f('servicio',{},'filas'),
 reservar_publicidad:f('servicio',{limite:['entero',8]},'filas'),
 reservar_solicitud_empresa:f('servicio',{identificador:'uuid'},'filas'),
 resumen_analitica:f('usuario',{}),
 resumen_campanas_panel:f('usuario',{dias:['entero',30]}),
 resumen_estadisticas_agregadas_panel:f('usuario',{dias:['entero',30]}),
 resumen_estadisticas_panel:f('usuario',{dias:['entero',30]}),
 resumen_soporte:f('usuario',{}),
 revocar_publicidad:f('servicio',{contexto:'uuid'},'vacio'),
 sincronizar_catalogo:f('servicio',{privado:'json',visible:'json',revision_esperada:'entero'}),
 terminar_publicidad:f('servicio',{clave:'texto',reserva:'uuid',resultado:'texto',codigo:'texto'},'vacio'),
 vincular_visitante_cuenta:f('servicio',{p_visitante:'uuid',p_usuario:'uuid'},'vacio'),
 visitantes_panel:f('usuario',{p_desde:'fecha',p_hasta:'fecha',p_campana:['texto',null],p_dispositivo:['texto',null],p_idioma:['texto',null],p_con_compra:['booleano',null],p_con_cuenta:['booleano',null],p_termino:['texto',null],p_cursor_ultima:['fecha',null],p_cursor_visitante:['uuid',null],p_limite:['entero',25]})
};
const implementadas=new Map<string,Funcion>();
export function definirFuncion(nombre:string,funcion:Funcion){
 if(!Object.hasOwn(declaradas,nombre))throw new Error(`Función desconocida: ${nombre}`);
 implementadas.set(nombre,funcion);
}
export const funcionesPendientes=()=>Object.keys(declaradas).filter(n=>!implementadas.has(n));
/** Llamada desde el cliente: aplica el permiso de ejecución. Entre funciones, importe la función directamente. */
export function llamarFuncion(ctx:Contexto,nombre:string,args:Record<string,unknown>={}):unknown{
 const declarada=Object.hasOwn(declaradas,nombre)?declaradas[nombre]:null;
 const recibidos=Object.keys(args).filter(a=>args[a]!==undefined);
 const faltan=declarada&&Object.entries(declarada.args).some(([a,t])=>!Array.isArray(t)&&!recibidos.includes(a));
 if(!declarada||faltan||recibidos.some(a=>!Object.hasOwn(declarada.args,a)))throw new ErrorDatos('PGRST202',`Could not find the function public.${nombre.slice(0,80)}${recibidos.length?`(${recibidos.sort().join(', ').slice(0,300)})`:' without parameters'} in the schema cache`);
 if(ctx.identidad.rol!=='servicio'&&(declarada.minimo==='servicio'||ctx.identidad.rol!=='usuario'))throw new ErrorDatos('42501',`permission denied for function ${nombre}`);
 const funcion=implementadas.get(nombre);
 if(!funcion)throw new ErrorDatos('NO_PORTADO',`Función sin portar: ${nombre}`);
 const convertidos=Object.fromEntries(Object.entries(declarada.args).map(([a,t])=>Array.isArray(t)?[a,args[a]===undefined?t[1]:normalizar(t[0],args[a])]:[a,normalizar(t,args[a])]));
 const resultado=funcion(ctx,convertidos);
 return declarada.resultado==='vacio'?null:resultado??(declarada.resultado==='filas'?[]:null);
}
definirFuncion('cuenta_habilitada',ctx=>cuentas().cuentaHabilitada(ctx));
definirFuncion('es_administrador_identificado',ctx=>cuentas().esAdministradorIdentificado(ctx));
definirFuncion('es_administrador_activo',ctx=>cuentas().esAdministradorActivo(ctx));
