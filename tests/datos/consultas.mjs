// Diferencial: las consultas reales de la app, y los permisos por identidad, contra Postgres y contra SQLite.
import assert from 'node:assert/strict';
import {crearClienteDatos} from '../../src/lib/datos/cliente.ts';
import {transporteLocal} from '../../src/lib/datos/local.ts';
import {registrarCuentas} from '../../datos/enganche.ts';
import {funcionesDisparador,implementarDisparador} from '../../datos/disparadores.ts';
import {normalizarFecha} from '../../datos/conversion.ts';
import {tablas} from '../../datos/esquema.ts';
import {autorizar} from '../../datos/permisos.ts';
import {insertar} from '../../datos/escritura.ts';
import {declaradas} from '../../datos/funciones/index.ts';
import {abrirPostgres,transportePostgres} from './postgres.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const db=await abrirPostgres(),local=transporteLocal();
const filas=async(sql,p)=>(await db.query(sql,p)).rows;

// 1. El esquema coincide con el catálogo de Postgres.
const tipos={uuid:'uuid',text:'texto',integer:'entero',bigint:'grande',numeric:'numerico','numeric(12,2)':'dinero',boolean:'booleano',jsonb:'json','timestamp with time zone':'fecha',date:'dia',rol_equipo:'rol'};
assert.deepEqual((await filas("select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' order by 1")).map(t=>t.relname),Object.keys(tablas).sort());
for(const [tabla,t] of Object.entries(tablas)){
 const columnas=await filas(`select attname n,format_type(atttypid,atttypmod) t,not attnotnull nula,atthasdef or attidentity<>'' defecto,attidentity='a' siempre from pg_attribute where attrelid=$1::regclass and attnum>0 and not attisdropped order by attnum`,[`public.${tabla}`]);
 assert.deepEqual(Object.entries(t.columnas).map(([n,c])=>({n,t:c.tipo,nula:c.nula,defecto:c.defecto!==undefined,siempre:Boolean(c.siempre)})),columnas.map(c=>({...c,t:tipos[c.t]})),tabla);
 const ref=await filas(`select conname n,contype::text t,(select array_agg(attname::text order by k.o) from unnest(conkey) with ordinality k(a,o) join pg_attribute on attrelid=conrelid and attnum=k.a) c,case when confrelid='auth.users'::regclass then 'auth.users' when confrelid<>0 then confrelid::regclass::text end r,confdeltype::text d from pg_constraint where conrelid=$1::regclass and contype in('p','u','f') order by 1`,[`public.${tabla}`]);
 assert.deepEqual(Object.entries(t.unicos).map(([n,c])=>({n,c})).sort((a,b)=>a.n<b.n?-1:1),ref.filter(r=>r.t!=='f').map(({n,c})=>({n,c})),tabla);
 assert.deepEqual(ref.filter(r=>r.t==='p')[0].c,t.clave,tabla);
 assert.deepEqual(t.foraneas.map(f=>[f.nombre,f.columna,f.tabla,f.alBorrar??'']).sort(),ref.filter(r=>r.t==='f').map(r=>[r.n,r.c[0],r.r,{a:'',c:'cascade',n:'set null'}[r.d]]).sort(),tabla);
}

