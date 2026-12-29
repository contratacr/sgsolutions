// OpenNext owns HTTP; only the private retry/retention job, the backup and the BaseSG database are added here.
import worker from './.open-next/worker.js';
import {respaldarConAviso} from './respaldo/respaldo.mjs';
export * from './.open-next/worker.js';
export {BaseSG} from './datos/objeto.ts';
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
