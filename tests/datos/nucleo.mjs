// Esquema, conversión, escritura, disparadores y documentos por partes sobre node:sqlite.
import assert from 'node:assert/strict';
import {abrirLocal} from '../../datos/local.ts';
import {aplicarMigraciones,tablas} from '../../datos/esquema.ts';
import {registrarCuentas} from '../../datos/enganche.ts';
import {disparadoresPendientes,implementarDisparador} from '../../datos/disparadores.ts';
import {actualizar,alBorrarUsuario,borrar,buscar,buscarUna,insertar,insertarOActualizar,insertarOIgnorar} from '../../datos/escritura.ts';
import {jsonbTexto,normalizar,normalizarFecha} from '../../datos/conversion.ts';
import {partir} from '../../datos/documentos.ts';
import {llamarFuncion} from '../../datos/funciones/index.ts';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,codigo=c=>e=>e.code===c;
const base=abrirLocal(),ctx={sql:base.sql,identidad:{rol:'servicio'},ahora:()=>new Date('2026-12-29T18:00:00.123Z')};
aplicarMigraciones(ctx);aplicarMigraciones(ctx);
assert.equal(Object.keys(tablas).length,34);
// El mapa de columnas y el DDL coinciden.
for(const [t,d] of Object.entries(tablas))assert.deepEqual(base.sql.exec(`select name from pragma_table_info('${t}')`).toArray().map(c=>c.name).sort(),[...Object.keys(d.columnas),...Object.keys(d.derivadas??{})].sort(),t);

// Conversión.
assert.equal(normalizarFecha('2026-01-02T03:04:05.1234567-06:00'),'2026-01-02T09:04:05.123457+00:00');
assert.equal(normalizarFecha('2026-01-02'),'2026-01-02T00:00:00.000000+00:00');
assert.throws(()=>normalizarFecha('2026-02-30'),codigo('22008'));assert.throws(()=>normalizarFecha('hoy'),codigo('22007'));
assert.equal(normalizar('dinero',1.005),1.01);assert.equal(normalizar('dinero','-2.345'),-2.35);assert.equal(normalizar('dinero',1e-7),0);
assert.throws(()=>normalizar('entero',1.5),codigo('22P02'));assert.throws(()=>normalizar('entero',3e9),codigo('22003'));
assert.equal(jsonbTexto({bb:1,a:{z:null,y:[true,undefined]},c:undefined}),'{"a":{"y":[true,null],"z":null},"bb":1}');

// Sin portar: el error es explícito.
assert.ok(disparadoresPendientes().includes('proteger_reservas_catalogo'));
assert.throws(()=>insertar(ctx,'solicitudes_asesoria',{id:id(1),idioma:'es',articulos:[]}),codigo('NO_PORTADO'));
assert.throws(()=>llamarFuncion(ctx,'mis_pedidos'),codigo('NO_PORTADO'));

// Documento de 3 MB con pares sustitutos en los cortes.
assert.equal(partir('a'+'😀'.repeat(700000)).join(''),'a'+'😀'.repeat(700000));
const grande={productos:Array.from({length:6000},(_,i)=>({id:`p-${i}`,texto:'ñandú 😀 '.repeat(60)}))};
insertar(ctx,'catalogo_publico',{id:1,contenido:grande});
assert.ok(base.sql.exec('select count(*) n from _sg_partes').one().n>2);
assert.ok(base.sql.exec('select max(length(cast(texto as blob))) n from _sg_partes').one().n<2_000_000);
const antes=buscarUna(ctx,'catalogo_publico');assert.deepEqual(antes.contenido,grande);
const [despues]=actualizar(ctx,'catalogo_publico',{contenido:{productos:[]}},'id=?',1);
assert.notEqual(despues.version,antes.version);assert.deepEqual(buscarUna(ctx,'catalogo_publico').contenido,{productos:[]});
borrar(ctx,'catalogo_publico','id=1');assert.equal(base.sql.exec('select count(*) n from _sg_partes').one().n,0);
// Cambiar otra columna no reescribe el documento.
insertar(ctx,'eurocomp_privado',{id:1,catalogo:grande});
const escritas=(()=>{const n=()=>base.sql.exec('select total_changes() n').one().n,a=n();actualizar(ctx,'eurocomp_privado',{token:id(9)},'id=1');return n()-a;})();
assert.equal(escritas,1);assert.deepEqual(buscarUna(ctx,'eurocomp_privado').catalogo,grande);

