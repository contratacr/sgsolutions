// Actividad por visitante: registro, exclusiones, vínculo, lecturas paginadas y retención.
import assert from 'node:assert/strict';
import '../../datos/funciones/visitantes.ts';
import {abrirPar,id,ordenar,ADMIN,CLIENTE,ADMIN_INACTIVO} from './medicion-comun.mjs';

const par=await abrirPar();
const TABLAS=['eventos_analitica','visitantes_actividad','visitantes_cuentas'];
await par.usuario(ADMIN,{email:'admin@sg.test',perfil:{nombre:'Admin',rol:'administrador',activo:true}});
await par.usuario(CLIENTE,{email:'c@x.test'});
await par.usuario(ADMIN_INACTIVO,{email:'otro@sg.test',perfil:{nombre:'Comercial inactivo',rol:'comercial',activo:false}});
await par.usuario(id(10),{email:'com@sg.test',perfil:{nombre:'Comercial',rol:'comercial',activo:true}});

let n=0;
const ev=(visitante,extra={})=>({evento:{id:id(10000+ ++n),sesion:id(500+visitante),visitante:id(100+visitante),tipo:'pagina',ruta:'/',detalle:'',dispositivo:'movil',idioma:'es',...extra}});
const registrar=(e,quien='servicio')=>par.igual(quien,'registrar_actividad',e);

await registrar(ev(1),'anon');await registrar(ev(1),'usuario');await registrar(ev(1),'admin');
// Validaciones.
for(const e of [{evento:null},{evento:[]},{evento:{}},ev(1,{extra:1}),ev(1,{id:null}),ev(1,{visitante:null}),ev(1,{visitante:'x'}),ev(1,{sesion:'y'}),ev(1,{id:'z'}),
 ev(1,{tipo:'scroll'}),ev(1,{tipo:'busqueda_producto'}),ev(1,{tipo:null}),ev(1,{ruta:'/admin'}),ev(1,{ruta:null}),ev(1,{detalle:'a b'}),ev(1,{detalle:'a'.repeat(101)}),ev(1,{dispositivo:null}),ev(1,{dispositivo:'tv'}),ev(1,{idioma:'fr'}),
 ev(1,{campana:'con espacio'}),ev(1,{campana:'c'.repeat(81)}),ev(1,{termino:'x'.repeat(3000)})])await registrar(e);
await par.estado(TABLAS,{etiqueta:'rechazos'});

// Búsquedas: limpieza del texto y descarte de datos personales.
await par.reloj('2026-12-28T05:59:59Z');
for(const [termino,resultados] of [['  Laptop\t\n  Lenovo  ','3'],['LAPTOP lenovo',0],['impresora ÑANDÚ',null],['a@b.com','1'],['8888 8888 9','1'],['88888888','x'],['mi contraseña','1'],['mi contrase','1'],['CVV','1'],['ver https://x.y','1'],['   ','1'],['',1],['😀'.repeat(70),'1234567'],['z'.repeat(59)+' final',2]])
 await registrar(ev(1,{tipo:'busqueda',termino,resultados,campana:'verano'}));
await registrar(ev(1,{tipo:'busqueda'}));
await par.estado(TABLAS,{etiqueta:'búsquedas'});

// Resumen por visitante, compra, campaña que se fija una vez, id repetido y distintos días.
await par.reloj('2026-12-28T06:00:00Z');
await registrar(ev(2,{dispositivo:'escritorio',idioma:'en'}));
await registrar(ev(2,{campana:'primera',tipo:'pedido',detalle:'manual',ruta:'/pagar'}));
await registrar(ev(2,{campana:'segunda',tipo:'pedido',detalle:'otro'}));
const repetido=ev(3,{tipo:'producto',ruta:'/tienda/x-1',detalle:'eurocomp-a1'});await registrar(repetido);await registrar(repetido);
await registrar(ev(4,{tipo:'pedido',detalle:'tarjeta'}));await registrar(ev(5));await registrar(ev(6,{tipo:'busqueda',termino:'Mouse',resultados:'0'}));
await registrar(ev(7));await registrar(ev(8));
await par.estado(TABLAS,{etiqueta:'resumen'});

// Vínculos.
const vincular=(v,u,quien='servicio')=>par.igual(quien,'vincular_visitante_cuenta',{p_visitante:v===null?null:id(100+v),p_usuario:u});
await vincular(2,CLIENTE,'admin');await vincular(2,CLIENTE);await vincular(3,id(10));
await vincular(5,ADMIN);await vincular(4,ADMIN_INACTIVO);await vincular(6,id(999));await vincular(6,null);await vincular(null,CLIENTE);
await par.reloj('2026-12-28T07:00:00Z');await vincular(2,CLIENTE);
await par.estado(TABLAS,{etiqueta:'vínculos'});
await registrar(ev(5));// administrador: se descarta
await registrar(ev(4));
await par.estado(TABLAS,{etiqueta:'exclusión'});

