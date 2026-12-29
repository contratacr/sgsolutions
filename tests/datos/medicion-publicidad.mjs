// Hitos de negocio, operaciones elegibles y cola de publicidad.
import assert from 'node:assert/strict';
import '../../datos/funciones/publicidad.ts';
import {abrirPar,id,ordenar,ADMIN,CLIENTE} from './medicion-comun.mjs';

// La restricción publicada de fbc usa {1,300} y Postgres no admite repeticiones mayores que 255: cualquier fila
// con fbc falla allí. Se demuestra con el texto original y el resto se compara con la expresión corregida.
const original=await abrirPar();
const conFbc={entrada:{id:'a'.repeat(43),contexto:id(70),evento:'PageView',ruta:'/',fbc:'fb.1.1700000000000.abc'}};
const roto=await original.llamar('servicio','encolar_publicidad',conFbc);
assert.equal(roto.pg.error?.[0],'2201B');assert.deepEqual(roto.lite,{ok:null});
await original.cerrar();
const par=await abrirPar({reemplazos:[['[A-Za-z0-9_-]{1,300}$','[A-Za-z0-9_-]{1,255}[A-Za-z0-9_-]{0,45}$']]});
const TABLAS=['medicion_hitos','estadisticas_embudo','medicion_operaciones','publicidad_cola','publicidad_revocaciones'];
await par.usuario(ADMIN,{email:'Admin@sg.test',perfil:{nombre:'Admin',rol:'administrador',activo:true}});
await par.usuario(CLIENTE,{email:'c@x.test'});
const clave=c=>String(c).repeat(43).slice(0,43);
const ms=()=>par.ahora.getTime();

// Permisos: solo servicio.
for(const quien of ['anon','usuario','admin'])for(const [nombre,args] of [['registrar_hito_negocio',{entrada:{}}],['medicion_operacion_elegible',{tipo_operacion:'manual',id_operacion:id(1)}],['depurar_medicion',{}],['encolar_publicidad',{entrada:{}}],['reservar_publicidad',{}],['terminar_publicidad',{clave:'x',reserva:id(1),resultado:'aceptado',codigo:''}],['revocar_publicidad',{contexto:id(1)}]])
 assert.equal((await par.igual(quien,nombre,args)).error[0],'42501');

const hito=(c,extra={})=>par.igual('servicio','registrar_hito_negocio',{entrada:{tipo:'pedido_creado',clave:clave(c),excluir:false,idioma:'es',...extra}});
const atribucion={id:id(70),vence:Date.parse('2027-06-01T00:00:00Z'),reciente:{canal:'meta',medio:'cpc',campana:'b'},primero:{canal:'google',campana:'a'}};
await par.reloj('2026-12-29T05:59:59Z');
await hito('a',{contexto:atribucion});await hito('a',{contexto:atribucion});await hito('b',{contexto:atribucion});
await par.reloj('2026-12-29T06:00:00Z');
await hito('c',{contexto:atribucion});await hito('d');await hito('e',{contexto:null});await hito('f',{contexto:{}});await hito('g',{contexto:{reciente:null,primero:{}}});
await hito('h',{contexto:{...atribucion,vence:ms()-1}});await hito('i',{contexto:{...atribucion,vence:ms()+1}});await hito('j',{contexto:{...atribucion,vence:String(ms()+5000),id:id(71)}});
await hito('k',{excluir:true});await hito('l',{excluir:null});await hito('m',{excluir:undefined});await hito('n',{excluir:'false'});await hito('o',{excluir:'quizá'});
await hito('p',{tipo:'otro'});await hito('q',{tipo:null});await hito('r',{idioma:'fr'});await hito('s',{idioma:null});
await par.igual('servicio','registrar_hito_negocio',{entrada:{tipo:'pedido_creado',clave:'corta',excluir:false,idioma:'es'}});
await par.igual('servicio','registrar_hito_negocio',{entrada:{tipo:'pedido_creado',excluir:false,idioma:'es'}});
await hito('t',{contexto:{id:'no-uuid'}});await hito('u',{contexto:{id:id(72),vence:'1.5'}});
for(const tipo of ['solicitud_recibida','pago_confirmado','cotizacion_preparada','campana_visita','tienda_vista','tienda_vista_clic_meta','campana_carrito','campana_checkout','campana_whatsapp'])await hito(tipo[0]+tipo.at(-1),{tipo,clave:clave(tipo.replace(/_/g,'-'))});
await par.estado(TABLAS,{etiqueta:'hitos'});
assert.ok((await par.filas('estadisticas_embudo')).lite.some(f=>f.cantidad>1));

