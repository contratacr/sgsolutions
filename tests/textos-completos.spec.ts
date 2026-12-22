import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import es from '../messages/es.json';

// next-intl muestra "Espacio.clave" cuando falta un mensaje; se buscan los espacios conocidos en texto y atributos.
const CLAVE=new RegExp(`(?<![\\w@./-])(?:${Object.keys(es).join('|')})\\.[a-zA-Z0-9_]+(?:\\.[a-zA-Z0-9_]+)*(?![\\w-])`);
const PUBLICAS=['/','/tienda','/soporte','/empresas','/casos-de-exito','/nosotros','/contacto','/privacidad','/terminos','/cuenta','/favoritos','/pagar','/ruta-inexistente-qa'];
const PANEL=['/panel','/panel/pedidos','/panel/catalogo','/panel/contenido','/panel/estadisticas','/panel/soporte','/panel/soporte/reportes','/panel/proveedores','/panel/usuarios'];

function vigilar(page:Page){
 const fallos:string[]=[];
 page.on('console',m=>{if(/MISSING_MESSAGE|FORMATTING_ERROR|INVALID_MESSAGE|INSUFFICIENT_PATH/.test(m.text()))fallos.push(m.text().slice(0,200));});
 page.on('pageerror',e=>fallos.push('pageerror: '+e.message.slice(0,200)));
 return fallos;
}
async function revisar(page:Page,ruta:string,idioma:string){
 await expect(page.locator('html')).toHaveAttribute('lang',idioma);
 await expect(page.locator('main').first()).toBeVisible();
 await expect(page.locator('.carga-esqueleto, .panel-esqueleto')).toHaveCount(0);
 await page.waitForTimeout(400);
 const texto=await page.evaluate(()=>[document.title,document.body.innerText,...[...document.querySelectorAll('[aria-label],[alt],[title],[placeholder],meta[content]')].flatMap(e=>['aria-label','alt','title','placeholder','content'].map(a=>e.getAttribute(a)??''))].join('\n'));
 expect(texto.match(CLAVE)?.[0],`clave sin traducir en ${ruta} (${idioma})`).toBeUndefined();
 expect(texto,ruta).not.toContain('MISSING_MESSAGE');
}
/** Navega con el enlace visible (navegación interna); si la página no ofrece uno, carga la ruta directa. */
async function ir(page:Page,ruta:string){
 const enlace=page.locator(`a[href="${ruta}"]:visible`).first();
 if(await enlace.count())await enlace.click();else await page.goto(ruta);
 await expect(page).toHaveURL(u=>u.pathname===ruta);
}

for(const idioma of ['es','en']){
 test(`público sin claves crudas, con navegación interna ${idioma}`,async({page,context,request})=>{
  test.setTimeout(180_000);
  await context.addCookies([{name:'sg-idioma',value:idioma,domain:'127.0.0.1',path:'/'}]);
  const fallos=vigilar(page);
  // Sin hojas apiladas, para que los enlaces no queden tapados al desplazarse solo (el efecto se prueba en empresas-hojas.spec.ts).
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  for(const ruta of PUBLICAS){await ir(page,ruta);await revisar(page,ruta,idioma);}
  await page.goto('/tienda/soluciones-empresariales');await revisar(page,'soluciones empresariales',idioma);
  const {productos}=await (await request.get('/api/catalogo')).json();
  await page.goto('/tienda/'+productos[0].id);await revisar(page,'ficha de producto',idioma);
  expect(fallos).toEqual([]);
 });
 test(`panel sin claves crudas, con navegación interna ${idioma}`,async({page,context})=>{
  test.setTimeout(180_000);
  const {token}=JSON.parse(await readFile('.privado/contenido-pruebas/sesion.json','utf8'));
  await context.addCookies([{name:'sg-admin-local',value:token,domain:'127.0.0.1',path:'/'},{name:'sg-idioma',value:idioma,domain:'127.0.0.1',path:'/'}]);
  const fallos=vigilar(page);
  await page.goto('/panel');
  for(const ruta of PANEL){await ir(page,ruta);await revisar(page,ruta,idioma);}
  expect(fallos).toEqual([]);
 });
}
