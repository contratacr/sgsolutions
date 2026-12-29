// Contadores anónimos, registrar_evento y paneles: Postgres real contra BaseSG.
import assert from 'node:assert/strict';
import '../../datos/funciones/estadisticas.ts';
import '../../datos/funciones/visitantes.ts';
import '../../datos/funciones/publicidad.ts';
import {tamanoJsonb} from '../../datos/funciones/estadisticas.ts';
import {abrirPar,id,ordenar,ADMIN,CLIENTE} from './medicion-comun.mjs';

const par=await abrirPar();
const {pg}=par;

// pg_column_size aproximado igual al de Postgres, también con anidados y números.
for(const v of [{},{a:'x'},{tipo:'pagina',ruta:'/',detalle:'',dispositivo:'movil',idioma:'es'},{a:'ñ'.repeat(70),b:12,c:[1.5,'abc',null,true],d:{e:-100000,f:'z'}},{n:0,m:123456789012},['a',1]]){
 const [{n}]=(await pg.query('select pg_column_size($1::text::jsonb) as n',[JSON.stringify(v)])).rows;
 assert.equal(tamanoJsonb(v),n,JSON.stringify(v));
}

await par.usuario(ADMIN,{email:'Admin@sg.test',ultimo:'2026-12-29T17:00:00Z',creado:'2026-01-01T00:00:00Z',perfil:{nombre:'Admin',rol:'administrador',activo:true}});
await par.usuario(CLIENTE,{email:'c@x.test',creado:'2026-12-23T06:00:00Z',ultimo:'2026-12-23T05:59:59.999Z'});
await par.usuario(id(10),{email:'viejo@x.test',creado:'2026-10-01T00:00:00Z'});
await par.usuario(id(11),{email:'borrado@x.test',borrado:'2026-12-01T00:00:00Z'});

// Permisos.
for(const nombre of ['resumen_estadisticas_panel','resumen_estadisticas_agregadas_panel','popularidad_productos_panel','popularidad_productos_agregada_panel','resumen_campanas_panel']){
 await par.igual('anon',nombre,{dias:30});
 assert.ok((await par.igual('usuario',nombre,{dias:30})).error,nombre);
 for(const dias of [1,null])assert.ok((await par.igual('admin',nombre,{dias})).error,nombre);
 // Sin datos.
 for(const dias of [0,7,30])await par.igual('admin',nombre,{dias});
}
await par.igual('admin','registrar_conteo_anonimo',{evento:{}});
await par.igual('anon','registrar_evento',{evento:{}});

await par.sembrar('catalogo_publico',{id:1,contenido:{productos:[{id:'eurocomp-a1',slug:'laptop-uno'},{id:'eurocomp-b2',slug:'mouse'},{id:'laptop-uno',slug:'otro'}]}});

const conteo=(tipo,extra={})=>({evento:{tipo,ruta:'/',detalle:'',dispositivo:'movil',idioma:'es',...extra}});
const conteos=[
 conteo('pagina'),conteo('pagina'),conteo('pagina',{ruta:'/tienda',dispositivo:'escritorio',idioma:'en'}),
 conteo('producto',{detalle:'laptop-uno',ruta:'/tienda/producto'}),conteo('producto',{detalle:'eurocomp-a1'}),conteo('producto',{detalle:'mouse'}),conteo('producto',{detalle:'no-existe'}),
 conteo('carrito',{detalle:'eurocomp-b2'}),conteo('busqueda_producto',{detalle:'mouse'}),
 conteo('plan',{detalle:'2'}),conteo('plan',{detalle:'4'}),conteo('plan_revisado',{detalle:'1'}),
 conteo('formulario_error',{detalle:'compra'}),conteo('formulario_inicio',{detalle:'x'}),conteo('filtro',{detalle:'marca'}),conteo('filtro',{detalle:''}),
 conteo('scroll',{detalle:'50'}),conteo('scroll',{detalle:'51'}),conteo('whatsapp'),conteo('whatsapp',{detalle:'footer'}),conteo('red_social',{detalle:'www.facebook.com'}),conteo('red_social'),
 conteo('correo'),conteo('correo',{detalle:'x'}),conteo('busqueda_vacia'),conteo('nada'),conteo('pagina',{ruta:'/admin'}),conteo('pagina',{detalle:null}),conteo('pagina',{detalle:'a'.repeat(101)}),
 conteo(null),conteo(null,{detalle:'x'}),conteo('pagina',{ruta:null}),conteo('pagina',{idioma:null}),conteo('pagina',{idioma:'fr'}),conteo('pagina',{dispositivo:'tableta'}),
 conteo('pagina',{sobra:1}),{evento:{tipo:'pagina'}},{evento:[]},{evento:'x'},{evento:null},conteo('pagina',{detalle:'x'.repeat(3000)})];
