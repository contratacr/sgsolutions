// Baja y descifra el respaldo completo de un día. Requiere wrangler con acceso a la cuenta de SG.
// Uso: node scripts/respaldo/descargar.mjs AAAA-MM-DD CARPETA_PRIVADA
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,resolve,sep} from 'node:path';
import {abrir,clavePrivada} from './abrir.mjs';

const [fecha,carpeta]=process.argv.slice(2);
if(!fecha||!carpeta)throw new Error('Uso: descargar.mjs AAAA-MM-DD CARPETA');
const destino=resolve(carpeta),privada=clavePrivada();
function bajar(objeto,archivo){
  const salida=resolve(destino,archivo);
  if(!salida.startsWith(destino+sep))throw new Error('Ruta no válida');
  mkdirSync(dirname(salida),{recursive:true,mode:0o700});
  execFileSync('npx',['wrangler','r2','object','get',`sg-respaldos/${objeto}`,'--remote','--file',salida],{stdio:'ignore'});
  const claro=abrir(readFileSync(salida),privada);
  rmSync(salida);writeFileSync(salida,claro,{mode:0o600});
  return claro;
}
const manifiesto=JSON.parse(bajar(`base/${fecha}/manifiesto.cifrado`,'manifiesto.json'));
for(const tabla of Object.keys(manifiesto.tablas))bajar(`base/${fecha}/tablas/${tabla}.cifrado`,`tablas/${tabla}.json`);
bajar(`base/${fecha}/usuarios.cifrado`,'usuarios.json');
if(manifiesto.historial)bajar(`base/${fecha}/historial_roles_clientes.cifrado`,'historial_roles_clientes.json');
for(const a of manifiesto.archivos)bajar(a.copia,`archivos/${a.bucket}/${a.ruta}`);
console.log(`Tablas: ${Object.keys(manifiesto.tablas).length}, usuarios: ${manifiesto.usuarios}, archivos: ${manifiesto.archivos.length}`);
