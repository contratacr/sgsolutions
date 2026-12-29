// Copia diaria cifrada (tablas, cuentas y archivos) al bucket privado de R2, desde Supabase o, con
// SG_DATOS=cloudflare, desde BaseSG y ARCHIVOS. Nunca incluye contraseñas, sesiones, enlaces ni factores.
import {cifrar} from './cifrado.mjs';
import {respaldarDatos} from './respaldo-datos.mjs';
import {CLAVE_PUBLICA} from './clave-publica.mjs';

const PAGINA=1000;

export async function respaldar(env,{ahora=new Date(),clave=CLAVE_PUBLICA,pedir=fetch}={}){
  const bucket=env.RESPALDOS,base=env.SUPABASE_URL,llave=env.SUPABASE_SERVICE_ROLE_KEY,propio=env.SG_DATOS==='cloudflare';
  if(!bucket||(propio?!env.BASE_SG||!env.ARCHIVOS:!base||!llave))throw new Error('CONFIGURACION');
  const fecha=ahora.toISOString().slice(0,10),hecho=async c=>Boolean(await bucket.head(`${c}/manifiesto.cifrado`));
  let carpeta=`base/${fecha}`,primera=null;
  if(propio){
    const estado=await env.BASE_SG.get(env.BASE_SG.idFromName('principal')).operar('estado');
    // Una importación a medias no es un respaldo válido; una base sin activar todavía no sirve la tienda.
    if(estado.fase==='importando')throw new Error('BASE_EN_IMPORTACION');
    if(estado.fase!=='activa')return 'sin-activar';
    // La primera copia tras activar sale de inmediato, aunque el día ya tenga la de Supabase (que se conserva).
    const marca=`origen/cloudflare-${estado.activada}`;
    if(!await bucket.head(marca)){primera=marca;if(await hecho(carpeta))carpeta+='-cloudflare';}
  }
  if(!primera&&await hecho(carpeta))return 'ya-hecho';
  // Se copia a partir de las 3 a. m. de Costa Rica; la primera vez, de inmediato.
  if(!primera&&ahora.getUTCHours()<9&&(await bucket.list({prefix:'base/',limit:1})).objects.length)return 'esperando';

  async function api(ruta,opciones={}){
    const respuesta=await pedir(`${base}/${ruta}`,{...opciones,headers:{apikey:llave,Authorization:`Bearer ${llave}`,'Content-Type':'application/json',...opciones.headers},signal:AbortSignal.timeout(60_000)});
    if(!respuesta.ok)throw new Error(`${ruta.split('?')[0]} ${respuesta.status}`);
    return respuesta;
  }
  const guardar=async(nombre,valor)=>bucket.put(nombre,await cifrar(valor,clave));
  const manifiesto={fecha:ahora.toISOString(),tablas:{},usuarios:0,buckets:[],archivos:[]};
  if(propio){
    await respaldarDatos(env,{bucket,carpeta,guardar,manifiesto});
    await guardar(`${carpeta}/manifiesto.cifrado`,JSON.stringify(manifiesto));
    if(primera)await bucket.put(primera,fecha);
    return 'hecho';
  }

  // Tablas expuestas por la API (incluye las que se agreguen en el futuro).
  const {definitions}=await (await api('rest/v1/')).json();
  for(const [tabla,definicion] of Object.entries(definitions)){
    const claves=Object.entries(definicion.properties).filter(([,p])=>p.description?.includes('<pk')).map(([n])=>n);
    const filas=[];let total=0;
    for(;;){
      const orden=claves.length?`&order=${claves.join(',')}`:'';
      const respuesta=await api(`rest/v1/${tabla}?select=*${orden}&offset=${filas.length}&limit=${PAGINA}`,{headers:{Prefer:'count=exact'}});
      if(!filas.length)total=Number(respuesta.headers.get('content-range')?.split('/')[1]);
      const lote=await respuesta.json();
      filas.push(...lote);
      if(!lote.length||filas.length>=total)break;
    }
    if(!(filas.length>=total))throw new Error(`Tabla incompleta: ${tabla} ${filas.length}/${total}`);
    await guardar(`${carpeta}/tablas/${tabla}.cifrado`,JSON.stringify(filas));
    manifiesto.tablas[tabla]=filas.length;
  }

  const usuarios=[];
  for(let pagina=1;;pagina++){
    const {users}=await (await api(`auth/v1/admin/users?page=${pagina}&per_page=${PAGINA}`)).json();
    usuarios.push(...users);
    if(users.length<PAGINA)break;
  }
  await guardar(`${carpeta}/usuarios.cifrado`,JSON.stringify(usuarios));
  manifiesto.usuarios=usuarios.length;

  // Archivos: solo se descargan los nuevos o modificados, para no gastar transferencia de Supabase.
  const codificar=ruta=>ruta.split('/').map(encodeURIComponent).join('/');
  async function recorrer(origen,prefijo=''){
    for(let offset=0;;offset+=100){
      const elementos=await (await api(`storage/v1/object/list/${encodeURIComponent(origen)}`,{method:'POST',body:JSON.stringify({prefix:prefijo,limit:100,offset,sortBy:{column:'name',order:'asc'}})})).json();
      for(const elemento of elementos){
        const ruta=prefijo?`${prefijo}/${elemento.name}`:elemento.name;
        if(elemento.id===null){await recorrer(origen,ruta);continue;}
        const version=String(elemento.updated_at).replace(/\D/g,'');
        const destino=`archivos/${origen}/${ruta}@${version}.cifrado`;
        if(!await bucket.head(destino))await guardar(destino,await (await api(`storage/v1/object/${encodeURIComponent(origen)}/${codificar(ruta)}`)).arrayBuffer());
        manifiesto.archivos.push({bucket:origen,ruta,tipo:elemento.metadata?.mimetype,copia:destino});
      }
      if(elementos.length<100)break;
    }
  }
  manifiesto.buckets=await (await api('storage/v1/bucket')).json();
  for(const origen of manifiesto.buckets)await recorrer(origen.id);

  // El manifiesto se escribe al final: si existe, la copia del día está completa.
  await guardar(`${carpeta}/manifiesto.cifrado`,JSON.stringify(manifiesto));
  return 'hecho';
}

// Ejecuta la copia y, si falla, deja constancia y avisa por correo una vez al día.
export async function respaldarConAviso(env,opciones={}){
  const pedir=opciones.pedir??fetch,fecha=(opciones.ahora??new Date()).toISOString().slice(0,10);
  try{return await respaldar(env,opciones);}
  catch(error){
    console.error('RESPALDO_FALLIDO');
    const marca=`errores/${fecha}.txt`;
    if(!env.RESPALDOS||await env.RESPALDOS.head(marca))return 'fallo';
    const detalle=String(error?.message??error).slice(0,200);
    let avisado=false;
    if(env.BREVO_API_KEY&&env.BREVO_REMITENTE){
      const respuesta=await pedir('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':env.BREVO_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({sender:{email:env.BREVO_REMITENTE,name:'SG Solutions'},to:[{email:env.BREVO_REMITENTE}],subject:'Falló el respaldo de SG Solutions',textContent:`La copia de seguridad del ${fecha} no se completó. Detalle técnico: ${detalle}. Se volverá a intentar en la próxima hora.`})}).catch(()=>null);
      avisado=Boolean(respuesta?.ok);
    }
    // Sin aviso entregado no se marca, para reintentarlo.
    if(avisado)await env.RESPALDOS.put(marca,detalle);
    return 'fallo';
  }
}
