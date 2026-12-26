// Descarga todos los archivos de Supabase Storage (el volcado SQL solo guarda sus metadatos).
// No imprime nombres de archivos: los registros de GitHub Actions son públicos.
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve,sep} from 'node:path';

const {SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:llave}=process.env;
const destino=resolve(process.argv[2]||'');
if(!url||!llave||!process.argv[2])throw new Error('Faltan SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY o el destino');
const cabeceras={apikey:llave,Authorization:`Bearer ${llave}`,'Content-Type':'application/json'};
async function pedir(ruta,opciones={}){
  const respuesta=await fetch(`${url}/storage/v1/${ruta}`,{...opciones,headers:cabeceras,signal:AbortSignal.timeout(60_000)});
  if(!respuesta.ok)throw new Error(`Storage respondió ${respuesta.status}`);
  return respuesta;
}
const codificar=ruta=>ruta.split('/').map(encodeURIComponent).join('/');
let total=0;
async function copiar(bucket,prefijo=''){
  for(let offset=0;;offset+=100){
    const elementos=await (await pedir(`object/list/${encodeURIComponent(bucket)}`,{method:'POST',body:JSON.stringify({prefix:prefijo,limit:100,offset,sortBy:{column:'name',order:'asc'}})})).json();
    for(const elemento of elementos){
      const ruta=prefijo?`${prefijo}/${elemento.name}`:elemento.name;
      if(elemento.id===null){await copiar(bucket,ruta);continue;}
      const archivo=resolve(destino,bucket,ruta);
      if(!archivo.startsWith(destino+sep))throw new Error('Ruta de archivo no válida');
      await mkdir(dirname(archivo),{recursive:true});
      await writeFile(archivo,Buffer.from(await (await pedir(`object/${encodeURIComponent(bucket)}/${codificar(ruta)}`)).arrayBuffer()));
      total++;
    }
    if(elementos.length<100)break;
  }
}
await mkdir(destino,{recursive:true});
for(const bucket of await (await pedir('bucket')).json())await copiar(bucket.id);
console.log(`Archivos copiados: ${total}`);
