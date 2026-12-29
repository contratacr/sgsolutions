// Eurocomp: turnos, tokens, publicación atómica, repetición tras respuesta perdida, consulta paginada y el cliente real de la app.
import assert from 'node:assert/strict';
import {abrirPar,admin,contenido,id,manual,servicio,tarjeta,usuario} from './pedidos-ayuda.mjs';
import {publicarCopiaEurocomp} from '../../src/lib/eurocomp-publicacion.ts';
const p=await abrirPar(),falla=(r,mensaje)=>assert.equal(r.error?.message,mensaje),bien=r=>{assert.equal(r.error,undefined);return r.valor;};
const T=n=>id(7000+n),copia=(n,marca='Ñandú')=>({fecha:'2026-12-29T12:00:00Z',articulos:Array.from({length:n},(_,i)=>({codigo:'sku-'+i,parte:i%3?null:`P${i}`,precio:10.5,stock:50,nombre:`Artículo ${i}`,marca,familia:i%2?'Redes':'Cómputo'}))});
const base=contenido(['manual-a',3]);

// Turnos: cinco minutos a mano, una hora programado.
assert.equal((await p.rpc('iniciar_eurocomp',{nuevo_token:T(1)},{rol:'anon'})).error.code,'42501');assert.equal((await p.rpc('iniciar_eurocomp_programado',{nuevo_token:T(1)},admin)).error.code,'42501');
falla(await p.rpc('iniciar_eurocomp',{nuevo_token:T(1)},usuario(1)),'SIN_PERMISO');falla(await p.rpc('iniciar_eurocomp',{nuevo_token:T(1)}),'SIN_PERMISO');falla(await p.rpc('iniciar_eurocomp',{nuevo_token:null},admin),'VALIDACION');
assert.equal(bien(await p.rpc('iniciar_eurocomp',{nuevo_token:T(1)},admin)),true);falla(await p.rpc('iniciar_eurocomp',{nuevo_token:T(2)},admin),'ESPERA');
await p.avanzar(5);bien(await p.rpc('iniciar_eurocomp',{nuevo_token:T(2)},admin));
await p.avanzar(59);falla(await p.rpc('iniciar_eurocomp_programado',{nuevo_token:T(3)}),'ESPERA');await p.avanzar(1);bien(await p.rpc('iniciar_eurocomp_programado',{nuevo_token:T(3)}));

// Consulta sin copia y guardado simple.
assert.equal(bien(await p.rpc('consultar_eurocomp',{},admin)),null);falla(await p.rpc('consultar_eurocomp'),'SIN_PERMISO');
falla(await p.rpc('guardar_eurocomp',{token_esperado:T(3),nuevo_catalogo:{articulos:[]}},admin),'VALIDACION');falla(await p.rpc('guardar_eurocomp',{token_esperado:T(1),nuevo_catalogo:copia(1)},admin),'CONFLICTO');
bien(await p.rpc('guardar_eurocomp',{token_esperado:T(3),nuevo_catalogo:{fecha:'x',articulos:[]}},admin));
assert.deepEqual(bien(await p.rpc('consultar_eurocomp',{busqueda:'nada'},admin)),{fecha:'x',total:0,resultados:0,pagina:1,paginas:1,articulos:[]});

// Preparar y publicar.
const preparar=(t,c,quien=servicio)=>p.rpc('preparar_publicacion_eurocomp',{token_esperado:t,nuevo_catalogo:c},quien);
const publicar=(t,c,privado,visible,r,quien=servicio)=>p.rpc('publicar_eurocomp',{token_esperado:t,nuevo_catalogo:c,privado,visible,revision_esperada:r},quien);
falla(await preparar(T(3),copia(2),usuario(1)),'SIN_PERMISO');falla(await publicar(T(3),null,base.privado,base.visible,0),'COPIA_NO_PREPARADA');falla(await preparar(T(1),copia(2)),'TOKEN_OBSOLETO');falla(await preparar(null,copia(2)),'TOKEN_OBSOLETO');
for(const mala of [{articulos:[]},{fecha:'x',articulos:[]},{articulos:[1]},{fecha:'x',articulos:{}},[],null])falla(await preparar(T(3),mala),'VALIDACION');
bien(await preparar(T(3),copia(45)));bien(await preparar(T(3),{articulos:'no pisa la copia'}));
for(const visible of [{productos:{}},{ajustes:1,productos:[]},...['eurocomp','costoUsd','costoCrc','proveedor'].map(c=>({productos:[{id:'a',[c]:null}]})),{productos:['proveedor']},{productos:[['costoUsd']]}])falla(await publicar(T(3),null,base.privado,visible,0),'VALIDACION');
falla(await publicar(T(3),{articulos:[]},base.privado,base.visible,0),'VALIDACION');falla(await publicar(T(3),null,base.privado,base.visible,5),'CONFLICTO');falla(await publicar(T(9),null,base.privado,base.visible,0),'TOKEN_OBSOLETO');
await p.compararTablas();
assert.equal(bien(await publicar(T(3),null,base.privado,base.visible,0,admin)),1);
// Una venta entre la lectura y la publicación: gana la venta.
bien(await p.insertar(...manual(1,[{id:'manual-a',cantidad:1}])));
await p.avanzar(60);bien(await p.rpc('iniciar_eurocomp_programado',{nuevo_token:T(4)}));bien(await preparar(T(4),copia(45)));
falla(await publicar(T(4),null,base.privado,base.visible,1),'CONFLICTO');assert.equal(p.unidades()['manual-a'],2);
const actual=contenido(['manual-a',2]);assert.equal(bien(await publicar(T(4),null,actual.privado,actual.visible,2)),3);
// Respuesta perdida: repetir el token devuelve la revisión confirmada y no repone lo vendido después.
bien(await p.insertar(...tarjeta(2,[{id:'manual-a',cantidad:1}])));assert.equal(bien(await publicar(T(4),null,actual.privado,actual.visible,2)),3);assert.equal(p.unidades()['manual-a'],1);
falla(await p.rpc('guardar_eurocomp',{token_esperado:T(3),nuevo_catalogo:copia(1)},admin),'CONFLICTO');
await p.avanzar(60);bien(await p.rpc('iniciar_eurocomp_programado',{nuevo_token:T(5)}));falla(await publicar(T(5),copia(3),{productos:[]},{productos:[]},4),'INVENTARIO_CON_RESERVAS');
const uno=contenido(['manual-a',1]);assert.equal(bien(await publicar(T(5),copia(45),uno.privado,uno.visible,4)),5);
await p.compararTablas();

