// Entrada SOLO del modo local (cloudflare-local.mjs). Es el Worker real más una puerta para preparar y revisar datos ficticios.
// wrangler.jsonc apunta a worker.mjs, así que esto nunca se publica; además exige entorno local y un secreto de un solo uso.
import aplicacion from '../../../worker.mjs';
export * from '../../../worker.mjs';
const PUERTA='/__local/';
export default {
 async fetch(solicitud,env,ctx){
  const {pathname}=new URL(solicitud.url);
  if(!pathname.startsWith(PUERTA))return aplicacion.fetch(solicitud,env,ctx);
  if(env.SG_ENTORNO!=='local'||!env.SG_LOCAL_PUERTA||solicitud.headers.get('x-sg-local')!==env.SG_LOCAL_PUERTA)return new Response(null,{status:404});
  const base=env.BASE_SG.get(env.BASE_SG.idFromName('principal')),operacion=pathname.slice(PUERTA.length),args=await solicitud.json();
  if(!['consultar','llamar','cuentas','archivos'].includes(operacion))return new Response(null,{status:404});
  if(operacion==='archivos')return Response.json((await env.ARCHIVOS.list()).objects.map(o=>o.key));
  try{return Response.json(await base[operacion](...args)??null);}catch(e){return Response.json({error:{message:String(e?.message??e)}},{status:500});}
 }
};