// Revocación: suprime la cola y borra el contexto de las operaciones; la atribución deja de aplicarse.
const operacion=(n,tipo,op,contexto,extra={})=>par.sembrar('medicion_operaciones',{clave:clave(n),tipo,operacion:id(op),excluir:false,idioma:'es',contexto,...extra});
await operacion(1,'manual',2001,{id:id(70),vence:1});await operacion(2,'tarjeta',3001,{id:id(73)});await operacion(3,'manual',2002,null,{creado_en:'2026-11-01T00:00:00.000000+00:00'});

const encolar=(c,extra={})=>par.igual('servicio','encolar_publicidad',{entrada:{id:clave(c),contexto:id(70),evento:'PageView',ruta:'/',...extra}});
await encolar('a',{vence_contexto:'2027-01-30T00:00:00.000Z',fbp:'fb.1.1700000000000.123',fbc:'fb.1.1700000000000.abc'});
await encolar('a');await encolar('b',{vence_contexto:'2026-12-29T07:00:00.000Z',contexto:id(74)});await encolar('c',{evento:'Purchase',valor:'125000.5',producto:'eurocomp-a1',contexto:id(74)});
await encolar('d',{contexto:id(73),valor:10});
for(const malo of [{evento:'Purchase'},{evento:'Otro'},{ruta:'/x'},{valor:0},{valor:'abc'},{valor:100000001},{producto:'CON ESPACIO'},{fbp:'x'},{fbc:'x'},{contexto:'x'},{contexto:null},{vence_contexto:'ayer'}])await encolar('z',malo);
await encolar(null);await encolar('corta',{id:'corta'});
await par.estado(TABLAS,{etiqueta:'encolar'});

await par.igual('servicio','revocar_publicidad',{contexto:id(73)});await par.igual('servicio','revocar_publicidad',{contexto:null});
await par.reloj('2026-12-29T06:00:30Z');
await par.igual('servicio','revocar_publicidad',{contexto:id(73)});
await encolar('e',{contexto:id(73)});
await hito('v',{contexto:{...atribucion,id:id(73)}});
await par.estado(TABLAS,{etiqueta:'revocar'});

// Reserva: límites, orden por antigüedad y reintentos. Las reservas son aleatorias en cada lado.
for(let i=0;i<12;i++){await par.reloj(`2026-12-29T06:01:${String(i).padStart(2,'0')}Z`);await encolar(`lote${i}-`,{contexto:id(74),fbp:'fb.1.1700000000000.1'});}
await par.reloj('2026-12-29T06:02:00Z');
const reservas=new Map();
async function reservar(args){
 const r=await par.llamar('servicio','reservar_publicidad',args);
 assert.ok(!r.lite.error&&!r.pg.error,JSON.stringify(r).slice(0,300));
 const limpiar=lista=>ordenar((lista??[]).map(({reserva,...f})=>{const x={...f};for(const k of ['creado_en','vence_en','proximo_en','reservado_en'])if(x[k])x[k]=new Date(x[k]).toISOString();return x;}));
 assert.deepEqual(limpiar(r.lite.ok),limpiar(r.pg.ok),'reservar '+JSON.stringify(args));
 for(const fila of r.lite.ok)reservas.set(fila.id,{lite:fila.reserva,pg:r.pg.ok.find(x=>x.id===fila.id).reserva});
 return r.lite.ok.map(f=>f.id);
}
assert.equal((await reservar({limite:-3})).length,1);
assert.equal((await reservar({limite:null})).length,1);
assert.equal((await reservar({limite:2})).length,2);
assert.equal((await reservar({limite:100})).length,8);
await reservar({});
const sinReserva=()=>par.estado(TABLAS,{quitar:['reserva'],etiqueta:'cola'});
await sinReserva();

