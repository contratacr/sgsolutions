// Descifra un archivo del respaldo. Uso: node scripts/respaldo/abrir.mjs ENTRADA SALIDA [clave-privada.pem]
import {constants,createDecipheriv,privateDecrypt} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';

export function abrir(datos,privada){
  if(datos.subarray(0,4).toString()!=='SGR1')throw new Error('No es un archivo de respaldo');
  const largo=datos.readUInt16BE(4);
  const llave=privateDecrypt({key:privada,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},datos.subarray(6,6+largo));
  const descifrador=createDecipheriv('aes-256-gcm',llave,datos.subarray(6+largo,18+largo));
  descifrador.setAuthTag(datos.subarray(-16));
  return gunzipSync(Buffer.concat([descifrador.update(datos.subarray(18+largo,-16)),descifrador.final()]));
}
export const clavePrivada=ruta=>readFileSync(ruta||join(homedir(),'sg-respaldo-clave','sg-respaldo-privada.pem'));

if(process.argv[1]?.endsWith('abrir.mjs')){
  const [entrada,salida,clave]=process.argv.slice(2);
  writeFileSync(salida,abrir(readFileSync(entrada),clavePrivada(clave)),{mode:0o600});
}
