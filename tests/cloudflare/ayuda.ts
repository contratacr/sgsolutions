import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,test as base,type BrowserContext,type Page,type TestInfo} from '@playwright/test';
import es from '../../messages/es.json';
import en from '../../messages/en.json';
import {CLAVE,crearCuenta} from '../../scripts/testing/cloudflare/datos-ficticios.mjs';
import {codigoTotp} from '../ayudas/totp.mjs';
export {CLAVE,expect,randomUUID};
export {MANUAL,PRODUCTO} from '../../scripts/testing/cloudflare/datos-ficticios.mjs';
export const idiomas=['es','en'] as const;export type Idioma=typeof idiomas[number];
export const textos=(i:Idioma)=>i==='es'?es:en as unknown as typeof es;
type Conexion={origen:string;servicios:string;puerta:string;procesador:string};
export const conexion=():Conexion=>JSON.parse(readFileSync('.privado/cloudflare-local.json','utf8'));
export async function local(operacion:string,...args:unknown[]){const c=conexion();return (await fetch(`${c.origen}/__local/${operacion}`,{method:'POST',headers:{'x-sg-local':c.puerta},body:JSON.stringify(args)})).json();}
export async function filas(tabla:string,filtros:Record<string,unknown>={},columnas='*'){
 const r=await local('consultar',{tabla,accion:'select',columnas,filtros:Object.entries(filtros).map(([columna,valor])=>({columna,operador:'eq',valor}))},{rol:'servicio'});
 if(r.error)throw new Error(r.error.message);return r.data as Record<string,unknown>[];
}
export async function cuenta(correo:string,o:{administrador?:boolean;idioma?:Idioma;nombre?:string}={}){const id=randomUUID();await crearCuenta(local,{id,correo,nombre:o.nombre??'Persona Prueba',...o});if(o.administrador)await permitirFactor(id);return id;}
/** Lo que hace la orden privada de operación para el primer administrador: 30 minutos y un solo uso. */
export const permitirFactor=(usuario:string)=>local('operar','permitir_factor',{usuario});
type Correo={to:{email:string}[];subject:string;textContent:string};
export async function correos(destino:string){const {correos}=await (await fetch(conexion().servicios+'/control/estado')).json() as {correos:Correo[]};return correos.filter(c=>c.to.some(t=>t.email===destino));}
export async function ultimoCorreo(destino:string,desde=0){let lista:Correo[]=[];await expect.poll(async()=>(lista=await correos(destino)).length).toBeGreaterThan(desde);return lista.at(-1)!;}
export const enlaceDe=(c:Correo)=>/http:\/\/127\.0\.0\.1:3107\/\S*(?:token_hash|access_token)\S*/.exec(c.textContent)![0];
export const sha256=(t:string)=>createHash('sha256').update(t).digest('hex');
let ip=0;const corrida=Math.random().toString(36).slice(2,7);
export async function preparar(context:BrowserContext,idioma:Idioma,info:TestInfo){
 // Cada recorrido llega desde otra red: los límites por IP son reales.
 await context.setExtraHTTPHeaders({'cf-connecting-ip':`198.${18+info.workerIndex%2}.${info.workerIndex%250}.${++ip%250+1}`});
 await context.addCookies([{name:'sg-idioma',value:idioma,url:conexion().origen}]);
 // Nada sale de loopback, tampoco desde el navegador.
 await context.route(u=>u.hostname!=='127.0.0.1',r=>r.abort());
}
export const correo=(nombre:string,idioma:Idioma,info:TestInfo)=>`${nombre}-${idioma}-${info.project.name}-${info.retry}${info.repeatEachIndex}-${corrida}@example.com`;
export async function entrarCliente(page:Page,email:string,clave=CLAVE,retorno=''){
 await page.goto('/cuenta'+(retorno?`?retorno=${encodeURIComponent(retorno)}`:''));
 await page.locator('#correo-cuenta').fill(email);await page.locator('#clave-cuenta').fill(clave);await page.locator('.cuenta-enviar').click();
}
export async function entrarAdmin(page:Page,email:string,idioma:Idioma,clave=CLAVE){
 await page.goto('/admin');await page.locator('.acceso input[name=correo]').fill(email);await page.locator('.acceso input[name=clave]').fill(clave);
 await page.getByRole('button',{name:textos(idioma).Acceso.entrar,exact:true}).click();
}
/** Entra y configura el doble factor con el QR, como en la primera vez. */
export async function administrador(page:Page,email:string,idioma:Idioma){
 const t=textos(idioma).MfaAdmin;await entrarAdmin(page,email,idioma);await expect(page).toHaveURL(/\/admin\/doble-factor$/);
 await page.getByRole('button',{name:t.configurar,exact:true}).click();await expect(page.locator('.mfa-qr')).toBeVisible();
 const secreto=await page.locator('.mfa-configuracion input[readonly]').inputValue();
 await page.locator('[name=codigo]').fill(codigoTotp(secreto));await page.getByRole('button',{name:t.verificar,exact:true}).click();await expect(page).toHaveURL(/\/panel$/);
 return secreto;
}
export {codigoTotp};
export const test=base;
/** Errores de JavaScript de la página: ningún recorrido debe tener. */
export function vigilar(page:Page){const errores:string[]=[];page.on('pageerror',e=>errores.push(e.message));return errores;}
