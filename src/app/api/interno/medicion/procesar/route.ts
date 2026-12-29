import {liberarInventarioVencido} from '@/lib/inventario-manual-servidor';
import {conciliarTarjetas} from '@/lib/conciliacion-tarjeta';
import {enPausa} from '@/lib/pausa';
import {usaCloudflare} from '@/lib/datos/origen';
import {timingSafeEqual} from 'node:crypto';
import {procesarPublicidad} from '@/lib/publicidad-servidor';
import {reconciliarPagosMedicion,reconciliarSolicitudesMedicion} from '@/lib/medicion-negocio';
import {procesarSolicitudesEmpresas} from '@/lib/solicitudes-empresa-servidor';
export const maxDuration=120;
export async function POST(request:Request){
 const clave=process.env.SG_MEDICION_PROCESADOR_SECRET,entrada=request.headers.get('authorization')??'';
 if(!clave||!/^[A-Za-z0-9_+/=-]{32,256}$/.test(clave))return new Response(null,{status:401});
 const recibido=Buffer.from(entrada),esperado=Buffer.from('Bearer '+clave);if(recibido.length!==esperado.length||!timingSafeEqual(recibido,esperado))return new Response(null,{status:401});
 // En pausa solo terminan los pagos con tarjeta ya iniciados, y solo en Supabase: la base nueva no recibe nada hasta reabrir.
 if(enPausa()){try{if(!usaCloudflare())await conciliarTarjetas();return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});}catch{return new Response(null,{status:503});}}
 try{await reconciliarSolicitudesMedicion();await reconciliarPagosMedicion();await procesarPublicidad();await procesarSolicitudesEmpresas();await conciliarTarjetas();await liberarInventarioVencido();return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});}catch{return new Response(null,{status:503});}
}
