import {test,expect} from '@playwright/test';
import es from '../messages/es.json';import en from '../messages/en.json';
import {claveEnlacesPrueba,rutaEnlacePrueba,type EnlacePrueba} from '../src/lib/disponibilidad-prueba';

// /c/<código> es el enlace corto de la vista previa local. El enlace real de asesoría es /compra/<acceso> (asesoria-aprobacion.spec.ts).
for(const idioma of ['es','en'] as const)test(`enlace corto /c/ aprobado, vencido e inexistente ${idioma}`,async({page,context,baseURL})=>{
 const t=(idioma==='es'?es:en).DisponibilidadPrueba;
 await context.addCookies([{name:'sg-idioma',value:idioma,url:baseURL!}]);
 const token=crypto.randomUUID();
 const enlace:EnlacePrueba={id:'SG-LOCAL-TEST',token,cliente:'Cliente QA',creado:new Date().toISOString(),vence:new Date(Date.now()+3600000).toISOString(),lineas:[{producto:'router',cantidad:1,precio:17000}],estado:'pendiente_pago'};
 const guardar=(e:EnlacePrueba)=>page.evaluate(({k,e})=>localStorage.setItem(k,JSON.stringify([e])),{k:claveEnlacesPrueba,e});
 await page.goto('/vista-previa/pedidos');await guardar(enlace);
 await page.goto(rutaEnlacePrueba(token));
 await expect(page.locator('main form')).toBeVisible();await expect(page.locator('html')).toHaveAttribute('lang',idioma);
 await guardar({...enlace,vence:new Date(Date.now()-1000).toISOString()});await page.reload();
 await expect(page.getByRole('heading',{name:t.vencido})).toBeVisible();await expect(page.locator('main form')).toHaveCount(0);
 await page.goto('/c/0000000000000000');
 await expect(page.getByRole('status').filter({hasText:t.enlaceNoValido})).toBeVisible();await expect(page.locator('main form')).toHaveCount(0);
});
