import {rm,rename} from 'node:fs/promises';
export default async function restaurar(){
 await rm('.privado/admin-local',{recursive:true,force:true});
 await rename('.privado/admin-local.respaldo','.privado/admin-local').catch(e=>{if(e.code!=='ENOENT')throw e;});
}
