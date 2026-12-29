// Origen BaseSG + R2 del respaldo, con el mismo formato que el de Supabase para que sirvan los mismos scripts.
import {BUCKETS,listarR2} from '../src/lib/datos/archivos';
import {ORDEN_TABLAS} from '../datos/operacion';

export async function respaldarDatos(env,{bucket,carpeta,guardar,manifiesto}){
  const base=env.BASE_SG.get(env.BASE_SG.idFromName('principal'));
  // Una importación a medias no es un respaldo válido.
  if(await base.operar('fase')==='importando')throw new Error('BASE_EN_IMPORTACION');

  for(const tabla of ORDEN_TABLAS){
    const filas=[];
    for(let despuesDe;;){
      const pagina=await base.operar('exportar_filas',{tabla,despuesDe});
      if(pagina.siguiente===null)break;
      filas.push(...pagina.filas);despuesDe=pagina.siguiente;
    }
    await guardar(`${carpeta}/tablas/${tabla}.cifrado`,JSON.stringify(filas));
    manifiesto.tablas[tabla]=filas.length;
  }

  const usuarios=[];
  for(let despuesDe='';;){
    const lote=await base.operar('exportar_usuarios',{despuesDe});
    if(!lote.length)break;
    despuesDe=lote.at(-1).id;
    // Forma de la API de administración de Supabase, que es la que espera restaurar-sql.mjs.
    for(const {raw_user_meta_data,identidades,...u} of lote){
      const proveedores=['email',...(identidades.length?['google']:[])];
      usuarios.push({...u,aud:'authenticated',role:'authenticated',phone:'',updated_at:u.created_at,user_metadata:raw_user_meta_data,
        app_metadata:{provider:'email',providers:proveedores},identities:identidades.map(i=>({id:i.sub,provider:'google',identity_data:{sub:i.sub,email:i.email},created_at:i.created_at}))});
    }
  }
  await guardar(`${carpeta}/usuarios.cifrado`,JSON.stringify(usuarios));
  manifiesto.usuarios=usuarios.length;
  const historial=await base.operar('exportar_historial');
  if(historial.length){await guardar(`${carpeta}/historial_roles_clientes.cifrado`,JSON.stringify(historial));manifiesto.historial=historial.length;}

  for(const [origen,reglas] of Object.entries(BUCKETS)){
    manifiesto.buckets.push({id:origen,name:origen,public:reglas.publico,file_size_limit:reglas.maximo,allowed_mime_types:reglas.tipos});
    for(const objeto of await listarR2(env.ARCHIVOS,`${origen}/`)){
      const ruta=objeto.key.slice(origen.length+1),destino=`archivos/${origen}/${ruta}@${new Date(objeto.uploaded).getTime()}.cifrado`;
      let tipo;
      if(!await bucket.head(destino)){
        const contenido=await env.ARCHIVOS.get(objeto.key);
        // Borrado entre el listado y la lectura.
        if(!contenido)continue;
        tipo=contenido.httpMetadata?.contentType;
        await guardar(destino,await contenido.arrayBuffer());
      }else tipo=(await env.ARCHIVOS.head(objeto.key))?.httpMetadata?.contentType;
      manifiesto.archivos.push({bucket:origen,ruta,tipo,copia:destino});
    }
  }
}
