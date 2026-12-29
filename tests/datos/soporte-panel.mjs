// Soporte técnico: guardar, archivar, adjuntos, resumen y reglas que eran triggers.
import assert from 'node:assert/strict';
import '../../datos/funciones/estadisticas.ts';
import {registrarArchivosSoporte} from '../../datos/funciones/soporte.ts';
import {alBorrarUsuario} from '../../datos/escritura.ts';
import {abrirPar,id,ADMIN,CLIENTE} from './medicion-comun.mjs';

// Mismos identificadores en los dos lados. Los consecutivos se comparan por su orden: Postgres no recupera
// el número de un alta fallida y SQLite sí, porque la transacción deshace también la secuencia.
let generados=0;crypto.randomUUID=()=>id(900000+ ++generados);
const par=await abrirPar({reemplazos:[['gen_random_uuid()','public.uuid_prueba()']]});
const TECNICO=id(20),INACTIVO=id(21),COMERCIAL=id(22);
const TABLAS=['soporte_empresas','soporte_equipos','soporte_tickets','soporte_mantenimientos','soporte_adjuntos','soporte_historial'];
await par.usuario(ADMIN,{email:'admin@sg.test',perfil:{nombre:'Admin',rol:'administrador',activo:true}});
await par.usuario(CLIENTE,{email:'c@x.test'});
await par.usuario(TECNICO,{email:'t@sg.test',perfil:{nombre:'Técnico',rol:'administrador',activo:true}});
await par.usuario(INACTIVO,{email:'i@sg.test',perfil:{nombre:'Inactivo',rol:'administrador',activo:false}});
await par.usuario(COMERCIAL,{email:'m@sg.test',perfil:{nombre:'Comercial',rol:'comercial',activo:true}});

async function estado(etiqueta){
 for(const tabla of TABLAS){
  const r=await par.filas(tabla);
  const porOrden=lista=>{
   const campo=tabla==='soporte_historial'?'id':'numero';
   const orden=tabla==='soporte_adjuntos'?lista:[...lista].sort((a,b)=>a[campo]-b[campo]).map((f,i)=>({...f,[campo]:i+1}));
   return orden.map(({identificacion_clave,numero_serie_clave,...f})=>f).sort((a,b)=>String(a.id).padStart(40).localeCompare(String(b.id).padStart(40)));
  };
  assert.deepEqual(porOrden(r.lite),porOrden(r.pg),`${etiqueta} ${tabla}`);
 }
}
/** Llamada como administrador; los consecutivos no participan porque las RPC devuelven uuid o vacío. */
const admin=(nombre,args)=>par.igual('admin',nombre,args);
const guardar=(entidad,datos,registro,version_esperada)=>admin('guardar_soporte',{entidad,datos,registro,version_esperada});
const bien=async(...a)=>{const r=await guardar(...a);assert.ok(r.ok,JSON.stringify([a,r]));return r.ok;};
const falla=async(mensaje,...a)=>{const r=await guardar(...a);assert.ok(r.error,JSON.stringify(a));if(mensaje)assert.ok(r.error[1].includes(mensaje),`${mensaje}: ${r.error}`);return r;};

// Permisos.
for(const quien of ['anon','usuario','servicio'])for(const [nombre,args] of [['guardar_soporte',{entidad:'empresas',datos:{}}],['archivar_soporte',{entidad:'empresas',registro:id(1),version_esperada:1,archivar:true}],['registrar_adjunto_soporte',{ticket:id(1),ruta_archivo:'x',nombre_archivo:'x',tipo_archivo:'image/png',tamano:200}],['resumen_soporte',{}]])
 assert.equal((await par.igual(quien,nombre,args)).error[0],'42501',`${quien} ${nombre}`);

const empresa={razon_social:'Ñandú S.A.',identificacion:'3-101-ÑU',telefono:'',correo:'',direccion:''};
const E1=await bien('empresas',empresa);
await falla('soporte_empresas_identificacion_key','empresas',empresa);
await falla('soporte_empresa_identificacion_unica','empresas',{...empresa,identificacion:' 3-101-ñu '});
await falla('CONFLICTO','empresas',empresa,null,1);
await falla('VALIDACION','empresas',{razon_social:'x'});
await falla('VALIDACION','empresas',{...empresa,extra:1});
await falla('VALIDACION','otra',empresa);
await falla('VALIDACION','empresas',[]);
await falla('VALIDACION','empresas',null);
await falla('VALIDACION','empresas',{...empresa,direccion:'x'.repeat(12000)});
await falla('soporte_empresas_direccion_check','empresas',{...empresa,identificacion:'999',direccion:'x'.repeat(201)});
await falla('soporte_empresas_razon_social_check','empresas',{...empresa,identificacion:'998',razon_social:'x'});
await falla('razon_social','empresas',{...empresa,razon_social:null});
const E2=await bien('empresas',{...empresa,razon_social:'Dos',identificacion:'3-102'});
await bien('empresas',{...empresa,razon_social:'Ñandú editada'},E1,1);
await falla('CONFLICTO','empresas',empresa,E1,1);
await falla('CONFLICTO','empresas',empresa,E1,null);
await falla('CONFLICTO','empresas',empresa,id(555),1);
await estado('empresas');

