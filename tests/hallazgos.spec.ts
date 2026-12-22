import {test,expect} from '@playwright/test';
// Fallos reales abiertos el 2026-12-22. test.fail() los mantiene visibles: cuando se corrijan, estas pruebas "fallan" y hay que quitar la marca.

test('el esqueleto aparece aunque Auth tarde con la sesión del encabezado',async({page,context})=>{
 test.fail(true,'src/app/layout.tsx espera getUser y la tabla perfiles antes de enviar nada a quien tiene sesión.');
 await page.goto('/cuenta'); // compila la ruta antes de medir
 const sub='00000000-0000-4000-8000-000000000061';
 const jwt=`${Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')}.${Buffer.from(JSON.stringify({sub,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')}.fixture-lento`;
 await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+Buffer.from(JSON.stringify({access_token:jwt,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:{id:sub}})).toString('base64url'),domain:'127.0.0.1',path:'/'}]);
 const navegacion=page.goto('/cuenta').catch(()=>null);
 await expect(page.locator('.panel-esqueleto')).toBeVisible({timeout:3000});
 await navegacion;
});

test('el foco del teclado en un plan no queda tapado por la hoja siguiente',async({page},info)=>{
 test.skip(info.project.name!=='escritorio','El fallo es de escritorio.');
 test.fail(true,'Las hojas apiladas de /empresas (src/app/hojas.css) cubren el botón enfocado.');
 await page.goto('/empresas');await expect(page.locator('.pila-hojas')).toHaveAttribute('data-hojas','activas');
 const boton=page.locator('#planes .plan button').first();await boton.focus();await page.waitForTimeout(700);
 expect(await boton.evaluate(b=>{const r=b.getBoundingClientRect(),e=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return b===e||b.contains(e);})).toBe(true);
});

test('el ingreso se ve en /cuenta sin JavaScript',async({browser,baseURL})=>{
 test.fail(true,'src/app/cuenta/loading.tsx deja el contenido transmitido oculto si no hay JavaScript.');
 const contexto=await browser.newContext({javaScriptEnabled:false});const pagina=await contexto.newPage();
 try{await pagina.goto(baseURL+'/cuenta');await expect(pagina.locator('.cuenta-acceso')).toBeVisible();}finally{await contexto.close();}
});
