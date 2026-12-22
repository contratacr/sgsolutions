import type {MetadataRoute} from 'next';
import {SITIO} from '@/lib/sitio';
import {rutaProducto} from '@/lib/rutas-productos';
import {leerCatalogoRapido} from '@/lib/catalogo-servidor';
export const dynamic='force-dynamic';
const PAGINAS=['','/tienda','/soporte','/empresas','/casos-de-exito','/nosotros','/contacto','/privacidad','/terminos'];
export default async function sitemap():Promise<MetadataRoute.Sitemap>{
 const fijas=PAGINAS.map(p=>({url:`${SITIO}${p}`}));
 try{
  const catalogo=await leerCatalogoRapido();
  return [...fijas,...catalogo.productos.map(p=>({url:`${SITIO}${rutaProducto(p)}`}))];
 }catch(error){
  console.error('SITEMAP_CATALOGO_NO_DISPONIBLE',error instanceof Error?error.message:'desconocido');
  return fijas;
 }
}
