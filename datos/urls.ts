// Las URL públicas de imagenes-admin en Supabase pasan a la ruta del sitio. Solo las del proyecto propio.
import {RUTA_PUBLICA,rutaValida} from '../src/lib/datos/archivos';
export function reescritor(supabaseUrl:string|undefined){
 const prefijo=supabaseUrl?`${new URL(supabaseUrl).origin}/storage/v1/object/public/imagenes-admin/`:null;
 const cuenta={reescritas:0,sinReescribir:0};
 const cambiar=(valor:unknown):unknown=>{
  if(!prefijo)return valor;
  if(typeof valor==='string'){
   if(!valor.startsWith(prefijo))return valor;
   const ruta=valor.slice(prefijo.length).split(/[?#]/)[0];
   // Una ruta que la ruta pública no admitiría se deja como está y se informa.
   if(!rutaValida(ruta)){cuenta.sinReescribir++;return valor;}
   cuenta.reescritas++;return RUTA_PUBLICA+ruta;
  }
  if(Array.isArray(valor))return valor.map(cambiar);
  if(valor&&typeof valor==='object')return Object.fromEntries(Object.entries(valor).map(([k,v])=>[k,cambiar(v)]));
  return valor;
 };
 return {cambiar,cuenta};
}
