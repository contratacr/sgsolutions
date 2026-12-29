import {describe,test} from 'node:test';import assert from 'node:assert/strict';
import {CLAVE,entorno,id,ORIGEN} from './ayuda-cuentas.mjs';
import {base32,codigoTotp,pasoTotp} from '../../datos/cuentas/cripto.ts';
const codigo=r=>r.error?.code??r.error?.name,CORREO='admin@example.com';
/** Administrador importado sin clave ni factor, y su activación completa por enlace, con el permiso de alta ya abierto. */
async function activar(e,n,clave=CLAVE){
 await e.permiso(id(1)); assert.equal((await e.admin.admin.inviteUserByEmail(CORREO,{redirectTo:ORIGEN+'/admin/activar'})).error,null);const u=await e.enlace(),p=new URLSearchParams(u.hash.slice(1));
 assert.equal(u.pathname+u.search,'/admin/activar','el token va en el fragmento');assert.equal(p.get('type'),'invite');
 const r=await n.auth.setSession({access_token:p.get('access_token'),refresh_token:p.get('refresh_token')});if(clave)assert.equal((await n.auth.updateUser({password:clave})).error,null);return {r,p};
}
const admin=async()=>{const e=entorno();await e.importar([{id:id(1),email:CORREO}]);e.perfil(id(1));return {e,n:e.navegador(),totp:(s,d=0)=>codigoTotp(s,Math.floor(e.reloj.t/30000)+d)};};
const entrar=n=>n.auth.signInWithPassword({email:CORREO,password:CLAVE});
async function conFactor(){const a=await admin();await activar(a.e,a.n);const f=(await a.n.auth.mfa.enroll({factorType:'totp'})).data;assert.equal((await a.n.auth.mfa.challengeAndVerify({factorId:f.id,code:a.totp(f.totp.secret)})).error,null);return {...a,f};}

