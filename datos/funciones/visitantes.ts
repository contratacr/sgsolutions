// Actividad por visitante (migración 20261214000100). Los eventos y vínculos se conservan 30 días.
import {borrar,insertarOActualizar,insertarOIgnorar} from '../escritura';
import {ErrorDatos,fechaTexto,type Contexto,type Valor} from '../tipos';
import {campo,consulta,convertir,depurarEventos,esObjeto,exigirAdministrador,exigirRango,hace,largo,limitarSesion,tamanoJsonb,type Objeto} from './estadisticas';
import {definirFuncion} from './index';

const DIA=86400000;
const CAMPOS=['id','sesion','visitante','tipo','ruta','detalle','dispositivo','idioma','campana','termino','resultados'];
const TIPOS=['pagina','producto','carrito','plan','plan_revisado','whatsapp','correo','telefono','mapa','red_social','galeria','pedido_revisado','busqueda','pedido'];
const RUTA=/^\/(|tienda(\/[a-z0-9-]{1,100})?|soporte|empresas|casos-de-exito|nosotros|contacto|pagar|finalizar-compra|terminos|privacidad)$/;
// [[:cntrl:]\s] de Postgres: controles y espacios, sin los espacios de no separación.
const BLANCOS=/[\x00-\x20\x7f-\x9f\u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]+/g;

/** Texto de búsqueda limitado; nunca correos, números largos ni contraseñas. null: no se guarda nada. */
function termino(crudo:string){
 const t=[...crudo.replace(BLANCOS,' ').replace(/^ +| +$/g,'')].slice(0,60).join('');
 return t===''||t.includes('@')||t.replace(/[^0-9]/g,'').length>=9||/(contrase|passw|clave|cvv|cvc|https?:\/\/)/i.test(t)?null:t;
}

export function depurarRecorridos(ctx:Contexto){
 depurarEventos(ctx);
 borrar(ctx,'visitantes_actividad','ultima<?',hace(ctx,30*DIA));
 borrar(ctx,'visitantes_cuentas','vinculado_en<? and not exists(select 1 from visitantes_actividad a where a.visitante=visitantes_cuentas.visitante)',hace(ctx,30*DIA));
}

definirFuncion('registrar_actividad',(ctx,{evento})=>{
 const invalido=()=>new ErrorDatos('P0001','invalid_event');
 if(evento!==null&&(!esObjeto(evento)||tamanoJsonb(evento)>2048||Object.keys(evento).some(k=>!CAMPOS.includes(k))))throw invalido();
 const v=convertir('uuid',campo(evento,'visitante')),s=convertir('uuid',campo(evento,'sesion'));
 const t=campo(evento,'tipo'),r=campo(evento,'ruta'),d=campo(evento,'detalle')??'';
 const campana=campo(evento,'campana')??'',dispositivo=campo(evento,'dispositivo'),idioma=campo(evento,'idioma');
 if(v===null||s===null||campo(evento,'id')===null)throw invalido();
 if(t!==null&&!TIPOS.includes(t)||r!==null&&!RUTA.test(r)||!/^[a-zA-Z0-9_.:/-]*$/.test(d)||largo(d)>100)throw invalido();
 if(consulta(ctx,"select 1 as x from visitantes_cuentas c join perfiles p on p.id=c.usuario where c.visitante=? and p.rol='administrador'",v).length)return;
 let texto:string|null=null,resultados:number|null=null;
 if(t==='busqueda'){
  texto=termino(campo(evento,'termino')??'');
  if(texto===null)return;
  const n=campo(evento,'resultados');
  resultados=n!==null&&/^\d{1,6}$/.test(n)?Number(n):null;
 }
 limitarSesion(ctx,s);
 const [actual]=consulta<{eventos:number}>(ctx,'select eventos from visitantes_actividad where visitante=?',v);
 if((actual?.eventos??0)>=1500)return;
 if(!insertarOIgnorar(ctx,'eventos_analitica',{id:campo(evento,'id'),sesion:s,visitante:v,tipo:t,ruta:r,detalle:d,dispositivo,idioma,campana,termino:texto,resultados},['id']))return;
 const compra=t==='pedido'&&(d==='manual'||d==='tarjeta'),busqueda=Number(t==='busqueda');
 insertarOActualizar(ctx,'visitantes_actividad',{visitante:v,eventos:1,busquedas:busqueda,campana,dispositivo,idioma,con_compra:compra},undefined,(g,p)=>({
  ultima:fechaTexto(ctx.ahora()),eventos:Number(g.eventos)+1,busquedas:Number(g.busquedas)+busqueda,
  campana:g.campana===''?p.campana:g.campana,con_compra:Boolean(g.con_compra)||compra}));
 // Limpieza ocasional para no cargar cada inserción.
 if(Math.random()<0.02)depurarRecorridos(ctx);
});

