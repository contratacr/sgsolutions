// Modo local completo: el Worker compilado con BaseSG y R2 en disco, datos ficticios y servicios externos simulados.
//   npm run local:cloudflare                 compila, siembra una carpeta temporal y queda en http://127.0.0.1:3107
//   … -- --sin-compilar                      reutiliza .open-next
//   … -- --carpeta /ruta                     conserva la base entre ejecuciones
import {spawn,spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {articulos,sembrar} from './datos-ficticios.mjs';
import {abrirServicios} from './servicios.mjs';
const raiz=path.resolve(import.meta.dirname,'../../..'),argumentos=process.argv.slice(2);
const opcion=n=>{const i=argumentos.indexOf(n);return i<0?undefined:argumentos[i+1];};
// 3107 es el único origen http que la aplicación acepta fuera de producción.
const puerto=3107,puertoServicios=3108,origen=`http://127.0.0.1:${puerto}`,clienteGoogle='local.apps.googleusercontent.com';
const carpeta=opcion('--carpeta')?path.resolve(opcion('--carpeta')):await mkdtemp(path.join(tmpdir(),'sg-local-')),temporal=!opcion('--carpeta');
await mkdir(carpeta,{recursive:true,mode:0o700});
const limpio=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(SUPABASE|NEXT_PUBLIC_SUPABASE|CUENTAS_|EUROCOMP_|BREVO_|TILOPAY_|PEDIDOS_|SG_|META_|GOOGLE_|CLOUDFLARE_|CF_)/.test(k)));
if(!argumentos.includes('--sin-compilar')||!existsSync(path.join(raiz,'.open-next/worker.js'))){
 const r=spawnSync('npm',['run','build:worker'],{cwd:raiz,env:limpio,encoding:'utf8',maxBuffer:64e6});
 if(r.status!==0){console.error((r.stdout+r.stderr).slice(-4000));process.exit(1);}
}
// Las llaves viven con los datos: sin la misma llave no se podrían leer los factores guardados.
const archivoLlaves=path.join(carpeta,'llaves.json'),nueva=!existsSync(archivoLlaves);
if(nueva)await writeFile(archivoLlaves,JSON.stringify({SG_CUENTAS_LLAVE:randomBytes(32).toString('base64'),SG_FIRMA_LLAVE:randomBytes(32).toString('hex'),PEDIDOS_ENLACE_SECRET:randomBytes(32).toString('hex'),SG_LOCAL_PUERTA:randomBytes(24).toString('hex'),SG_MEDICION_PROCESADOR_SECRET:randomBytes(32).toString('hex')}),{mode:0o600});
const llaves=JSON.parse(await readFile(archivoLlaves,'utf8'));
const vars={...llaves,SG_DATOS:'cloudflare',SG_ENTORNO:'local',SG_QA_LOCAL:'1',SG_PRUEBAS_INTEGRACION:'1',SG_ADMIN_LOCAL:'0',SG_META_ACTIVO:'0',SG_SERVICIOS_PRUEBA_ORIGEN:`http://127.0.0.1:${puertoServicios}`,
 PEDIDOS_MANUALES_ACTIVOS:'1',PEDIDOS_ORIGEN_PUBLICO:origen,GOOGLE_CLIENT_ID:clienteGoogle,BREVO_API_KEY:'local',BREVO_REMITENTE:'local@example.com',
 EUROCOMP_WEB_SERVICE_ID:'0',EUROCOMP_PASSWORD:'local',EUROCOMP_ACTUALIZACION_ACTIVA:'1',
 TILOPAY_MODO:'pruebas',TILOPAY_API_USER:'local',TILOPAY_API_PASSWORD:'local',TILOPAY_API_KEY:'local',TILOPAY_PRUEBA_VERIFICADA_EN:new Date().toISOString(),TILOPAY_RETORNO_URL:`${origen}/api/pagos/tilopay/resultado`};
const configuracion=path.join(carpeta,'wrangler.json');
await writeFile(configuracion,JSON.stringify({name:'sg-local',main:path.join(raiz,'scripts/testing/cloudflare/worker-local.mjs'),compatibility_date:'2026-09-09',
 // Sin global_fetch_strictly_public: aquí los servicios simulados están en loopback.
 compatibility_flags:['nodejs_compat'],assets:{directory:path.join(raiz,'.open-next/assets'),binding:'ASSETS'},services:[{binding:'WORKER_SELF_REFERENCE',service:'sg-local'}],
 durable_objects:{bindings:[{name:'BASE_SG',class_name:'BaseSG'}]},migrations:[{tag:'v1',new_sqlite_classes:['BaseSG']}],
 r2_buckets:[{binding:'DATOS',bucket_name:'local-datos'},{binding:'ARCHIVOS',bucket_name:'local-archivos'}],vars}),{mode:0o600});
const servicios=await abrirServicios({puerto:puertoServicios,articulos,clienteGoogle});
const worker=spawn(process.execPath,[path.join(raiz,'node_modules/wrangler/bin/wrangler.js'),'dev','--local','--config',configuracion,'--persist-to',path.join(carpeta,'estado'),'--ip','127.0.0.1','--port',String(puerto),'--show-interactive-dev-session=false','--log-level',opcion('--registro')??'error'],{cwd:raiz,env:{...limpio,WRANGLER_SEND_METRICS:'false'},stdio:['ignore','inherit','inherit']});
let cerrando=false;
async function cerrar(codigo=0){if(cerrando)return;cerrando=true;worker.kill('SIGTERM');await servicios.cerrar();if(worker.exitCode===null)await Promise.race([new Promise(f=>worker.once('exit',f)),new Promise(f=>setTimeout(f,5000))]);if(temporal)await rm(carpeta,{recursive:true,force:true});process.exit(codigo);}
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>void cerrar());
worker.on('exit',c=>void cerrar(c??1));
const local=async(operacion,...args)=>(await fetch(`${origen}/__local/${operacion}`,{method:'POST',headers:{'x-sg-local':llaves.SG_LOCAL_PUERTA},body:JSON.stringify(args)})).json();
try{
 let listo=false;
 for(let i=0;i<120&&!listo;i++){try{listo=typeof await local('operar','fase')==='string';}catch{/* aún arranca */}if(!listo)await new Promise(f=>setTimeout(f,500));}
 if(!listo)throw new Error('El Worker local no arrancó.');
 // La puerta local activa la base sin importación previa; la real solo se activa con la orden «activar».
 if(nueva){await local('simularImportacion',false);await sembrar(local);}
 // La prueba lee de aquí la puerta y la dirección de los servicios.
 await mkdir(path.join(raiz,'.privado'),{recursive:true});
 await writeFile(path.join(raiz,'.privado/cloudflare-local.json'),JSON.stringify({origen,servicios:vars.SG_SERVICIOS_PRUEBA_ORIGEN,puerta:llaves.SG_LOCAL_PUERTA,procesador:llaves.SG_MEDICION_PROCESADOR_SECRET}),{mode:0o600});
 console.log(`Listo: ${origen} (admin@example.com y cliente@example.com, contraseña Local!2345). Datos: ${carpeta}`);
}catch(e){console.error(e);await cerrar(1);}