// Dos días de Costa Rica a cada lado de la medianoche (06:00 UTC) y datos que ya vencen.
for(const momento of ['2026-11-20T12:00:00Z','2026-11-29T06:00:00Z','2026-12-23T05:59:59.999Z','2026-12-23T06:00:00Z','2026-12-29T05:59:59.999Z','2026-12-29T06:00:00Z','2026-12-29T18:00:00Z']){
 await par.reloj(momento);
 for(const c of momento==='2026-12-29T18:00:00Z'?conteos:conteos.slice(0,6))await par.igual('servicio','registrar_conteo_anonimo',c);
 await par.estado(['estadisticas_diarias','productos_vistas_diarias'],{etiqueta:momento});
}
assert.ok((await par.filas('estadisticas_diarias')).lite.length>10);

// registrar_evento (recorrido anterior): conflicto de id, límite por minuto y depuración a 30 días.
const evento=(n,extra={})=>({evento:{id:id(1000+n),sesion:id(50),visitante:id(60),tipo:'pagina',ruta:'/',detalle:'',dispositivo:'movil',idioma:'es',campana:'',...extra}});
await par.reloj('2026-11-29T17:00:00Z');await par.igual('servicio','registrar_evento',evento(1,{sesion:id(51)}));
await par.reloj('2026-12-23T05:00:00Z');await par.igual('servicio','registrar_evento',evento(2,{sesion:id(52),visitante:null,dispositivo:'escritorio',campana:'lanzamiento'}));
await par.reloj('2026-12-29T18:00:00Z');
for(let i=3;i<123;i++)await par.igual('servicio','registrar_evento',evento(i,{ruta:i%2?'/':'/tienda',tipo:i%5?'pagina':'whatsapp',campana:i%3?'':'c1'}));
assert.deepEqual((await par.igual('servicio','registrar_evento',evento(500))).error,['P0001','rate_limit']);
await par.reloj('2026-12-29T18:01:00.001Z');
await par.igual('servicio','registrar_evento',evento(3));// id repetido: se omite
for(const malo of [evento(600,{sesion:'x'}),evento(601,{campana:null}),evento(602,{tipo:'otro'}),evento(603,{ruta:'/admin'}),evento(604,{id:null}),evento(605,{detalle:'x'.repeat(2100)}),evento(606,{idioma:'fr'})])
 assert.ok((await par.igual('servicio','registrar_evento',malo)).error);
await par.estado(['eventos_analitica'],{etiqueta:'registrar_evento'});

