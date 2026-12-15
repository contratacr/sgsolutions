import {test,expect} from '@playwright/test';
import {COLOR_CABECERA} from '../src/lib/tema';
import {readFileSync} from 'node:fs';
// La barra de estado del teléfono (Android y iPhone con la app en la pantalla de inicio) debe tomar el color oscuro de la cabecera, sin franja clara.
test('theme-color, manifiesto y cabecera usan el mismo color oscuro',async({page,request})=>{
 await page.goto('/');
 await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content',COLOR_CABECERA);
 await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute('content','black-translucent');
 await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content','yes'); // sin esta, iOS puede ignorar el modo aplicación
 await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content',/viewport-fit=cover/);
 const manifiesto=await (await request.get('/manifest.webmanifest')).json();
 expect(manifiesto).toMatchObject({display:'standalone',theme_color:COLOR_CABECERA,background_color:COLOR_CABECERA,start_url:'/'});
 const css=await page.evaluate(()=>[...document.styleSheets].flatMap(s=>{try{return [...s.cssRules]}catch{return[]}}).filter(r=>r.cssText.includes('display-mode')).map(r=>r.cssText).join('\n'));
 expect(css.replace(/\s/g,'')).toContain('html{background:rgb(9,23,37)');
 const hex=COLOR_CABECERA.slice(1).match(/../g)!.map(h=>parseInt(h,16)).join(', ');
 expect(css).toContain(`rgb(${hex})`);
 expect(readFileSync('src/app/entrada.css','utf8')).toContain(`.cabecera { background: ${COLOR_CABECERA}; }`);
});

test('la zona segura queda cubierta por una franja oscura y el cuerpo la respeta',async({page})=>{
 await page.goto('/');
 const franja=await page.evaluate(()=>{const e=getComputedStyle(document.body,'::before');return {pos:e.position,bg:e.backgroundColor,z:Number(e.zIndex),pe:e.pointerEvents};});
 expect(franja).toMatchObject({pos:'fixed',bg:'rgb(9, 23, 37)',pe:'none'});expect(franja.z).toBeGreaterThan(10001);
 // Sin muesca el espacio es 0: el navegador normal no cambia.
 expect(await page.evaluate(()=>getComputedStyle(document.body).paddingTop)).toBe('0px');
});