// 2. GRANT de tablas y funciones, por identidad.
const admin1={rol:'usuario',usuarioId:id(1),sesionId:id(101),aal:'aal1'},admin={...admin1,aal:'aal2'},cliente={rol:'usuario',usuarioId:id(2),sesionId:id(102),aal:'aal1'},bloqueado={rol:'usuario',usuarioId:id(3),sesionId:id(103),aal:'aal1'},anon={rol:'anon'},servicio={rol:'servicio'};
const identidades={anon,cliente,bloqueado,admin1,admin,servicio},rolPg={anon:'anon',usuario:'authenticated',servicio:'service_role'};
registrarCuentas({existeUsuario:(_,u)=>[1,2,3].map(id).includes(u),cuentaHabilitada:c=>[id(1),id(2)].includes(c.identidad.usuarioId),esAdministradorIdentificado:c=>c.identidad.usuarioId===id(1),esAdministradorActivo:c=>c.identidad.usuarioId===id(1)&&c.identidad.aal==='aal2'});
for(const identidad of [anon,cliente,servicio]){
 for(const r of await filas("select relname t,p,has_table_privilege($1,c.oid,p) ok from pg_class c,unnest(array['select','insert','update','delete']) p where relnamespace='public'::regnamespace and relkind='r'",[rolPg[identidad.rol]])){
  let ok=true;try{autorizar({sql:local.base.sql,identidad,ahora:()=>new Date()},r.t,r.p);}catch(e){assert.equal(e.code,'42501');ok=false;}
  assert.equal(ok,r.ok,`${identidad.rol} ${r.p} ${r.t}`);
 }
}
assert.equal((await filas("select count(*)::int n from pg_attribute a join pg_class c on c.oid=attrelid where relnamespace='public'::regnamespace and attacl is not null"))[0].n,0,'Hay permisos por columna sin traducir');
const funciones=await filas("select proname n,pg_get_function_arguments(oid) a,has_function_privilege('anon',oid,'execute') an,has_function_privilege('authenticated',oid,'execute') us,has_function_privilege('service_role',oid,'execute') se from pg_proc where pronamespace='public'::regnamespace and prorettype<>'trigger'::regtype");
// permitir_alta_factor no existe en Postgres: solo la base nueva exige permiso para el primer factor de un administrador.
assert.deepEqual([...funciones.map(f=>f.n),'permitir_alta_factor'].sort(),Object.keys(declaradas).sort());
for(const f of funciones){
 assert.deepEqual([f.an,f.us,f.se],[false,declaradas[f.n].minimo==='usuario',true],f.n);
 assert.deepEqual(Object.entries(declaradas[f.n].args).map(([n,t])=>[n,Array.isArray(t)?t[0]:t,Array.isArray(t)]),f.a?f.a.split(', ').map(a=>{const [,n,t,d]=/^(\w+) (.*?)( DEFAULT .*)?$/.exec(a);return [n,tipos[t],Boolean(d)];}):[],f.n);
}

