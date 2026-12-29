// Medición de campañas y cola de publicidad (migraciones 20261020000100 y 20261031000100).
import {hoyCostaRica,normalizar} from '../conversion';
import {actualizar,actualizarRegistros,borrar,insertarOActualizar,insertarOIgnorar,leerRegistros} from '../escritura';
import {ErrorDatos,fechaTexto,type Contexto} from '../tipos';
import {campo,consulta,convertir,esObjeto,hace,sesionAdministradora,sumarDias,type Objeto} from './estadisticas';
import {definirFuncion} from './index';

const DIA=86400000,HORA=3600000;
const revocado=(ctx:Contexto,id:string|null)=>consulta(ctx,'select 1 as x from publicidad_revocaciones where id=?',id).length>0;
const TIPOS=['solicitud_recibida','pedido_creado','pago_confirmado','cotizacion_preparada','campana_visita','tienda_vista','tienda_vista_clic_meta','campana_carrito','campana_checkout','campana_whatsapp'];

definirFuncion('registrar_hito_negocio',(ctx,{entrada})=>{
 const c=esObjeto(entrada)?entrada.contexto:undefined;
 let ultimo=esObjeto(c)?c.reciente:undefined,primero=esObjeto(c)?c.primero:undefined;
 if(sesionAdministradora(ctx))return false;
 const tipo=campo(entrada,'tipo'),clave=campo(entrada,'clave');
 if(tipo!==null&&!TIPOS.includes(tipo))throw new ErrorDatos('P0001','invalid_event');
 if(clave!==null&&!/^[A-Za-z0-9_-]{43}$/.test(clave))throw new ErrorDatos('P0001','invalid_key');
 if(convertir('booleano',campo(entrada,'excluir'))??true)return false;
 if(c!==undefined&&c!==null){
  let vencido=revocado(ctx,convertir('uuid',campo(c,'id')));
  if(!vencido){const vence=convertir('grande',campo(c,'vence'));vencido=vence!==null&&vence<ctx.ahora().getTime();}
  if(vencido){ultimo=undefined;primero=undefined;}
 }
 if(!insertarOIgnorar(ctx,'medicion_hitos',{clave}))return false;
 insertarOActualizar(ctx,'estadisticas_embudo',{fecha:hoyCostaRica(ctx.ahora()),tipo,canal:campo(ultimo,'canal')??'sin_atribucion',medio:campo(ultimo,'medio')??'desconocido',campana:campo(ultimo,'campana')??'',
  primer_canal:campo(primero,'canal')??'sin_atribucion',primera_campana:campo(primero,'campana')??'',idioma:campo(entrada,'idioma'),cantidad:1},undefined,g=>({cantidad:Number(g.cantidad)+1}));
 return true;
});

definirFuncion('medicion_operacion_elegible',(ctx,{tipo_operacion,id_operacion})=>{
 const tabla=tipo_operacion==='manual'?'pedidos_manuales':tipo_operacion==='tarjeta'?'pedidos_tilopay':null;
 if(!tabla)return false;
 const [pedido]=consulta<{cliente:string;entorno:string}>(ctx,`select cliente,entorno from ${tabla} where id=?`,id_operacion as string|null);
 if(!pedido||pedido.entorno!=='produccion')return false;
 const cliente=JSON.parse(pedido.cliente) as Objeto,correo=campo(cliente,'correo');
 if((campo(cliente,'excluir_medicion')??'false')==='true')return false;
 return correo===null||!consulta<{email:string|null}>(ctx,"select u.email from auth_users u join perfiles p on p.id=u.id where p.rol='administrador'").some(u=>u.email?.toLowerCase()===correo.toLowerCase());
});

