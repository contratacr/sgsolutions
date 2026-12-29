// Sincronización de Eurocomp dentro del Worker (antes GitHub Actions, scripts/sincronizar-eurocomp.ts). Reutiliza el
// protocolo y la publicación de la app sobre el cliente de BaseSG. No hace órdenes ni reservas al proveedor.
import type {SupabaseClient} from '@supabase/supabase-js';
import {consultarEurocomp,ErrorEurocomp} from '../src/lib/eurocomp-protocolo';
import {publicarCopiaEurocomp} from '../src/lib/eurocomp-publicacion';
import {crearClienteDatos,transporteObjeto} from '../src/lib/datos/cliente';

export interface EntornoEurocomp{
 BASE_SG?:Parameters<typeof transporteObjeto>[0];SG_DATOS?:string;EUROCOMP_SYNC_ACTIVA?:string;
 EUROCOMP_API_KEY?:string;EUROCOMP_PASSWORD?:string;EUROCOMP_WEB_SERVICE_ID?:string;EUROCOMP_BODEGA_ID?:string;
}
export async function sincronizarEurocomp(env:EntornoEurocomp,pedir:typeof fetch=fetch){
 if(env.SG_DATOS!=='cloudflare'||env.EUROCOMP_SYNC_ACTIVA!=='1')return 'apagado';
 let fase='configuracion';
 try{
  const clave=env.EUROCOMP_API_KEY||env.EUROCOMP_PASSWORD,id=env.EUROCOMP_API_KEY?'0':env.EUROCOMP_WEB_SERVICE_ID;
  if(!env.BASE_SG||!id||!clave)throw new Error('CONFIGURACION');
  const db=crearClienteDatos(transporteObjeto(env.BASE_SG),{rol:'servicio'}),token=crypto.randomUUID();
  fase='bloqueo';
  const bloqueo=await db.rpc('iniciar_eurocomp_programado',{nuevo_token:token});
  if(bloqueo.error){if(bloqueo.error.message.includes('ESPERA'))return 'espera';throw new Error('BLOQUEO');}
  fase='consulta_proveedor';
  const copia=await consultarEurocomp({id,clave,bodega:Number(env.EUROCOMP_BODEGA_ID??'0')},pedir);
  // Una respuesta vacía no debe borrar el catálogo vigente.
  if(!copia.articulos.length)throw new Error('CATALOGO_VACIO');
  fase='publicacion';
  const r=await publicarCopiaEurocomp(db as unknown as SupabaseClient,token,copia,d=>console.log('EUROCOMP_PUBLICACION',JSON.stringify(d)));
  console.log(`EUROCOMP_ACTUALIZADO ${r.productos} productos en ${r.intentos} intento(s)`);
  return 'hecho';
 }catch(error){
  console.error('EUROCOMP_FALLIDO',fase,error instanceof ErrorEurocomp?error.codigo:'');
  return 'fallo';
 }
}
