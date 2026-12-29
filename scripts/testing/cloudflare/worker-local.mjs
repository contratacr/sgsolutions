// Entrada SOLO del modo local (cloudflare-local.mjs). Es el Worker real más una puerta para preparar y revisar datos ficticios.
// wrangler.jsonc apunta a worker.mjs, así que esto nunca se publica; además exige entorno local y un secreto de un solo uso.
import aplicacion,{BaseSG as Publicada} from '../../../worker.mjs';
export * from '../../../worker.mjs';
/** La app marca «pruebas» fuera de producción y esos pedidos no reservan existencias. Aquí la base es ficticia: se guardan como
 *  de producción para recorrer las reservas reales. */
export class BaseSG extends Publicada{
 /** Pone o quita el estado «importando» sin borrar los datos, para ver la tienda durante una importación. */
 simularImportacion(activa){this.ctx.storage.sql.exec("insert into _sg_operacion(clave,valor) values('estado',?) on conflict(clave) do update set valor=excluded.valor",JSON.stringify({fase:activa?'importando':'activa',id:'local'}));return true;}
 lecturas=0;
 /** Cuántas veces se leyó el catálogo público completo (unos 2 MB). */
 lecturasCatalogo(){return this.lecturas;}
 consultar(consulta,identidad){
  if(consulta?.tabla==='catalogo_publico'&&consulta.accion==='select'&&/contenido|\*/.test(consulta.columnas??'*'))this.lecturas++;
  if(consulta?.tabla==='pedidos_manuales'&&consulta.accion==='insert'){const real=f=>({...f,entorno:'produccion'});consulta={...consulta,filas:Array.isArray(consulta.filas)?consulta.filas.map(real):real(consulta.filas)};}
  return super.consultar(consulta,identidad);
 }
}
const PUERTA='/__local/';
export default {
 async fetch(solicitud,env,ctx){
  const {pathname}=new URL(solicitud.url);
  if(!pathname.startsWith(PUERTA))return aplicacion.fetch(solicitud,env,ctx);
  if(env.SG_ENTORNO!=='local'||!env.SG_LOCAL_PUERTA||solicitud.headers.get('x-sg-local')!==env.SG_LOCAL_PUERTA)return new Response(null,{status:404});
  const base=env.BASE_SG.get(env.BASE_SG.idFromName('principal')),operacion=pathname.slice(PUERTA.length),args=await solicitud.json();
  if(!['consultar','llamar','cuentas','archivos','operar','simularImportacion','lecturasCatalogo'].includes(operacion))return new Response(null,{status:404});
  if(operacion==='archivos')return Response.json((await env.ARCHIVOS.list()).objects.map(o=>o.key));
  try{return Response.json(await base[operacion](...args)??null);}catch(e){return Response.json({error:{message:String(e?.message??e)}},{status:500});}
 }
};
