import medido,{describe} from 'node:test';import assert from 'node:assert/strict';
import {CLAVE,entorno,id,ORIGEN} from './ayuda-cuentas.mjs';
import {hashClave,verificarClave,crearLlaves} from '../../datos/cuentas/cripto.ts';
import {cuentas} from '../../datos/enganche.ts';import {insertar} from '../../datos/escritura.ts';
import {redIp} from '../../datos/cuentas/servicio.ts';
import {correoCuenta} from '../../datos/cuentas/correo.ts';
import vistas from '../../src/lib/email/cuenta-vistas.json' with {type:'json'};
const codigo=r=>r.error?.code??r.error?.name;

describe('acceso',{concurrency:8},()=>{const test=medido;
test('scrypt con sal propia, parámetros guardados y comparación sin cuenta',async()=>{
 const [a,b]=await Promise.all([hashClave(CLAVE),hashClave(CLAVE)]);assert.notEqual(a,b);assert.match(a,/^scrypt\$16384\$8\$5\$/);
 assert.equal(await verificarClave(CLAVE,a),true);assert.equal(await verificarClave(CLAVE+'x',a),false);assert.equal(await verificarClave(CLAVE,null),false);
});
test('cifrado autenticado: otra fila, otra llave o un byte cambiado no descifran',()=>{
 const l=crearLlaves(Buffer.alloc(32,1).toString('base64')),otra=crearLlaves(Buffer.alloc(32,2).toString('base64')),s=l.cifrar('SECRETO','totp:1');
 assert.equal(l.descifrar(s,'totp:1'),'SECRETO');assert.throws(()=>l.descifrar(s,'totp:2'));assert.throws(()=>otra.descifrar(s,'totp:1'));
 const p=s.split('.');p[2]=(p[2][0]==='A'?'B':'A')+p[2].slice(1);assert.throws(()=>l.descifrar(p.join('.'),'totp:1'));assert.throws(()=>crearLlaves('corta'));
});
test('registro, código, sesión opaca y cookie __Host-',async()=>{
 const e=entorno(),n=e.navegador();
 const alta=await n.auth.signUp({email:' Ana@Example.com ',password:CLAVE,options:{data:{nombre_completo:'Ana',idioma:'en'}}});assert.deepEqual(alta,{data:{user:null,session:null},error:null});
 const c=await e.ultimo();assert.equal(c.destinatario,'ana@example.com');assert.equal(c.asunto,'Confirm your email | SG Solutions');assert.ok(!c.html.includes('Confirme'));
 assert.equal(codigo(await n.auth.signInWithPassword({email:'ana@example.com',password:CLAVE})),'email_not_confirmed');assert.equal(codigo(await n.auth.signInWithPassword({email:'ana@example.com',password:'Otra!1234'})),'invalid_credentials');
 const r=await n.auth.verifyOtp({email:'ana@example.com',token:await e.codigo(),type:'email'});assert.equal(r.error,null);assert.equal(r.data.user.user_metadata.nombre_completo,'Ana');
 const [nombre,token,o]=n.puestas.find(p=>p[0]==='__Host-sg-sesion');assert.equal(nombre,'__Host-sg-sesion');assert.deepEqual(o,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:90*86400});assert.equal(Buffer.from(token,'base64url').length,32);
 const todo=JSON.stringify(['auth_users','auth_sessions','auth_registros'].map(t=>e.db.sql.exec('select * from '+t).toArray()));assert.ok(!todo.includes(token)&&!todo.includes(CLAVE));
 const u=(await n.auth.getUser()).data.user;assert.ok(u.email_confirmed_at&&u.last_sign_in_at);assert.equal((await n.auth.getSession()).data.session.user.id,u.id);assert.equal(n.rpc('cuenta_habilitada').data,true);assert.deepEqual([(await n.auth.identidad()).usuarioId,(await n.auth.identidad()).aal,(await e.navegador().auth.identidad()).rol],[u.id,'aal1','anon']);
 assert.equal(e.fila('select count(*) n from perfiles').n,0,'crear una cuenta no crea perfil');
});
test('el código se agota, vence y no sirve dos veces',async()=>{
 const e=entorno(),n=e.navegador(),v=t=>n.auth.verifyOtp({email:'a@example.com',token:t,type:'email'});
 await n.auth.signUp({email:'a@example.com',password:CLAVE});const bueno=await e.codigo(),malo=bueno==='000000'?'111111':'000000';
 for(let i=0;i<5;i++)assert.equal(codigo(await v(malo)),'otp_expired');assert.equal(codigo(await v(bueno)),'otp_expired','agotado tras 5 fallos');
 e.avanzar(61);await n.auth.resend({type:'signup',email:'a@example.com'});const dos=await e.codigo();e.avanzar(601);assert.equal(codigo(await v(dos)),'otp_expired','vencido');
 await n.auth.resend({type:'signup',email:'a@example.com'});const tres=await e.codigo();assert.equal((await v(tres)).error,null);assert.equal(codigo(await v(tres)),'otp_expired','ya usado');
 assert.equal((await n.auth.signInWithPassword({email:'a@example.com',password:CLAVE})).error,null,'el reenvío conserva la clave de este navegador');
});
test('registrar antes un correo ajeno no deja la clave del atacante',async()=>{
 const e=entorno(),malo=e.navegador('190.9.9.9'),ana=e.navegador();
 await malo.auth.signUp({email:'ana@example.com',password:'Atacante!1',options:{data:{nombre_completo:'Atacante'}}});e.avanzar(61);
 await ana.auth.signUp({email:'ana@example.com',password:CLAVE,options:{data:{nombre_completo:'Ana'}}});const suyo=await e.codigo();e.avanzar(61);
 await malo.auth.signUp({email:'ana@example.com',password:'Atacante!1'});const ultimo=await e.codigo();
 const r=await ana.auth.verifyOtp({email:'ana@example.com',token:ultimo,type:'email'});assert.equal(r.error,null);assert.equal(r.data.user.user_metadata.nombre_completo,'Ana');assert.ok(suyo);
 assert.equal(codigo(await malo.auth.signInWithPassword({email:'ana@example.com',password:'Atacante!1'})),'invalid_credentials');assert.equal((await ana.auth.signInWithPassword({email:'ana@example.com',password:CLAVE})).error,null);
});
test('desde otro navegador: demostrar la clave permite confirmarla después',async()=>{
 const e=entorno(),a=e.navegador(),b=e.navegador();await a.auth.signUp({email:'a@example.com',password:CLAVE});e.avanzar(61);
 assert.equal(codigo(await b.auth.signInWithPassword({email:'a@example.com',password:CLAVE})),'email_not_confirmed');await b.auth.resend({type:'signup',email:'a@example.com'});
 assert.equal((await b.auth.verifyOtp({email:'a@example.com',token:await e.codigo(),type:'email'})).error,null);assert.equal((await a.auth.signInWithPassword({email:'a@example.com',password:CLAVE})).error,null);
});
test('no se puede enumerar: mismas respuestas, cookies y trabajo exista o no la cuenta',async()=>{
 const e=entorno();await e.cliente('existe@example.com');e.avanzar(4000);await e.esperar();e.correos.length=0;
 const forma=async(correo,f)=>{const n=e.navegador();e.llamadas.length=0;const r=await f(n.auth,correo);await e.esperar();return JSON.stringify([r,n.puestas.map(([k,v,o])=>[k,v.length,o]),e.llamadas]);};
 for(const f of [(a,email)=>a.signUp({email,password:CLAVE}),(a,email)=>a.resetPasswordForEmail(email),(a,email)=>a.resend({type:'signup',email}),(a,email)=>a.signInWithPassword({email,password:'Mala!12345'}),(a,email)=>a.verifyOtp({email,token:'123456',type:'email'}),(a,email)=>a.resetPasswordForEmail(email)]){
  assert.equal(await forma('existe@example.com',f),await forma('nadie@example.com',f));e.avanzar(f.toString().includes('resend')?0:61);
 }
 // La limitación por correo también es idéntica.
 assert.equal(await forma('existe@example.com',(a,m)=>a.resetPasswordForEmail(m)),await forma('nadie@example.com',(a,m)=>a.resetPasswordForEmail(m)));
 assert.ok(e.correos.every(c=>c.asunto.startsWith('Recupere')&&c.destinatario==='existe@example.com'||c.destinatario==='nadie@example.com'));
});
test('fuerza bruta: por cuenta e IP, por IP y también en paralelo; un acierto no gasta el cupo',async()=>{
 const e=entorno(),bien=await e.cliente('a@example.com'),malo=e.navegador('190.9.9.9'),intento=(n,email='a@example.com',password='Mala!12345')=>n.auth.signInWithPassword({email,password});
 for(let i=0;i<9;i++)assert.equal((await intento(bien,undefined,CLAVE)).error,null);
 const r=(await Promise.all(Array.from({length:12},()=>intento(malo)))).map(codigo);assert.equal(r.filter(c=>c==='invalid_credentials').length,8);assert.equal(r.filter(c=>c==='over_request_rate_limit').length,4);
 const f=await intento(malo,undefined,CLAVE);assert.equal(f.error.status,429,'ni con la clave correcta');assert.equal((await intento(bien,undefined,CLAVE)).error,null,'la persona real sigue entrando desde su red');
 const red=await Promise.all(Array.from({length:40},(_,i)=>intento(e.navegador('190.8.8.8'),`x${i}@example.com`)));assert.equal(red.filter(x=>codigo(x)==='over_request_rate_limit').length,10);
 e.avanzar(901);assert.equal((await intento(malo,undefined,CLAVE)).error,null);
 assert.equal(redIp('2001:db8:1:2:3:4:5:6'),redIp('2001:0db8:0001:2::9'));assert.equal(redIp('::ffff:190.1.1.1'),'190.1.1.1');assert.notEqual(redIp('2001:db8:1:2::1'),redIp('2001:db8:1:3::1'));
});
test('sesión: sin fijación, rotación al entrar, revocación y vencimientos',async()=>{
 const e=entorno(),n=await e.cliente('a@example.com'),entrar=x=>x.auth.signInWithPassword({email:'a@example.com',password:CLAVE});
 const victima=e.navegador();victima.galletas.set('__Host-sg-sesion','token-impuesto-por-el-atacante');await entrar(victima);assert.notEqual(victima.galletas.get('__Host-sg-sesion'),'token-impuesto-por-el-atacante');
 const viejo=n.galletas.get('__Host-sg-sesion');await entrar(n);const espia=e.navegador();espia.galletas.set('__Host-sg-sesion',viejo);assert.equal((await espia.auth.getUser()).error.name,'AuthSessionMissingError','el token anterior muere al entrar de nuevo');
 const robado=n.galletas.get('__Host-sg-sesion'),hash=n.auth.credencial();await n.auth.signOut({scope:'local'});espia.galletas.set('__Host-sg-sesion',robado);assert.equal((await espia.auth.getUser()).data.user,null);assert.equal(e.rpcCon(hash,'cuenta_habilitada').error.code,'42501');assert.ok((await victima.auth.getUser()).data.user);
 await entrar(n);await n.auth.signOut();assert.equal((await victima.auth.getUser()).data.user,null,'signOut sin alcance cierra todo');
 await entrar(n);for(let i=0;i<4;i++){e.avanzar(20*86400);assert.ok((await n.auth.getUser()).data.user,'activa se renueva');}e.avanzar(11*86400);assert.equal((await n.auth.getUser()).data.user,null,'máximo 90 días');
 await entrar(n);e.avanzar(31*86400);assert.equal((await n.auth.getUser()).data.user,null,'31 días sin uso');
});
test('recuperación: enlace de un uso, con vencimiento, en su dominio y con cierre de sesiones',async()=>{
 const e=entorno(),n=await e.cliente('a@example.com'),otro=e.navegador();e.avanzar(61);
 assert.equal(codigo(await n.auth.updateUser({password:'Nueva!4567'})),'reauthentication_needed','una sesión normal no cambia la clave');
 await otro.auth.resetPasswordForEmail('a@example.com',{redirectTo:'https://malo.example/cuenta/confirmar'});let u=await e.enlace();assert.equal(u.origin+u.pathname,ORIGEN+'/cuenta/confirmar');
 e.avanzar(601);assert.equal(codigo(await otro.auth.verifyOtp({token_hash:u.searchParams.get('token_hash'),type:'recovery'})),'otp_expired','vencido');
 await otro.auth.resetPasswordForEmail('a@example.com',{redirectTo:ORIGEN+'/cuenta/confirmar?flujo=recuperar'});u=await e.enlace();const token_hash=u.searchParams.get('token_hash');assert.equal(u.searchParams.get('flujo'),'recuperar');assert.equal(u.searchParams.get('type'),'recovery');
 assert.ok(!JSON.stringify(e.db.sql.exec('select * from auth_enlaces').toArray()).includes(token_hash));
 assert.equal(codigo(await otro.auth.verifyOtp({token_hash,type:'email'})),'otp_expired');assert.equal(codigo(await otro.auth.setSession({access_token:token_hash,refresh_token:token_hash})),'otp_expired','un enlace no sirve para otro fin');
 const r=await otro.auth.verifyOtp({token_hash,type:'recovery'});assert.equal(r.data.user.id,n.id);assert.equal(codigo(await e.navegador().auth.verifyOtp({token_hash,type:'recovery'})),'otp_expired','usado dos veces');
 assert.equal(codigo(await otro.auth.updateUser({password:'debil'})),'weak_password');assert.equal(codigo(await otro.auth.updateUser({password:CLAVE})),'same_password');
 assert.equal((await otro.auth.updateUser({password:'Nueva!4567'})).error,null);assert.ok((await otro.auth.getUser()).data.user);assert.equal((await n.auth.getUser()).data.user,null,'las demás sesiones se cierran');assert.match((await e.ultimo()).asunto,/Su contraseña cambió/);
 assert.equal(codigo(await otro.auth.updateUser({password:'Tercera!4567'})),'reauthentication_needed');assert.equal(codigo(await n.auth.signInWithPassword({email:'a@example.com',password:CLAVE})),'invalid_credentials');
 e.avanzar(3601);await otro.auth.resetPasswordForEmail('a@example.com');u=await e.enlace();await otro.auth.verifyOtp({token_hash:u.searchParams.get('token_hash'),type:'recovery'});e.avanzar(901);assert.equal(codigo(await otro.auth.updateUser({password:'Cuarta!4567'})),'reauthentication_needed','la autorización dura 15 minutos');
});
test('clave cambiada mientras se comprobaba la anterior: no entra',async()=>{
 const e=entorno(),n=await e.cliente('a@example.com'),u=e.fila('select clave from auth_users where id=?',n.id);e.db.sql.exec('update auth_users set clave=? where id=?',await hashClave('Nueva!4567'),n.id);
 assert.equal((await e.llamar('cuentas_completar_ingreso',{usuario:n.id,clave:u.clave,nueva:{token:'x',previa:null},registro:'y',devolver:[]})).error,'invalid_credentials');
});
test('cambio de correo: dos buzones, un uso y sin revelar cuentas ajenas',async()=>{
 const e=entorno(),n=await e.cliente('a@example.com');await e.cliente('ocupado@example.com');e.avanzar(61);const vacio=e.navegador();
 const pedir=async email=>{e.correos.length=0;const r=await n.auth.updateUser({email},{emailRedirectTo:ORIGEN+'/cuenta/confirmar'});await e.esperar();return [r,e.correos.map(c=>c.destinatario),e.correos.map(c=>/token_hash=([\w-]+)/.exec(c.texto)[1])];};
 const [libre,a,t]=await pedir('b@example.com');assert.equal(libre.error,null);assert.deepEqual(a,['a@example.com','b@example.com']);
 const usar=token_hash=>vacio.auth.verifyOtp({token_hash,type:'email_change'});
 assert.deepEqual(await usar(t[1]),{data:{user:null,session:null},error:null});assert.equal(vacio.puestas.length,0,'confirmar un correo no abre sesión');assert.equal((await n.auth.getUser()).data.user.email,'a@example.com');assert.equal(codigo(await usar(t[1])),'otp_expired');
 assert.equal((await usar(t[0])).error,null);assert.equal((await n.auth.getUser()).data.user.email,'b@example.com');assert.equal((await e.ultimo()).destinatario,'a@example.com');
 const [ocupado,b,t2]=await pedir('ocupado@example.com');assert.equal(ocupado.error,null);assert.deepEqual(b,['b@example.com'],'al dueño del otro correo no se le escribe');assert.equal((await usar(t2[0])).error,null);assert.equal((await n.auth.getUser()).data.user.email,'b@example.com');
});
test('suspendido, desactivado y eliminado',async()=>{
 const e=entorno(),n=await e.cliente('a@example.com');
 e.avanzar(901);assert.equal(n.rpc('desactivar_mi_cuenta').error.message,'REAUTENTICAR');await n.auth.signInWithPassword({email:'a@example.com',password:CLAVE});assert.equal(n.rpc('desactivar_mi_cuenta').error,null);
 await n.auth.signInWithPassword({email:'a@example.com',password:CLAVE});assert.equal(n.rpc('cuenta_habilitada').data,false,'la app muestra cuentaBloqueada');
 assert.equal((await e.admin.admin.updateUserById(n.id,{ban_duration:'876000h'})).error,null);assert.equal((await n.auth.getUser()).data.user,null);assert.equal(codigo(await n.auth.signInWithPassword({email:'a@example.com',password:CLAVE})),'user_banned');assert.equal(codigo(await n.auth.signInWithPassword({email:'a@example.com',password:'Mala!12345'})),'invalid_credentials','el veto solo se informa a quien sabe la clave');
 await e.esperar();const antes=e.correos.length;await e.navegador().auth.resetPasswordForEmail('a@example.com');await e.esperar();assert.equal(e.correos.length,antes);
 await e.admin.admin.updateUserById(n.id,{ban_duration:'none'});assert.equal((await n.auth.signInWithPassword({email:'a@example.com',password:CLAVE})).error,null);
 const ctx={sql:e.db.sql,identidad:{rol:'servicio'},ahora:e.ahora};insertar(ctx,'favoritos',{usuario_id:n.id,producto_id:'manual-x'});assert.throws(()=>e.db.transaccion(()=>insertar(ctx,'favoritos',{usuario_id:id(404),producto_id:'manual-x'})),{code:'23503'});assert.equal(cuentas().correoConfirmado(ctx,n.id),'a@example.com');
 assert.equal((await e.admin.admin.deleteUser(n.id)).error,null);assert.equal(e.fila('select count(*) n from favoritos').n,0);assert.equal(cuentas().correoConfirmado(ctx,n.id),null);assert.equal((await n.auth.getUser()).data.user,null);assert.equal(codigo(await e.admin.admin.getUserById(n.id)),'user_not_found');
});
test('administración: datos, correo repetido y formato de veto',async()=>{
 const e=entorno(),n=await e.cliente('a@example.com');await e.cliente('b@example.com');
 const r=await e.admin.admin.updateUserById(n.id,{user_metadata:{nombre_completo:'Nuevo'},email:'c@example.com',email_confirm:true});assert.equal(r.data.user.email,'c@example.com');assert.equal(r.data.user.user_metadata.idioma,'es');assert.equal((await n.auth.getUser()).data.user,null);
 assert.equal(codigo(await e.admin.admin.updateUserById(n.id,{email:'b@example.com'})),'email_exists');assert.equal(codigo(await e.admin.admin.updateUserById(n.id,{ban_duration:'mucho'})),'validation_failed');
});
test('las operaciones internas rechazan a quien no sea el servidor',async()=>{
 const {operacionesCuentas}=await import('../../datos/cuentas/operaciones.ts'),e=entorno();
 for(const identidad of [{rol:'anon'},{rol:'usuario',usuarioId:id(1),sesionId:id(2),aal:'aal2'}])for(const f of Object.values(operacionesCuentas))assert.throws(()=>f({sql:e.db.sql,identidad,ahora:e.ahora},{}),{code:'42501'});
});
test('servicio caído: error reintentable, nunca una sesión inventada',async()=>{
 const e=entorno(),n=await e.cliente('a@example.com');e.caer(true);for(const r of [await n.auth.getUser(),await n.auth.signInWithPassword({email:'a@example.com',password:CLAVE}),await n.auth.mfa.listFactors()])assert.deepEqual([r.error.name,r.error.status],['AuthRetryableFetchError',0]);
 const s=await n.auth.signOut();assert.equal(s.error.status,0);assert.ok(!n.galletas.has('__Host-sg-sesion'));
});
test('plantillas ES y EN completas, escapadas y sin tuteo de otra variante',()=>{
 const usadas=['confirmation','recovery','invite','email_change','password_changed_notification','email_changed_notification','identity_linked_notification','mfa_factor_enrolled_notification','mfa_factor_unenrolled_notification'];assert.ok(usadas.every(p=>vistas.some(v=>v.id===p)));
 for(const p of usadas)for(const i of ['es','en']){const c=correoCuenta(p,'a@example.com',i,{codigo:'123456',enlace:ORIGEN+'/x?a=1&b="><script>',sitio:ORIGEN});assert.ok(!c.html.includes('{{')&&!c.html.includes('"><script>')&&c.html.includes(`lang="${i}"`)&&c.texto.length>80,p+i);assert.ok(!/<|&#|email-/.test(c.texto.replace(/"><script>/g,'')),c.texto);}
});
});
// Aparte y al final: en paralelo con lo demás la medición no serviría.
medido('ingreso: tiempo comparable con cuenta, sin cuenta y sin contraseña',async()=>{
 const e=entorno();await e.cliente('a@example.com');await e.importar([{id:id(1),email:'sinclave@example.com'}]);
 const medir=async email=>{const t=[];for(let i=0;i<5;i++){const n=e.navegador('10.0.0.'+i),x=performance.now();assert.equal(codigo(await n.auth.signInWithPassword({email,password:'Mala!12345'})),'invalid_credentials');t.push(performance.now()-x);}return t.sort((a,b)=>a-b)[2];};
 await medir('calentar@example.com');const v=[await medir('a@example.com'),await medir('nadie@example.com'),await medir('sinclave@example.com')];
 assert.ok(Math.max(...v)/Math.min(...v)<1.6,`tiempos ${v.map(Math.round)}`);
});
