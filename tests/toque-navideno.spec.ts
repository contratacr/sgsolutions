import {test,expect} from '@playwright/test';
import {navidadActiva,rutaConNieve} from '../src/lib/navidad';
// Toque navideño: gorro en el logo y nieve ~10 s por sesión solo en el sitio público, dentro de la temporada.
const CR=(f:string)=>Date.parse(`${f}-06:00`);
test('la temporada va del 1 de diciembre al 6 de enero, hora de Costa Rica',()=>{
 expect(navidadActiva(CR('2026-11-30T23:59:59'))).toBe(false);
 expect(navidadActiva(CR('2026-12-01T00:00:00'))).toBe(true);
 expect(navidadActiva(CR('2027-01-06T23:59:59'))).toBe(true);
 expect(navidadActiva(CR('2027-01-07T00:00:00'))).toBe(false);
});
test('la nieve cae solo en la página principal',()=>{
 expect(rutaConNieve('/')).toBe(true);
 for(const r of ['/tienda','/tienda/abc','/soporte','/empresas','/nosotros','/contacto','/casos-de-exito','/terminos','/finalizar-compra','/pagar','/pago','/pedido/abc','/cuenta','/panel','/panel/pedidos','/admin','/acceso'])expect(rutaConNieve(r),r).toBe(false);
});
test('al abrir la portada ya hay copos repartidos a distintas alturas en el primer cuadro',async({page})=>{
 await page.goto('/');
 await page.waitForSelector('div.nieve-navidena .nieve-copo',{state:'attached'});
 const alturas=await page.evaluate(()=>[...document.querySelectorAll('.nieve-copo')].map(e=>e.getBoundingClientRect()).filter(b=>b.bottom>0&&b.top<innerHeight).map(b=>Math.round(b.top/100)));
 expect(alturas.length).toBeGreaterThanOrEqual(5);expect(new Set(alturas).size).toBeGreaterThanOrEqual(3);
});
for(const ruta of ['/tienda','/soporte','/empresas','/nosotros','/contacto'])test(`no hay nieve en ${ruta}`,async({page})=>{
 await page.clock.install();await page.goto(ruta,{waitUntil:'domcontentloaded'});await page.clock.runFor(4000);
 await expect(page.locator('div.nieve-navidena')).toHaveCount(0);
});
test('el gorro aparece en el logo de la cabecera y del pie (no en el menú móvil), sin interceptar clics',async({page})=>{
 await page.goto('/');
 const gorros=page.locator('[data-gorro-navideno]');
 await expect(gorros.first()).toBeVisible();expect(await gorros.count()).toBe(2);
 await expect(page.locator('header.cabecera [data-gorro-navideno]')).toHaveCount(1);
 await expect(page.locator('footer [data-gorro-navideno]')).toHaveCount(1);
 await expect(page.locator('.menu-panel [data-gorro-navideno]')).toHaveCount(0);
 await page.locator('footer').scrollIntoViewIfNeeded();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true); // el pie no desborda
 await expect(gorros.first()).toHaveAttribute('aria-hidden','true');
 expect(await gorros.first().evaluate(e=>getComputedStyle(e).pointerEvents)).toBe('none');
 const logo=await page.locator('header.cabecera img.logo').boundingBox(),gorro=await gorros.first().boundingBox();
 // Sobre la letra G (52 %–100 % del ancho del logo), no sobre la S.
 expect(gorro!.x+gorro!.width/2).toBeGreaterThan(logo!.x+logo!.width*.6); // centrado sobre la parte superior de la G (52 %–100 %)
 expect(gorro!.x+gorro!.width/2).toBeLessThan(logo!.x+logo!.width*.95);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true); // sin desbordamiento horizontal
 expect(gorro!.x+gorro!.width).toBeLessThanOrEqual((await page.viewportSize())!.width);
 expect(gorro!.x).toBeGreaterThan(logo!.x+logo!.width*.45);
 expect(gorro!.width).toBeLessThan(logo!.width*.65); // grande pero sin pasar de la G y su entorno
 expect(gorro!.y).toBeLessThan(logo!.y+logo!.height*.3);
 await expect(page.getByRole('img',{name:/SG Solutions/}).first()).toBeVisible();
});
test('el gorro sale ya puesto en el HTML del servidor, sin caída, y solo la bolita se balancea',async({request,page})=>{
 const html=await (await request.get('/')).text();
 expect(html).toContain('data-gorro-navideno');
 expect(html).not.toContain('visibility:hidden');
 await page.goto('/');
 expect(await page.locator('.gorro-bola').first().evaluate(e=>getComputedStyle(e).animationName)).toBe('gorro-bola');
 expect(await page.locator('[data-gorro-navideno]').first().evaluate(e=>[getComputedStyle(e).visibility,getComputedStyle(e).animationName])).toEqual(['visible','none']);
});
test('con movimiento reducido el gorro no se mueve y la nieve es calma: mitad de copos, sin deriva ni giro, 5 s',async({browser})=>{
 const ctx=await browser.newContext({reducedMotion:'reduce'}),page=await ctx.newPage();
 await page.clock.install();
 await page.goto('/');await expect(page.locator('[data-gorro-navideno]').first()).toBeVisible();
 expect(await page.locator('.gorro-bola').first().evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
 await page.clock.runFor(2500);
 const nieve=page.locator('div.nieve-navidena');await expect(nieve).toHaveCount(1);await expect(nieve).toHaveAttribute('data-calma','1');
 expect(await page.locator('.nieve-copo').first().evaluate(e=>getComputedStyle(e).animationName)).toBe('nieve-caer'); // la regla global de movimiento reducido no la apaga
 const copos=await page.locator('.nieve-copo').count();expect(copos).toBeGreaterThan(0);expect(copos).toBeLessThanOrEqual(25);
 expect(await page.locator('.nieve-copo>i').first().evaluate(e=>getComputedStyle(e).getPropertyValue('--dd').trim())).toBe('0px');
 const r=await page.locator('.nieve-copo>i').first().evaluate(e=>[getComputedStyle(e).getPropertyValue('--r0').trim(),getComputedStyle(e).getPropertyValue('--r1').trim()]);expect(r[0]).toBe(r[1]);
 await page.clock.runFor(3000);await expect(nieve).toHaveCount(0);
 await ctx.close();
});
test('si sessionStorage no está disponible la nieve sale igual (límite en memoria)',async({browser})=>{
 const ctx=await browser.newContext({reducedMotion:'no-preference'}),page=await ctx.newPage();
 await page.addInitScript(()=>{Storage.prototype.getItem=()=>{throw new Error('bloqueado');};Storage.prototype.setItem=()=>{throw new Error('bloqueado');};});
 await page.clock.install();await page.goto('/');await page.clock.runFor(4000);
 await expect(page.locator('div.nieve-navidena')).toHaveCount(1);
 await ctx.close();
});
test('la nieve cae sobre la portada, no intercepta clics, no mide y desaparece a los ~10 s',async({page})=>{
 const medidas:string[]=[];
 await page.route('**/api/estadisticas',async r=>{medidas.push(r.request().postData()??'');await r.fulfill({status:204});});
 await page.clock.install();
 await page.goto('/');
 const nieve=page.locator('div.nieve-navidena');
 await page.clock.runFor(4000);await expect(nieve).toHaveCount(1);
 await expect(nieve).toHaveAttribute('aria-hidden','true');
 const estilo=await nieve.evaluate(e=>{const s=getComputedStyle(e);return {pe:s.pointerEvents,pos:s.position,z:Number(s.zIndex)};});
 expect(estilo).toMatchObject({pe:'none',pos:'fixed'});expect(estilo.z).toBeLessThan(80);
 expect(await page.evaluate(()=>sessionStorage.getItem('sg-nieve-vista'))).toBe('1');
 await page.clock.runFor(4000);await expect(nieve).toHaveCount(1); // a los 8 s: dejó de generar, los que caen terminan de bajar con fundido
 await page.clock.runFor(2600);await expect(nieve).toHaveCount(0); // tope duro 10.5 s
 await page.reload();await page.clock.runFor(5000);await expect(nieve).toHaveCount(0); // una vez por sesión: al recargar en la misma pestaña no vuelve a nevar
 expect(medidas.filter(m=>/nieve|navid/i.test(m))).toEqual([]);
});
for(const ruta of ['/finalizar-compra','/panel'])test(`no hay nieve en ${ruta}`,async({page})=>{
 await page.clock.install();
 await page.goto(ruta,{waitUntil:'domcontentloaded'}).catch(()=>{});
 await page.clock.runFor(5000);
 await expect(page.locator('div.nieve-navidena')).toHaveCount(0);
 expect(await page.evaluate(()=>sessionStorage.getItem('sg-nieve-vista'))).toBeNull();
});

test('en una sesión nueva (otra pestaña sin sessionStorage) vuelve a nevar',async({browser})=>{
 const ctx=await browser.newContext({reducedMotion:'no-preference'}),page=await ctx.newPage();
 await page.clock.install();await page.goto('/');await page.clock.runFor(4000);
 await expect(page.locator('div.nieve-navidena')).toHaveCount(1);
 await ctx.close();
});

for(const ancho of [360,393,1440])test(`el gorro del pie no desborda y el menú móvil no lleva gorro (${ancho} px)`,async({page})=>{
 await page.setViewportSize({width:ancho,height:850});await page.goto('/');
 await page.locator('footer').scrollIntoViewIfNeeded();await expect(page.locator('footer [data-gorro-navideno]')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 if(ancho<900){await page.locator('header.cabecera button.menu-movil').click();await expect(page.locator('.menu-panel')).toBeVisible();await expect(page.locator('.menu-panel [data-gorro-navideno]')).toHaveCount(0);}
});