/** La misma llamada con la reserva propia de cada lado. */
async function terminar(c,resultado,codigo='ok'){
 const k=clave(c),r=reservas.get(k);
 assert.ok(r,'sin reserva '+c);
 const lite=await par.llamar('servicio','terminar_publicidad',{clave:k,reserva:r.lite,resultado,codigo});
 // En Postgres se repite con su reserva; la primera llamada de SQLite ya cambió el estado.
 if(r.pg!==r.lite)await par.pg.query('select public.terminar_publicidad($1,$2,$3,$4)',[k,r.pg,resultado,codigo]).catch(e=>assert.deepEqual([e.code,e.message],lite.lite.error));
 return lite.lite;
}
await terminar('a','aceptado','200');await terminar('b','pendiente','x'.repeat(30));await terminar('c','expirado',null);await terminar('lote0-','suprimido');
assert.deepEqual((await terminar('lote1-','otro')).error,['P0001','invalid_state']);
assert.equal((await terminar('lote1-',null)).error[0],'23502');
await par.igual('servicio','terminar_publicidad',{clave:clave('a'),reserva:id(1),resultado:'pendiente',codigo:''});
await par.igual('servicio','terminar_publicidad',{clave:null,reserva:null,resultado:'pendiente',codigo:null});
await sinReserva();
// Revocada mientras se envía, y reintentos hasta expirar.
await par.igual('servicio','revocar_publicidad',{contexto:id(74)});
await terminar('lote2-','aceptado');
await sinReserva();
await par.reloj('2026-12-29T06:03:00Z');
await encolar('r',{contexto:id(75),fbp:'fb.1.1700000000000.9'});
for(let intento=1;intento<=5;intento++){
 await par.reloj(new Date(Date.parse('2026-12-29T07:00:00Z')+intento*3601000).toISOString());
 assert.ok((await reservar({limite:8})).includes(clave('r')),`intento ${intento}`);
 await terminar('r','pendiente','500');
 await sinReserva();
}
assert.equal((await par.filas('publicidad_cola')).lite.find(f=>f.id===clave('r')).estado,'expirado');
// Una reserva abandonada se retoma pasados diez minutos.
await encolar('s',{contexto:id(75)});await reservar({});
await par.reloj(new Date(ms()+600000).toISOString());assert.deepEqual(await reservar({}),[]);
await par.reloj(new Date(ms()+1).toISOString());assert.ok((await reservar({})).includes(clave('s')));
await sinReserva();

// Operaciones elegibles.
const pedido=(tabla,n,extra)=>par.sembrar(tabla,{id:id(n),estado:'pagado',referencia_numero:n,articulos:[],...extra},{disparadores:false});
for(const n of [2001,2002,2003,2004,2005,3001,3002])await par.sembrar('referencias_pedido',{operacion_id:id(n),numero:n},{disparadores:false});
const manual=(n,extra)=>pedido('pedidos_manuales',n,{metodo:'sinpe',total_productos:1,cliente:{correo:'c@x.test'},...extra});
await manual(2001);await manual(2002,{entorno:'pruebas'});await manual(2003,{cliente:{correo:'ADMIN@SG.test'}});await manual(2004,{cliente:{excluir_medicion:true}});await manual(2005,{cliente:{}});
await pedido('pedidos_tilopay',3001,{total:1,entorno:'produccion',cliente:{correo:'c@x.test'}});await pedido('pedidos_tilopay',3002,{total:1,entorno:'pruebas',cliente:{}});
for(const [tipo_operacion,n] of [['manual',2001],['manual',2002],['manual',2003],['manual',2004],['manual',2005],['manual',9],['tarjeta',3001],['tarjeta',3002],['tarjeta',2001],['otro',2001],[null,2001],['manual',null]])
 await par.igual('servicio','medicion_operacion_elegible',{tipo_operacion,id_operacion:n===null?null:id(n)});

// Depuración: expira, borra por antigüedad y respeta el día de Costa Rica.
await par.sembrar('medicion_hitos',{clave:'viejo',fecha:'2026-12-01'});
for(const momento of ['2026-12-30T06:00:00Z','2027-01-01T05:59:59Z','2027-01-29T05:59:59Z','2027-01-29T06:00:00Z','2027-02-15T00:00:00Z']){
 await par.reloj(momento);await par.igual('servicio','depurar_medicion');await sinReserva();
}
assert.equal((await par.filas('publicidad_cola')).lite.length,0);
await par.cerrar();
console.log('Publicidad: hitos, revocación, cola, reintentos, elegibilidad y depuración coinciden con Postgres.');