// 3. Mismos datos en ambas bases. Los disparadores de otras partes se apagan en las dos: aquí se comparan las consultas.
for(const f of funcionesDisparador)if(f!=='renovar_version_catalogo_publico')implementarDisparador(f,()=>{});
await db.exec(`insert into auth.users(id,email) values('${id(1)}','a@x.test'),('${id(2)}','b@x.test'),('${id(3)}','c@x.test');
insert into auth.mfa_factors(id,user_id,factor_type,status) values('${id(90)}','${id(1)}','totp','verified');
insert into auth.sessions(id,user_id,aal,factor_id) values('${id(101)}','${id(1)}','aal2','${id(90)}');
insert into public.estado_cuentas_usuario(usuario_id,estado) values('${id(3)}','bloqueado');`);
for(const t of ['pedidos_manuales','pedidos_tilopay','solicitudes_asesoria','catalogo_privado','soporte_empresas','soporte_equipos','soporte_tickets','soporte_mantenimientos'])await db.exec(`alter table public.${t} disable trigger user`);
const t0='2026-12-01T10:00:00.123456+00:00',t1='2026-12-02T10:00:00+00:00',articulos=[{id:'manual-a',cantidad:2}],contacto={nombre:'Ana',correo:'ana@x.test',modalidad:'envio',n:5,ok:true};
const semilla={
 perfiles:[{id:id(1),nombre:'Admin',rol:'administrador',activo:true},{id:id(2),nombre:'cliente',activo:true}],
 catalogo_privado:[{id:1,contenido:{productos:[{id:'manual-a'}],ajustes:{iva:13}},revision:4}],catalogo_publico:[{id:1,contenido:{productos:[]}}],
 contenido_privado:[{id:1,contenido:{a:1}}],contenido_publico:[{id:1,contenido:{a:1}}],eurocomp_privado:[{id:1,catalogo:{articulos:[]}}],
 favoritos:[{usuario_id:id(1),producto_id:'manual-uno',creado_en:t0},{usuario_id:id(2),producto_id:'manual-dos',creado_en:t0}],
 perfiles_compra_clientes:[{usuario_id:id(1),datos:{x:1}},{usuario_id:id(3),datos:{x:3}}],
 referencias_pedido:[1,2,3,4,5].map(n=>({operacion_id:id(200+n),numero:n})),
 solicitudes_asesoria:[{id:id(201),idioma:'es',articulos,token:'tok1',vence_en:'2026-12-30T00:00:00Z',estado:'aprobada',referencia_numero:1,creado_en:t0,contacto},{id:id(202),idioma:'en',articulos,estado:'cancelada',referencia_numero:2,creado_en:t1},{id:id(203),idioma:'es',articulos,referencia_numero:3,origen:'tienda',creado_en:t1}],
 pedidos_manuales:[{id:id(301),metodo:'sinpe',total_productos:1000.5,total_cobrar:1500,costo_envio:499.5,cliente:contacto,articulos,referencia_numero:1,estado:'pendiente_pago',creado_en:t0},{id:id(302),metodo:'sinpe',total_productos:10,cliente:contacto,articulos,referencia_numero:4,creado_en:t1}],
 pedidos_tilopay:[{id:id(303),estado:'pagado',entorno:'produccion',total:2500.25,cliente:contacto,articulos,referencia_numero:5,creado_en:t0,conciliacion_proxima_en:t0},{id:id(304),estado:'iniciado',entorno:'pruebas',total:7,cliente:{...contacto,correo:'otro@x.test'},articulos,referencia_numero:2,creado_en:t1,conciliacion_proxima_en:t0}],
 correos_pago_tarjeta:[{pedido_id:id(303),destinatario:'cliente',actualizado_en:t0}],
 contactos_comerciales:[{id:id(401),referencia:'ref-1',fecha:'2026-12-01',canal:'whatsapp',fuente:'sitio',etapa:'recibido',actualizado_en:t0}],
 solicitudes_empresas:[{id:id(501),idioma:'es',plan:1,datos:{x:1},clave_solicitud:id(502),creado_en:t0,proximo_en:t0,reservado_en:t0,estado:'notificando'}],
 medicion_operaciones:[{clave:'a'.repeat(43),tipo:'asesoria',operacion:id(201),excluir:false,idioma:'es',contexto:{vence:1},creado_en:t0}],
 publicidad_revocaciones:[{id:id(601),vence_en:t0}],
 soporte_empresas:[1,2,3].map(n=>({id:id(700+n),razon_social:['beta','Alfa','Gama 100%'][n-1],identificacion:`cedula-${n}`,actualizado_en:t0,creado_en:t0,archivado:n===3})),
 soporte_equipos:[{id:id(711),nombre:'Servidor',tipo:'Servidor',numero_serie:'S1',estado:'operativo',empresa_id:id(701),actualizado_en:t0,creado_en:t0}],
 soporte_tickets:[{id:id(721),asunto:'No enciende',descripcion:'Sin energía',prioridad:'alta',estado:'pendiente',empresa_id:id(701),equipo_id:id(711),tecnico_id:id(1),actualizado_en:t0,creado_en:t0}],
 soporte_adjuntos:[{id:id(731),ticket_id:id(721),ruta:'r/a.png',nombre:'a.png',tipo:'image/png',bytes:200,creado_en:t0}],
 soporte_historial:[{entidad:'tickets',registro_id:id(721),accion:'creado',version:1,actor:id(1),fecha:t0}]
};
const interno={sql:local.base.sql,identidad:servicio,ahora:()=>new Date()};
for(const [tabla,registros] of Object.entries(semilla))for(const r of registros){
 const c=Object.keys(r);
 await db.query(`insert into public.${tabla}(${c}) select ${c} from jsonb_populate_record(null::public.${tabla},$1)`,[r]);
 insertar(interno,tabla,r);
}
// 4. Cada caso corre en las dos bases y debe dar el mismo resultado, conteo y código de error.
const transportes=[transportePostgres(db),local];
const fecha=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?\+00:00$/;
const igualar=v=>{
 if(typeof v==='string'&&fecha.test(v)){const pasado=Date.now()-Date.parse(v);return Math.abs(pasado)<600000?'<ahora>':Math.abs(pasado+31*864e5)<600000?'<ahora+31>':normalizarFecha(v);}
 if(Array.isArray(v))return v.map(igualar);
 return v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,k==='version'&&typeof x==='string'?'<version>':igualar(x)])):v;
};
let total=0;
async function comparar(nombre,identidad,armar,esperado){
 const r=[];for(const t of transportes)r.push(await armar(crearClienteDatos(t,identidad)));
 const [a,b]=r.map(x=>({data:igualar(x.data),count:x.count??null,code:x.error?.code??null,restriccion:/constraint "(\w+)"/.exec(x.error?.message??'')?.[1]??null}));
 assert.deepEqual(b,a,`${nombre}: ${r.map(x=>x.error?.message).join(' | ')}`);
 if(esperado!==undefined)assert.equal(b.code,esperado,nombre);
 total++;return r[1];
}
// Lecturas de cada página, con todas las identidades.
const lecturas={
 perfilPropio:c=>c.from('perfiles').select('rol,activo').eq('id',id(2)).maybeSingle(),
 perfilAjeno:c=>c.from('perfiles').select('*').order('nombre'),
 tecnicos:c=>c.from('perfiles').select('id,nombre').eq('rol','administrador').eq('activo',true).order('nombre').limit(500),
 catalogoPrivado:c=>c.from('catalogo_privado').select('contenido,revision').eq('id',1).single(),
 catalogoRevision:c=>c.from('catalogo_privado').select('revision').eq('id',1).maybeSingle(),
 catalogoPublico:c=>c.from('catalogo_publico').select('contenido').eq('id',1).maybeSingle(),
 contenido:c=>c.from('contenido_publico').select('contenido').eq('id',1).maybeSingle(),
 contenidoPrivado:c=>c.from('contenido_privado').select('contenido,revision').eq('id',1).maybeSingle(),
 eurocomp:c=>c.from('eurocomp_privado').select('*'),
 favoritos:c=>c.from('favoritos').select('producto_id').order('producto_id'),
 perfilCompra:c=>c.from('perfiles_compra_clientes').select('datos'),
 empresas:c=>c.from('solicitudes_empresas').select('*'),
 asesorias:c=>c.from('solicitudes_asesoria').select('*').is('eliminado_en',null).neq('origen','tienda').neq('estado','solicitada').order('creado_en',{ascending:false}).limit(50),
 asesoriaToken:c=>c.from('solicitudes_asesoria').select('*').eq('id',id(201)).eq('token','tok1').maybeSingle(),
 pedidos:c=>c.from('pedidos_manuales').select('id,referencia_numero,creado_en,estado,estado_entrega,archivado_en,archivado_motivo,inventario_alerta,metodo,total_productos,costo_envio,total_cobrar,cliente,articulos,comprobante_path,correo_cliente_en,correo_pago_en').order('creado_en',{ascending:false}).limit(50),
 tarjetas:c=>c.from('pedidos_tilopay').select('id,referencia_numero,creado_en,estado,entorno,total,cliente,articulos,resultado_tilopay,aviso_intento_estado').order('creado_en',{ascending:false}).limit(50),
 porCorreo:c=>c.from('pedidos_tilopay').select('id,correo:cliente->>correo,cliente->n,cliente->>ok').eq('cliente->>correo','ana@x.test'),
 porNumeroJson:c=>c.from('pedidos_tilopay').select('id').eq('cliente->>n','5').eq('cliente->>ok','true').order('id'),
 conteo:c=>c.from('pedidos_manuales').select('id',{count:'exact',head:true}).is('archivado_en',null).in('estado',['comprobante_recibido','revision']),
 conteoTarjeta:c=>c.from('pedidos_tilopay').select('id',{count:'exact',head:true}).is('archivado_en',null).eq('entorno','produccion'),
 tickets:c=>c.from('soporte_tickets').select('*',{count:'exact'}).eq('archivado',false).order('actualizado_en',{ascending:false}).order('id').range(0,24).ilike('asunto','%NO enc%'),
 empresasSoporte:c=>c.from('soporte_empresas').select('id,razon_social').eq('archivado',false).order('id').limit(500),
 historial:c=>c.from('soporte_historial').select('id,entidad,registro_id,accion,fecha,actor').in('registro_id',[id(721)]).order('fecha',{ascending:false}).limit(100),
 adjuntos:c=>c.from('soporte_adjuntos').select('ruta,nombre,tipo').eq('id',id(731)).maybeSingle(),
 contactos:c=>c.from('contactos_comerciales').select('*').gte('fecha','0001-01-01').lte('fecha','2026-12-29').order('fecha',{ascending:false}).order('id').limit(501),
 solicitudesPendientes:c=>c.from('solicitudes_empresas').select('id').in('estado',['recibida','notificando']).lt('intentos',5).lte('proximo_en',new Date().toISOString()).order('creado_en').limit(4),
 reservado:c=>c.from('solicitudes_empresas').select('id').eq('reservado_en',t0),
 medicion:c=>c.from('medicion_operaciones').select('tipo,operacion,idioma,contexto,excluir').in('tipo',['asesoria','empresa']).eq('conversion_registrada',false).eq('excluir',false).gt('creado_en','2026-11-01T00:00:00Z').order('creado_en').limit(8),
 revocacion:c=>c.from('publicidad_revocaciones').select('id').eq('id',id(601)).maybeSingle(),
 correos:c=>c.from('correos_pago_tarjeta').select('pedido_id').eq('estado','pendiente').limit(20),
 referencias:c=>c.from('referencias_pedido').select('*').order('numero'),
 usuarios:c=>c.from('estado_cuentas_usuario').select('*').eq('usuario_id',id(9))
};
for(const [quien,identidad] of Object.entries(identidades))for(const [nombre,armar] of Object.entries(lecturas))await comparar(`${nombre} como ${quien}`,identidad,armar);
// Formas de consulta: nulos, negaciones, or, orden, páginas y errores.
const formas={
 noNulo:c=>c.from('solicitudes_asesoria').select('id').not('token','is',null),
 noEn:c=>c.from('solicitudes_asesoria').select('id').not('estado','in',['cancelada']).order('id'),
 enVacio:c=>c.from('solicitudes_asesoria').select('id').in('estado',[]),
 noEnVacio:c=>c.from('solicitudes_asesoria').select('id').not('token','in',[]).order('id'),
 distintoConNulos:c=>c.from('solicitudes_asesoria').select('id').neq('token','x'),
 noIlike:c=>c.from('solicitudes_asesoria').select('id').not('token','ilike','%zz%'),
 comodines:c=>c.from('soporte_empresas').select('id').like('razon_social','_ama 100\\%'),
 sinCoincidencia:c=>c.from('soporte_empresas').select('id').like('razon_social','gama%'),
 ascendente:c=>c.from('solicitudes_asesoria').select('id').order('token').order('id'),
 descendente:c=>c.from('solicitudes_asesoria').select('id').order('vence_en',{ascending:false}).order('id'),
 nulosAlInicio:c=>c.from('solicitudes_asesoria').select('id').order('vence_en',{nullsFirst:true}).order('id'),
 o:c=>c.from('solicitudes_asesoria').select('id').or('estado.eq.cancelada,token.not.is.null').order('id'),
 paginas:c=>c.from('soporte_empresas').select('id',{count:'exact'}).order('id').range(1,1),
 verdadero:c=>c.from('soporte_empresas').select('id').is('archivado',true),
 jsonIgual:c=>c.from('pedidos_manuales').select('id').eq('articulos',JSON.stringify(articulos)).order('id'),
 fechaZona:c=>c.from('contactos_comerciales').select('id').eq('actualizado_en','2026-12-01T04:00:00.123456-06:00'),
 varias:c=>c.from('soporte_empresas').select('id').maybeSingle(),
 ninguna:c=>c.from('soporte_empresas').select('id').eq('id',id(9)).single(),
 columnaAjena:c=>c.from('perfiles').select('clave'),
 filtroAjeno:c=>c.from('perfiles').select('id').eq('clave','x'),
 uuidMalo:c=>c.from('perfiles').select('id').eq('id','no'),
 fechaMala:c=>c.from('contactos_comerciales').select('id').eq('fecha','ayer'),
 enteroMalo:c=>c.from('soporte_tickets').select('id').eq('version','1.5')
};
for(const [nombre,armar] of Object.entries(formas))await comparar(nombre,servicio,armar);

