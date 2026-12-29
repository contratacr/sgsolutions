// Importación y comparación: repetición, cortes, tabla que cambia, URL ajenas, identidades, secuencias y base activa.
import assert from 'node:assert/strict';
import {comparar} from '../../datos/comparar';
import {fuenteSupabase} from '../../datos/fuentes';
import {importar} from '../../datos/importar';
import {consultar,llamar} from '../../datos/motor';
import {cuentasEnPausa,puerta,soloLectura} from '../../datos/operacion';
import {abrirR2,baseLocal,bytes,id,sembrar,supabaseSimulado} from './importar-ayuda.mjs';

const s=await supabaseSimulado(),{r2,cerrar}=await abrirR2(),b=baseLocal(),servicio={rol:'servicio'};
try{
 const {ajenas}=sembrar(s);
 const fuente=fuenteSupabase(s.env),opciones={base:b,fuente,r2,supabaseUrl:s.url};
 const correr=async(extra,pasos)=>{let n=0,r;do{r=await importar({...opciones,...extra,pasos});n++;assert.ok(n<300);}while(r.resultado==='continua');return {r,n};};
 const filas=async t=>(await b.consultar({tabla:t,accion:'select',columnas:'*'},servicio)).data;

 // Corte a la mitad: falla la red en un lote; la base queda ilegible y al reintentar con el mismo id termina.
 let fallos=1;s.datos.alPedir=(ruta,url)=>!(ruta==='rest/v1/estadisticas_diarias'&&url.searchParams.get('offset')==='200'&&fallos--===1);
 await assert.rejects(importar({...opciones,id:'uno',secuencias:{asesoria_numero_seq:99}}),/SUPABASE_500/);
 assert.equal((await b.operar('fase')),'importando');
 assert.equal(puerta(b.base,undefined,false).status,503);
 s.datos.alPedir=null;
 const {r,n}=await correr({id:'uno',secuencias:{asesoria_numero_seq:99}},3);
 assert.ok(n>5,'con pocos pasos se reparte en varias ejecuciones');
 assert.equal(r.resultado,'lista',JSON.stringify(r.informe));
 assert.equal(await b.operar('fase'),'lista');assert.equal(puerta(b.base,undefined,false),null);
 // Lista no es activa: con la bandera en cloudflare se rechaza todo, y pedir no la activa.
 for(const escribe of [false,true])assert.equal(puerta(b.base,'cloudflare',escribe).status,503);assert.equal(await b.operar('fase'),'lista');
 assert.equal((await filas('estadisticas_diarias')).length,450);
 assert.equal((await filas('soporte_tickets'))[0].numero,5);

 // URL: solo las del bucket propio, sin consulta; las ajenas quedan intactas.
 const publico=(await filas('catalogo_publico'))[0];
 assert.ok(Buffer.byteLength(JSON.stringify(publico.contenido))>2e6,'documento de más de 2 MB');
 assert.equal(publico.version,id(900));
 assert.equal(publico.contenido.productos[0].imagen,'/imagenes/subidas/foto-0.webp');
 assert.deepEqual(publico.contenido.ajenas,ajenas);
 assert.equal((await filas('solicitudes_asesoria'))[0].articulos[0].imagen,'/imagenes/subidas/item.webp');
 assert.ok(r.reescritas>0);assert.equal(r.informe.urlsSupabase.total>0,true,'las ajenas o en medio de un texto se informan');

 // Cuentas: identidad de Google pedida por usuario, sin contraseñas; secuencias enviadas y conservadas.
 const cuentas=await b.operar('exportar_usuarios',{});
 assert.equal(cuentas.length,2);assert.equal(cuentas[1].identidades[0].sub,'sub-ficticio-1');
 assert.equal(JSON.stringify(cuentas).includes('clave'),false);
 const nueva=(await b.consultar({tabla:'soporte_empresas',accion:'insert',filas:{razon_social:'Otra',identificacion:'x-2'},columnas:'numero'},servicio)).data[0];
 assert.equal(nueva.numero,104,'tres importadas, más el margen de 100');
 assert.equal(b.base.sql.exec("select ultimo from _sg_secuencias where nombre='asesoria_numero_seq'").one().ultimo,199,'last_value más el margen, sin sumarlo dos veces');
 // El archivo importado cuenta como existente para soporte.
 assert.equal(b.base.sql.exec('select count(*) n from _sg_archivos').one().n,1);
 assert.equal((await r2.head('imagenes-admin/foto-0.webp')).httpMetadata.contentType,'image/webp');

 // La comparación detecta cambios sin revelar valores.
 let informe=await comparar({base:b,fuente,r2,supabaseUrl:s.url});
 assert.deepEqual(informe.diferencias.map(d=>[d.tabla,d.columna]),[['soporte_empresas','(sobra en BaseSG)'],['soporte_historial','(sobra en BaseSG)']],'la empresa creada arriba y su historial');
 s.datos.tablas.perfiles[0].nombre='Nombre Privado Cambiado';
 s.datos.archivos['imagenes-admin']['item.webp'].datos=bytes(400,'png');
 informe=await comparar({base:b,fuente,r2,supabaseUrl:s.url});
 assert.deepEqual(informe.diferencias.filter(d=>d.tabla==='perfiles'),[{tabla:'perfiles',llave:'00000000',columna:'nombre'}]);
 assert.ok(informe.diferencias.some(d=>d.tabla==='archivos:imagenes-admin'&&d.columna==='huella'));
 assert.doesNotMatch(JSON.stringify(informe),/Privado|ejemplo\.test|item\.webp/);

 // Repetición: no duplica, refleja cambios y bajas, y solo descarga lo nuevo o modificado.
 delete s.datos.archivos['comprobantes-pedidos'][`${id(30)}/${id(31)}.pdf`];
 s.datos.archivos['imagenes-admin']['item.webp'].version='v2';
 s.datos.tablas.estadisticas_diarias.pop();s.datos.usuarios[0].user_metadata={nombre:'Otro'};
 s.datos.pedidas.length=0;
 const repetida=(await correr({id:'dos'})).r;
 assert.equal(repetida.resultado,'lista',JSON.stringify(repetida.informe));
 assert.equal((await filas('estadisticas_diarias')).length,449);assert.equal((await filas('soporte_empresas')).length,1);
 assert.equal((await b.operar('exportar_usuarios',{}))[0].raw_user_meta_data.nombre,'Otro');
 assert.equal(await r2.head(`comprobantes-pedidos/${id(30)}/${id(31)}.pdf`),null);
 assert.deepEqual(s.datos.pedidas.filter(p=>/^storage\/v1\/object\/(?!list)/.test(p)),['storage/v1/object/imagenes-admin/item.webp']);

 // Tabla que cambia durante la copia: no se da por válida.
 let cambiada=false;
 s.datos.alPedir=(ruta,url)=>{if(!cambiada&&ruta==='rest/v1/estadisticas_diarias'&&url.searchParams.get('offset')==='200'){cambiada=true;s.datos.tablas.estadisticas_diarias.unshift({fecha:'2026-12-01',tipo:'pagina',ruta:'/aaa',detalle:'',dispositivo:'movil',idioma:'es',cantidad:1});}};
 const movida=(await correr({id:'tres'})).r;s.datos.alPedir=null;
 assert.equal(movida.resultado,'diferencias');assert.ok(movida.informe.total>0);
 assert.equal(await b.operar('fase'),'importando');assert.equal(puerta(b.base,undefined,false).status,503);
 assert.equal((await correr({id:'cuatro'})).r.resultado,'lista');

 // Archivo de tipo no admitido y tabla desconocida impiden «lista» salvo en ensayo.
 s.datos.archivos['imagenes-admin']['malo.svg']={tipo:'image/svg+xml',version:'v1',datos:bytes(200,'png')};
 s.datos.extra={tabla_nueva:[{a:1}]};
 const mala=(await correr({id:'cinco'})).r;
 assert.equal(mala.resultado,'diferencias');assert.deepEqual(mala.rechazados,[{bucket:'imagenes-admin',motivo:'TIPO'}]);
 assert.equal(await r2.head('imagenes-admin/malo.svg'),null);
 await correr({id:'seis',permitirDiferencias:true});assert.equal(await b.operar('fase'),'lista');

 // Administrador sin correo confirmado: se rechaza incluso como ensayo, sin datos personales en el aviso.
 s.datos.extra={};delete s.datos.archivos['imagenes-admin']['malo.svg'];
 const confirmado=s.datos.usuarios[0].email_confirmed_at;s.datos.usuarios[0].email_confirmed_at=null;
 const sin=(await correr({id:'sin-confirmar',permitirDiferencias:true})).r;
 assert.equal(sin.resultado,'rechazada');assert.match(sin.aviso,/ADMINISTRADOR_SIN_CORREO_CONFIRMADO/);assert.deepEqual(sin.administradores,['00000000']);
 assert.equal(await b.operar('fase'),'importando');assert.doesNotMatch(JSON.stringify(sin),/ejemplo\.test/);
 s.datos.usuarios[0].email_confirmed_at=confirmado;
 assert.equal((await correr({id:'con-correo'})).r.resultado,'lista');

 // Activar: condiciones, versión nueva del catálogo y reimportación mientras no se haya abierto.
 const version=(await filas('catalogo_publico'))[0].version,copia=JSON.parse(b.base.sql.exec("select valor from _sg_operacion where clave='estado'").one().valor);
 const estado=e=>b.base.sql.exec("update _sg_operacion set valor=? where clave='estado'",JSON.stringify({...copia,...e}));
 for(const [e,codigo] of [[{diferencias:1},/BASE_CON_DIFERENCIAS/],[{terminada:new Date(Date.now()-2*3600_000).toISOString()},/COPIA_VENCIDA/],[{fase:'importando'},/BASE_NO_LISTA/]]){estado(e);await assert.rejects(async()=>b.operar('activar'),codigo);}
 estado({});await b.operar('activar');assert.equal(await b.operar('fase'),'activa');assert.notEqual((await filas('catalogo_publico'))[0].version,version);
 assert.equal((await correr({id:'siete'})).r.resultado,'lista','activa pero sin abrir: se puede copiar de nuevo');await b.operar('activar');
 // Con pausa la base se lee pero no se escribe ni se abre; sin pausa, la primera escritura la abre y ya no se reimporta.
 assert.equal(puerta(b.base,'cloudflare',true,true),null);assert.equal((await b.operar('estado')).abierta,false);
 const cerrada=soloLectura(b.base),cambio={tabla:'perfiles',accion:'update',filas:{nombre:'X'},filtros:[{columna:'id',operador:'eq',valor:id(1)}]};
 assert.equal(consultar(cerrada,{tabla:'perfiles',accion:'select'},servicio).data.length,1);
 const negada=consultar(cerrada,cambio,servicio);assert.deepEqual([negada.status,negada.error.code],[503,'SG_PAUSA']);
 assert.equal(llamar(cerrada,'reservar_conciliacion_tarjeta',{},servicio).status,200,'sin filas que tocar no hay escritura');
 // En pausa solo los administradores reciben enlace; a los demás se les responde igual, sin cupo de envío.
 const enlace={correo:'nadie@ejemplo.test',tipo:'recovery',hash:'h'},correoAdmin=b.base.sql.exec('select email from auth_users where id=?',id(1)).one().email;
 assert.deepEqual(cuentasEnPausa(b.base,'cuentas_crear_enlace',enlace).envio,{todas:[],alguna:[]});assert.equal(cuentasEnPausa(b.base,'cuentas_crear_enlace',{...enlace,correo:correoAdmin}).envio,undefined);
 for(const n of ['cuentas_registrar','cuentas_ingreso_google','cuentas_pedir_correo','cuentas_admin_borrar','cuentas_metadatos'])assert.throws(()=>cuentasEnPausa(b.base,n,{}),/SG_PAUSA/);
 assert.throws(()=>cuentasEnPausa(b.base,'cuentas_completar_ingreso',{usuario:id(2)}),/SG_PAUSA/);
 assert.equal(puerta(b.base,'cloudflare',true),null);assert.equal((await b.operar('estado')).abierta,true);
 await assert.rejects(importar({...opciones,id:'ocho'}),/BASE_ACTIVA/);
 assert.equal((await filas('soporte_tickets')).length,1);
 console.log('Importación: cortes, repetición, cambios en vivo, URL, cuentas, archivos, comparación y base activa aprobados.');
}finally{b.cerrar();await cerrar();await s.cerrar();}
