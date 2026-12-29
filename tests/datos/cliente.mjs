// Cliente y motor sobre la variante local: transacción por llamada, errores internos ocultos, cortes y orden de texto.
import assert from 'node:assert/strict';
import {crearClienteDatos} from '../../src/lib/datos/cliente.ts';
import {transporteLocal} from '../../src/lib/datos/local.ts';
import {registrarCuentas} from '../../datos/enganche.ts';
import {definirFuncion} from '../../datos/funciones/index.ts';
import {insertar} from '../../datos/escritura.ts';
import {ErrorDatos} from '../../datos/tipos.ts';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const local=transporteLocal(),servicio=crearClienteDatos(local,{rol:'servicio'}),anon=crearClienteDatos(local,{rol:'anon'});
registrarCuentas({existeUsuario:()=>true,cuentaHabilitada:()=>true,esAdministradorIdentificado:()=>true,esAdministradorActivo:c=>c.identidad.aal==='aal2',correoConfirmado:()=>null});
const revocaciones=()=>servicio.from('publicidad_revocaciones').select('id',{count:'exact',head:true}).then(r=>r.count);

// single deshace la escritura; maybeSingle con cero filas no es error.
const alta=await servicio.from('publicidad_revocaciones').insert([{id:id(1)},{id:id(2)}]).select('id').single();
assert.equal(alta.error.code,'PGRST116');assert.equal(alta.status,406);assert.equal(await revocaciones(),0);
assert.deepEqual(await servicio.from('publicidad_revocaciones').select('id').maybeSingle(),{data:null,error:null,count:null,status:200,statusText:''});
// Un lote falla completo.
assert.equal((await servicio.from('publicidad_revocaciones').insert([{id:id(1)},{id:id(1)}])).error.code,'23505');assert.equal(await revocaciones(),0);
// Sin filtro no se toca una tabla entera; ni siquiera con un objeto vacío o un undefined que JSON elimina.
for(const r of [servicio.from('perfiles').delete(),servicio.from('perfiles').update({nombre:'x'})])assert.equal((await r).error.code,'21000');

// Funciones: permiso, firma, transacción y errores.
let fallar=null;
definirFuncion('registrar_evento',(ctx,{evento})=>{insertar(ctx,'publicidad_revocaciones',{id:evento.id});if(fallar)throw fallar;});
definirFuncion('guardar_soporte',(_,args)=>args);
assert.equal((await servicio.rpc('registrar_evento',{evento:{id:id(5)}})).data,null);assert.equal(await revocaciones(),1);
fallar=new ErrorDatos('P0001','CONFLICTO');
const conflicto=await servicio.rpc('registrar_evento',{evento:{id:id(6)}});assert.deepEqual([conflicto.error.message,conflicto.status],['CONFLICTO',400]);assert.equal(await revocaciones(),1);
const registro=console.error,lineas=[];console.error=(...x)=>lineas.push(x.join(' '));
fallar=new Error('dato-privado');const interno=await servicio.rpc('registrar_evento',{evento:{id:id(6)}});console.error=registro;
assert.deepEqual([interno.error.code,interno.error.message,interno.status],['INTERNO','ERROR_INTERNO',500]);assert.equal(lineas.length,1);assert.ok(!lineas[0].includes('dato-privado'));
assert.deepEqual([(await anon.rpc('registrar_evento',{evento:{}})).error.code,(await anon.rpc('registrar_evento',{evento:{}})).status],['42501',401]);
assert.equal((await servicio.rpc('registrar_evento',{otro:1})).error.code,'PGRST202');assert.equal((await servicio.rpc('no_existe')).error.code,'PGRST202');
assert.equal((await servicio.rpc('constructor')).error.code,'PGRST202');
assert.deepEqual((await servicio.rpc('guardar_soporte',{entidad:'x',datos:{a:new Date(0)}})).data,{entidad:'x',datos:{a:'1970-01-01T00:00:00.000Z'},registro:null,version_esperada:0});
assert.equal((await servicio.rpc('guardar_soporte',{entidad:'x',datos:{},registro:'no'})).error.code,'22P02');

// Identidad fabricada, tablas internas y nombres con SQL.
for(const identidad of [null,{rol:'postgres'},{rol:'usuario',usuarioId:"' or 1=1",sesionId:'x',aal:'aal2'},{rol:'usuario',usuarioId:id(1),sesionId:'x',aal:'aal3'}])assert.equal((await crearClienteDatos(local,()=>identidad).from('perfiles').select('*')).error.code,'PGRST301');
for(const tabla of ['_sg_partes','_sg_migraciones','sqlite_master','perfiles;drop table perfiles','__proto__','constructor'])assert.equal((await servicio.from(tabla).select('*')).error.code,'PGRST205');
for(const c of ['id;--','id from perfiles','(select 1)','rowid','_rowid','__proto__'])assert.ok((await servicio.from('perfiles').select(c)).error,c);
assert.ok((await servicio.from('perfiles').select('id').eq('id=id or 1',1)).error);assert.ok((await servicio.from('perfiles').select('id').order('id;drop')).error);
assert.ok((await servicio.from('perfiles').select('id').or('id.eq.1) or (1=1')).error);assert.ok((await servicio.from('perfiles').insert({'id) values(1)--':1})).error);
assert.ok((await servicio.from('soporte_empresas').select('identificacion_clave')).error);

// Orden alfabético como en_US.UTF-8, no por bytes. ilike con todo Unicode.
await servicio.from('soporte_empresas').update({version:1}).eq('id',id(1));
for(const [i,r] of ['beta','Árbol','alfa','Zeta','ñandú','Nube'].entries())insertar({sql:local.base.sql,identidad:{rol:'servicio'},ahora:()=>new Date()},'perfiles',{id:id(20+i),nombre:r});
assert.deepEqual((await servicio.from('perfiles').select('nombre').order('nombre').range(0,3)).data.map(x=>x.nombre),['alfa','Árbol','beta','ñandú']);
assert.deepEqual((await servicio.from('perfiles').select('nombre').ilike('nombre','%ÑAN%')).data,[{nombre:'ñandú'}]);
// Más de 100 valores: caben en un parámetro.
assert.equal((await servicio.from('perfiles').select('id').in('id',Array.from({length:900},(_,i)=>id(i)))).data.length,6);

// Cortes: status 0, como espera la publicación de Eurocomp para reintentar.
const lento=crearClienteDatos({consultar:()=>new Promise(()=>{}),llamar:async()=>{throw new Error('secreto de red');}},{rol:'servicio'});
const viva=setInterval(()=>{},50);
const corte=await lento.from('perfiles').select('*').abortSignal(AbortSignal.timeout(20));assert.equal(corte.status,0);assert.match(corte.error.message,/^TimeoutError/);
clearInterval(viva);
assert.deepEqual([(await lento.rpc('mis_pedidos')).status,(await lento.rpc('mis_pedidos')).error.message],[0,'CONEXION_DATOS']);
await assert.rejects(async()=>servicio.from('perfiles').select('nada').throwOnError(),e=>e.code==='42703');
local.cerrar();console.log('Cliente y motor: transacciones, errores, permisos, identificadores hostiles, orden y cortes aprobados.');
