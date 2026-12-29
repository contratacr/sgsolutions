import {administrador,CLAVE,codigoTotp,conexion,correo,correos,cuenta,enlaceDe,entrarAdmin,entrarCliente,expect,filas,idiomas,local,PRODUCTO,preparar,sha256,test,textos,ultimoCorreo,vigilar} from './ayuda';
for(const idioma of idiomas){
 test(`registro con código, sesión, favoritos, perfil y salida ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const t=textos(idioma).CuentaCliente,email=correo('registro',idioma,info),errores=vigilar(page);
  await page.goto('/cuenta?retorno=%2Fpagar&modo=registro');
  await page.locator('#nombre-cuenta').fill('Prueba Nueva');await page.locator('#correo-cuenta').fill(email);await page.locator('#clave-cuenta').fill(CLAVE);await page.locator('#confirmar-cuenta').fill(CLAVE);await page.locator('[name=acepta]').check();await page.locator('.cuenta-enviar').click();
  const codigo=page.getByRole('textbox',{name:t.codigoEtiqueta});await expect(codigo).toBeVisible();
  await codigo.fill('000000');await page.getByRole('button',{name:t.codigoVerificar}).click();await expect(page.locator('.cuenta-codigo [role=alert]')).toHaveText(t.codigoInvalido);
  const mensaje=await ultimoCorreo(email);expect(mensaje.subject).toMatch(idioma==='es'?/correo|cuenta|código/i:/email|account|code/i);
  await codigo.fill(/\b\d{6}\b/.exec(mensaje.textContent)![0]);await page.getByRole('button',{name:t.codigoVerificar}).click();await expect(page).toHaveURL(/\/pagar$/);
  const sesion=(await context.cookies()).filter(c=>c.name==='sg-sesion');expect(sesion).toHaveLength(1);expect(sesion[0]).toMatchObject({httpOnly:true,sameSite:'Lax',path:'/'});expect(await page.evaluate(()=>document.cookie)).not.toMatch(/sg-(sesion|navegador|registro)/);
  const [usuario]=(await local('cuentas','cuentas_sesion',{sesion:sha256(sesion[0].value)}).then(r=>[r.usuario]));expect(usuario.user_metadata).toMatchObject({nombre_completo:'Prueba Nueva',idioma,aceptacion_terminos_version:'2026-10-19'});
  // Favoritos de la cuenta.
  const f=await page.evaluate(async id=>{const p=await fetch('/api/favoritos',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,guardar:true})});return [p.status,await (await fetch('/api/favoritos')).json()];},PRODUCTO);
  expect(f).toEqual([204,{usuario:usuario.id,ids:[PRODUCTO]}]);await page.goto('/cuenta?seccion=favoritos');await expect(page.locator('main')).toContainText(idioma==='es'?'Tarjeta de red QA':'QA network card');
  for(const s of ['compras','datos','seguridad']){await page.goto('/cuenta?seccion='+s);await expect(page.locator('main')).toBeVisible();await expect(page.locator('html')).toHaveAttribute('lang',idioma);}
  // La sesión robada deja de servir al salir.
  await page.goto('/cuenta');await page.locator('form:has(button)',{hasText:t.salir}).getByRole('button',{name:t.salir}).first().evaluate(b=>(b as HTMLButtonElement).click());
  await expect.poll(async()=>(await context.cookies()).some(c=>c.name==='sg-sesion')).toBe(false);
  expect(await local('cuentas','cuentas_sesion',{sesion:sha256(sesion[0].value)})).toBeNull();expect((await context.request.get('/api/favoritos')).status()).toBe(401);expect(errores).toEqual([]);
 });
 test(`credenciales malas, recuperación por correo y clave nueva ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const t=textos(idioma).CuentaCliente,email=correo('recupera',idioma,info);await cuenta(email,{idioma});
  await entrarCliente(page,email,'Otra!2345');await expect(page.locator('.cuenta-acceso [role=alert], [role=alert].cuenta-mensaje').first()).toContainText(t.credenciales);
  const antes=(await correos(email)).length;
  await page.goto('/cuenta?modo=recuperar');if(!await page.locator('form:has([name=modo][value=recuperar])').count())await page.getByRole('button',{name:t.olvidoClave}).first().click();
  await page.locator('#correo-cuenta').fill(email);await page.locator('.cuenta-enviar').click();
  const enlace=enlaceDe(await ultimoCorreo(email,antes));await page.goto(enlace);await expect(page).toHaveURL(/\/cuenta\/recuperar$/);
  await page.locator('[name=clave]').fill('Nueva!6789');await page.locator('[name=confirmar]').fill('Nueva!6789');await page.locator('main form button[type=submit], main form button.boton').last().click();await expect(page).toHaveURL(/clave=actualizada/);
  // Un solo uso, y la contraseña anterior ya no entra.
  const otra=await page.context().browser()!.newContext({baseURL:conexion().origen});await preparar(otra,idioma,info);const p=await otra.newPage();await p.goto(enlace);await expect(p).toHaveURL(/error=acceso/);
  await entrarCliente(p,email);await expect(p.locator('main')).toContainText(t.credenciales);await entrarCliente(p,email,'Nueva!6789');await expect(p.locator('.cuenta-menu-secciones')).toBeVisible();await otra.close();
 });
 test(`Google con ID token: cuenta nueva, nonce de un uso y token ajeno ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const email=correo('google',idioma,info);await page.goto('/cuenta');
  const enviar=(datos:unknown)=>page.evaluate(async d=>{const r=await fetch('/cuenta/google',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)});return {status:r.status,...await r.json()};},datos);
  const token=async(nonce:string,extra={})=>(await (await fetch(conexion().servicios+'/control/google',{method:'POST',body:JSON.stringify({email,sub:email,nonce,...extra})})).json()).credential as string;
  let {nonce}=await enviar({accion:'preparar'});expect(await enviar({accion:'ingresar',credential:await token(nonce,{aud:'otra.apps.googleusercontent.com'})})).toMatchObject({status:400});
  ({nonce}=await enviar({accion:'preparar'}));const credential=await token(nonce);
  expect(await enviar({accion:'ingresar',credential,registro:true,aceptado:true,retorno:'/pagar'})).toMatchObject({status:200,destino:'/pagar'});
  expect(await enviar({accion:'ingresar',credential})).toMatchObject({status:400});
  await page.goto('/cuenta');await expect(page.locator('.cuenta-saludo:visible')).toContainText('Persona');
 });
 test(`cambio de correo desde los dos buzones y desactivación ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const t=textos(idioma).SeguridadCuenta,email=correo('cambia',idioma,info),nuevo=correo('nuevo',idioma,info),id=await cuenta(email,{idioma});
  await entrarCliente(page,email);await expect(page.locator('.cuenta-menu-secciones')).toBeVisible();await page.goto('/cuenta?seccion=seguridad');
  const campo=page.locator('main:visible input[name=correo]');await page.waitForLoadState('networkidle');if(!await campo.isVisible())await page.locator('main details:has(input[name=correo])>summary').click();
  const antes=(await correos(email)).length;await campo.fill(nuevo);await page.locator('main form:has(input[name=correo]) button').last().click();
  const a=enlaceDe(await ultimoCorreo(email,antes)),b=enlaceDe(await ultimoCorreo(nuevo));
  await page.goto(a);await expect(page).toHaveURL(/seccion=seguridad/);await page.goto(b);await expect(page).toHaveURL(/seccion=seguridad/);await page.goto('/cuenta?seccion=seguridad');await expect(page.locator('main:visible').getByText(nuevo).first()).toBeVisible();
  const baja=page.locator('main form:has([name=confirmacion])');if(!await baja.isVisible())await page.locator('main details:has([name=confirmacion])>summary').click();
  await baja.locator('[name=confirmacion]').fill(nuevo);await baja.locator('[name=acepta]').check();await baja.locator('button').last().click();await expect(page).toHaveURL(/desactivada=si/);
  expect((await filas('estado_cuentas_usuario',{usuario_id:id}))[0].estado).toBe('bloqueado');await entrarCliente(page,nuevo);await expect(page.locator('main')).toContainText(textos(idioma).CuentaCliente.cuentaBloqueada);expect(t).toBeTruthy();
 });
 test(`administrador importado: activación, doble factor y accesos denegados ${idioma}`,async({page,context,browser},info)=>{
  await preparar(context,idioma,info);const t=textos(idioma).MfaAdmin,email=correo('activa',idioma,info),id=crypto.randomUUID(),ahora=new Date().toISOString();
  await local('cuentas','cuentas_importar',{usuarios:[{id,email,raw_user_meta_data:{idioma},email_confirmed_at:ahora,created_at:ahora}]});
  await local('consultar',{tabla:'perfiles',accion:'upsert',filas:{id,nombre:'Importada',rol:'administrador',activo:true}},{rol:'servicio'});
  await page.goto('/panel/usuarios');await expect(page).toHaveURL(/\/admin$/);
  const token='invitacion-local-'+id;await local('cuentas','cuentas_crear_enlace',{correo:email,tipo:'invite',hash:sha256(token)});
  await page.goto(`/admin/activar#access_token=${token}&refresh_token=${token}&type=invite`);
  await page.locator('[name=clave]').fill(CLAVE);await page.locator('[name=confirmacion]').fill(CLAVE);await page.locator('main form button:not([type=button])').last().click();
  await expect.poll(async()=>(await context.cookies()).some(c=>c.name==='sg-sesion')).toBe(false);
  // Con solo la contraseña, ninguna ruta del panel se abre.
  await entrarAdmin(page,email,idioma);await expect(page).toHaveURL(/\/admin\/doble-factor$/);
  for(const r of ['/panel','/panel/catalogo','/panel/contenido','/panel/proveedores','/panel/pedidos','/panel/usuarios','/panel/estadisticas','/panel/soporte','/panel/soporte/reportes']){await page.goto(r);await expect(page).toHaveURL(/\/admin\/doble-factor$/);}
  expect((await context.request.get('/api/panel/soporte/adjuntos/00000000-0000-4000-8000-000000000001')).status()).toBe(403);
  // Tener la contraseña no basta para registrar el primer factor: otro administrador lo autoriza desde Usuarios.
  await expect(async()=>{await page.getByRole('button',{name:t.configurar,exact:true}).click({timeout:1000});await expect(page.locator('.mfa-admin').getByRole('alert')).toHaveText(t.altaSinPermiso,{timeout:3000});}).toPass();await expect(page.locator('.mfa-qr')).toHaveCount(0);
  const jefe=await browser.newContext({baseURL:conexion().origen});await preparar(jefe,idioma,info);const j=await jefe.newPage(),correoJefe=correo('autoriza',idioma,info),u=textos(idioma).UsuariosPanel;await cuenta(correoJefe,{administrador:true,idioma});await administrador(j,correoJefe,idioma);
  await j.goto('/panel/usuarios?q='+encodeURIComponent(email));await j.locator('.usuario-tarjeta').getByRole('button',{name:u.administrar}).click();await j.getByRole('dialog').getByRole('button',{name:u.permitirFactor}).click();await expect(j.getByRole('dialog').getByText(u.factorPermitido)).toBeVisible();await jefe.close();
  await context.clearCookies({name:'sg-sesion'});const secreto=await administrador(page,email,idioma);
  // El QR no se vuelve a ofrecer: desde otro navegador hace falta un código nuevo.
  const otro=await browser.newContext({baseURL:conexion().origen});await preparar(otro,idioma,info);const p=await otro.newPage();await entrarAdmin(p,email,idioma);await expect(p).toHaveURL(/\/admin\/doble-factor$/);
  await expect(p.getByRole('button',{name:t.configurar,exact:true})).toHaveCount(0);
  await p.locator('[name=codigo]').fill(codigoTotp(secreto,Date.now()-300_000));await p.getByRole('button',{name:t.verificar,exact:true}).click();await expect(p.locator('.mfa-admin').getByRole('alert')).toContainText(t.codigoInvalido);
  await p.locator('[name=codigo]').fill(codigoTotp(secreto,Date.now()+30_000));await p.getByRole('button',{name:t.verificar,exact:true}).click();await expect(p).toHaveURL(/\/panel$/);await otro.close();
 });
 test(`un cliente no entra al panel ${idioma}`,async({page,context},info)=>{
  await preparar(context,idioma,info);const email=correo('curioso',idioma,info);await cuenta(email,{idioma});await entrarAdmin(page,email,idioma);
  await expect(page.locator('main')).toContainText(textos(idioma).AdministracionCuenta.sinPermisoTitulo);
  for(const r of ['/panel','/panel/pedidos','/admin/doble-factor']){await page.goto(r);await expect(page.locator('main:visible')).toContainText(textos(idioma).AdministracionCuenta.sinPermisoTitulo);}
  expect((await context.request.get('/panel/pedidos/comprobante/00000000-0000-4000-8000-000000000001',{maxRedirects:0})).status()).toBe(403);
 });
}