// Un vínculo con administrador creado por fuera de la función también se oculta al leer.
await par.sembrar('visitantes_cuentas',{visitante:id(107),usuario:ADMIN});

// Límite de 1500 eventos por visitante y de 120 por sesión y minuto.
await par.sembrar('visitantes_actividad',{visitante:id(120),eventos:1500,dispositivo:'movil',idioma:'es',ultima:'2026-12-28T07:00:00.000000+00:00',primera:'2026-12-28T07:00:00.000000+00:00'});
await registrar(ev(20));
for(let i=0;i<120;i++)await registrar(ev(21));
assert.deepEqual((await registrar(ev(21))).error,['P0001','rate_limit']);
await par.estado(TABLAS,{etiqueta:'límites'});

// Lecturas.
await par.reloj('2026-12-29T18:00:00Z');
const base={p_desde:'2026-12-01T06:00:00Z',p_hasta:'2026-12-30T06:00:00Z'};
for(const quien of ['anon','usuario','servicio']){
 await par.igual(quien,'visitantes_panel',base);await par.igual(quien,'recorrido_visitante',{p_visitante:id(101)});await par.igual(quien,'busquedas_recientes_panel',base);
}
for(const nombre of ['visitantes_panel','busquedas_recientes_panel'])
 for(const malo of [{...base,p_desde:null},{...base,p_hasta:null},{...base,p_desde:'2026-11-28T17:59:59Z'},{p_desde:base.p_hasta,p_hasta:base.p_desde},{...base,p_desde:'2026-11-28T18:00:00Z'}])await par.igual('admin',nombre,malo,{orden:nombre==='busquedas_recientes_panel'?ordenar:x=>x});
const todas=(await par.igual('admin','visitantes_panel',base)).ok;
assert.ok(todas.filas.length>=5&&!todas.hay_mas);
for(const extra of [{p_campana:'verano'},{p_campana:''},{p_campana:'primera'},{p_dispositivo:'escritorio'},{p_idioma:'en'},{p_con_compra:true},{p_con_compra:false},{p_con_cuenta:true},{p_con_cuenta:false},
 {p_termino:'  lenovo '},{p_termino:'ñandú'},{p_termino:'%'},{p_termino:'   '},{p_limite:0},{p_limite:1},{p_limite:2},{p_limite:null},{p_limite:500}])await par.igual('admin','visitantes_panel',{...base,...extra});
// Paginación completa por cursor, con empates de «ultima».
for(const p_limite of [1,2,3]){
 let cursor={},vistas=0;
 for(;;){
  const r=(await par.igual('admin','visitantes_panel',{...base,...cursor,p_limite})).ok;vistas+=r.filas.length;
  const ultimo=r.filas.at(-1);if(!r.hay_mas||!ultimo)break;
  cursor={p_cursor_ultima:ultimo.ultima,p_cursor_visitante:ultimo.visitante};
 }
 assert.ok(vistas>0);
}
await par.igual('admin','visitantes_panel',{...base,p_cursor_ultima:'2026-12-28T06:00:00Z',p_cursor_visitante:null});
for(let v=1;v<=8;v++)await par.igual('admin','recorrido_visitante',{p_visitante:id(100+v)});
for(const p_limite of [1,3,0,null,900])await par.igual('admin','recorrido_visitante',{p_visitante:id(101),p_limite});
await par.igual('admin','recorrido_visitante',{p_visitante:id(777)});
const busquedas=(await par.igual('admin','busquedas_recientes_panel',base,{orden:ordenar})).ok;
assert.ok(busquedas.length>=3);
// El orden (más recientes primero) se comprueba aparte porque los empates se comparan sin orden.
const recientes=(await par.llamar('admin','busquedas_recientes_panel',base)).lite.ok.map(b=>b.ultima);
assert.deepEqual(recientes,[...recientes].sort().reverse());
for(const extra of [{p_campana:'verano'},{p_dispositivo:'movil'},{p_idioma:'en'},{p_limite:1},{p_limite:null}])await par.igual('admin','busquedas_recientes_panel',{...base,...extra},{orden:ordenar});

// Retención de 30 días: se fuerza la limpieza en ambos lados.
await par.reloj('2027-01-27T06:30:00Z');
await par.limpiar(true);await registrar(ev(9));await par.limpiar(false);
await par.estado(TABLAS,{etiqueta:'retención'});
const quedan=(await par.filas('visitantes_actividad')).lite;
assert.ok(quedan.length>1&&quedan.length<8);
await par.cerrar();
console.log('Visitantes: registro, vínculos, paneles, cursor y retención coinciden con Postgres.');
