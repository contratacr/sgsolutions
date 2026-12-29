// OpenNext owns HTTP; only the private retry/retention job and the backup are added here.
import {DurableObject} from 'cloudflare:workers';
import worker from './.open-next/worker.js';
import {respaldarConAviso} from './respaldo/respaldo.mjs';
export * from './.open-next/worker.js';
/** Versión de regreso: conserva la base de la migración sin usarla. Quitar la clase, su enlace o la migración v1 borraría sus datos. */
export class BaseSG extends DurableObject{}
const CRON_RESPALDO='7 * * * *';
const aplicacion = {
 fetch:worker.fetch,
 scheduled(event,env,ctx){
  if(event.cron===CRON_RESPALDO){
   if(env.SG_ENTORNO==='produccion')ctx.waitUntil(respaldarConAviso(env));
   return;
  }
  if(!env.SG_MEDICION_PROCESADOR_SECRET||env.SG_ENTORNO!=='produccion')return;
  ctx.waitUntil(env.WORKER_SELF_REFERENCE.fetch('https://sgsolutionscr.com/api/interno/medicion/procesar',{method:'POST',headers:{Authorization:`Bearer ${env.SG_MEDICION_PROCESADOR_SECRET}`}}).then(r=>{if(!r.ok)console.error('MEDICION_TAREA_PENDIENTE');}).catch(()=>console.error('MEDICION_TAREA_PENDIENTE')));
 }
};

export default aplicacion;
