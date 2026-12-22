// Datos LOCALES desechables para las specs de panel: aparta lo que haya en .privado/admin-local y lo devuelve al terminar (panel-local-fin.mjs).
import {readFile,writeFile,mkdir,rename,access} from 'node:fs/promises';
import {randomBytes,scryptSync} from 'node:crypto';
const carpeta='.privado/admin-local',respaldo='.privado/admin-local.respaldo';
export default async function preparar(){
 const existe=r=>access(r).then(()=>true,()=>false);
 if(await existe(respaldo))throw new Error('Quedó un respaldo sin restaurar en '+respaldo+'; revíselo antes de correr.');
 if(await existe(carpeta))await rename(carpeta,respaldo);
 await mkdir(carpeta,{recursive:true,mode:0o700});
 const salt=randomBytes(32).toString('hex');
 const crear=(nombre,valor)=>writeFile(`${carpeta}/${nombre}.json`,JSON.stringify(valor),{mode:0o600});
 await crear('cuenta',{correo:'qa-local@example.com',salt,hash:scryptSync(randomBytes(18).toString('hex'),salt,64).toString('hex'),intentos:0,bloqueadoHasta:0,sesiones:[]});
 const json=async r=>JSON.parse(await readFile(r,'utf8'));
 await crear('contenido',{contenido:await json('src/lib/contenido-base.json'),revision:1});
 await crear('catalogo',{contenido:await json('src/lib/catalogo-inicial.json'),revision:1});
 await crear('asesorias',[]);
}