// Escrituras de la app, en orden: el estado evoluciona igual en ambas bases.
const ahora='2026-12-05T12:00:00.500Z',pedido=n=>({id:id(n),entorno:'pruebas',estado:'pendiente_pago',metodo:'sinpe',total_productos:10.005,costo_envio:0,total_cobrar:'10.01',cliente:contacto,articulos,referencia_numero:3});
const w=async(nombre,quien,armar,codigo=null)=>comparar(`${nombre} como ${quien}`,identidades[quien],armar,codigo);
await w('alta asesoría','servicio',c=>c.from('solicitudes_asesoria').insert({id:id(204),idioma:'es',articulos,referencia_numero:4,numero:77}).select('*').single());
await w('cambiar asesoría','servicio',c=>c.from('solicitudes_asesoria').update({estado:'procesando'}).eq('id',id(201)).eq('estado','aprobada').eq('token','tok1').gt('vence_en','2026-12-05T00:00:00Z').select('*').maybeSingle());
await w('cambiar asesoría repetida','servicio',c=>c.from('solicitudes_asesoria').update({estado:'procesando'}).eq('id',id(201)).eq('estado','aprobada').select('*').maybeSingle());
await w('archivar asesoría','servicio',c=>c.from('solicitudes_asesoria').update({archivado_en:ahora,archivado_motivo:'prueba'}).eq('id',id(202)).is('eliminado_en',null).is('archivado_en',null).in('estado',['utilizada','cancelada']).select('id').maybeSingle());
await w('pedido manual','servicio',c=>c.from('pedidos_manuales').insert(pedido(310)).select('referencia_numero,total_productos,total_cobrar').single());
await w('pedido repetido','servicio',c=>c.from('pedidos_manuales').insert(pedido(310)),'23505');
await w('pedido sin referencia','servicio',c=>c.from('pedidos_manuales').insert({...pedido(311),referencia_numero:99}),'23503');
await w('pedido de usuario inexistente','servicio',c=>c.from('pedidos_manuales').insert({...pedido(311),cliente_usuario_id:id(9)}),'23503');
await w('comprobante','servicio',c=>c.from('pedidos_manuales').update({comprobante_path:'a/b.png',comprobante_en:ahora,estado:'comprobante_recibido'}).eq('id',id(301)).eq('estado','pendiente_pago').is('comprobante_path',null).select('id').maybeSingle());
await w('estado inválido','servicio',c=>c.from('pedidos_manuales').update({estado:'otro'}).eq('id',id(301)),'23514');
await w('alerta','servicio',c=>c.from('pedidos_tilopay').update({inventario_alerta:false}).eq('id',id(303)).eq('estado','pagado').select('id,inventario_alerta'));
await w('correo ignorado','servicio',c=>c.from('correos_pago_tarjeta').upsert({pedido_id:id(303),destinatario:'cliente'},{onConflict:'pedido_id,destinatario',ignoreDuplicates:true}));
await w('correo reservado','servicio',c=>c.from('correos_pago_tarjeta').update({estado:'enviando',actualizado_en:ahora,intentos:1}).eq('pedido_id',id(303)).eq('destinatario','cliente').eq('actualizado_en',t0).select('pedido_id'));
await w('correo comprobado','servicio',c=>c.from('correos_pago_tarjeta').select('*').eq('actualizado_en',ahora));
await w('contacto nuevo','servicio',c=>c.from('contactos_comerciales').insert({id:id(402),referencia:'ref-2',fecha:'2026-12-02',canal:'correo',fuente:'otro',etapa:'recibido'}).select('id'));
await w('contacto duplicado','servicio',c=>c.from('contactos_comerciales').insert({id:id(403),referencia:'ref-2',fecha:'2026-12-02',canal:'correo',fuente:'otro',etapa:'recibido'}).select('id'),'23505');
await w('contacto en conflicto','servicio',c=>c.from('contactos_comerciales').update({etapa:'cerrado',revision:2}).eq('id',id(401)).eq('revision',9).select('id'));
await w('empresa ignorada','servicio',c=>c.from('solicitudes_empresas').upsert({id:id(503),clave_solicitud:id(502),idioma:'es',plan:1,datos:{}},{onConflict:'clave_solicitud',ignoreDuplicates:true}));
await w('conflicto sin índice','servicio',c=>c.from('solicitudes_empresas').upsert({id:id(503),clave_solicitud:id(502),idioma:'es',plan:1,datos:{}},{onConflict:'plan',ignoreDuplicates:true}),'42P10');
await w('catálogo público','servicio',c=>c.from('catalogo_publico').upsert({id:1,contenido:{productos:[{id:'z'}]}}));
await w('catálogo público guardado','anon',c=>c.from('catalogo_publico').select('*').eq('id',1).single());
await w('medición','servicio',c=>c.from('medicion_operaciones').upsert({clave:'b'.repeat(43),tipo:'empresa',operacion:id(501),excluir:false,contexto:null,idioma:'es'},{onConflict:'tipo,operacion',ignoreDuplicates:true}));
await w('medición guardada','servicio',c=>c.from('medicion_operaciones').select('*').order('clave'));
await w('identidad ajena','servicio',c=>c.from('gestiones_usuarios').insert({id:5,usuario_id:id(1),actor_id:id(1),accion:'rol'}),'428C9');
await w('referencia directa','servicio',c=>c.from('referencias_pedido').insert({operacion_id:id(999)}),'42501');
// Diferencia aceptada: Postgres pierde los números de un intento fallido y aquí se deshacen; ninguno llegó a verse.
await w('lote desigual','servicio',c=>c.from('soporte_empresas').insert([{razon_social:'Lote uno',identificacion:'l-1',telefono:'1'},{razon_social:'Lote dos',identificacion:'l-2'}]),'23502');
await w('lote','servicio',c=>c.from('soporte_empresas').insert([{id:id(705),razon_social:'Lote uno',identificacion:'l-1'},{id:id(706),razon_social:'Lote dos',identificacion:'l-2'}]).select('id,version,telefono'));
await w('identificación repetida','servicio',c=>c.from('soporte_empresas').insert({razon_social:'Otra',identificacion:' L-1 '}),'23505');
await w('borrar con hijos','servicio',c=>c.from('soporte_empresas').delete().eq('id',id(701)),'23503');
await w('borrar','servicio',c=>c.from('soporte_empresas').delete().in('id',[id(705),id(706)]).select('id'));
// Escrituras con la sesión del usuario.
for(const quien of ['anon','cliente','bloqueado','admin1','admin']){
 const propio=identidades[quien].usuarioId??id(2),ajeno=propio===id(2)?id(1):id(2);
 await comparar(`favorito propio ${quien}`,identidades[quien],c=>c.from('favoritos').upsert(['manual-dos','manual-tres'].map(producto_id=>({usuario_id:propio,producto_id})),{onConflict:'usuario_id,producto_id',ignoreDuplicates:true}));
 await comparar(`favorito ajeno ${quien}`,identidades[quien],c=>c.from('favoritos').upsert([{usuario_id:ajeno,producto_id:'manual-x'}],{onConflict:'usuario_id,producto_id',ignoreDuplicates:true}),'42501');
 await comparar(`favorito cambiado ${quien}`,identidades[quien],c=>c.from('favoritos').update({producto_id:'manual-y'}).eq('usuario_id',propio),'42501');
 await comparar(`borrar favorito ajeno ${quien}`,identidades[quien],c=>c.from('favoritos').delete().eq('usuario_id',ajeno).eq('producto_id','manual-uno').select('producto_id'));
 await comparar(`borrar favorito propio ${quien}`,identidades[quien],c=>c.from('favoritos').delete().eq('usuario_id',propio).eq('producto_id','manual-tres').select('producto_id'));
 await comparar(`perfil de compra ${quien}`,identidades[quien],c=>c.from('perfiles_compra_clientes').upsert({usuario_id:propio,datos:{nombre:quien}},{onConflict:'usuario_id'}));
 await comparar(`perfil de compra ajeno ${quien}`,identidades[quien],c=>c.from('perfiles_compra_clientes').upsert({usuario_id:ajeno,datos:{}},{onConflict:'usuario_id'}),'42501');
 await comparar(`traspasar perfil ${quien}`,identidades[quien],c=>c.from('perfiles_compra_clientes').update({usuario_id:ajeno}).eq('usuario_id',propio));
 await comparar(`subir de rol ${quien}`,identidades[quien],c=>c.from('perfiles').update({rol:'administrador'}).eq('id',propio),'42501');
 await comparar(`escribir catálogo ${quien}`,identidades[quien],c=>c.from('catalogo_privado').update({revision:1}).eq('id',1),'42501');
 await comparar(`borrar ticket ${quien}`,identidades[quien],c=>c.from('soporte_tickets').delete().eq('id',id(721)),'42501');
 await comparar(`contacto ${quien}`,identidades[quien],c=>c.from('contactos_comerciales').insert({id:id(9)}),'42501');
}
for(const t of ['favoritos','perfiles_compra_clientes','catalogo_privado','perfiles'])await comparar(`estado final ${t}`,servicio,c=>c.from(t).select('*').order(tablas[t].clave[0]).order(tablas[t].clave.at(-1)));