definirFuncion('depurar_medicion',ctx=>{
 actualizar(ctx,'publicidad_cola',{estado:'expirado',fbp:null,fbc:null},
  "estado in ('pendiente','enviando') and (vence_en<=? or intentos>=5 and (estado='pendiente' or reservado_en<?))",fechaTexto(ctx.ahora()),hace(ctx,600000));
 borrar(ctx,'publicidad_cola','creado_en<?',hace(ctx,30*DIA));
 borrar(ctx,'medicion_operaciones','creado_en<?',hace(ctx,30*DIA));
 borrar(ctx,'publicidad_revocaciones','vence_en<?',fechaTexto(ctx.ahora()));
 const limite=sumarDias(hoyCostaRica(ctx.ahora()),-30);
 borrar(ctx,'estadisticas_embudo','fecha<?',limite);
 borrar(ctx,'medicion_hitos','fecha<?',limite);
});

definirFuncion('encolar_publicidad',(ctx,{entrada})=>{
 const contexto=convertir('uuid',campo(entrada,'contexto'));
 if(revocado(ctx,contexto))return;
 // least() ignora los nulos: sin vencimiento del contexto quedan 48 horas.
 const maximo=fechaTexto(new Date(ctx.ahora().getTime()+48*HORA)),pedido=convertir('fecha',campo(entrada,'vence_contexto'));
 insertarOIgnorar(ctx,'publicidad_cola',{id:campo(entrada,'id'),contexto,evento:campo(entrada,'evento'),ruta:campo(entrada,'ruta'),producto:campo(entrada,'producto'),
  valor:convertir('numerico',campo(entrada,'valor')),fbp:campo(entrada,'fbp'),fbc:campo(entrada,'fbc'),vence_en:pedido!==null&&pedido<maximo?pedido:maximo},['id']);
});

definirFuncion('reservar_publicidad',(ctx,{limite})=>{
 const cuantas=Math.min(Math.max(Number(limite??1),1),8),ahora=fechaTexto(ctx.ahora());
 const candidatas=leerRegistros(ctx,'publicidad_cola',`vence_en>? and intentos<5 and (estado='pendiente' and proximo_en<=? or estado='enviando' and reservado_en<?)
  and not exists(select 1 from publicidad_revocaciones r where r.id=publicidad_cola.contexto)`,[ahora,ahora,hace(ctx,600000)],`order by creado_en,rowid limit ${cuantas}`);
 return actualizarRegistros(ctx,'publicidad_cola',candidatas,v=>({estado:'enviando',reserva:crypto.randomUUID(),reservado_en:ahora,intentos:Number(v.intentos)+1})).map(f=>({...f}));
});

definirFuncion('terminar_publicidad',(ctx,{clave,reserva,resultado,codigo})=>{
 const r=resultado as string|null;
 if(r!==null&&!['pendiente','aceptado','suprimido','expirado'].includes(r))throw new ErrorDatos('P0001','invalid_state');
 const registros=leerRegistros(ctx,'publicidad_cola',"id=? and reserva=? and estado='enviando'",[clave as string|null,reserva as string|null]);
 actualizarRegistros(ctx,'publicidad_cola',registros,v=>{
  const suprimido=revocado(ctx,v.contexto as string),intentos=Number(v.intentos),reintenta=r==='pendiente'&&intentos<5&&!suprimido;
  return {estado:suprimido?'suprimido':r==='pendiente'&&intentos>=5?'expirado':r,
   codigo:codigo===null?null:[...codigo as string].slice(0,20).join(''),
   proximo_en:fechaTexto(new Date(ctx.ahora().getTime()+Math.min(3600,60*2**intentos)*1000)),
   fbp:reintenta?v.fbp:null,fbc:reintenta?v.fbc:null};
 });
});

definirFuncion('revocar_publicidad',(ctx,{contexto})=>{
 const id=normalizar('uuid',contexto) as string|null;
 insertarOActualizar(ctx,'publicidad_revocaciones',{id},undefined,(g,p)=>({vence_en:String(g.vence_en)>String(p.vence_en)?g.vence_en:p.vence_en}));
 actualizar(ctx,'publicidad_cola',{estado:'suprimido',fbp:null,fbc:null},"contexto=? and estado in ('pendiente','enviando')",id);
 actualizar(ctx,'medicion_operaciones',{contexto:null},"contexto->>'$.id'=?",id);
});
