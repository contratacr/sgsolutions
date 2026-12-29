// Mismo código dentro de workerd (motor real de Workers) con un Durable Object SQLite: solo local, sin red.
import test from 'node:test';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';import {build} from 'esbuild';import {convertV4MiniflareOptions,Miniflare} from 'miniflare';
const raiz=fileURLToPath(new URL('../../',import.meta.url));
const entrada=`
import {DurableObject} from 'cloudflare:workers';
import {ejecutarCuentas,migracionesCuentas,permitirAltaFactor,resolverIdentidad} from './datos/cuentas/index.ts';import {aplicarMigraciones} from './datos/esquema.ts';import {llamarFuncion} from './datos/funciones/index.ts';
import {crearServicioCuentas} from './datos/cuentas/servicio.ts';import {crearAuth} from './src/lib/datos/cuenta-cliente.ts';import {codigoTotp} from './datos/cuentas/cripto.ts';
export class Base extends DurableObject{
 constructor(c,e){super(c,e);c.blockConcurrencyWhile(async()=>{const x={sql:c.storage.sql,ahora:()=>new Date()};c.storage.transactionSync(()=>{aplicarMigraciones(x);aplicarMigraciones(x,migracionesCuentas);});});}
 op(n,a){return ejecutarCuentas({sql:this.ctx.storage.sql,transaccion:f=>this.ctx.storage.transactionSync(f)},n,a);}
 rpc(h,n){return this.ctx.storage.transactionSync(()=>{const c={sql:this.ctx.storage.sql,ahora:()=>new Date()};return llamarFuncion({...c,identidad:resolverIdentidad(c,h)},n);});}
 permiso(usuario){return this.ctx.storage.transactionSync(()=>permitirAltaFactor({sql:this.ctx.storage.sql,identidad:{rol:'servicio'},ahora:()=>new Date()},{usuario}));}
 perfil(id){this.ctx.storage.sql.exec("insert into perfiles values(?,'A','administrador',1,'2026-01-01T00:00:00.000000+00:00')",id);}
}
export default {async fetch(q,env){
 const s=env.BASE.get(env.BASE.idFromName('sg')),g=new Map(),correos=[],tareas=[];
 const servicio=crearServicioCuentas({llamar:(n,a)=>s.op(n,a),llave:btoa('0'.repeat(32)),origen:'https://sg.example',enviar:async c=>{correos.push(c)},despues:t=>tareas.push(t())});
 const auth=()=>crearAuth({servicio,seguro:true,ip:'190.1.1.1',cookies:{get:k=>g.get(k),set:(k,v)=>g.set(k,v)}}),email='a@example.com',password='Segura!123',r={};
 if(new URL(q.url).pathname==='/hash'){const {hashClave}=await import('./datos/cuentas/cripto.ts');return new Response(await hashClave(password));}
 r.alta=(await auth().signUp({email,password})).error;await Promise.all(tareas);
 const v=await auth().verifyOtp({email,token:/\\b\\d{6}\\b/.exec(correos[0].texto)[0],type:'email'});r.codigo=v.error;await s.perfil(v.data.user.id);
 r.mala=(await auth().signInWithPassword({email,password:'Mala!12345'})).error.code;r.entra=(await auth().signInWithPassword({email,password})).error;
 r.sinPermiso=(await auth().mfa.enroll({factorType:'totp'})).error.code;await s.permiso(v.data.user.id);
 const f=await auth().mfa.enroll({factorType:'totp'});r.antes=await s.rpc(auth().credencial(),'es_administrador_activo');
 r.factor=(await auth().mfa.challengeAndVerify({factorId:f.data.id,code:codigoTotp(f.data.totp.secret,Math.floor(Date.now()/30000))})).error;r.despues=await s.rpc(auth().credencial(),'es_administrador_activo');
 await auth().signOut();r.fuera=(await auth().getUser()).error.name;return Response.json(r);
}};`;
test('contraseñas, sesiones y TOTP funcionan en workerd con nodejs_compat',async()=>{
 const {outputFiles}=await build({stdin:{contents:entrada,resolveDir:raiz,loader:'ts'},bundle:true,format:'esm',write:false,external:['cloudflare:workers','node:*'],conditions:['workerd','worker','browser'],target:'es2022'});
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script:outputFiles[0].text,compatibilityDate:'2026-09-09',compatibilityFlags:['nodejs_compat'],durableObjects:{BASE:{className:'Base',useSQLite:true}}}));
 try{
  const r=await mf.dispatchFetch('http://local/');assert.equal(r.status,200,r.status===200?'':await r.text());
  assert.deepEqual(await r.json(),{alta:null,codigo:null,mala:'invalid_credentials',entra:null,sinPermiso:'mfa_enrollment_not_allowed',antes:false,factor:null,despues:true,fuera:'AuthSessionMissingError'});
  const t=performance.now();assert.match(await (await mf.dispatchFetch('http://local/hash')).text(),/^scrypt\$16384\$8\$5\$/);console.log(`scrypt en workerd: ${Math.round(performance.now()-t)} ms (16 MB)`);
 }finally{await mf.dispose();}
});
