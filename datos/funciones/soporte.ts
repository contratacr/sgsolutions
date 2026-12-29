// Soporte técnico (migración 20261017000300): RPC y reglas que allí eran triggers.
import {distinto,hoyCostaRica,jsonbTexto,normalizar} from '../conversion';
import {implementarDisparador} from '../disparadores';
import {actualizar,insertar} from '../escritura';
import {tablas} from '../esquema';
import {ErrorDatos,fechaTexto,type Contexto,type Valor} from '../tipos';
import {campo,consulta,convertir,esObjeto,exigirAdministrador} from './estadisticas';
import {definirFuncion} from './index';

// Los adjuntos viven fuera de la base (R2). Quien lleve los archivos registra aquí cómo saber si uno existe;
// sin registro se niega, igual que si no estuviera en storage.objects.
type ExisteArchivo=(ctx:Contexto,bucket:string,ruta:string)=>boolean;
let existeArchivo:ExisteArchivo=()=>false;
export function registrarArchivosSoporte(comprobar:ExisteArchivo){existeArchivo=comprobar;}

const hay=(ctx:Contexto,sql:string,...p:Valor[])=>consulta(ctx,`select 1 as x from ${sql}`,...p).length>0;
const relacionInvalida=()=>new ErrorDatos('P0001','RELACION_INVALIDA');
const admin=(ctx:Contexto)=>exigirAdministrador(ctx,'SIN_PERMISO','42501');

implementarDisparador('validar_relaciones_soporte',({ctx,tabla,operacion,nueva,vieja})=>{
 const cambio=operacion==='actualizar';
 if(tabla==='soporte_equipos'){if(cambio&&!distinto(nueva.empresa_id,vieja.empresa_id))return;}
 else{
  if(cambio&&!distinto(nueva.empresa_id,vieja.empresa_id)&&!distinto(nueva.equipo_id,vieja.equipo_id))return;
  if(nueva.equipo_id!==null&&!hay(ctx,'soporte_equipos where id=? and archivado=0 and empresa_id is ?',nueva.equipo_id as string,nueva.empresa_id as string|null))throw relacionInvalida();
 }
 if(nueva.empresa_id!==null&&!hay(ctx,'soporte_empresas where id=? and archivado=0',nueva.empresa_id as string))throw relacionInvalida();
});
implementarDisparador('validar_mantenimiento_soporte',({ctx,operacion,nueva,vieja})=>{
 if(operacion==='actualizar'&&nueva.equipo_id!==null&&nueva.equipo_id===vieja.equipo_id&&!distinto(nueva.ticket_id,vieja.ticket_id))return;
 if(!hay(ctx,'soporte_equipos where id=? and archivado=0',nueva.equipo_id as string|null))throw relacionInvalida();
 if(nueva.ticket_id!==null&&!hay(ctx,'soporte_tickets where id=? and equipo_id=? and archivado=0',nueva.ticket_id as string,nueva.equipo_id as string|null))throw relacionInvalida();
});
implementarDisparador('auditar_soporte',({ctx,tabla,operacion,nueva,vieja})=>{
 const accion=operacion==='insertar'?'creado':distinto(nueva.archivado,vieja.archivado)?nueva.archivado?'archivado':'restaurado':'actualizado';
 insertar(ctx,'soporte_historial',{entidad:tabla.replace('soporte_',''),registro_id:nueva.id,accion,version:nueva.version,actor:ctx.identidad.rol==='usuario'?ctx.identidad.usuarioId:null});
});

const CAMPOS:Record<string,string[]>={
 empresas:['razon_social','identificacion','telefono','correo','direccion'],
 equipos:['nombre','tipo','marca','modelo','numero_serie','estado','empresa_id','cliente_nombre'],
 tickets:['asunto','descripcion','categoria','prioridad','estado','solucion','empresa_id','equipo_id','tecnico_id'],
 mantenimientos:['equipo_id','ticket_id','tecnico_id','tipo','fecha','descripcion','observaciones','completado']};
const validacion=()=>new ErrorDatos('P0001','VALIDACION');
const conflicto=()=>new ErrorDatos('P0001','CONFLICTO');

