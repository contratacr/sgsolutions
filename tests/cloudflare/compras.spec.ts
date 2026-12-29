import {readFileSync} from 'node:fs';
import type {Page} from '@playwright/test';
import {llegarAPago} from '../ayudas/compra';
import {datosEnlacePedido} from '../../src/lib/enlace-pedido';
import {administrador,conexion,correo,correos,cuenta,entrarCliente,expect,filas,type Idioma,idiomas,MANUAL,preparar,PRODUCTO,test,textos,vigilar} from './ayuda';
const png=readFileSync('public/imagenes/logo-principal.png');
const llevar=(page:Page,articulos:{id:string;cantidad:number}[])=>page.addInitScript(a=>{if(location.hostname==='127.0.0.1'&&!sessionStorage.getItem('carrito-prueba')){sessionStorage.setItem('carrito-prueba','1');localStorage.setItem('sg-carrito-v1',a);}},JSON.stringify(articulos));
async function pagar(page:Page,idioma:Idioma,email:string,metodo:string){
 // llegarAPago usa un correo fijo; cada recorrido lleva el suyo.
 await page.goto('/pagar');await llegarAPago(page,idioma);await page.locator('[name=correo]').evaluate((e,v)=>{const i=e as HTMLInputElement;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}));},email);
 await page.locator(`[name=pago][value=${metodo}]`).check();
 if(metodo!=='tarjeta')await page.locator('#compra-comprobante').setInputFiles({name:'comprobante.png',mimeType:'image/png',buffer:png});
 await page.locator('[name=consentimiento]').check();await page.locator('.compra-acciones-finales button[type=submit]').click();
}
for(const idioma of idiomas){
 test(`tienda, búsqueda, ficha y carrito ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const errores=vigilar(page),nombre=idioma==='es'?'Tarjeta de red QA':'QA network card';
  await page.goto('/tienda');await expect(page.locator('.shop-producto').first()).toBeVisible();await page.locator('#buscar-equipo').fill('QA-RED-1');
  const ficha=page.locator('.shop-producto',{hasText:nombre}).first();await expect(ficha).toBeVisible();await ficha.locator('.producto-agregar').click();
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('sg-carrito-v1'))).toContain(PRODUCTO);
  const respuesta=await page.goto('/tienda/'+PRODUCTO);expect(respuesta!.status()).toBe(200);await expect(page.locator('h1')).toHaveText(nombre);expect(errores).toEqual([]);
 });
 test(`SINPE: comprobante, reserva, correos, mis pedidos y cobro en el panel ${idioma}`,async({page,context,browser},info)=>{
  await preparar(context,idioma,info);const email=correo('sinpe',idioma,info),t=textos(idioma);await cuenta(email,{idioma});
  await llevar(page,[{id:MANUAL,cantidad:2}]);await entrarCliente(page,email,undefined,'/pagar');await expect(page).toHaveURL(/\/pagar$/);
  await pagar(page,idioma,email,'sinpe');
  await page.getByRole('button',{name:t.Compra.completarPedido,exact:true}).click();await expect(page).toHaveURL(/\/pedido\/[A-Za-z0-9_-]{64}$/,{timeout:20_000});
  const {pedido}=datosEnlacePedido(new URL(page.url())),[fila]=await filas('pedidos_manuales',{id:pedido});
  expect(fila).toMatchObject({metodo:'sinpe',estado:'comprobante_recibido',total_productos:50000});expect(fila.comprobante_path).toBeTruthy();
  const reservas=await filas('reservas_inventario_manual',{pedido});expect(reservas).toHaveLength(1);expect(reservas[0]).toMatchObject({cantidad:2,producto:MANUAL,fuente:'manual'});
  await expect.poll(async()=>(await correos(email)).length).toBeGreaterThan(0);
  // Un enlace alterado no abre el pedido ajeno.
  const url=page.url(),ajeno=await browser.newContext({baseURL:conexion().origen});await preparar(ajeno,idioma,info);const p=await ajeno.newPage();
  await p.goto(url.slice(0,-4)+(url.endsWith('AAAA')?'BBBB':'AAAA'));await expect(p.locator('body')).not.toContainText(email);await expect(p.locator('main')).toContainText(t.PedidoManual.noEncontrado);await ajeno.close();
  await page.goto('/cuenta?seccion=compras');await expect(page.locator('main')).toContainText(String(fila.referencia_numero));
  // El equipo ve el pedido, confirma el pago una vez y las existencias quedan consumidas.
  const equipo=await browser.newContext({baseURL:conexion().origen});await preparar(equipo,idioma,info);const a=await equipo.newPage(),jefe=correo('cobra',idioma,info);
  await cuenta(jefe,{administrador:true,idioma});await administrador(a,jefe,idioma);await a.goto('/panel/pedidos?pedido='+pedido);
  const tarjeta=a.locator(`[data-pedido="${pedido}"]:visible`);await expect(tarjeta).toBeVisible();await expect(tarjeta.locator('details').first()).toHaveAttribute('open','');
  const recibo=await equipo.request.get('/panel/pedidos/comprobante/'+pedido);expect(recibo.status()).toBe(200);expect(recibo.headers()).toMatchObject({'content-type':'image/png','x-content-type-options':'nosniff','cache-control':'private, no-store'});expect(recibo.headers()['content-security-policy']).toContain('sandbox');expect((await recibo.body()).equals(png)).toBe(true);
  expect((await context.request.get('/panel/pedidos/comprobante/'+pedido)).status()).toBe(403);
  await tarjeta.getByRole('button',{name:t.PedidosAdmin.marcarPagado,exact:true}).click();await a.locator('[role=dialog],[role=alertdialog]').getByRole('button',{name:t.PedidosAdmin.marcarPagado,exact:true}).click();
  await expect.poll(async()=>(await filas('pedidos_manuales',{id:pedido}))[0].estado).toBe('pagado');
  expect((await filas('reservas_inventario_manual',{pedido}))[0].estado).toBe('consumido');await equipo.close();
 });
 test(`transferencia sin cuenta ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const email=correo('transfer',idioma,info);await llevar(page,[{id:PRODUCTO,cantidad:1}]);await pagar(page,idioma,email,'transferencia');
  await page.getByRole('button',{name:textos(idioma).Compra.completarPedido,exact:true}).click();await expect(page).toHaveURL(/\/pedido\/[A-Za-z0-9_-]{64}$/,{timeout:20_000});
  expect((await filas('pedidos_manuales',{id:datosEnlacePedido(new URL(page.url())).pedido}))[0]).toMatchObject({metodo:'transferencia'});
 });
 for(const tarjeta of ['aprobada','rechazada'] as const)test(`tarjeta ${tarjeta} y retorno repetido ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const email=correo('tarjeta-'+tarjeta,idioma,info);let orden='';
  await context.route('https://secure.tilopay.com/**',r=>{orden=new URL(r.request().url()).searchParams.get('orden')??orden;return r.fulfill({contentType:'text/html',body:'<h1>Tilopay simulado</h1>'});});
  await llevar(page,[{id:PRODUCTO,cantidad:1}]);await pagar(page,idioma,email,'tarjeta');await expect(page.getByRole('heading',{name:'Tilopay simulado'})).toBeVisible({timeout:20_000});
  expect((await filas('pedidos_tilopay',{id:orden}))[0].estado).not.toBe('pagado');
  await fetch(conexion().servicios+'/control/estado',{method:'POST',body:JSON.stringify({tarjetas:{[orden]:tarjeta}})});
  const retorno='/api/pagos/tilopay/resultado?returnData='+encodeURIComponent(btoa(orden)),t=textos(idioma).ResultadoPago;
  for(let i=0;i<2;i++){await page.goto(retorno);await expect(page.locator('main')).toContainText(tarjeta==='aprobada'?t.pagado:t.rechazado);}
  expect((await filas('pedidos_tilopay',{id:orden}))[0].estado).toBe(tarjeta==='aprobada'?'pagado':'rechazado');
  // Volver otra vez no repite el aviso al cliente.
  if(tarjeta==='aprobada'){await expect.poll(async()=>(await correos(email)).length).toBeGreaterThan(0);const n=(await correos(email)).length;await page.goto(retorno);expect((await correos(email)).length).toBe(n);}
 });
 test(`asesoría queda registrada ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const nombre='Asesoría '+correo('a',idioma,info).split('@')[0];
  await page.goto('/tienda');await expect(page.locator('.shop-asesoria-inline').first()).toHaveAttribute('href',/^https:\/\/wa\.me\//);
  // El formulario ya no se muestra en la tienda, pero la ruta sigue publicada y el panel la usa.
  const estado=await page.evaluate(async d=>(await fetch('/api/asesoria',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)})).status,{idioma,articulos:[{id:PRODUCTO,cantidad:1}],consentimiento:true,contacto:{nombre,correo:correo('asesoria',idioma,info),telefono:'+50688888888',tipoIdentificacion:'fisica',identificacion:'101230456',necesidad:''}});
  expect(estado).toBe(201);
  expect((await filas('solicitudes_asesoria')).some(s=>(s.contacto as {nombre?:string}|null)?.nombre===nombre)).toBe(true);
 });
}
