import {expect,idiomas,local,PRODUCTO,preparar,test,textos,vigilar} from './ayuda';
// Va sola y al final (proyecto propio): mientras dura, la base rechaza a todos.
test.describe.configure({mode:'default'});
test('el catálogo completo se lee una vez por versión, no por visita',async({context},info)=>{
 await preparar(context,'es',info);await context.request.get('/tienda');const antes=await local('lecturasCatalogo');
 for(const r of ['/','/tienda','/tienda/'+PRODUCTO,'/api/catalogo?q=QA','/soporte','/tienda'])expect((await context.request.get(r)).status()).toBe(200);
 expect(await local('lecturasCatalogo')).toBe(antes);
});
test.afterEach(()=>local('simularImportacion',false));
for(const idioma of idiomas)for(const movil of [false,true])test(`durante la importación el sitio avisa y no se rompe ${idioma} ${movil?'móvil':'pc'}`,async({page,context},info)=>{
 await preparar(context,idioma,info);if(movil)await page.setViewportSize({width:390,height:844});const errores=vigilar(page);await local('simularImportacion',true);
 for(const ruta of ['/','/tienda','/tienda/'+PRODUCTO,'/pagar','/cuenta','/admin','/panel']){
  await page.goto(ruta);await expect(page.locator('main:visible h1')).toHaveText(textos(idioma).Error.actualizacionTitulo);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 }
 await page.screenshot({path:info.outputPath('aviso.png')});
 // Ninguna API entrega el catálogo inicial, con precios viejos, como si fuera el vigente.
 expect((await context.request.get('/api/catalogo?q=QA')).status()).toBeGreaterThanOrEqual(500);
 await local('simularImportacion',false);await page.goto('/tienda');await page.getByRole('heading',{level:1}).waitFor();await expect(page.locator('.shop-producto').first()).toBeVisible();expect(errores).toEqual([]);
});
