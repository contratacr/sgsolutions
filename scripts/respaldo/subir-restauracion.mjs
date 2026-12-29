// Sube una copia descargada (descargar.mjs) a R2 para restaurarla en BaseSG con la orden «restaurar».
// Uso: node scripts/respaldo/subir-restauracion.mjs CARPETA   Requiere wrangler con acceso a la cuenta de SG.
// Las tablas quedan en claro en _operacion/restauracion/ hasta que la orden termina bien, que las borra.
import {execFileSync} from 'node:child_process';
import {existsSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

const carpeta=process.argv[2];
if(!carpeta)throw new Error('Uso: subir-restauracion.mjs CARPETA');
const subir=(llave,archivo,tipo)=>execFileSync('npx',['wrangler','r2','object','put',`sg-archivos/${llave}`,'--remote','--file',archivo,'--content-type',tipo],{stdio:'ignore'});
for(const f of readdirSync(join(carpeta,'tablas')))subir(`_operacion/restauracion/tablas/${f}`,join(carpeta,'tablas',f),'application/json');
subir('_operacion/restauracion/usuarios.json',join(carpeta,'usuarios.json'),'application/json');
const manifiesto=JSON.parse(readFileSync(join(carpeta,'manifiesto.json'),'utf8'));
for(const a of manifiesto.archivos){
  const local=join(carpeta,'archivos',a.bucket,a.ruta);
  if(existsSync(local))subir(`${a.bucket}/${a.ruta}`,local,a.tipo);
}
console.log(`Subido. Archivos: ${manifiesto.archivos.length}. Suba ahora la orden {"id":"…","accion":"restaurar"}.`);