// Restricciones con los códigos de Postgres.
registrarCuentas({existeUsuario:(_,u)=>u<=id(5),cuentaHabilitada:()=>true,esAdministradorActivo:()=>false,esAdministradorIdentificado:()=>false});
const contacto={id:id(1),referencia:'abc',fecha:'2026-12-01',canal:'whatsapp',fuente:'sitio',etapa:'recibido'};
insertar(ctx,'contactos_comerciales',contacto);
assert.throws(()=>insertar(ctx,'contactos_comerciales',{...contacto,id:id(2)}),e=>e.code==='23505'&&e.message.includes('contactos_comerciales_referencia_key'));
assert.throws(()=>insertar(ctx,'contactos_comerciales',{...contacto,id:id(2),referencia:'a b'}),codigo('23514'));
assert.throws(()=>insertar(ctx,'contactos_comerciales',{...contacto,id:id(2),referencia:'xyz',canal:'fax'}),e=>e.code==='23514'&&e.message.includes('canal_check'));
assert.throws(()=>insertar(ctx,'contactos_comerciales',{id:id(2)}),codigo('23502'));
assert.throws(()=>insertar(ctx,'favoritos',{usuario_id:id(8),producto_id:'manual-x'}),e=>e.code==='23503'&&e.message.includes('favoritos_usuario_id_fkey'));
assert.equal(insertarOIgnorar(ctx,'contactos_comerciales',{...contacto,id:id(3)},['referencia']),null);
assert.equal(insertarOActualizar(ctx,'productos_vistas_diarias',{fecha:'2026-12-01',producto_id:'x',cantidad:1}).cantidad,1);
assert.equal(insertarOActualizar(ctx,'productos_vistas_diarias',{fecha:'2026-12-01',producto_id:'x',cantidad:1},undefined,(g,p)=>({cantidad:g.cantidad+p.cantidad})).cantidad,2);

// Secuencias: borrar no libera el número; la importación las adelanta.
const gestion={usuario_id:id(1),actor_id:id(1),accion:'rol'};
assert.equal(insertar(ctx,'gestiones_usuarios',gestion).id,1);assert.equal(insertar(ctx,'gestiones_usuarios',gestion).id,2);
borrar(ctx,'gestiones_usuarios','id=2');assert.equal(insertar(ctx,'gestiones_usuarios',gestion).id,3);
assert.throws(()=>insertar(ctx,'gestiones_usuarios',{...gestion,id:9}),codigo('428C9'));
insertar(ctx,'gestiones_usuarios',{...gestion,id:40},{importar:true});assert.equal(insertar(ctx,'gestiones_usuarios',gestion).id,41);

// Borrar un usuario: cascada y nulos con sus disparadores.
const vistos=[];
for(const f of ['validar_relaciones_soporte','validar_mantenimiento_soporte'])implementarDisparador(f,()=>{});
implementarDisparador('auditar_soporte',e=>{vistos.push([e.tabla,e.operacion]);});
insertar(ctx,'perfiles',{id:id(1),nombre:'Técnico'});insertar(ctx,'favoritos',{usuario_id:id(1),producto_id:'manual-x'});
const ticket=insertar(ctx,'soporte_tickets',{asunto:'Equipo lento',descripcion:'No arranca',prioridad:'alta',estado:'pendiente',tecnico_id:id(1)});
alBorrarUsuario(ctx,id(1));
assert.equal(buscar(ctx,'perfiles').length,0);assert.equal(buscar(ctx,'favoritos','usuario_id=?',id(1)).length,0);
assert.equal(buscarUna(ctx,'soporte_tickets','id=?',ticket.id).tecnico_id,null);assert.deepEqual(vistos,[['soporte_tickets','insertar'],['soporte_tickets','actualizar']]);
// Índice único sin distinguir mayúsculas ni espacios, también con letras acentuadas.
insertar(ctx,'soporte_empresas',{razon_social:'Uno',identificacion:'ÑU-1'});
assert.throws(()=>insertar(ctx,'soporte_empresas',{razon_social:'Dos',identificacion:' ñu-1 '}),e=>e.code==='23505'&&e.message.includes('soporte_empresa_identificacion_unica'));
base.cerrar();console.log('Núcleo de datos: esquema, conversión, escritura, disparadores, secuencias y documentos aprobados.');
