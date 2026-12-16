import type {MetadataRoute} from 'next';
import {SITIO} from '@/lib/sitio';
import {leerCatalogoRapido} from '@/lib/catalogo-servidor';
const PAGINAS=['','/tienda','/soporte','/empresas','/casos-de-exito','/nosotros','/contacto','/privacidad','/terminos'];
export default async function sitemap():Promise<MetadataRoute.Sitemap>{
 const catalogo=await leerCatalogoRapido();
 return [...PAGINAS.map(p=>({url:`${SITIO}${p}`})),...catalogo.productos.map(p=>({url:`${SITIO}/tienda/${p.id}`}))];
}
