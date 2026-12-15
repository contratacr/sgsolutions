import {test,expect} from '@playwright/test';
import {navidadActiva,rutaConNieve} from '../src/lib/navidad';
// Toque navideño: gorro en el logo y nieve ~12 s por sesión solo en el sitio público, dentro de la temporada.
const CR=(f:string)=>Date.parse(`${f}-06:00`);
test('la temporada va del 1 de diciembre al 6 de enero, hora de Costa Rica',()=>{
 expect(navidadActiva(CR('2026-11-30T23:59:59'))).toBe(false);
 expect(navidadActiva(CR('2026-12-01T00:00:00'))).toBe(true);
 expect(navidadActiva(CR('2027-01-06T23:59:59'))).toBe(true);
 expect(navidadActiva(CR('2027-01-07T00:00:00'))).toBe(false);
});
test('la nieve se excluye de compra, pago, pedidos, cuenta y panel',()=>{
 for(const r of ['/finalizar-compra','/finalizar-compra/pedido','/pagar','/pagar/x','/pago','/pedido/abc','/cuenta','/panel','/panel/pedidos','/admin','/acceso'])expect(rutaConNieve(r),r).toBe(false);
 for(const r of ['/','/tienda','/tienda/abc','/soporte','/empresas','/nosotros','/contacto','/casos-de-exito','/terminos'])expect(rutaConNieve(r),r).toBe(true);
});
test('el gorro aparece en el logo de la cabecera y del pie, sin interceptar clics',async({page})=>{
 await page.goto('/');
 const gorros=page.locator('[data-gorro-navideno]');
 await expect(gorros.first()).toBeVisible();expect(await gorros.count()).toBeGreaterThanOrEqual(2);
 await expect(gorros.first()).toHaveAttribute('aria-hidden','true');
 expect(await gorros.first().evaluate(e=>getComputedStyle(e).pointerEvents)).toBe('none');
 expect(await gorros.first().evaluate(e=>getComputedStyle(e).animationName)).toMatch(/gorro-asiento/);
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
test('la bolita se balancea y el gorro cae una sola vez por sesión',async({page})=>{
 await page.goto('/');
 expect(await page.locator('.gorro-bola').first().evaluate(e=>getComputedStyle(e).animationName)).toBe('gorro-bola');
 await expect(page.locator('[data-gorro-navideno]').first()).toHaveAttribute('data-cae','1');
 await page.reload();
 await expect(page.locator('[data-gorro-navideno]').first()).toHaveAttribute('data-listo','1');
 await expect(page.locator('[data-gorro-navideno]').first()).not.toHaveAttribute('data-cae','1');
});
test('con movimiento reducido el gorro no se mueve y no hay nieve',async({browser})=>{
 const ctx=await browser.newContext({reducedMotion:'reduce'}),page=await ctx.newPage();
 await page.goto('/');await expect(page.locator('[data-gorro-navideno]').first()).toBeVisible();
 expect(await page.locator('[data-gorro-navideno]').first().evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
 expect(await page.locator('.gorro-bola').first().evaluate(e=>getComputedStyle(e).animationName)).toBe('none');
 await page.waitForTimeout(3500);await expect(page.locator('canvas.nieve-navidena')).toHaveCount(0);
 await ctx.close();
});
test('la nieve cae sobre la portada, no intercepta clics, no mide y desaparece tras los 12 s',async({page})=>{
 const medidas:string[]=[];
 await page.route('**/api/estadisticas',async r=>{medidas.push(r.request().postData()??'');await r.fulfill({status:204});});
 await page.clock.install();
 await page.goto('/');
 const nieve=page.locator('canvas.nieve-navidena');
 await page.clock.runFor(4000);await expect(nieve).toHaveCount(1);
 await expect(nieve).toHaveAttribute('aria-hidden','true');
 const estilo=await nieve.evaluate(e=>{const s=getComputedStyle(e);return {pe:s.pointerEvents,pos:s.position,z:Number(s.zIndex)};});
 expect(estilo).toMatchObject({pe:'none',pos:'fixed'});expect(estilo.z).toBeLessThan(80);
 expect(await page.evaluate(()=>sessionStorage.getItem('sg-nieve-vista'))).toBe('1');
 await page.clock.runFor(8000);await expect(nieve).toHaveCount(1); // dejó de generar, los que caen terminan de bajar
 await page.clock.runFor(10000);await expect(nieve).toHaveCount(0);
 await page.reload();await page.clock.runFor(5000);await expect(nieve).toHaveCount(0); // una vez por sesión
 expect(medidas.filter(m=>/nieve|navid/i.test(m))).toEqual([]);
});
for(const ruta of ['/finalizar-compra','/panel'])test(`no hay nieve en ${ruta}`,async({page})=>{
 await page.clock.install();
 await page.goto(ruta,{waitUntil:'domcontentloaded'}).catch(()=>{});
 await page.clock.runFor(5000);
 await expect(page.locator('canvas.nieve-navidena')).toHaveCount(0);
 expect(await page.evaluate(()=>sessionStorage.getItem('sg-nieve-vista'))).toBeNull();
});
