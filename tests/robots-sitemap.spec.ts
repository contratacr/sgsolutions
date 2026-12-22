import {test,expect} from '@playwright/test';
import {SITIO} from '../src/lib/sitio';
const PRIVADAS=['/panel','/admin','/api/','/cuenta','/acceso','/favoritos','/finalizar-compra','/pagar','/pago','/pedido','/compra','/c/','/vista-previa'];
const PUBLICAS=['','/tienda','/soporte','/empresas','/casos-de-exito','/nosotros','/contacto','/privacidad','/terminos'];

test('robots.txt permite el sitio, bloquea las rutas privadas y anuncia el sitemap',async({request})=>{
 const r=await request.get('/robots.txt');expect(r.status()).toBe(200);
 const lineas=(await r.text()).split('\n').map(l=>l.trim()).filter(Boolean);
 expect(lineas).toContain('User-Agent: *');expect(lineas).toContain('Allow: /');
 const bloqueadas=lineas.filter(l=>l.startsWith('Disallow: ')).map(l=>l.slice('Disallow: '.length));
 expect(bloqueadas.sort()).toEqual([...PRIVADAS].sort());
 expect(lineas).toContain(`Sitemap: ${SITIO}/sitemap.xml`);
});

test('sitemap.xml lista páginas y fichas públicas, sin duplicados ni rutas bloqueadas',async({request})=>{
 const r=await request.get('/sitemap.xml');expect(r.status()).toBe(200);
 const urls=[...(await r.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
 expect(new Set(urls).size).toBe(urls.length);
 for(const pagina of PUBLICAS)expect(urls).toContain(`${SITIO}${pagina}`);
 const rutas=urls.map(u=>{expect(u.startsWith(SITIO),u).toBe(true);return u.slice(SITIO.length);});
 for(const ruta of rutas)for(const privada of PRIVADAS)expect(ruta.startsWith(privada),`${ruta} está bloqueada en robots`).toBe(false);
 const fichas=rutas.filter(u=>u.startsWith('/tienda/'));
 expect(fichas.length).toBeGreaterThan(20);
 // Toda URL anunciada debe responder: páginas fijas y una muestra de fichas de principio, medio y final.
 for(const ruta of [...PUBLICAS,fichas[0],fichas[fichas.length>>1],fichas.at(-1)!])expect((await request.get(ruta||'/')).status(),ruta).toBe(200);
});
