import {request,type Page} from '@playwright/test';
import {administrador,correo,correos,cuenta,entrarCliente,expect,filas,type Idioma,idiomas,local,MANUAL,preparar,test,textos,vigilar} from './ayuda';
// Catálogo y contenido son un solo documento con versión: estos recorridos se ejecutan uno tras otro.
test.describe.configure({mode:'default'});
async function entrar(page:Page,idioma:Idioma,email:string){await cuenta(email,{administrador:true,idioma});await administrador(page,email,idioma);}
for(const idioma of idiomas){
 test(`panel: todas las secciones abren ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const errores=vigilar(page);await entrar(page,idioma,correo('secciones',idioma,info));
  for(const r of ['','/catalogo','/contenido','/proveedores','/pedidos','/usuarios','/estadisticas','/estadisticas?dias=todo','/soporte','/soporte?tipo=empresas']){
   const respuesta=await page.goto('/panel'+r);expect(respuesta!.status()).toBe(200);await expect(page.locator('main:visible h1')).toBeVisible();await expect(page.locator('main:visible').getByRole('alert').filter({hasText:/\S/})).toHaveCount(0);
  }
  expect(errores).toEqual([]);
 });
 test(`panel: catálogo y contenido se guardan y llegan al sitio ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);await entrar(page,idioma,correo('edita',idioma,info));const marca=correo('m',idioma,info).split('@')[0];
  await page.goto('/panel/catalogo');await page.locator('.admin-lista-filtros input[type=search]').fill('QA-PROPIO');
  await page.locator('.admin-producto-fila').first().getByRole('button').first().click();await expect(page.locator('.admin-producto-editor')).toBeVisible();
  await page.locator('.admin-bilingue input').nth(0).fill('Equipo propio '+marca);await page.locator('.admin-bilingue input').nth(1).fill('Own device '+marca);
  await page.locator('.admin-actions .boton-azul').click();await expect(page.locator('.admin-actions [role=status]')).toHaveText(textos(idioma).AdminCatalogo.guardado);
  const [publico]=await filas('catalogo_publico');expect(JSON.stringify(publico)).toContain('Equipo propio '+marca);
  await expect(async()=>{await page.goto('/tienda/'+MANUAL);await expect(page.locator('h1')).toContainText(marca,{timeout:500});}).toPass({timeout:20_000});
  // Una segunda pestaña con la versión vieja no pisa lo guardado.
  await page.goto('/panel/contenido');const otra=await context.newPage();await otra.goto('/panel/contenido');
  for(const [p,texto] of [[page,marca],[otra,'viejo '+marca]] as const){await p.locator('.admin-tabs button').nth(0).click();const caso=p.locator('details.admin-item').first();await caso.locator('summary').first().click();await caso.locator('input').first().fill('Cliente '+texto);await p.locator('.admin-actions .boton-azul').click();await expect(p.locator('.admin-actions [role=status]')).toHaveText(textos(idioma).AdminCatalogo[p===page?'guardado':'conflicto']);}
  expect(JSON.stringify(await filas('contenido_publico'))).toContain('Cliente '+marca);expect(JSON.stringify(await filas('contenido_privado'))).not.toContain('viejo '+marca);
 });
 test(`panel: una foto subida se sirve desde R2 ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);await entrar(page,idioma,correo('foto',idioma,info));await page.goto('/panel/contenido');await page.locator('.admin-tabs button').nth(2).click();
  await page.locator('main details:has(input[type=file])>summary').first().click();const elegir=page.waitForEvent('filechooser');await page.getByRole('button',{name:textos(idioma).AdminImagenes.cambiar,exact:true}).first().click();await (await elegir).setFiles('public/imagenes/logo-principal.png');
  const foto=page.locator('main img[src*="/imagenes/subidas/"]').first();await expect(foto).toBeVisible();const src=(await foto.getAttribute('src'))!;
  const r=await context.request.get(src);expect(r.status()).toBe(200);expect(r.headers()['content-type']).toMatch(/^image\//);expect(r.headers()['cache-control']).toContain('immutable');
 });
 test(`panel: usuarios, recuperación, bloqueo y rol ${idioma}`,async({page,context,browser},info)=>{
  await preparar(context,idioma,info);const t=textos(idioma).UsuariosPanel;await entrar(page,idioma,correo('jefa',idioma,info));const email=correo('gestionada',idioma,info),id=await cuenta(email,{idioma,nombre:'Gestionada'});
  // La persona administrada tiene una sesión abierta en otro navegador.
  const suyo=await browser.newContext({baseURL:'http://127.0.0.1:3107'});await preparar(suyo,idioma,info);const p=await suyo.newPage();await entrarCliente(p,email);await expect(p.locator('.cuenta-menu-secciones')).toBeVisible();
  await page.goto('/panel/usuarios?q='+encodeURIComponent(email));const ficha=page.locator('.usuario-tarjeta');await expect(ficha).toHaveCount(1);await ficha.getByRole('button',{name:t.administrar}).click();const modal=page.getByRole('dialog');
  await modal.locator('input[name=nombre]').fill('Nombre Nuevo');await modal.getByRole('button',{name:t.guardarDatos,exact:true}).click();await expect(modal.getByText(t.datosActualizados)).toBeVisible();
  const antes=(await correos(email)).length;await modal.getByRole('button',{name:t.enviarRecuperacion}).click();await expect(modal.getByText(t.recuperacionEnviada)).toBeVisible();await expect.poll(async()=>(await correos(email)).length).toBe(antes+1);
  await modal.locator('summary',{hasText:t.bloquearUsuario}).click();const baja=modal.locator('form.gestion-baja').first();await baja.locator('[name=confirmacion]').fill(email);await baja.getByRole('button',{name:t.bloquearUsuario,exact:true}).click();
  await expect.poll(async()=>(await filas('estado_cuentas_usuario',{usuario_id:id}))[0]?.estado).toBe('bloqueado');
  expect((await suyo.request.get('/api/favoritos')).status()).toBe(401);await suyo.close();
  await page.goto('/panel/usuarios?q='+encodeURIComponent(email));await expect(page.locator('.usuario-tarjeta')).toContainText(t.estadoBloqueado);
 });
 test(`panel: soporte, empresa, equipo y ticket ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const t=textos(idioma).SoportePanel,marca=correo('s',idioma,info).split('@')[0];await entrar(page,idioma,correo('soporte',idioma,info));
  const modal=page.getByRole('dialog'),guardar=async()=>{await modal.getByRole('button',{name:t.guardar,exact:true}).click();await expect(modal).toHaveCount(0);};
  const tab=(k:'equipos'|'tickets'|'reportes')=>page.locator('.gestion-soporte-tabs').getByRole('link',{name:t[k],exact:true}).click();
  await page.goto('/panel/soporte?tipo=empresas');await page.getByRole('button',{name:t.nuevo.empresas}).click();await modal.getByLabel(t.campos.razon_social).fill('Empresa '+marca);await modal.getByLabel(t.campos.identificacion).fill(marca);await guardar();
  const empresa=String((await filas('soporte_empresas',{razon_social:'Empresa '+marca}))[0].id);
  await tab('equipos');await page.getByRole('button',{name:t.nuevo.equipos}).click();await modal.getByLabel(t.campos.nombre).fill('Equipo '+marca);await modal.getByLabel(t.campos.tipo).fill('Servidor');await modal.getByLabel(t.campos.numero_serie).fill(marca);await modal.getByLabel(t.campos.empresa_id).selectOption(empresa);await guardar();
  await tab('tickets');await page.getByRole('button',{name:t.nuevo.tickets}).click();await modal.getByLabel(t.campos.asunto).fill('Ticket '+marca);await modal.getByLabel(t.campos.descripcion).fill('Revisar el servidor de la empresa.');await modal.getByLabel(t.campos.empresa_id).selectOption(empresa);await guardar();
  const ficha=page.locator('.gestion-soporte-registros>li').filter({has:page.getByRole('heading',{name:'Ticket '+marca,exact:true})});await expect(ficha).toBeVisible();await ficha.locator('summary').click();
  await ficha.locator('input[type=file]').setInputFiles('public/imagenes/logo-principal.png');await ficha.getByRole('button',{name:t.subir,exact:true}).click();const adjunto=ficha.getByRole('link',{name:'logo-principal.png'});await expect(adjunto).toBeVisible();
  const ruta=(await adjunto.getAttribute('href'))!,leido=await context.request.get(ruta);expect(leido.status()).toBe(200);expect(leido.headers()['content-type']).toBe('image/png');
  const ajeno=await request.newContext({baseURL:'http://127.0.0.1:3107'});expect((await ajeno.get(ruta)).status()).toBe(403);await ajeno.dispose();
await tab('reportes');await expect(page.locator('.gestion-soporte-reporte tbody tr').first()).toBeVisible();
 });
}
test('la base solo atiende al servicio y a sesiones reales',async()=>{
 for(const identidad of [{rol:'anon'},{rol:'authenticated',usuario:crypto.randomUUID(),aal:'aal1'}]){const r=await local('consultar',{tabla:'pedidos_manuales',accion:'select',columnas:'id'},identidad);expect(Boolean(r.error)||r.data.length===0).toBe(true);}
});