describe('doble factor',{concurrency:8},()=>{
test('vectores de RFC 6238 (SHA-1) y tolerancia de un paso',()=>{
 const s=base32(Buffer.from('12345678901234567890'));assert.equal(s,'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
 for(const [t,c] of [[59,'287082'],[1111111109,'081804'],[1111111111,'050471'],[1234567890,'005924'],[2000000000,'279037'],[20000000000,'353130']])assert.equal(codigoTotp(s,Math.floor(t/30)),c);
 const ahora=new Date(1111111111000),p=Math.floor(1111111111/30);for(const d of [-1,0,1])assert.equal(pasoTotp(s,codigoTotp(s,p+d),ahora),p+d);for(const d of [-2,2])assert.equal(pasoTotp(s,codigoTotp(s,p+d),ahora),null);
});
test('administrador importado: enlace, clave, factor nuevo y recién entonces el panel',async()=>{
 const {e,n,totp}=await admin();assert.equal(codigo(await entrar(n)),'invalid_credentials','sin clave no entra');
 const {p}=await activar(e,n,null);assert.equal((await n.auth.getUser()).data.user.id,id(1),'conserva el uuid');assert.equal(n.rpc('es_administrador_identificado').data,true);assert.equal(n.rpc('es_administrador_activo').data,false);
 assert.equal(codigo(await n.auth.mfa.enroll({factorType:'totp'})),'reauthentication_needed','el enlace por sí solo no registra un factor');
 assert.equal(codigo(await e.navegador().auth.setSession({access_token:p.get('access_token'),refresh_token:'x'})),'otp_expired');
 assert.equal((await n.auth.updateUser({password:CLAVE})).error,null);await n.auth.signOut();assert.equal((await entrar(n)).error,null);
 const listado=async()=>(await n.auth.mfa.listFactors()).data;assert.deepEqual(await listado(),{all:[],totp:[],phone:[]});
 const f=(await n.auth.mfa.enroll({factorType:'totp',issuer:'SG Solutions',friendlyName:'SG Solutions'})).data;assert.match(f.totp.qr_code,/^data:image\/svg\+xml;utf-8,<svg/);assert.match(f.totp.uri,/^otpauth:\/\/totp\/SG%20Solutions:admin%40example\.com\?secret=[A-Z2-7]{32}&issuer=SG%20Solutions&algorithm=SHA1&digits=6&period=30$/);
 assert.ok(!JSON.stringify(e.db.sql.exec('select * from auth_mfa_factors').toArray()).includes(f.totp.secret));
 assert.equal((await listado()).all.length,1);assert.equal((await listado()).totp.length,0);assert.equal(n.rpc('es_administrador_activo').data,false);for(const x of ['listar_usuarios_panel','estado_mfa_administradores'])assert.equal(n.rpc(x).error.code,'42501');
 const antes=n.galletas.get('__Host-sg-sesion');assert.equal((await n.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret)})).error,null);
 assert.notEqual(n.galletas.get('__Host-sg-sesion'),antes,'rota al subir de nivel');const espia=e.navegador();espia.galletas.set('__Host-sg-sesion',antes);assert.equal((await espia.auth.getUser()).data.user,null);
 assert.equal(n.rpc('es_administrador_activo').data,true);assert.deepEqual(n.rpc('estado_mfa_administradores').data,{[id(1)]:true});assert.match((await e.ultimo()).asunto,/Nueva verificación/);
});
test('un código sirve una sola vez, también en paralelo y tras cerrar sesión',async()=>{
 const {e,n,f,totp}=await conFactor(),b=e.navegador();await entrar(b);const usado=totp(f.totp.secret);
 assert.equal(codigo(await b.auth.mfa.challengeAndVerify({factorId:f.id,code:usado})),'mfa_verification_failed','reutilizado');assert.equal(codigo(await b.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret,-1)})),'mfa_verification_failed','anterior al último usado');
 e.avanzar(30);const c=e.navegador();await entrar(c);const r=await Promise.all([b,c].map(x=>x.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret)})));assert.equal(r.filter(x=>!x.error).length,1);assert.ok((await n.auth.getUser()).data.user);
});
test('fuerza bruta del código: 5 por 5 minutos y 30 por día, sin importar la sesión o la red',async()=>{
 const {e,f,totp}=await conFactor();let i=0;const intento=async code=>{const x=e.navegador('190.2.2.'+i++);await entrar(x);return codigo(await x.auth.mfa.challengeAndVerify({factorId:f.id,code}));};
 e.avanzar(60);const malo=totp(f.totp.secret)==='000000'?'111111':'000000';
 const r=await Promise.all(Array.from({length:7},()=>intento(malo)));assert.equal(r.filter(x=>x==='mfa_verification_failed').length,5);assert.equal(await intento(totp(f.totp.secret)),'over_request_rate_limit');
 const x=e.navegador();await entrar(x);for(let v=0;v<5;v++){e.avanzar(301);for(let k=0;k<5;k++)await x.auth.mfa.challengeAndVerify({factorId:f.id,code:malo});}
 e.avanzar(301);assert.equal(codigo(await x.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret)})),'over_request_rate_limit','tope diario');e.avanzar(86400);assert.equal((await x.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret)})).error,null);
});
test('solo con contraseña no se sustituye, quita ni usa un factor ajeno',async()=>{
 const {e,f,totp}=await conFactor(),b=e.navegador();e.avanzar(60);await entrar(b);
 assert.equal(codigo(await b.auth.mfa.enroll({factorType:'totp'})),'insufficient_aal');assert.equal(codigo(await b.auth.mfa.unenroll({factorId:f.id})),'insufficient_aal');assert.equal(codigo(await b.auth.updateUser({email:'otro@example.com'})),'insufficient_aal');
 const c=await e.cliente('cliente@example.com');assert.equal(codigo(await c.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret)})),'mfa_factor_not_found');assert.equal(codigo(await c.auth.mfa.unenroll({factorId:f.id})),'mfa_factor_not_found');
 assert.equal(c.rpc('es_administrador_identificado').data,false);
});
test('dos altas pendientes: la segunda no se activa desde aal1',async()=>{
 const {e,n,totp}=await admin();await activar(e,n);const b=e.navegador();await entrar(b);const [x,y]=[(await n.auth.mfa.enroll({factorType:'totp'})).data,(await b.auth.mfa.enroll({factorType:'totp'})).data];
 const r=await Promise.all([n.auth.mfa.challengeAndVerify({factorId:x.id,code:totp(x.totp.secret)}),b.auth.mfa.challengeAndVerify({factorId:y.id,code:totp(y.totp.secret)})]);assert.equal(r.filter(q=>!q.error).length,1);
 const z=e.navegador();await entrar(z);const pendiente=[x,y][r[0].error?0:1];assert.equal(codigo(await z.auth.mfa.challengeAndVerify({factorId:pendiente.id,code:totp(pendiente.totp.secret)})),'insufficient_aal');assert.equal(z.rpc('es_administrador_activo').data,false);
});
test('recuperar la contraseña no quita el factor ni da el panel',async()=>{
 const {e,n,f,totp}=await conFactor(),b=e.navegador();e.avanzar(61);await b.auth.resetPasswordForEmail(CORREO);const u=await e.enlace();await b.auth.verifyOtp({token_hash:u.searchParams.get('token_hash'),type:'recovery'});
 assert.equal(codigo(await b.auth.mfa.enroll({factorType:'totp'})),'insufficient_aal');assert.equal((await b.auth.updateUser({password:'Nueva!4567'})).error,null);assert.equal(b.rpc('es_administrador_activo').data,false);assert.equal((await n.auth.getUser()).data.user,null);
 assert.equal((await b.auth.mfa.listFactors()).data.totp.length,1);assert.equal((await b.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret)})).error,null);assert.equal(b.rpc('es_administrador_activo').data,true);
 assert.equal((await b.auth.updateUser({password:'Otra!45678'})).error,null,'con doble factor sí cambia la clave');assert.equal(b.rpc('es_administrador_activo').data,true,'y conserva su nivel');
});
test('panel: vence, se revoca, se bloquea y se restablece con supervisión',async()=>{
 const {e,n,f,totp}=await conFactor(),hash=n.auth.credencial();
 e.db.sql.exec("insert into estado_cuentas_usuario values(?,'bloqueado',1)",id(1));assert.equal(n.rpc('es_administrador_activo').data,false);e.db.sql.exec("update estado_cuentas_usuario set estado='activo'");assert.equal(n.rpc('es_administrador_activo').data,true);
 for(let i=0;i<8;i++){e.avanzar(80000);await n.auth.getUser();}assert.equal((await n.auth.getUser()).data.user,null,'máximo 7 días');assert.equal(e.rpcCon(hash,'es_administrador_activo').error.code,'42501');
 await entrar(n);await n.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret)});e.avanzar(86401);assert.equal((await n.auth.getUser()).data.user,null,'un día sin uso');
 await entrar(n);await n.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret)});assert.equal(n.rpc('es_administrador_activo').data,true);assert.equal((await e.admin.admin.mfa.deleteFactor({id:f.id,userId:id(1)})).error,null);
 assert.equal((await n.auth.getUser()).data.user,null);await entrar(n);await e.permiso(id(1));assert.equal((await n.auth.mfa.enroll({factorType:'totp'})).error,null);assert.equal(n.rpc('es_administrador_activo').data,false);
});
test('un cliente con aal2 no es administrador; una identidad aal2 falsa tampoco sirve',async()=>{
 const {e,totp}=await admin(),c=await e.cliente('c@example.com'),f=(await c.auth.mfa.enroll({factorType:'totp'})).data;await c.auth.mfa.challengeAndVerify({factorId:f.id,code:totp(f.totp.secret)});assert.equal(c.rpc('es_administrador_activo').data,false);
 const {esAdministradorActivo}=await import('../../datos/cuentas/funciones.ts');assert.equal(esAdministradorActivo({sql:e.db.sql,ahora:e.ahora,identidad:{rol:'usuario',usuarioId:id(1),sesionId:id(9),aal:'aal2'}}),false);
});
test('importar otra vez no pisa claves; uuid o fecha inválidos se rechazan',async()=>{
 const {e,n}=await admin();await activar(e,n);await e.importar([{id:id(1),email:CORREO}]);assert.equal((await entrar(n)).error,null);assert.equal(codigo(await e.admin.admin.inviteUserByEmail(CORREO)),'over_email_send_rate_limit');e.avanzar(61);assert.equal(codigo(await e.admin.admin.inviteUserByEmail(CORREO)),'email_exists','con clave ya no se invita');
 await assert.rejects(()=>e.importar([{id:'1',email:'x@example.com'}]),{code:'22P02'});await assert.rejects(()=>e.importar([{id:id(8),email:'x@example.com',created_at:'ayer'}]),{code:'22007'});
 await e.importar([{id:id(7),email:'f@example.com',created_at:'2026-01-02 03:04:05.12+00'}]);assert.equal(e.fila('select created_at c from auth_users where id=?',id(7)).c,'2026-01-02T03:04:05.120000+00:00');
});
});
