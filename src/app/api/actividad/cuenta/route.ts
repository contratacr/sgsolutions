import {leerTextoLimitado} from '@/lib/limites-http';
import {vinculoCuenta} from '@/lib/actividad-modelo';
import {vincularVisitanteConCuenta} from '@/lib/actividad-servidor';
/** Vincula el identificador anonimo del navegador con la cuenta que inicio sesion (solo visible para administradores). */
export async function POST(request:Request){
 let valido=false;
 try{const url=new URL(request.headers.get('origin')||'');valido=['http:','https:'].includes(url.protocol)&&url.host===(request.headers.get('host')||new URL(request.url).host);}catch{}
 if(!valido)return new Response(null,{status:403});
 let texto:string;try{texto=await leerTextoLimitado(request,512);}catch{return new Response(null,{status:413});}
 let datos;try{datos=vinculoCuenta.safeParse(JSON.parse(texto));}catch{return new Response(null,{status:400});}
 if(!datos.success)return new Response(null,{status:400});
 // Un administrador queda excluido: se borra la actividad de ese navegador y no se vincula.
 try{return new Response(null,{status:await vincularVisitanteConCuenta(datos.data.visitante)?204:202,headers:{'Cache-Control':'no-store'}});}catch{return new Response(null,{status:503});}
}