const equipo={nombre:'Laptop',tipo:'portátil',marca:'',modelo:'',numero_serie:'SN-Á1',estado:'operativo',empresa_id:E1,cliente_nombre:''};
const Q1=await bien('equipos',equipo);
const Q2=await bien('equipos',{...equipo,numero_serie:'SN-2',empresa_id:null,cliente_nombre:'Persona'});
await falla('soporte_equipo_serie_unica','equipos',{...equipo,numero_serie:' sn-á1 '});
await falla('soporte_equipos_check','equipos',{...equipo,numero_serie:'SN-3',cliente_nombre:'También'});
await falla('soporte_equipos_check','equipos',{...equipo,numero_serie:'SN-3',empresa_id:null,cliente_nombre:'  '});
await falla('RELACION_INVALIDA','equipos',{...equipo,numero_serie:'SN-3',empresa_id:id(777)});
await falla('soporte_equipos_estado_check','equipos',{...equipo,numero_serie:'SN-3',estado:'roto'});
await falla('uuid','equipos',{...equipo,numero_serie:'SN-3',empresa_id:'x'});

const ticket={asunto:'No enciende',descripcion:'El equipo no enciende',categoria:'',prioridad:'alta',estado:'pendiente',solucion:'',empresa_id:E1,equipo_id:Q1,tecnico_id:TECNICO};
const T1=await bien('tickets',ticket);
const T2=await bien('tickets',{...ticket,empresa_id:null,equipo_id:Q2,tecnico_id:null,estado:'en_proceso'});
const T3=await bien('tickets',{...ticket,equipo_id:null,empresa_id:E2,tecnico_id:ADMIN});
for(const tecnico_id of [INACTIVO,COMERCIAL,CLIENTE,id(888)])await falla('RELACION_INVALIDA','tickets',{...ticket,tecnico_id});
await falla('RELACION_INVALIDA','tickets',{...ticket,empresa_id:E2});
await falla('RELACION_INVALIDA','tickets',{...ticket,equipo_id:Q2});
await falla('soporte_tickets_check','tickets',{...ticket,estado:'resuelto',solucion:' ok '});
await falla('soporte_tickets_prioridad_check','tickets',{...ticket,prioridad:'urgente'});
await bien('tickets',{...ticket,estado:'resuelto',solucion:'Se cambió la fuente'},T1,1);
await estado('tickets');

const mant={equipo_id:Q1,ticket_id:T1,tecnico_id:TECNICO,tipo:'preventivo',fecha:'2026-12-29',descripcion:'Limpieza general',observaciones:'',completado:false};
const M1=await bien('mantenimientos',mant);
const M2=await bien('mantenimientos',{...mant,ticket_id:null,completado:'true',fecha:'2000-01-01'});
const M3=await bien('mantenimientos',{...mant,ticket_id:null,completado:0});
await falla('RELACION_INVALIDA','mantenimientos',{...mant,ticket_id:T2});
await falla('RELACION_INVALIDA','mantenimientos',{...mant,equipo_id:id(777),ticket_id:null});
await falla('soporte_mantenimientos_fecha_check','mantenimientos',{...mant,fecha:'1999-12-31'});
await falla('soporte_mantenimientos_tipo_check','mantenimientos',{...mant,tipo:'otro'});
await falla('boolean','mantenimientos',{...mant,completado:'quizá'});
await falla('out of range','mantenimientos',{...mant,fecha:'2026-02-30'});
await falla('completado','mantenimientos',{...mant,completado:null});
await estado('mantenimientos');

// Archivar y restaurar; las relaciones sin cambios no se vuelven a validar.
const archivar=(entidad,registro,version_esperada,valor)=>admin('archivar_soporte',{entidad,registro,version_esperada,archivar:valor});
assert.ok((await archivar('empresas',E1,1,true)).error);
assert.ok('ok' in await archivar('empresas',E1,2,true));
assert.deepEqual((await archivar('empresas',E1,3,true)).error,['P0001','CONFLICTO']);
await archivar('otra',E1,3,false);await archivar(null,E1,3,false);await archivar('empresas',E1,3,null);await archivar('empresas',null,3,false);
await bien('equipos',{...equipo,nombre:'Renombrado'},Q1,1);
await falla('RELACION_INVALIDA','equipos',{...equipo,numero_serie:'SN-9'});
await falla('CONFLICTO','empresas',empresa,E1,3);
await archivar('equipos',Q1,2,true);
await bien('mantenimientos',{...mant,observaciones:'sin cambiar relaciones'},M1,1);
await falla('RELACION_INVALIDA','mantenimientos',{...mant,ticket_id:null});
await bien('mantenimientos',{...mant,ticket_id:null},M2,1);
await archivar('equipos',Q1,3,false);
await archivar('mantenimientos',M3,1,true);
await estado('archivo');