definirFuncion('guardar_soporte',(ctx,{entidad,datos,registro,version_esperada})=>{
 admin(ctx);
 if(!esObjeto(datos)||new TextEncoder().encode(jsonbTexto(datos,true)).length>12000)throw validacion();
 const nombre=entidad as string|null;
 if(nombre===null||!Object.hasOwn(CAMPOS,nombre))throw validacion();
 const campos=CAMPOS[nombre],claves=Object.keys(datos);
 if(claves.some(k=>!campos.includes(k))||claves.length!==campos.length)throw validacion();
 const tecnico=campo(datos,'tecnico_id');
 if(tecnico!==null&&!hay(ctx,"perfiles where id=? and rol='administrador' and activo=1",convertir('uuid',tecnico)))throw relacionInvalida();
 if(registro===null&&version_esperada!==null&&version_esperada!==0)throw conflicto();
 const tabla=`soporte_${nombre}`;
 // jsonb_populate_record convierte todos los campos antes de buscar la fila.
 const fila=Object.fromEntries(campos.map(c=>[c,datos[c]===undefined?null:normalizar(tablas[tabla].columnas[c].tipo,datos[c])]));
 try{
  if(registro===null)return insertar(ctx,tabla,fila).id;
  const [resultado]=actualizar(ctx,tabla,v=>({...fila,version:Number(v.version)+1,actualizado_en:fechaTexto(ctx.ahora())}),
   'id=? and version=? and archivado=0',registro as string,version_esperada as number|null);
  if(!resultado)throw conflicto();
  return resultado.id;
 }catch(error){
  // Postgres revisa antes la unicidad exacta de la columna que la del índice sin mayúsculas; SQLite no.
  const unica=EXACTAS[tabla];
  if(unica&&error instanceof ErrorDatos&&error.code==='23505'&&hay(ctx,`${tabla} where ${unica}=? and id is not ?`,fila[unica] as string,registro as string|null))
   throw new ErrorDatos('23505',`duplicate key value violates unique constraint "${tabla}_${unica}_key"`);
  throw error;
 }
});
const EXACTAS:Record<string,string>={soporte_empresas:'identificacion',soporte_equipos:'numero_serie'};

definirFuncion('archivar_soporte',(ctx,{entidad,registro,version_esperada,archivar})=>{
 admin(ctx);
 const nombre=entidad as string|null;
 if(nombre===null)throw new ErrorDatos('22004','null values cannot be formatted as an SQL identifier');
 if(!Object.hasOwn(CAMPOS,nombre))throw validacion();
 const filas=actualizar(ctx,`soporte_${nombre}`,v=>({archivado:archivar,version:Number(v.version)+1,actualizado_en:fechaTexto(ctx.ahora())}),
  'id=? and version=? and archivado is not ?',registro as string|null,version_esperada as number|null,archivar===null?null:Number(archivar));
 if(filas.length!==1)throw conflicto();
});

definirFuncion('registrar_adjunto_soporte',(ctx,{ticket,ruta_archivo,nombre_archivo,tipo_archivo,tamano})=>{
 admin(ctx);
 const id=ticket as string|null,ruta=ruta_archivo as string|null;
 if(!hay(ctx,'soporte_tickets where id=? and archivado=0',id))throw relacionInvalida();
 if(Number(consulta(ctx,'select count(*) as n from soporte_adjuntos where ticket_id=?',id)[0].n)>=10)throw new ErrorDatos('P0001','LIMITE_ADJUNTOS');
 if(ruta!==null&&!new RegExp(`^${id}/[a-f0-9-]{36}\\.(jpg|png|webp)$`).test(ruta))throw validacion();
 if(ruta===null||!existeArchivo(ctx,'soporte-privado',ruta))throw relacionInvalida();
 const adjunto=insertar(ctx,'soporte_adjuntos',{ticket_id:id,ruta,nombre:nombre_archivo,tipo:tipo_archivo,bytes:tamano});
 actualizar(ctx,'soporte_tickets',v=>({version:Number(v.version)+1,actualizado_en:fechaTexto(ctx.ahora())}),'id=?',id);
 return adjunto.id;
});

definirFuncion('resumen_soporte',ctx=>{
 admin(ctx);
 const contar=(sql:string)=>Number(consulta(ctx,`select count(*) as n from ${sql}`)[0].n);
 const [anio,mes]=hoyCostaRica(ctx.ahora()).split('-').map(Number);
 const meses=Array.from({length:6},(_,i)=>new Date(Date.UTC(anio,mes-6+i,1)).toISOString().slice(0,7));
 return {
  pendientes:contar("soporte_tickets where archivado=0 and estado='pendiente'"),
  enProceso:contar("soporte_tickets where archivado=0 and estado='en_proceso'"),
  programados:contar('soporte_mantenimientos where archivado=0 and completado=0'),
  meses:meses.map(m=>({mes:m,cantidad:Number(consulta(ctx,"select count(*) as n from soporte_tickets where archivado=0 and strftime('%Y-%m',creado_en,'-6 hours')=?",m)[0].n)}))
 };
});