// Un administrador nunca se vincula: se eliminan los eventos de ese navegador y queda la marca de exclusión.
definirFuncion('vincular_visitante_cuenta',(ctx,{p_visitante,p_usuario})=>{
 const visitante=p_visitante as string|null,usuario=p_usuario as string|null;
 const [perfil]=consulta<{rol:string;activo:number}>(ctx,'select rol,activo from perfiles where id=?',usuario);
 const vincular=()=>insertarOActualizar(ctx,'visitantes_cuentas',{visitante,usuario},undefined,()=>({usuario,vinculado_en:fechaTexto(ctx.ahora())}));
 if(perfil&&(perfil.rol==='administrador'||!perfil.activo)){
  borrar(ctx,'eventos_analitica','visitante=?',visitante);
  borrar(ctx,'visitantes_actividad','visitante=?',visitante);
  if(perfil.rol==='administrador')vincular();
  return;
 }
 vincular();
});

interface Resumen extends Objeto{visitante:string;primera:string;ultima:string;con_compra:number;usuario:string|null;usuario_rol:string|null}
const ORIGEN=`from visitantes_actividad a left join visitantes_cuentas c on c.visitante=a.visitante
 left join perfiles pf on pf.id=c.usuario left join auth_users u on u.id=c.usuario`;
const COLUMNAS='a.visitante,a.primera,a.ultima,a.eventos,a.busquedas,a.campana,a.dispositivo,a.idioma,a.con_compra,c.usuario,pf.rol as usuario_rol,pf.nombre as usuario_nombre,u.email as usuario_correo';

definirFuncion('visitantes_panel',(ctx,a)=>{
 const limite=Math.min(Math.max(Number(a.p_limite??25),1),50),buscado=String(a.p_termino??'').replace(/^ +| +$/g,'').toLowerCase();
 exigirAdministrador(ctx);
 exigirRango(ctx,a.p_desde,a.p_hasta);
 const donde=['a.ultima>=?','a.ultima<?'],p:Valor[]=[a.p_desde as string,a.p_hasta as string];
 const filtrar=(sql:string,...valores:Valor[])=>{donde.push(sql);p.push(...valores);};
 // (ultima,visitante)<(cursor) de SQL: con visitante nulo un empate queda fuera.
 if(a.p_cursor_ultima!==null)filtrar('(a.ultima<? or a.ultima=? and a.visitante<?)',a.p_cursor_ultima as string,a.p_cursor_ultima as string,a.p_cursor_visitante as string|null);
 for(const [columna,valor] of [['campana',a.p_campana],['dispositivo',a.p_dispositivo],['idioma',a.p_idioma]] as const)if(valor)filtrar(`a.${columna}=?`,valor as string);
 if(a.p_con_compra!==null)filtrar('a.con_compra=?',Number(a.p_con_compra));
 if(a.p_con_cuenta!==null)filtrar('(c.usuario is not null)=?',Number(a.p_con_cuenta));
 if(buscado){
  // lower() de SQLite solo cubre ASCII: la coincidencia se resuelve en JavaScript.
  const desde=fechaTexto(new Date(Date.parse(a.p_desde as string)-30*DIA));
  const encontrados=new Set(consulta<{visitante:string;termino:string}>(ctx,"select visitante,termino from eventos_analitica where tipo='busqueda' and visitante is not null and termino is not null and creado_en>=?",desde).filter(e=>e.termino.toLowerCase().includes(buscado)).map(e=>e.visitante));
  filtrar('a.visitante in (select value from json_each(?))',JSON.stringify([...encontrados]));
 }
 const base=consulta<Resumen>(ctx,`select ${COLUMNAS} ${ORIGEN} where ${donde.join(' and ')} order by a.ultima desc,a.visitante desc limit ${Math.trunc(limite)+1}`,...p);
 // Como en Postgres, «hay_mas» se calcula antes de descartar a los administradores.
 const filas=base.slice(0,limite).filter(f=>f.usuario_rol!=='administrador').map(({usuario,usuario_rol,...f})=>({...f,con_compra:Boolean(f.con_compra)}));
 return {filas,hay_mas:base.length>limite};
});

definirFuncion('recorrido_visitante',(ctx,{p_visitante,p_limite})=>{
 const limite=Math.min(Math.max(Number(p_limite??300),1),500);
 exigirAdministrador(ctx);
 const visitante=p_visitante as string|null;
 const [fila]=consulta<Resumen>(ctx,`select ${COLUMNAS} ${ORIGEN} where a.visitante=?`,visitante);
 if(!fila||fila.usuario_rol==='administrador')return null;
 const {usuario,usuario_rol,busquedas,...resumen}=fila;
 const eventos=consulta(ctx,`select * from (select id,creado_en,tipo,ruta,detalle,termino,resultados,campana from eventos_analitica where visitante=? order by creado_en desc,id desc limit ${Math.trunc(limite)}) order by creado_en,id`,visitante);
 return {resumen:{...resumen,con_compra:Boolean(resumen.con_compra)},eventos};
});
