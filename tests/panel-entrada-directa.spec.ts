import {test,expect,type BrowserContext} from '@playwright/test';
// Medición: con la autenticación del panel lenta (1500 ms), tocar «Abrir panel» debe mostrar el panel (esqueleto) al instante.
// Ejecutar: SG_SPEC=panel-entrada-directa.spec.ts npx playwright test -c playwright.exclusion-admin.config.ts --workers=1
async function sesion(context:BrowserContext){const sub='00000000-0000-4000-8000-000000000001',jwt=[{alg:'HS256',typ:'JWT'},{sub,role:'authenticated',aud:'authenticated',aal:'aal1',exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')+'.fixture';await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+Buffer.from(JSON.stringify({access_token:jwt,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:{id:sub}})).toString('base64url'),domain:'127.0.0.1',path:'/'}]);}
const retardo=(request:import('@playwright/test').APIRequestContext,ms:number)=>request.post('http://127.0.0.1:3173/__test/retardo',{data:{ms}});
for(const idioma of ['es','en'])test(`Abrir panel muestra el panel sin quedarse en el inicio con autenticación lenta: ${idioma}`,async({page,context,request},info)=>{
 test.skip(info.project.name==='movil','El cajón móvil solo enlaza a /cuenta; «Abrir panel» existe únicamente en el menú de escritorio');
 await request.post('http://127.0.0.1:3173/__test/perfil',{data:{rol:'administrador',activo:true}});await sesion(context);await context.addCookies([{name:'sg-idioma',value:idioma,domain:'127.0.0.1',path:'/'}]);
 await retardo(request,0);
 await page.goto('/panel');await expect(page.locator('.panel-diseno')).toBeVisible({timeout:60000}); // calienta la compilación
 await page.goto('/');const menu=page.locator('.nav-cuenta-menu:visible').first();await expect(menu).toBeVisible({timeout:30000});
 await retardo(request,1500);
 await menu.locator('summary').click();
 const t0=Date.now();await menu.locator('a[href="/panel"]').click();
 await expect(page.locator('.panel-esqueleto,.panel-diseno').first()).toBeVisible({timeout:1000});
 const ms=Date.now()-t0;console.log(`MEDICION panel-visible-tras-clic=${ms}ms (${idioma})`);
 expect(ms).toBeLessThan(300);
 await expect(page.locator('.panel-esqueleto')).toBeVisible(); // aún cargando: el guardia no ha respondido
 await expect(page.locator('.panel-diseno')).toBeVisible({timeout:10000});
 await retardo(request,0);
});
