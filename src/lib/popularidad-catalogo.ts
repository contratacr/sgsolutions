import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {elegirServicio} from './datos/servidor';
let cache:{vence:number;datos:Record<string,number>}|undefined;
/** Solo devuelve totales por producto. La función de la base solo la puede ejecutar el servidor. */
export async function popularidadCatalogo():Promise<Record<string,number>>{
 if(cache&&cache.vence>Date.now())return cache.datos;
 const db=elegirServicio(()=>{const url=process.env.SUPABASE_URL,clave=process.env.SUPABASE_SERVICE_ROLE_KEY;return url&&clave?createClient(url,clave,{auth:{persistSession:false,autoRefreshToken:false}}):null;});if(!db)return {};
 let datos:Record<string,number>={};
 try{const {data,error}=await db.rpc('popularidad_catalogo');
  if(!error&&Array.isArray(data))datos=Object.fromEntries((data as {producto_id?:unknown;puntuacion?:unknown}[]).filter(x=>typeof x.producto_id==='string'&&Number.isFinite(Number(x.puntuacion))).map(x=>[x.producto_id,Number(x.puntuacion)]));
 }catch{/* sin popularidad el orden sigue funcionando */}
 cache={vence:Date.now()+300000,datos};return datos;
}
