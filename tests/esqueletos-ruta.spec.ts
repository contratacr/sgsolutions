import {test,expect,type BrowserContext} from '@playwright/test';
import es from '../messages/es.json';import en from '../messages/en.json';

async function sesion(context:BrowserContext,idioma:string){
 const sub='00000000-0000-4000-8000-000000000061';
 const jwt=`${Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')}.${Buffer.from(JSON.stringify({sub,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')}.fixture`;
 await context.addCookies([{name:'sg-idioma',value:idioma,domain:'127.0.0.1',path:'/'},{name:'sb-127-auth-token',value:'base64-'+Buffer.from(JSON.stringify({access_token:jwt,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user:{id:sub}})).toString('base64url'),domain:'127.0.0.1',path:'/'}]);
}
const RUTAS=[
 {ruta:'/cuenta',esqueleto:'.panel-esqueleto',aviso:(m:typeof es)=>m.Error.cargando,final:'.cuenta-pagina'},
 {ruta:'/finalizar-compra',esqueleto:'.compra-pagina[aria-busy=true]',aviso:(m:typeof es)=>m.Carrito.abriendoCompra,final:'.compra-pagina:not([aria-busy=true])'},
 {ruta:'/pagar',esqueleto:'.compra-pagina[aria-busy=true]',aviso:(m:typeof es)=>m.Carrito.abriendoCompra,final:'.compra-pagina:not([aria-busy=true])'},
 {ruta:'/panel',esqueleto:'.panel-esqueleto',aviso:(m:typeof es)=>m.Error.cargando,final:'main:not(.panel-esqueleto)'},
];
for(const idioma of ['es','en'])for(const caso of RUTAS)test(`esqueleto de ${caso.ruta} con sesión lenta ${idioma}`,async({page,context})=>{
 await sesion(context,idioma);
 // La primera visita compila la ruta en desarrollo; el esqueleto se mide con la respuesta lenta de Auth, no con la compilación.
 await page.goto(caso.ruta,{waitUntil:'commit'});
 const esqueleto=page.locator(caso.esqueleto).first();
 await expect(esqueleto).toBeVisible({timeout:20_000});
 await expect(page.getByText(caso.aviso((idioma==='es'?es:en) as typeof es),{exact:true}).first()).toBeAttached();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 await expect(page.locator(caso.final).first()).toBeVisible({timeout:20_000});
 await expect(page.locator(caso.esqueleto)).toHaveCount(0);
});
