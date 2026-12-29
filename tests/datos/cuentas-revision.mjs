// Regresiones de la revisión independiente de cuentas: cada prueba reproduce el abuso que se corrigió.
import {before,describe,test} from 'node:test';import assert from 'node:assert/strict';import {randomBytes} from 'node:crypto';
import {SignJWT,createLocalJWKSet,exportJWK,generateKeyPair} from 'jose';
import {CLAVE,entorno,id,ORIGEN} from './ayuda-cuentas.mjs';
import {codigoTotp,sha256} from '../../datos/cuentas/cripto.ts';
import {insertar} from '../../datos/escritura.ts';
const codigo=r=>r.error?.code??r.error?.name,CORREO='admin@example.com',MALA='Mala!12345',CLIENTE='prueba.apps.googleusercontent.com';let par,jwks;
before(async()=>{par=await generateKeyPair('RS256');jwks=createLocalJWKSet({keys:[{...await exportJWK(par.publicKey),kid:'k1',alg:'RS256',use:'sig'}]});});
const entrar=(n,password=CLAVE,email=CORREO)=>n.auth.signInWithPassword({email,password});
const totp=(e,s)=>codigoTotp(s,Math.floor(e.reloj.t/30000));
const enlazar=async(e,n)=>n.auth.verifyOtp({token_hash:(await e.enlace()).searchParams.get('token_hash'),type:'recovery'});
/** Administrador importado que recupera su contraseña con el buzón. */
async function importado(e=entorno(),n=e.navegador(),k=1,correo=CORREO){
 await e.importar([{id:id(k),email:correo}]);e.perfil(id(k));await n.auth.resetPasswordForEmail(correo);assert.equal((await enlazar(e,n)).error,null);assert.equal((await n.auth.updateUser({password:CLAVE})).error,null);return {e,n};
}
async function registrarFactor(e,n){const f=await n.auth.mfa.enroll({factorType:'totp'});if(f.error)return f;const v=await n.auth.mfa.challengeAndVerify({factorId:f.data.id,code:totp(e,f.data.totp.secret)});return v.error?v:f;}
async function activo(){const a=await importado();await a.e.permiso(id(1));const f=await registrarFactor(a.e,a.n);assert.equal(f.error,null);return {...a,f:f.data};}
/** Un tercero registra el correo sin parar y prueba claves desde muchas redes. El primer intento es real; los demás repiten su paso en la base, sin el scrypt. */
const ataque=async e=>{
 for(let i=0;i<8;i++){await e.navegador('10.0.0.'+i).auth.signUp({email:CORREO,password:MALA});e.avanzar(61);}
 assert.equal(codigo(await entrar(e.navegador('10.0.9.9'),'Otra!12345')),'invalid_credentials');const a=e.argumentos.cuentas_preparar_ingreso,general=a.reglas.filter(r=>r.max===50);assert.equal(general.length,1);
 for(let i=0;i<49;i++)assert.equal((await e.llamar('cuentas_preparar_ingreso',{...a,reglas:general})).error,undefined);
};
function google(){
 const op={clienteId:CLIENTE,secreto:'secreto',jwks:(...a)=>jwks(...a)},e=entorno({google:op});
 const firmar=d=>{const t=Math.floor(e.reloj.t/1000);return new SignJWT({iss:'https://accounts.google.com',aud:CLIENTE,sub:'g-1',email:'ana@gmail.com',email_verified:true,iat:t,exp:t+3600,...d}).setProtectedHeader({alg:'RS256',kid:'k1'}).sign(par.privateKey);};
 const gis=async(n,d)=>{const nonce=randomBytes(16).toString('hex');return n.auth.signInWithIdToken({provider:'google',token:await firmar({nonce:sha256(nonce),...d}),nonce});};
 return {e,op,firmar,gis};
}
describe('revisión',{concurrency:8},()=>{
test('1: un tercero no deja a un administrador sin entrar ni recuperar la cuenta',async()=>{
 const {e,n}=await importado(),nuevo=e.navegador('200.1.1.1');e.avanzar(3700);await n.auth.signOut();await ataque(e);await e.esperar();
 assert.equal(codigo(await entrar(nuevo)),'over_request_rate_limit','el ataque sí agotó el cupo general de la cuenta');
 assert.equal((await entrar(n)).error,null,'el navegador conocido tiene cupo propio');
 e.correos.length=0;assert.equal((await nuevo.auth.resetPasswordForEmail(CORREO)).error,null);assert.equal((await e.ultimo())?.destinatario,CORREO,'los registros no gastan la recuperación');
 assert.equal((await enlazar(e,nuevo)).error,null);assert.equal((await nuevo.auth.updateUser({password:'Nueva!4567'})).error,null);await nuevo.auth.signOut();assert.equal((await entrar(nuevo,'Nueva!4567')).error,null);
 e.correos.length=0;assert.equal((await e.admin.resetPasswordForEmail(CORREO)).error,null);assert.equal(e.correos.length,1,'el panel tampoco comparte cupo');
});
test('1: pedir recuperaciones ajenas sin parar deja siempre un enlace vigente y no agota al navegador conocido',async()=>{
 const {e,n}=await importado();e.avanzar(3700);await e.esperar();e.correos.length=0;const inicio=e.reloj.t;let ultimo=inicio,hueco=0;
 for(let i=0;i<120;i++){const antes=e.correos.length;assert.equal((await e.navegador('10.0.1.'+i).auth.resetPasswordForEmail(CORREO)).error,null,'nunca revela que no se envió');await e.esperar();if(e.correos.length>antes){hueco=Math.max(hueco,e.reloj.t-ultimo);ultimo=e.reloj.t;}e.avanzar(60);}
 assert.ok(e.correos.length<=24,`tope de correos: ${e.correos.length}`);assert.ok(hueco<=660000,`hueco ${hueco/1000}s`);
 e.correos.length=0;assert.equal((await n.auth.resetPasswordForEmail(CORREO)).error,null);assert.equal((await e.ultimo())?.destinatario,CORREO);
});
test('1: el cupo de correo solo se gasta al enviar y la respuesta es igual con cuenta, sin ella y agotado',async()=>{
 const e=entorno();await e.cliente('existe@example.com');e.avanzar(3700);
 const forma=async(correo,ip)=>{const n=e.navegador(ip);e.llamadas.length=0;return JSON.stringify([await n.auth.resetPasswordForEmail(correo),n.puestas,e.llamadas]);};
 const vistas=new Set();for(let i=0;i<9;i++){for(const c of ['existe','nadie'])vistas.add(await forma(c+'@example.com','10.0.2.'+i));e.avanzar(61);}assert.equal(vistas.size,1);
 const cupos=()=>e.fila('select count(*) n from auth_intentos where vence_en>?',e.ahora().toISOString()).n;
 e.avanzar(7200);await forma('nadie@example.com','10.0.3.1');const sin=cupos();e.avanzar(7200);await forma('existe@example.com','10.0.3.1');assert.ok(cupos()>sin,'sin cuenta no se gasta el cupo de envío');
 // La misma persona que insiste desde su red sí recibe un aviso claro, exista o no la cuenta.
 for(const c of ['existe@example.com','nadie@example.com']){const n=e.navegador('10.0.4.1');await n.auth.resetPasswordForEmail(c);assert.equal(codigo(await n.auth.resetPasswordForEmail(c)),'over_email_send_rate_limit');}
});
test('1: la cookie del navegador conocido está firmada, atada al correo y vence',async()=>{
 const {e,n}=await importado(),G='__Host-sg-navegador',valor=n.galletas.get(G);assert.ok(valor&&n.puestas.filter(p=>p[0]===G).every(p=>p[2].httpOnly&&p[2].secure));e.avanzar(3700);await ataque(e);
 const con=async v=>{const x=e.navegador('200.2.2.2');if(v)x.galletas.set(G,v);return codigo(await entrar(x));};assert.equal(await con(valor),undefined);
 const p=valor.split('.');for(const malo of [undefined,'x',p.slice(0,2).join('.'),[randomBytes(32).toString('base64url'),p[1],p[2]].join('.'),[p[0],String(+p[1]+1),p[2]].join('.')])assert.equal(await con(malo),'over_request_rate_limit');
 const otro=await e.cliente('otro@example.com','10.9.9.9');assert.equal(await con(otro.galletas.get(G)),'over_request_rate_limit','la de otra cuenta no sirve');
 // Tampoco permite probar claves sin límite.
 const r=[];for(let i=0;i<12;i++){const x=e.navegador('10.0.5.'+i);x.galletas.set(G,valor);r.push(codigo(await entrar(x,MALA)));}assert.equal(r.at(-1),'over_request_rate_limit');
 e.avanzar(181*86400);await ataque(e);assert.equal(await con(valor),'over_request_rate_limit','vencida');
});
test('1: un /48 de IPv6 no agota el cupo de la cuenta rotando redes /64',async()=>{
 const {e}=await importado();e.avanzar(3700);const r=[];for(let i=0;i<7;i++){const m=e.navegador(`2001:db8:7:${i.toString(16)}::1`);for(let k=0;k<8;k++)r.push(codigo(await entrar(m,MALA)));}
 assert.ok(r.filter(c=>c==='invalid_credentials').length<=30);assert.equal((await entrar(e.navegador('200.1.1.1'))).error,null);assert.equal((await entrar(e.navegador('2001:db8:8::1'))).error,null,'otro /48 no se ve afectado');
});
test('2: tras importar, ni el buzón ni Google bastan para registrar el primer factor',async()=>{
 const {e,n}=await importado();assert.equal(n.rpc('es_administrador_identificado').data,true);assert.equal(codigo(await registrarFactor(e,n)),'mfa_enrollment_not_allowed');assert.equal(e.fila('select count(*) n from auth_mfa_factors').n,0);
 const g=google(),m=g.e.navegador();await g.e.importar([{id:id(1),email:'jefa@gmail.com'}],[{sub:'g-jefa',user_id:id(1),email:'jefa@gmail.com',created_at:'2026-01-01T00:00:00Z'}]);g.e.perfil(id(1));
 assert.equal((await g.gis(m,{sub:'g-jefa',email:'jefa@gmail.com'})).error,null);assert.equal(codigo(await registrarFactor(g.e,m)),'mfa_enrollment_not_allowed');
 // Un perfil inactivo tampoco: podría reactivarse con el factor de un intruso.
 e.db.sql.exec('update perfiles set activo=0');assert.equal(codigo(await registrarFactor(e,n)),'mfa_enrollment_not_allowed');
});
test('2: el permiso dura 30 minutos, sirve una vez y se exige también al verificar',async()=>{
 const {e,n}=await importado();await e.permiso(id(1));e.avanzar(1801);assert.equal(codigo(await registrarFactor(e,n)),'mfa_enrollment_not_allowed','vencido');
 await e.permiso(id(1));const f=(await n.auth.mfa.enroll({factorType:'totp'})).data;e.avanzar(1801);assert.equal(codigo(await n.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(e,f.totp.secret)})),'mfa_enrollment_not_allowed','venció antes de verificar');
 await e.permiso(id(1));assert.equal(codigo(await n.auth.mfa.challengeAndVerify({factorId:f.id,code:'000000'})),'mfa_verification_failed');assert.equal((await n.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(e,f.totp.secret)})).error,null,'un código errado no lo consume');
 assert.equal(n.rpc('es_administrador_activo').data,true);assert.equal(e.fila('select count(*) n from auth_altas_factor').n,0);assert.equal((await n.auth.mfa.enroll({factorType:'totp'})).error,null,'con aal2 puede agregar otro');
 await e.admin.admin.mfa.deleteFactor({id:f.id,userId:id(1)});await entrar(n);assert.equal(codigo(await registrarFactor(e,n)),'mfa_enrollment_not_allowed','quitar el factor no abre otro permiso');
});
test('2: lo abre otro administrador con aal2; restablecimiento supervisado completo',async()=>{
 const {e,n}=await activo(),dos=e.navegador();await importado(e,dos,2,'dos@example.com');const abrir=(x,usuario)=>x.rpc('permitir_alta_factor',{usuario}).error;
 assert.equal(abrir(dos,id(1))?.code,'42501','sin doble factor no');assert.equal(abrir(await e.cliente('c@example.com'),id(2))?.code,'42501');assert.equal(abrir(e.navegador(),id(2))?.code,'42501');
 assert.equal(abrir(n,id(1))?.message,'PROPIA_CUENTA');assert.equal(abrir(n,id(99))?.message,'USUARIO_NO_EXISTE');
 assert.equal(abrir(n,id(2)),null);const f=await registrarFactor(e,dos);assert.equal(f.error,null);assert.equal(dos.rpc('es_administrador_activo').data,true);assert.equal(abrir(n,id(2))?.message,'FACTOR_EXISTENTE');
 assert.equal((await e.admin.admin.mfa.deleteFactor({id:f.data.id,userId:id(2)})).error,null);assert.equal(abrir(n,id(2)),null);await entrar(dos,CLAVE,'dos@example.com');assert.equal((await registrarFactor(e,dos)).error,null);
 assert.equal(e.fila("select count(*) n from gestiones_usuarios where usuario_id=? and actor_id=?",id(2),id(1)).n,2,'queda en el historial');
});
test('2: nombrar a un administrador sigue activándolo sin pasos nuevos; quitarle el acceso anula el permiso',async()=>{
 const {e,n}=await activo(),c=await e.cliente('nueva@example.com'),rol=(nuevo_rol,version_esperada)=>assert.equal(n.rpc('gestionar_acceso_usuario',{usuario:c.id,accion:'rol',nuevo_rol,version_esperada}).error,null);
 rol('administrador',0);rol('sin_acceso',1);assert.equal(e.fila('select count(*) n from auth_altas_factor').n,0);rol('administrador',2);
 assert.equal((await registrarFactor(e,c)).error,null);assert.equal(c.rpc('es_administrador_activo').data,true);
});
test('2: la operación interna no se alcanza desde la web y exige un administrador confirmado sin factor',async()=>{
 const {e}=await importado(),{operacionesCuentas}=await import('../../datos/cuentas/operaciones.ts'),{permitirAltaFactor}=await import('../../datos/cuentas/index.ts');
 assert.ok(!Object.keys(operacionesCuentas).some(k=>/alta|permi/.test(k)));await assert.rejects(()=>e.llamar('permitirAltaFactor',{usuario:id(1)}),/OPERACION_DESCONOCIDA/);assert.ok(e.rpcCon(null,'permitirAltaFactor',{usuario:id(1)}).error);
 const abrir=(a,identidad={rol:'servicio'})=>()=>permitirAltaFactor({sql:e.db.sql,identidad,ahora:e.ahora},a);
 for(const i of [{rol:'anon'},{rol:'usuario',usuarioId:id(1),sesionId:id(2),aal:'aal2'}])assert.throws(abrir({usuario:id(1)},i),{code:'42501'});
 assert.throws(abrir({correo:'nadie@example.com'}),/USUARIO_NO_EXISTE/);assert.throws(abrir({}),/USUARIO_NO_EXISTE/);await e.importar([{id:id(5),email:'cliente@example.com'}]);assert.throws(abrir({usuario:id(5)}),/USUARIO_NO_EXISTE/);assert.match(abrir({correo:CORREO.toUpperCase()})().vence_en,/T15:3/);
});
test('3: registrarse e ingresar con la misma clave responde igual exista o no el correo',async()=>{
 const e=entorno();await e.cliente('existe@example.com');await e.importar([{id:id(3),email:'vetado@example.com',banned_until:'2030-01-01T00:00:00Z'},{id:id(4),email:'google@example.com'}]);e.avanzar(3700);
 const caso=async correo=>{
  const a=e.navegador('10.1.1.1'),b=e.navegador('10.1.1.2'),c=e.navegador('10.1.1.3'),r=[];e.llamadas.length=0;
  const paso=async(n,x)=>{r.push([await x,n.puestas.map(([k,v,o])=>[k,v.length,o]),n.puestas.length]);};
  await paso(a,a.auth.signUp({email:correo,password:MALA}));await paso(a,entrar(a,MALA,correo));await paso(b,entrar(b,MALA,correo));await paso(b,entrar(b,'Otra!12345',correo));
  e.avanzar(61);await paso(c,c.auth.signUp({email:correo,password:'Tercera!12'}));e.avanzar(61);await paso(a,a.auth.resend({type:'signup',email:correo}));await paso(a,entrar(a,MALA,correo));await paso(a,a.auth.verifyOtp({email:correo,token:'123456',type:'email'}));
  e.avanzar(8*86400);await paso(a,entrar(a,MALA,correo));return JSON.stringify([r,e.llamadas]);
 };
 const nadie=await caso('nadie@example.com');assert.match(nadie,/email_not_confirmed/);for(const c of ['existe@example.com','vetado@example.com','google@example.com'])assert.equal(await caso(c),nadie,c);
 assert.equal((await entrar(e.navegador('10.1.1.9'),CLAVE,'existe@example.com')).error,null,'la cuenta real no cambia');
});
test('4: Google nunca se vincula a un administrador por correo, confirmado o no',async()=>{
 const {e,gis}=google(),n=e.navegador();await e.importar([{id:id(1),email:'jefe@gmail.com',email_confirmed_at:null}]);e.perfil(id(1));
 assert.equal(codigo(await gis(n,{email:'jefe@gmail.com'})),'identity_requires_password');e.db.sql.exec('update perfiles set activo=0');assert.equal(codigo(await gis(n,{email:'jefe@gmail.com'})),'identity_requires_password');
 assert.equal(e.fila('select count(*) n from auth_identities').n,0);assert.equal(e.fila('select email_confirmed_at c from auth_users').c,null);
});
test('4: importar rechaza administradores sin correo confirmado y no deja nada a medias',async()=>{
 const e=entorno();await e.importar([{id:id(1),email:'a@example.com',email_confirmed_at:null}]);e.perfil(id(1));
 await assert.rejects(()=>e.importar([{id:id(2),email:'b@example.com'}]),/ADMINISTRADOR_SIN_CONFIRMAR/);assert.equal(e.fila('select count(*) n from auth_users').n,1);
 const x=entorno();x.db.sql.exec('pragma foreign_keys=off');x.perfil(id(1));await assert.rejects(()=>x.importar([{id:id(1),email:'a@example.com',email_confirmed_at:null}]),/ADMINISTRADOR_SIN_CONFIRMAR/);
});
test('5: iniciar Google no escribe; terminar tiene límite por red y la cookie va firmada',async()=>{
 const {e,op,firmar}=google(),n=e.navegador();let nonce;op.fetch=async()=>Response.json({id_token:await firmar({nonce})});
 const iniciar=async x=>{const q=new URL((await x.auth.signInWithOAuth({provider:'google'})).data.url).searchParams;nonce=q.get('nonce');return q.get('state');};
 e.llamadas.length=0;for(let i=0;i<300;i++)await iniciar(n);assert.equal(e.fila('select count(*) n from auth_usos').n,0);assert.equal(e.llamadas.length,0,'ni siquiera despierta la base');
 const G='__Host-sg-oauth',estado=await iniciar(n),p=n.galletas.get(G).split('.');
 for(const malo of [[p[0],p[1],p[2]],[p[0],p[1],p[2],String(+p[3]+600),p[4]],[p[0],'x'.repeat(43),p[2],p[3],p[4]],['','','','','']]){const x=e.navegador();x.galletas.set(G,malo.join('.'));assert.equal(codigo(await x.auth.exchangeCodeForSession('c',malo[0]?estado:'')),'bad_oauth_state');}
 assert.equal((await n.auth.exchangeCodeForSession('c',estado)).error,null);
 const r=[];for(let i=0;i<70;i++){const x=e.navegador('10.2.2.2');r.push(codigo(await x.auth.exchangeCodeForSession('c',await iniciar(x))));}assert.equal(r.at(-1),'over_request_rate_limit');assert.ok(e.fila('select count(*) n from auth_usos').n<150);
});
test('6: los fallos de un tercero no invalidan el código de otra persona, pero adivinar sigue acotado',async()=>{
 const e=entorno(),ana=e.navegador(),correo='ana@example.com',v=(n,t)=>n.auth.verifyOtp({email:correo,token:t,type:'email'});await ana.auth.signUp({email:correo,password:CLAVE});const bueno=await e.codigo(),malo=bueno==='000000'?'111111':'000000';
 for(let i=0;i<30;i++)await v(e.navegador('10.3.0.'+i),malo);
 const conRegistro=e.navegador('10.3.1.1');e.avanzar(61);await conRegistro.auth.signUp({email:correo,password:MALA});for(let i=0;i<8;i++)await v(conRegistro,malo);
 assert.equal(codigo(await v(e.navegador('10.3.2.1'),bueno)),'otp_expired','sin registro propio, el cupo ajeno está agotado');assert.equal(codigo(await v(conRegistro,bueno)),'otp_expired');
 const r=await v(ana,bueno);assert.equal(r.error,null);assert.equal((await entrar(ana,CLAVE,correo)).error,null);
});
test('6: registrar muchas veces no da intentos ilimitados: un código sin enviar no vale',async()=>{
 const e=entorno(),correo='ana@example.com';for(let i=0;i<12;i++)await e.navegador('10.4.0.'+i).auth.signUp({email:correo,password:MALA});await e.esperar();
 assert.equal(e.correos.length,1);assert.equal(e.fila('select count(*) n from auth_registros where codigo_vence_en>?',e.ahora().toISOString()).n,1);
});
test('6: reenviar con el cupo del buzón agotado conserva el código ya enviado',async()=>{
 const e=entorno(),ana=e.navegador(),correo='ana@example.com';await ana.auth.signUp({email:correo,password:CLAVE});const c=await e.codigo(),otra=e.navegador('10.6.0.1');otra.galletas.set('__Host-sg-registro',ana.galletas.get('__Host-sg-registro'));
 assert.equal((await otra.auth.resend({type:'signup',email:correo})).error,null);await e.esperar();assert.equal(e.correos.length,1);const r=await otra.auth.verifyOtp({email:correo,token:c,type:'email'});assert.equal(r.error,null);assert.equal((await entrar(ana,CLAVE,correo)).error,null);
});
test('6: un registro sin confirmar y sin datos no bloquea un cambio de correo; una cuenta con datos sí',async()=>{
 const cambiar=async(e,n,email)=>{e.correos.length=0;assert.equal((await n.auth.updateUser({email},{emailRedirectTo:ORIGEN+'/cuenta/confirmar'})).error,null);await e.esperar();const a=e.correos.map(c=>[c.destinatario,/token_hash=([\w-]+)/.exec(c.texto)[1]]);for(const [,t] of a)await n.auth.verifyOtp({token_hash:t,type:'email_change'});return [a.map(x=>x[0]),(await n.auth.getUser()).data.user.email];};
 for(const dias of [0,40]){const e=entorno(),n=await e.cliente('ana@example.com');await e.navegador('10.5.0.1').auth.signUp({email:'nuevo@example.com',password:MALA});e.avanzar(61+dias*86400);await entrar(n,CLAVE,'ana@example.com');assert.deepEqual(await cambiar(e,n,'nuevo@example.com'),[['ana@example.com','nuevo@example.com'],'nuevo@example.com']);assert.equal(e.fila('select count(*) n from auth_users').n,1);}
 const casos={favoritos:(e,u)=>insertar({sql:e.db.sql,identidad:{rol:'servicio'},ahora:e.ahora},'favoritos',{usuario_id:u,producto_id:'manual-x'}),perfil:(e,u)=>e.perfil(u),veto:(e,u)=>e.db.sql.exec("update auth_users set banned_until='2030-01-01T00:00:00.000000+00:00' where id=?",u),
  invitacion:e=>e.admin.admin.inviteUserByEmail('nuevo@example.com'),google:(e,u)=>e.db.sql.exec("insert into auth_identities values('google','g',?,null,'2026-01-01')",u),gestion:(e,u)=>insertar({sql:e.db.sql,identidad:{rol:'servicio'},ahora:e.ahora},'gestiones_usuarios',{usuario_id:u,actor_id:u,accion:'perfil'}),confirmada:(e,u)=>e.db.sql.exec("update auth_users set email_confirmed_at='2026-01-01' where id=?",u)};
 for(const [k,f] of Object.entries(casos)){const e=entorno(),n=await e.cliente('ana@example.com');await e.importar([{id:id(9),email:'nuevo@example.com',email_confirmed_at:null}]);await f(e,id(9));assert.deepEqual(await cambiar(e,n,'nuevo@example.com'),[['ana@example.com'],'ana@example.com'],k);assert.ok(e.fila('select 1 x from auth_users where id=?',id(9)),k);}
});
test('7: alterar el relleno base64url de la firma no permite reutilizar el token',async()=>{
 const {e,firmar}=google(),token=await firmar({nonce:sha256('n')}),usar=t=>e.navegador().auth.signInWithIdToken({provider:'google',token:t,nonce:'n'});assert.equal((await usar(token)).error,null);
 const abc='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';const r=await Promise.all([...abc].map(c=>usar(token.slice(0,-1)+c)));assert.equal(r.filter(x=>!x.error).length,0);
 assert.equal(codigo(await usar(await firmar({nonce:sha256('n'),name:'Otro'}))),'bad_jwt','mismo nonce, otro token');
});
});
