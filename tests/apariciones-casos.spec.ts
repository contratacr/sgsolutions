import {test,expect} from '@playwright/test';

test('las apariciones de casos de éxito ocultan lo que está abajo y lo muestran al llegar',async({page})=>{
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.goto('/casos-de-exito');
 const ocultables=page.locator('.x-oculto');
 await expect.poll(()=>ocultables.count()).toBeGreaterThan(3);
 // Lo que aún no se ha alcanzado está oculto de verdad.
 const ultimo=ocultables.last();
 await expect(ultimo).not.toHaveClass(/x-visto/);await expect(ultimo).toHaveCSS('opacity','0');
 for(const nodo of await ocultables.all()){
  await nodo.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(nodo).toHaveClass(/x-visto/);
  await expect(nodo).toHaveCSS('opacity','1');
 }
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

test('con movimiento reducido no se oculta nada',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/casos-de-exito');
 await expect(page.locator('.historias .caso')).toHaveCount(4);
 await page.waitForTimeout(1500);
 await expect(page.locator('.x-oculto')).toHaveCount(0);
 for(const nodo of await page.locator('.historia-foto, .historia-descripcion, .casos-cta').all())await expect(nodo).toHaveCSS('opacity','1');
});
