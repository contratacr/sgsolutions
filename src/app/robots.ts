import type {MetadataRoute} from 'next';
import {SITIO} from '@/lib/sitio';
export default function robots():MetadataRoute.Robots{
 return {rules:[{userAgent:'*',allow:'/',disallow:['/panel','/admin','/api/','/cuenta','/acceso','/favoritos','/finalizar-compra','/pagar','/pago','/pedido','/compra','/c/','/vista-previa']}],sitemap:`${SITIO}/sitemap.xml`};
}