// Pedidos para compras e ingresos.
const linea=(pid,cantidad,nombre='Producto')=>({id:pid,nombre,cantidad});
const manual=(n,extra)=>par.sembrar('pedidos_manuales',{id:id(2000+n),creado_en:'2026-12-29T12:00:00.000000+00:00',estado:'pagado',metodo:'sinpe',total_productos:1000,cliente:{correo:'c@x.test'},articulos:[linea('eurocomp-a1',2)],referencia_numero:2000+n,...extra},{disparadores:false});
const tarjeta=(n,extra)=>par.sembrar('pedidos_tilopay',{id:id(3000+n),creado_en:'2026-12-29T12:00:00.000000+00:00',estado:'pagado',entorno:'produccion',total:500.55,cliente:{correo:'o@x.test'},articulos:[linea('eurocomp-b2',1,'Mouse')],referencia_numero:3000+n,...extra},{disparadores:false});
for(let n=1;n<10;n++)for(const k of [2000+n,3000+n])await par.sembrar('referencias_pedido',{operacion_id:id(k),numero:k},{disparadores:false});
await manual(1,{costo_envio:100.1,total_cobrar:1100.1});
await manual(2,{costo_envio:0.2,total_productos:0.1,articulos:[linea('eurocomp-a1','3','Zeta'),linea('BAD ID',1),linea('eurocomp-b2',100),linea('x','0'),linea('sg-x',5)]});
await manual(3,{estado:'revision',creado_en:'2026-12-23T06:00:00.000000+00:00'});
await manual(4,{creado_en:'2026-12-23T05:59:59.999999+00:00'});
await manual(5,{cliente:{correo:'ADMIN@sg.test'}});
await manual(6,{cliente:{correo:'c@x.test',excluir_medicion:true}});
await manual(7,{creado_en:'2026-05-01T00:00:00.000000+00:00',cliente:{}});
await tarjeta(1,{});await tarjeta(2,{entorno:'pruebas'});await tarjeta(3,{estado:'pendiente'});await tarjeta(4,{estado:'rechazado'});await tarjeta(5,{total:333.33,articulos:[]});
await tarjeta(6,{});
await par.sembrar('medicion_operaciones',{clave:'a'.repeat(43),tipo:'tarjeta',operacion:id(3006),excluir:true,idioma:'es'});

// Embudo y cola para el panel de campañas.
const embudo=(fecha,tipo,cantidad,extra={})=>par.sembrar('estadisticas_embudo',{fecha,tipo,canal:'meta',medio:'cpc',campana:'a',primer_canal:'meta',primera_campana:'a',idioma:'es',cantidad,...extra});
await embudo('2026-12-29','pedido_creado',3);await embudo('2026-12-23','pedido_creado',2,{idioma:'en'});await embudo('2026-12-22','pago_confirmado',7);await embudo('2026-11-01','campana_visita',11,{campana:'b'});
for(const [n,estado,creado] of [[1,'aceptado','2026-12-29T00:00:00.000000+00:00'],[2,'pendiente','2026-12-22T18:01:00.000000+00:00'],[3,'aceptado','2026-10-01T00:00:00.000000+00:00']])
 await par.sembrar('publicidad_cola',{id:String(n).repeat(43),contexto:id(70),evento:'PageView',ruta:'/',estado,creado_en:creado,vence_en:'2027-01-01T00:00:00.000000+00:00'});

/** Empates sin criterio en SQL: se comparan sin orden. */
const sinOrden=claves=>r=>r&&Object.fromEntries(Object.entries(r).map(([k,v])=>[k,claves.includes(k)?ordenar(v):v]));
const porCantidad=claves=>r=>{if(!r)return r;for(const k of claves){const v=r[k];for(let i=1;i<v.length;i++)assert.ok(Number(v[i-1].cantidad)>=Number(v[i].cantidad),`orden ${k}`);}return sinOrden(claves)(r);};
const redondo=f=>r=>{const x=f(r);if(x?.compras?.promedio!==undefined)x.compras.promedio=Math.round(x.compras.promedio*1e6)/1e6;return x;};
for(const momento of ['2026-12-29T18:01:00.001Z','2026-12-30T05:59:59Z','2026-12-30T06:00:00Z']){
 await par.reloj(momento);
 for(const dias of [0,7,30]){
  const r=await par.igual('admin','resumen_estadisticas_panel',{dias},{orden:redondo(porCantidad(['filas','dispositivos','idiomas']))});
  assert.ok(r.ok.compras.total>0&&r.ok.total>0);
  await par.igual('admin','resumen_estadisticas_agregadas_panel',{dias},{orden:redondo(r=>sinOrden(['dispositivos','idiomas'])(porCantidad(['filas'])(r)))});
  const p=await par.igual('admin','popularidad_productos_panel',{dias});
  assert.ok(p.ok.compras.length&&p.ok.vistas.length);
  await par.igual('admin','popularidad_productos_agregada_panel',{dias},{orden:porCantidad(['vistas'])});
  await par.igual('admin','resumen_campanas_panel',{dias},{orden:r=>sinOrden(['embudo','meta'])(porCantidad(['campanas'])(r))});
 }
}
await par.cerrar();
console.log('Estadísticas: contadores, registrar_evento y cinco paneles coinciden con Postgres.');