// Búsqueda y páginas fuera de rango.
for(const busqueda of ['','sku-1','ARTÍCULO 4','ñANDÚ','redes','P3','no hay','%','x'.repeat(200),null])for(const pagina_solicitada of [1,2,3,99,0,-4,null])bien(await p.rpc('consultar_eurocomp',{busqueda,pagina_solicitada},admin));
bien(await p.rpc('consultar_eurocomp',{},admin));

// El cliente real de la app (publicarCopiaEurocomp) sobre estas funciones, con una venta que obliga a releer.
const s=await abrirPar({postgres:false}),texto=t=>({es:t,en:t});
const privado={gestion:'manual',categorias:[{id:'perifericos',nombre:texto('Periféricos')}],ajustes:{cambio:500,adicional:0,iva:13,utilidad:20},textos:{titulo:texto('T'),descripcion:texto('D'),aviso:texto('A')},
 productos:[{id:'manual-a',origen:'manual',stockManual:3,categoria:'perifericos',nombre:texto('Teclado'),descripcion:texto('Teclado'),imagen:'/imagenes/logo-principal.png',codigoFabricante:'K1',marca:'SG',publicado:true,destacado:false,costoUsd:null,precioManual:25000,precioReferencia:null}]};
const {esquemaCatalogo,publicarCatalogo}=await import('../../src/lib/catalogo-modelo.ts');
const valido=esquemaCatalogo.parse(privado);assert.equal((await s.rpc('guardar_catalogo',{privado:valido,visible:publicarCatalogo(valido),revision_esperada:0},admin)).valor,1);
assert.equal((await s.rpc('iniciar_eurocomp_programado',{nuevo_token:T(1)})).valor,true);
let vendida=false,llamadas=[];const conSenal=v=>Object.assign(Promise.resolve(v),{abortSignal:()=>Object.assign(Promise.resolve(v),{single:()=>Promise.resolve(v)})});
const responder=r=>({data:r.error?null:r.valor,error:r.error??null,status:r.error?400:200});
const db={rpc:(nombre,args)=>({abortSignal:async()=>{
  llamadas.push(nombre);
  if(nombre==='publicar_eurocomp'&&!vendida){vendida=true;assert.equal((await s.insertar(...manual(1,[{id:'manual-a',cantidad:1}]))).error,undefined);}
  return responder(await s.rpc(nombre,JSON.parse(JSON.stringify(args))));}}),
 from:tabla=>({select:()=>({eq:()=>conSenal({data:structuredClone({contenido:s.leer(tabla)[0].contenido,revision:s.leer(tabla)[0].revision}),error:null,status:200})})})};
const articulo={codigo:'E1',parte:'E1',nombre:'Mouse',marca:'SG',familia:'Mouse',familiaPadre:'PERIFERICOS',precio:10,moneda:'USD',stock:50,imagen:'https://eurocompcr.com/upload/qa.jpg'};
const r=await publicarCopiaEurocomp(db,T(1),{fecha:'2026-12-29T12:00:00.000Z',bodega:0,articulos:[articulo]});
assert.deepEqual([r.intentos,r.revision],[2,3]);assert.deepEqual(llamadas,['preparar_publicacion_eurocomp','publicar_eurocomp','publicar_eurocomp']);assert.equal(s.unidades()['manual-a'],2);
await p.cerrar();await s.cerrar();
console.log('Eurocomp: turnos, tokens, publicación, repetición, consulta y cliente de la app iguales a Postgres.');
