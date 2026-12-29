// Tiempo de reservar una unidad con un catálogo generado del tamaño real (unos 3 MB privado y 2 MB público).
import assert from 'node:assert/strict';
import {abrirPar,admin,id,manual,tarjeta} from './pedidos-ayuda.mjs';
const p=await abrirPar({postgres:false}),bien=r=>{assert.equal(r.error,undefined);return r.valor;};
const texto=i=>({es:`Producto generado número ${i} con descripción de catálogo`,en:`Generated product number ${i} with a catalogue description`});
const productos=Array.from({length:4200},(_,i)=>i%30?{id:`eurocomp-${i}`,categoria:'redes',nombre:texto(i),descripcion:{es:'Descripción '.repeat(12),en:'Description '.repeat(12)},imagen:`https://example.test/${i}.jpg`,imagenes:[],marca:'Marca',publicado:true,costoUsd:10.25+i,precioManual:null,eurocomp:{codigo:`sku-${i}`,stock:50,familia:'Redes',precio:10.25+i,moneda:'USD'}}
 :{id:`manual-${i}`,origen:'manual',stockManual:1000,categoria:'redes',nombre:texto(i),descripcion:texto(i),imagen:'/imagenes/x.png',imagenes:[],publicado:true,precioManual:25000});
const privado={ajustes:{iva:13},categorias:[],productos},visible={categorias:[],productos:productos.map(({eurocomp:_e,costoUsd:_c,stockManual,...x})=>({...x,precio:25000,stockDisponible:stockManual??50}))};
const mb=x=>(Buffer.byteLength(JSON.stringify(x))/1e6).toFixed(2);
const medir=async(nombre,veces,accion)=>{const t=[];for(let i=0;i<veces;i++){const a=performance.now();bien(await accion(i));t.push(performance.now()-a);}t.sort((a,b)=>a-b);console.log(`${nombre}: mediana ${t[veces>>1].toFixed(1)} ms, máximo ${t.at(-1).toFixed(1)} ms (${veces} veces)`);return t[veces>>1];};
console.log(`Catálogo generado: privado ${mb(privado)} MB, público ${mb(visible)} MB`);
await medir('Guardar catálogo completo',5,i=>p.rpc('guardar_catalogo',{privado,visible,revision_esperada:i},admin));
let n=0;const linea=x=>({id:`manual-${x}`,cantidad:1});
const mediana=await medir('Reservar una unidad (alta SINPE)',30,()=>p.insertar(...manual(++n,[linea(0)])));
await medir('Alta con 10 productos manuales',10,()=>p.insertar(...tarjeta(++n,Array.from({length:10},(_,i)=>linea(i*30)))));
await medir('Alta sin productos manuales',10,()=>p.insertar(...manual(++n,[{id:'eurocomp-1',cantidad:1}])));
await medir('Confirmar pago (no toca el catálogo)',30,i=>p.actualizar('pedidos_manuales',{estado:'pagado'},`id='${id(i+1)}'`));
await medir('Archivar y devolver diez unidades',1,()=>p.actualizar('pedidos_tilopay',{archivado_en:p.ahora().toISOString(),archivado_motivo:'Abandonado'},`id='${id(31)}' and archivado_en is null`));
assert.equal(p.unidades()['manual-0'],1000-30-10+1);assert.ok(mediana<1500);
await p.cerrar();