// 5. Restricciones: a una fila válida de cada tabla se le cambia una columna por valores límite.
const bases={...semilla,
 estadisticas_diarias:[{fecha:'2026-12-01',tipo:'pagina',ruta:'/',dispositivo:'movil',idioma:'es'}],estadisticas_embudo:[{fecha:'2026-12-01',tipo:'x',canal:'x',medio:'x',primer_canal:'x',idioma:'es'}],
 estado_cuentas_usuario:[{usuario_id:id(2)}],gestiones_usuarios:[{usuario_id:id(1),actor_id:id(1),accion:'rol'}],medicion_hitos:[{clave:'h'}],productos_vistas_diarias:[{fecha:'2026-12-01',producto_id:'p',cantidad:1}],
 eventos_analitica:[{id:id(800),sesion:id(801),tipo:'pagina',ruta:'/tienda',detalle:'',dispositivo:'movil',idioma:'es',campana:''}],
 publicidad_cola:[{id:'c'.repeat(43),contexto:id(1),evento:'PageView',ruta:'/',vence_en:t0,producto:'a',valor:1,fbp:'fb.1.1234567890.1',codigo:'x'}],
 reservas_inventario_manual:[{fuente:'manual',pedido:id(1),producto:'p',cantidad:1,estado:'reservado'}],
 soporte_mantenimientos:[{equipo_id:id(711),ticket_id:id(721),tecnico_id:id(1),tipo:'preventivo',fecha:'2026-12-01',descripcion:'Limpieza',completado:true}],
 visitantes_actividad:[{visitante:id(850),dispositivo:'movil',idioma:'es'}],visitantes_cuentas:[{visitante:id(850),usuario:id(1)}]};
