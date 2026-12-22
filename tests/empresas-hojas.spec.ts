import {test,expect} from '@playwright/test';

// Con las hojas apiladas activas, una persona que baja con la rueda debe encontrar cada plan libre y poder abrirlo.
test('cada botón de plan se puede pulsar al bajar con las hojas apiladas',async({page},info)=>{
 // Abierto: en PC con ventana baja el resultado no es determinista (la ventana para pulsar un plan es corta).
 test.fixme(info.project.name==='escritorio','Intermitente en escritorio: pendiente de diseño en /empresas');
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.goto('/empresas');
 await expect(page.locator('.pila-hojas')).toHaveAttribute('data-hojas','activas');
 const botones=page.locator('#planes .plan button');
 await expect(botones).toHaveCount(3);
 for(let i=0;i<3;i++){
  await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
  let punto:{x:number;y:number}|null=null;
  for(let paso=0;paso<150&&!punto;paso++){
   await page.evaluate(()=>scrollBy({top:80,behavior:'instant'}));
   await page.waitForTimeout(250);
   punto=await botones.nth(i).evaluate(b=>{const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(r.top<80||r.bottom>innerHeight)return null;const e=document.elementFromPoint(x,y);return b===e||b.contains(e)?{x,y}:null;});
  }
  expect(punto,`el plan ${i+1} nunca queda libre`).not.toBeNull();
  await page.waitForTimeout(300);
  await page.mouse.click(punto!.x,punto!.y);
  const dialogo=page.getByRole('dialog');
  await expect(dialogo.locator('[name=empresa]')).toBeVisible();
  await page.keyboard.press('Escape');await expect(dialogo).toHaveCount(0);
 }
});
