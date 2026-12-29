// Barrera de SG_PAUSA en la entrada del Worker: por lista de lo permitido, en los dos orígenes.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {responderPausa} from '../../src/lib/pausa-web';

const nombres=new Set();
(function leer(dir){for(const f of readdirSync(dir,{withFileTypes:true})){const r=`${dir}/${f.name}`;if(f.isDirectory())leer(r);else if(/\.tsx?$/.test(f.name)){const t=readFileSync(r,'utf8');if(/^\s*['"]use server['"]/.test(t))for(const m of t.matchAll(/export async function (\w+)/g))nombres.add(m[1]);}}})('src/app');
assert.ok(nombres.size>30);
const acciones=Object.fromEntries([...nombres].map(n=>[`id-${n}`,{exportedName:n}]));
const pedir=(ruta,o={},env={SG_PAUSA:'1'})=>responderPausa(new Request('https://ejemplo.test'+ruta,o),env,acciones);
const post=(ruta,env,headers)=>pedir(ruta,{method:'POST',headers},env);
const S={SG_PAUSA:'1'},C={SG_PAUSA:'1',SG_DATOS:'cloudflare'};

// Sin la variable, o con otro valor, no interviene.
for(const env of [{},{SG_PAUSA:'0'},{SG_PAUSA:''},{SG_DATOS:'cloudflare'}])assert.equal(post('/api/pedidos/manual',env),null);
for(const env of [S,C]){
 for(const ruta of ['/','/tienda','/panel/pedidos','/api/catalogo?q=x','/api/pagos/tilopay/resultado?returnData=x'])assert.equal(pedir(ruta,{},env),null,ruta);
 for(const ruta of ['/api/compra/verificar','/api/pedidos/manual','/api/pedidos/manual/comprobante','/api/pagos/tilopay/iniciar','/api/asesoria','/api/empresas','/api/favoritos','/api/cuenta/datos-compra','/api/panel/imagenes','/api/panel/soporte/adjuntos','/api/publicidad/contexto','/api/una-ruta-futura']){
  const r=post(ruta,env);assert.equal(r.status,503,ruta);assert.equal(r.headers.get('retry-after'),'900');assert.deepEqual(await r.json(),{error:'mantenimiento'});
 }
 for(const ruta of ['/api/actividad','/api/actividad/cuenta','/api/estadisticas','/api/publicidad/evento'])assert.equal(post(ruta,env).status,204);
 assert.equal(post('/api/interno/medicion/procesar',env),null);
 for(const metodo of ['PUT','PATCH','DELETE'])assert.equal(pedir('/api/favoritos',{method:metodo},env).status,503);
 // Acciones de servidor: pasan solo las de la lista; una desconocida, no.
 const pasan=[...nombres].filter(n=>post('/cuenta',env,{'next-action':`id-${n}`})===null).sort();
 assert.deepEqual(pasan,env===S?['cambiarIdioma','cerrarSesion','cerrarSesionCliente','iniciarSesion','verificarAutenticador']
  :['accederCliente','actualizarClaveCliente','administrarUsuario','cambiarIdioma','cerrarSesion','cerrarSesionCliente','iniciarSesion','prepararAutenticador','verificarAutenticador']);
 for(const id of ['desconocida','constructor','__proto__']){const r=post('/panel/pedidos?x=1',env,{'next-action':id});assert.equal(r.headers.get('x-action-redirect'),'/panel/pedidos;push');}
 // Formulario sin JavaScript, y sin salir nunca del sitio.
 assert.deepEqual([post('/cuenta',env).status,post('/cuenta',env).headers.get('location')],[303,'/cuenta']);
 assert.equal(post('//otro.sitio/x',env).headers.get('location'),'/otro.sitio/x');assert.equal(post('/cuenta/google',env).headers.get('location'),'/cuenta');
}
// El enlace del correo crea sesión: cerrado en Supabase, abierto en la base nueva (BaseSG lo limita a administradores).
assert.equal(pedir('/cuenta/confirmar?token_hash=x',{},S).headers.get('location'),'/cuenta');assert.equal(pedir('/cuenta/confirmar?token_hash=x',{},C),null);
console.log(`Pausa: ${nombres.size} acciones de servidor y las rutas de escritura quedan cerradas salvo la lista permitida.`);
