// OpenNext owns HTTP; added here: the private retry/retention job, the backup, the uploaded pictures,
// the BaseSG object, its private operation orders and the Eurocomp sync (docs/migracion-cloudflare.md).
import worker from './.open-next/worker.js';
import {respaldarConAviso} from './respaldo/respaldo.mjs';
import {sincronizarEurocomp} from './datos/eurocomp-programado';
import {atenderOrden} from './datos/ordenes';
import {servirImagenPublica} from './src/lib/datos/archivos';
import {responderPausa} from './src/lib/pausa-web';
import {node as accionesServidor} from './.next/server/server-reference-manifest.json';
export * from './.open-next/worker.js';
export {BaseSG} from './datos/objeto-operacion';
const CRON_RESPALDO='7 * * * *';
const CRON_EUROCOMP='17 * * * *';
const aplicacion = {
 async fetch(request,env,ctx){
  return responderPausa(request,env,accionesServidor)??await servirImagenPublica(request,env.ARCHIVOS)??worker.fetch(request,env,ctx);
 },
 scheduled(event,env,ctx){
  if(event.cron===CRON_EUROCOMP){
   if(env.SG_ENTORNO==='produccion')ctx.waitUntil(sincronizarEurocomp(env));
   return;
  }
  if(event.cron===CRON_RESPALDO){
   if(env.SG_ENTORNO==='produccion')ctx.waitUntil(respaldarConAviso(env));
   return;
  }
  if(env.ARCHIVOS&&env.BASE_SG)ctx.waitUntil(atenderOrden(env).catch(()=>console.error('OPERACION_FALLIDA')));
  if(!env.SG_MEDICION_PROCESADOR_SECRET||env.SG_ENTORNO!=='produccion')return;
  ctx.waitUntil(env.WORKER_SELF_REFERENCE.fetch('https://sgsolutionscr.com/api/interno/medicion/procesar',{method:'POST',headers:{Authorization:`Bearer ${env.SG_MEDICION_PROCESADOR_SECRET}`}}).then(r=>{if(!r.ok)console.error('MEDICION_TAREA_PENDIENTE');}).catch(()=>console.error('MEDICION_TAREA_PENDIENTE')));
 }
};

export default aplicacion;