assert.deepEqual(Object.keys(bases).sort(),Object.keys(tablas).sort());
const texto=['',' ','a','ab','  ab  ','abc','ABC','es','otro','a b','á','😀','x\ny','a\n',"o'o"].concat([20,21,30,31,40,41,43,50,51,52,53,60,61,80,81,100,101,150,151,180,181,200,201,254,255,1000,1001,2000,2001].map(n=>'a'.repeat(n)),['manual-abc','manual-ABC','software-intcomex-se027mse92','eurocomp-1','/tienda/a','/tienda/','/admin','fb.1.1.1','fb.1.1234567890.x','12','true']);
const candidatos={texto,rol:['administrador','otro',''],uuid:[id(9),'x',id(9).toUpperCase()],entero:[0,-1,1,2,3,99,100,5242880,5242881,2147483648,'5','x',1.5],grande:[0,-1,1,'7'],numerico:[0,-1,0.001,1e8,100000001,'x'],dinero:[0,-1,0.004,0.005,1.005,9999999999.99,9999999999.995,'x'],booleano:[true,false,'true','x'],json:[{},[],1,'x',{a:'b'.repeat(9980)},{a:'b'.repeat(10000)}],fecha:['2026-12-01','2026-02-30','x','2026-12-01T00:00:00-06'],dia:['1999-12-31','2000-01-01','2100-12-31','2101-01-01','2026-13-01','x']};
let variantes=0;
const deshacer=async(tabla,fila)=>{
 const a=await db.transaction(async tx=>{let r;try{const c=Object.keys(fila);r={data:JSON.parse((await (c.length?tx.query(`insert into public.${tabla}(${c}) select ${c} from json_populate_record(null::public.${tabla},$1) returning to_json(${tabla})::text j`,[JSON.stringify(fila)]):tx.query(`insert into public.${tabla} default values returning to_json(${tabla})::text j`))).rows[0].j)};}catch(e){r={code:e.code,restriccion:e.constraint??null};}await tx.rollback();return r;});
 let b;try{local.base.transaccion(()=>{const f=insertar(interno,tabla,fila);throw {listo:{...f}};});}catch(e){if(e.listo)b={data:e.listo};else{assert.ok(e.code,`${tabla}: ${e.stack}`);b={code:e.code,restriccion:/constraint "(\w+)"/.exec(e.message)?.[1]??null};}}
 return [a,b];
};
await db.exec('truncate public.perfiles_compra_clientes');local.base.sql.exec('delete from perfiles_compra_clientes');
for(const [tabla,[base]] of Object.entries(bases)){
 // Sin choques de clave: la fila base se ajusta a una que no exista.
 const nueva={...base};
 for(const [c,valor] of Object.entries({id:tablas[tabla].columnas.id?.tipo==='uuid'?id(900):undefined,token:tabla==='eurocomp_privado'?undefined:'tok9',clave:'z'.repeat(43),referencia:'ref-9',clave_solicitud:id(901),identificacion:'zz-9',numero_serie:'zz-9',ruta:tabla==='soporte_adjuntos'?'r/z.png':undefined,operacion:id(902),operacion_id:id(903),numero:tabla==='referencias_pedido'?900:undefined,producto_id:tabla==='favoritos'?'manual-z':undefined}))if(valor!==undefined&&c in nueva)nueva[c]=valor;
 if(tabla==='perfiles')nueva.id=id(3);if(tabla==='estado_cuentas_usuario')nueva.usuario_id=id(2);if(tabla==='correos_pago_tarjeta')nueva.destinatario='equipo';
 const unica=nueva.id===1&&['catalogo_privado','catalogo_publico','contenido_privado','contenido_publico','eurocomp_privado'].includes(tabla);
 for(const [columna,c] of Object.entries(tablas[tabla].columnas)){
  if(c.siempre||columna==='fbc')continue;
  for(const valor of [undefined,null,...candidatos[c.tipo]]){
   const fila={...nueva,[columna]:valor};if(valor===undefined)delete fila[columna];
   const [a,b]=await deshacer(tabla,fila);variantes++;
   const uuids=x=>x&&igualar(Object.fromEntries(Object.entries(x).filter(([k])=>!tablas[tabla].columnas[k].secuencia&&!(k==='id'&&fila.id===undefined)&&!(k==='fecha'&&tabla==='medicion_hitos'))));
   assert.deepEqual({...b,data:uuids(b.data)},{...a,data:uuids(a.data)},`${tabla}.${columna}=${JSON.stringify(valor)?.slice(0,60)}`);
   if(unica&&columna==='id')break;
  }
 }
}
// Diferencia a propósito: la expresión de fbc pide {1,300} y Postgres admite hasta 255, así que hoy rechaza todo fbc. Aquí funciona como se escribió.
const conFbc={...bases.publicidad_cola[0],id:'d'.repeat(43),fbc:'fb.1.1234567890.abc'},[pgFbc,localFbc]=await deshacer('publicidad_cola',conFbc);
assert.equal(pgFbc.code,'2201B');assert.equal(localFbc.data.fbc,conFbc.fbc);assert.equal((await deshacer('publicidad_cola',{...conFbc,fbc:'x'}))[1].code,'23514');
local.cerrar();await db.close();
console.log(`Consultas: ${total} casos y ${variantes} variantes de restricciones iguales en Postgres y SQLite; esquema, GRANT y firmas de ${funciones.length} funciones coinciden.`);
