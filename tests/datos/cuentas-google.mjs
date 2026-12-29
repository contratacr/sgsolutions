import {describe,test,before} from 'node:test';import assert from 'node:assert/strict';import {randomBytes} from 'node:crypto';
import {SignJWT,createLocalJWKSet,exportJWK,generateKeyPair,UnsecuredJWT} from 'jose';
import {CLAVE,entorno,id,ORIGEN} from './ayuda-cuentas.mjs';
import {sha256,retoPkce} from '../../datos/cuentas/cripto.ts';
const CLIENTE='prueba.apps.googleusercontent.com',codigo=r=>r.error?.code??r.error?.name;let llave,otra,jwks;
before(async()=>{const par=await generateKeyPair('RS256');llave=par.privateKey;otra=(await generateKeyPair('RS256')).privateKey;jwks=createLocalJWKSet({keys:[{...await exportJWK(par.publicKey),kid:'k1',alg:'RS256',use:'sig'}]});});
function preparar(){
 const pedidos=[],google={clienteId:CLIENTE,secreto:'secreto-de-prueba',jwks:(...a)=>jwks(...a),fetch:async(url,o)=>{pedidos.push([String(url),new URLSearchParams(o.body)]);return google.respuesta();}},e=entorno({google});
 const firmar=(datos={},{clave=llave,alg='RS256',exp=3600}={})=>{const t=Math.floor(e.reloj.t/1000);return new SignJWT({iss:'https://accounts.google.com',aud:CLIENTE,sub:'g-1',email:'ana@gmail.com',email_verified:true,name:'Ana Google',iat:t,exp:t+exp,...datos}).setProtectedHeader({alg,kid:'k1'}).sign(clave);};
 const gis=async(n,datos,op)=>{const nonce=randomBytes(16).toString('hex');return n.auth.signInWithIdToken({provider:'google',token:await firmar({nonce:sha256(nonce),...datos},op),nonce});};
 return {e,google,pedidos,firmar,gis};
}
describe('Google',{concurrency:8},()=>{
test('identidad nueva y repetida por sub; el token no se puede reenviar',async()=>{
 const {e,firmar}=preparar(),n=e.navegador(),nonce='n1',token=await firmar({nonce:sha256(nonce)}),r=await n.auth.signInWithIdToken({provider:'google',token,nonce});
 assert.equal(r.error,null);assert.equal(r.data.user.user_metadata.full_name,'Ana Google');assert.deepEqual(r.data.user.app_metadata,{provider:'google',providers:['google']});
 assert.equal(codigo(await e.navegador().auth.signInWithIdToken({provider:'google',token,nonce})),'bad_jwt','reutilizado');
 const b=await e.navegador().auth.signInWithIdToken({provider:'google',token:await firmar({nonce:sha256('n2'),email:'cambio@gmail.com'}),nonce:'n2'});assert.equal(b.data.user.id,r.data.user.id,'manda el sub, no el correo');assert.equal(b.data.user.email,'ana@gmail.com');
});
test('rechaza aud, iss, exp, nonce, firma, algoritmo y correo sin verificar',async()=>{
 const {e,gis,firmar}=preparar(),n=e.navegador(),t=Math.floor(e.reloj.t/1000);
 const casos={aud:[{aud:'otra.apps.googleusercontent.com'}],audLista:[{aud:[CLIENTE,'otra']}],iss:[{iss:'https://accounts.google.com.malo.example'}],exp:[{exp:t-1}],nonce:[{nonce:sha256('ajeno')}],sinNonce:[{nonce:undefined}],firma:[{},{clave:otra}],sinVerificar:[{email_verified:false}],verificadoTexto:[{email_verified:'true'}],sinCorreo:[{email:undefined}],sinSub:[{sub:undefined}]};
 for(const [k,a] of Object.entries(casos))assert.equal(codigo(await gis(n,...a)),'bad_jwt',k);
 assert.equal(codigo(await gis(n,{},{clave:new Uint8Array(32),alg:'HS256'})),'bad_jwt','HS256');
 const sinFirma=new UnsecuredJWT({iss:'https://accounts.google.com',aud:CLIENTE,sub:'g',email:'ana@gmail.com',email_verified:true,nonce:sha256('x'),iat:t,exp:t+60}).encode();assert.equal(codigo(await n.auth.signInWithIdToken({provider:'google',token:sinFirma,nonce:'x'})),'bad_jwt');
 assert.equal(codigo(await n.auth.signInWithIdToken({provider:'google',token:await firmar({nonce:sha256('x')})})),'bad_jwt','sin nonce de la app');assert.equal(codigo(await n.auth.signInWithIdToken({provider:'google',token:'basura',nonce:'x'})),'bad_jwt');
 assert.equal(n.puestas.length,0);assert.equal(e.fila('select count(*) n from auth_users').n,0);
});
test('correo con contraseña: vincula solo si Google es autoridad del buzón, y avisa',async()=>{
 const {e,gis}=preparar(),a=await e.cliente('ana@gmail.com'),b=await e.cliente('ana@empresa.com'),n=e.navegador();
 const r=await gis(n,{});assert.equal(r.data.user.id,a.id);assert.match((await e.ultimo()).asunto,/Nuevo método de acceso/);assert.equal((await a.auth.signInWithPassword({email:'ana@gmail.com',password:CLAVE})).error,null);
 assert.equal(codigo(await gis(n,{sub:'g-2',email:'ana@empresa.com'})),'identity_requires_password','correo externo: pudo cambiar de dueño');assert.equal(codigo(await gis(n,{sub:'g-2',email:'ana@empresa.com',hd:'otra.com'})),'identity_requires_password');
 assert.equal((await gis(n,{sub:'g-2',email:'ana@empresa.com',hd:'empresa.com'})).data.user.id,b.id);
});
test('nunca vincula por correo a un administrador; con su identidad importada sí entra, en aal1',async()=>{
 const {e,gis}=preparar(),n=e.navegador();await e.importar([{id:id(1),email:'jefe@gmail.com'},{id:id(2),email:'jefa@gmail.com'}],[{sub:'g-jefa',user_id:id(2),email:'jefa@gmail.com',created_at:'2026-01-01T00:00:00Z'}]);e.perfil(id(1));e.perfil(id(2));
 assert.equal(codigo(await gis(n,{email:'jefe@gmail.com',sub:'g-jefe'})),'identity_requires_password');assert.equal((await gis(n,{email:'jefa@gmail.com',sub:'g-jefa'})).data.user.id,id(2));
 assert.equal(n.rpc('es_administrador_identificado').data,true);assert.equal(n.rpc('es_administrador_activo').data,false);assert.equal(codigo(await n.auth.mfa.enroll({factorType:'totp'})),'mfa_enrollment_not_allowed');await e.permiso(id(2));assert.equal((await n.auth.mfa.enroll({factorType:'totp'})).error,null);
});
test('registro previo sin confirmar: descarta la clave de quien lo hizo',async()=>{
 const {e,gis}=preparar(),malo=e.navegador('190.9.9.9'),n=e.navegador();await malo.auth.signUp({email:'ana@gmail.com',password:'Atacante!1',options:{data:{nombre_completo:'Atacante'}}});const c=await e.codigo();
 const r=await gis(n,{});assert.equal(r.error,null);assert.equal(r.data.user.user_metadata.nombre_completo,undefined);assert.equal(codigo(await malo.auth.signInWithPassword({email:'ana@gmail.com',password:'Atacante!1'})),'invalid_credentials');assert.equal(codigo(await malo.auth.verifyOtp({email:'ana@gmail.com',token:c,type:'email'})),'otp_expired');
});
test('cuenta suspendida no entra con Google',async()=>{const {e,gis}=preparar(),n=e.navegador(),r=await gis(n,{});await e.admin.admin.updateUserById(r.data.user.id,{ban_duration:'1h'});assert.equal(codigo(await gis(n,{})),'user_banned');e.avanzar(3601);assert.equal((await gis(n,{})).error,null);});
test('OAuth: PKCE S256, state ligado al navegador y de un solo uso, nonce propio',async()=>{
 const {e,google,pedidos,firmar}=preparar(),n=e.navegador(),{data}=await n.auth.signInWithOAuth({provider:'google',options:{redirectTo:ORIGEN+'/cuenta/confirmar',skipBrowserRedirect:true}});
 const q=new URL(data.url).searchParams,estado=q.get('state'),flujo=n.galletas.get('__Host-sg-oauth');assert.equal(q.get('redirect_uri'),ORIGEN+'/cuenta/confirmar');assert.equal(q.get('code_challenge_method'),'S256');assert.equal(q.get('code_challenge'),retoPkce(flujo.split('.')[1]));assert.ok(!data.url.includes(flujo.split('.')[1])&&!data.url.includes('secreto'));
 google.respuesta=async()=>Response.json({id_token:await firmar({nonce:q.get('nonce')})});
 assert.equal(codigo(await e.navegador().auth.exchangeCodeForSession('c',estado)),'bad_oauth_state','CSRF: otro navegador');
 const copia=e.navegador();copia.galletas.set('__Host-sg-oauth',flujo);
 for(const malo of ['otro',null,undefined]){const x=e.navegador();x.galletas.set('__Host-sg-oauth',flujo);assert.equal(codigo(await x.auth.exchangeCodeForSession('c',malo)),'bad_oauth_state');}assert.equal(pedidos.length,0);
 assert.equal((await n.auth.exchangeCodeForSession('codigo',estado)).error,null);assert.ok(!n.galletas.has('__Host-sg-oauth'));const [url,cuerpo]=pedidos[0];assert.equal(url,'https://oauth2.googleapis.com/token');assert.equal(cuerpo.get('code_verifier'),flujo.split('.')[1]);
 assert.equal(codigo(await copia.auth.exchangeCodeForSession('codigo',estado)),'bad_oauth_state','state ya usado');
});
test('OAuth: nonce de otro flujo, vencimiento, código rechazado y caída de Google',async()=>{
 const {e,google,firmar}=preparar(),n=e.navegador(),iniciar=async()=>new URL((await n.auth.signInWithOAuth({provider:'google'})).data.url).searchParams;
 let q=await iniciar();google.respuesta=async()=>Response.json({id_token:await firmar({nonce:'ajeno'})});assert.equal(codigo(await n.auth.exchangeCodeForSession('c',q.get('state'))),'bad_jwt');
 q=await iniciar();e.avanzar(601);assert.equal(codigo(await n.auth.exchangeCodeForSession('c',q.get('state'))),'bad_oauth_state');
 q=await iniciar();google.respuesta=()=>Response.json({error:'invalid_grant'},{status:400});assert.equal(codigo(await n.auth.exchangeCodeForSession('c',q.get('state'))),'bad_jwt');
 q=await iniciar();google.respuesta=()=>new Response('',{status:503});assert.equal(codigo(await n.auth.exchangeCodeForSession('c',q.get('state'))),'AuthRetryableFetchError');
 assert.equal(codigo(await n.auth.signInWithOAuth({provider:'facebook'})),'provider_disabled');assert.equal(codigo(await entorno().navegador().auth.signInWithOAuth({provider:'google'})),'provider_disabled');
});
});
