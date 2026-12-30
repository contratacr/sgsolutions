// Credenciales que cada cuenta tenía en Supabase: contraseña bcrypt y doble factor.
import {describe,test} from 'node:test';import assert from 'node:assert/strict';
import {hashSync} from 'bcryptjs';
import {randomBytes} from 'node:crypto';
import {entorno,id} from './ayuda-cuentas.mjs';
import {codigoTotp,crearLlaves,verificarClave} from '../../datos/cuentas/cripto.ts';
import {aplicarMigraciones} from '../../datos/esquema.ts';
import {migracionesOperacion,operar} from '../../datos/operacion.ts';
import {atenderOrden} from '../../datos/ordenes.ts';
const VIEJA='Anterior!2026',CORREO='admin@example.com',SECRETO='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',codigo=r=>r.error?.code;
const bcrypt=c=>hashSync(c,4).replace('$2b$','$2a$'),F=n=>`00000000-0000-4000-9000-${String(n).padStart(12,'0')}`;
const factor=n=>({id:F(n),nombre:'SG',secreto:SECRETO,creado_en:'2026-10-01T10:00:00.123456+00:00'});
async function preparar(){
 const e=entorno();aplicarMigraciones({sql:e.db.sql,ahora:e.ahora},migracionesOperacion);
 await e.importar([{id:id(1),email:CORREO},{id:id(2),email:'dos@example.com'}]);e.perfil(id(1));
 e.traer=cuentas=>operar({...e.db,ahora:e.ahora},'credenciales',{cuentas});
 e.entrar=(correo,password,n=e.navegador())=>n.auth.signInWithPassword({email:correo,password}).then(r=>({n,r}));
 e.clave=n=>e.fila('select clave from auth_users where id=?',id(n)).clave;return e;
}
describe('credenciales anteriores',()=>{
test('entra con la contraseña de siempre y el hash se renueva una sola vez',async()=>{
 const e=await preparar(),anterior=bcrypt(VIEJA);assert.deepEqual(e.traer([{id:id(1),clave:anterior,factores:[]}]),{claves:1,factores:0,desconocidas:0});
 assert.equal(codigo((await e.entrar(CORREO,VIEJA+'x')).r),'invalid_credentials');assert.equal(e.clave(1),anterior,'un intento fallido no la toca');
 assert.equal((await e.entrar(CORREO,VIEJA)).r.error,null);const nueva=e.clave(1);assert.match(nueva,/^scrypt\$/);assert.ok(await verificarClave(VIEJA,nueva));
 assert.equal((await e.entrar(CORREO,VIEJA)).r.error,null);assert.equal(e.clave(1),nueva);assert.equal(codigo((await e.entrar(CORREO,VIEJA+'x')).r),'invalid_credentials');
 assert.equal(codigo((await e.entrar('dos@example.com',VIEJA)).r),'invalid_credentials','otra cuenta sigue sin contraseña');
});
test('no reemplaza contraseña ni factor creados aquí, ni acepta otro formato',async()=>{
 const e=await preparar();e.traer([{id:id(1),clave:bcrypt(VIEJA),factores:[factor(1)]}]);
 assert.deepEqual(e.traer([{id:id(1),clave:bcrypt('Otra!2026'),factores:[factor(2)]},{id:id(9),clave:null,factores:[factor(3)]}]),{claves:0,factores:0,desconocidas:1});
 assert.equal((await e.entrar(CORREO,VIEJA)).r.error,null);
 for(const clave of ['texto','$2a$31$'+'A'.repeat(53)])assert.throws(()=>e.traer([{id:id(2),clave,factores:[]}]),/CLAVE_FORMATO/);assert.equal(e.clave(2),null);
});
test('una contraseña de más de 72 bytes no entra solo por el principio',async()=>{
 const e=await preparar(),larga='Aa1!'+'x'.repeat(68);e.traer([{id:id(1),clave:bcrypt(larga),factores:[]}]);
 assert.equal(codigo((await e.entrar(CORREO,larga+'cualquiera')).r),'invalid_credentials');assert.equal((await e.entrar(CORREO,larga)).r.error,null);
});
test('orden completa: sin valores en el resultado, doble factor vigente y sin alta nueva',async()=>{
 const e=await preparar(),guardado=new Map(),llave=randomBytes(32).toString('base64');
 const r2={get:async k=>guardado.has(k)?{text:async()=>guardado.get(k)}:null,head:async k=>guardado.has(k)?{}:null,put:async(k,v)=>void guardado.set(k,v),delete:async k=>void guardado.delete(k)};
 const base={...e.db,ahora:e.ahora},env={ARCHIVOS:r2,BASE_SG:{idFromName:()=>1,get:()=>({operar:async(n,a)=>operar(base,n,a)})},SUPABASE_URL:'http://x',SUPABASE_SERVICE_ROLE_KEY:'k'};
 const pedidas=[],pedir=async(u,o)=>{pedidas.push([u,o.method]);return Response.json([{id:id(1),clave:bcrypt(VIEJA),factores:[factor(1)]}]);};
 const orden=async(n,x={})=>{guardado.set('_operacion/orden.json',JSON.stringify({id:n,accion:'credenciales'}));return atenderOrden({...env,...x},{pedir});};
 assert.equal(await orden('c-1'),'en-espera','sin la llave');assert.equal(await orden('c-1',{SG_CUENTAS_LLAVE:llave}),'en-espera','base vacía');
 e.db.sql.exec("insert into _sg_operacion values('estado','{\"fase\":\"activa\"}')");assert.equal(pedidas.length,0);
 assert.equal(await orden('c-1',{SG_CUENTAS_LLAVE:llave}),'hecho');assert.deepEqual(pedidas,[['http://x/rest/v1/rpc/exportar_credenciales_cuentas','POST']]);
 const r=guardado.get('_operacion/resultados/c-1.json');assert.deepEqual((({claves,factores,recibidas})=>[claves,factores,recibidas])(JSON.parse(r)),[1,1,1]);
 for(const t of [...guardado.values()])assert.doesNotMatch(t,/\$2a|JBSW|example/);
 const f=e.fila('select * from auth_mfa_factors');assert.equal(f.status,'verified');assert.doesNotMatch(f.secreto,/JBSW/);assert.equal(crearLlaves(llave).descifrar(f.secreto,`totp:${F(1)}`),SECRETO);
 const {n}=await e.entrar(CORREO,VIEJA);assert.equal(n.rpc('es_administrador_activo').data,false);assert.equal(codigo(await n.auth.mfa.enroll({factorType:'totp'})),'insufficient_aal','con la contraseña sola no se agrega otro');
 assert.equal((await n.auth.mfa.listFactors()).data.totp[0].id,F(1));
});
test('el código de la app anterior abre el panel y no se repite',async()=>{
 const e=await preparar(),{n}=await (async()=>{e.traer([{id:id(1),clave:bcrypt(VIEJA),factores:[]}]);return e.entrar(CORREO,VIEJA);})();
 // El secreto se cifra con la llave del servicio: se registra uno y se comprueba el recorrido completo.
 await e.permiso(id(1));const f=(await n.auth.mfa.enroll({factorType:'totp'})).data,c=codigoTotp(f.totp.secret,Math.floor(e.reloj.t/30000));
 assert.equal((await n.auth.mfa.challengeAndVerify({factorId:f.id,code:c})).error,null);assert.equal(n.rpc('es_administrador_activo').data,true);
 const otro=(await e.entrar(CORREO,VIEJA)).n;assert.equal(codigo(await otro.auth.mfa.challengeAndVerify({factorId:f.id,code:c})),'mfa_verification_failed');
});
});