// Adjuntos: en Postgres el objeto está en storage.objects; aquí lo confirma quien lleve los archivos.
const ruta=(t,n,ext='png')=>`${t}/${id(n)}.${ext}`;
const adjuntar=(t,r,extra={})=>admin('registrar_adjunto_soporte',{ticket:t,ruta_archivo:r,nombre_archivo:'foto.png',tipo_archivo:'image/png',tamano:200,...extra});
// Sin registro de archivos, BaseSG niega.
const sinRegistro=await par.llamar('admin','registrar_adjunto_soporte',{ticket:T2,ruta_archivo:ruta(T2,99),nombre_archivo:'a',tipo_archivo:'image/png',tamano:200});
assert.deepEqual(sinRegistro.lite.error,['P0001','RELACION_INVALIDA']);assert.deepEqual(sinRegistro.pg,sinRegistro.lite);
const objetos=new Set();
registrarArchivosSoporte((_,bucket,r)=>objetos.has(`${bucket}/${r}`));
const subir=async r=>{objetos.add(`soporte-privado/${r}`);await par.pg.query("insert into storage.objects(bucket_id,name) values('soporte-privado',$1)",[r]);};
for(let n=1;n<=11;n++)await subir(ruta(T2,n));
await subir(ruta(T1,1,'gif'));await subir(ruta(T1,2));
await adjuntar(T1,ruta(T1,1,'gif'));await adjuntar(T1,ruta(T2,1));await adjuntar(T1,ruta(T1,50));await adjuntar(T1,null);await adjuntar(null,ruta(T1,2));await adjuntar(id(777),ruta(T1,2));
for(const extra of [{tamano:99},{tamano:5242881},{tipo_archivo:'image/gif'},{nombre_archivo:''},{nombre_archivo:null}])assert.ok((await adjuntar(T2,ruta(T2,1),extra)).error);
assert.ok((await adjuntar(T2,ruta(T2,1))).ok);
assert.equal((await adjuntar(T2,ruta(T2,1))).error[0],'23505');
for(let n=2;n<=10;n++)assert.ok((await adjuntar(T2,ruta(T2,n))).ok);
assert.deepEqual((await adjuntar(T2,ruta(T2,11))).error,['P0001','LIMITE_ADJUNTOS']);
await archivar('tickets',T3,1,true);
assert.deepEqual((await adjuntar(T3,ruta(T3,1))).error,['P0001','RELACION_INVALIDA']);
await estado('adjuntos');

// Resumen: seis meses de Costa Rica, incluido el cambio de mes a las 06:00 UTC.
let n=0;
for(const creado of ['2026-07-01T05:59:59.999999+00:00','2026-07-01T06:00:00.000000+00:00','2026-08-15T12:00:00.000000+00:00','2026-12-01T05:59:59.000000+00:00','2026-12-01T06:00:00.000000+00:00','2027-01-01T05:00:00.000000+00:00','2027-01-01T06:00:00.000000+00:00'])
 await par.sembrar('soporte_tickets',{id:id(8000+ ++n),asunto:'Sembrado',descripcion:'Sembrado para el resumen',prioridad:'baja',estado:'pendiente',creado_en:creado,actualizado_en:creado});
for(const momento of ['2026-12-29T18:00:00Z','2027-01-01T05:59:59Z','2027-01-01T06:00:00Z','2027-03-31T12:00:00Z']){
 await par.reloj(momento);
 const r=await admin('resumen_soporte',{});
 assert.equal(r.ok.meses.length,6);
}
registrarArchivosSoporte(()=>false);

// Borrar al técnico deja nulos y queda en el historial.
await par.pg.query("select set_config('request.jwt.claim.sub','',false)");par.ctx.identidad={rol:'servicio'};
await par.pg.query('delete from auth.users where id=$1',[TECNICO]);
par.base.transaccion(()=>{alBorrarUsuario(par.ctx,TECNICO);par.base.sql.exec('delete from auth_users where id=?',TECNICO);});
for(const tabla of ['soporte_tickets','soporte_mantenimientos','soporte_historial']){
 const r=await par.filas(tabla),clave=lista=>lista.map(f=>`${f.id??''}|${f.tecnico_id??''}|${f.registro_id??''}|${f.accion??''}|${f.version}|${f.actor??''}`);
 if(tabla!=='soporte_historial')assert.deepEqual(clave(r.lite).sort(),clave(r.pg).sort(),`borrado ${tabla}`);
 else assert.deepEqual(clave(r.lite).map(x=>x.slice(x.indexOf('|'))).sort(),clave(r.pg).map(x=>x.slice(x.indexOf('|'))).sort(),'borrado historial');
}
await par.cerrar();
console.log('Soporte: permisos, versiones, relaciones, adjuntos, historial y resumen coinciden con Postgres.');
