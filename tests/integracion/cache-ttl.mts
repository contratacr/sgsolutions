// Contrato de la lectura compartida (src/lib/cache-ttl.ts): un solo lector concurrente, vence a los 30 s y conserva el último valor bueno.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {conTtl} from '../../src/lib/cache-ttl';

let reloj=1_000_000;
Date.now=()=>reloj;
const TTL=30_000;

test('las solicitudes concurrentes comparten una sola lectura',async()=>{
 let lecturas=0,liberar!:(v:number)=>void;
 const leer=()=>{lecturas++;return new Promise<number>(r=>{liberar=r;});};
 const todas=[conTtl('a',TTL,leer),conTtl('a',TTL,leer),conTtl('a',TTL,leer)];
 assert.equal(lecturas,1);liberar(7);
 assert.deepEqual(await Promise.all(todas),[7,7,7]);
});

test('el valor vence exactamente a los 30 s y no antes',async()=>{
 let lecturas=0;const leer=async()=>++lecturas;
 assert.equal(await conTtl('b',TTL,leer),1);
 reloj+=TTL-1;assert.equal(await conTtl('b',TTL,leer),1);
 reloj+=1;assert.equal(await conTtl('b',TTL,leer),2);
});

test('si la recarga falla sirve el último valor bueno y reintenta después',async()=>{
 assert.equal(await conTtl('c',TTL,async()=>'bueno'),'bueno');
 reloj+=TTL;
 assert.equal(await conTtl('c',TTL,async()=>{throw new Error('caída');}),'bueno');
 assert.equal(await conTtl('c',TTL,async()=>'nuevo'),'nuevo');
});

test('sin valor previo el error se propaga y no queda una carga trabada',async()=>{
 await assert.rejects(conTtl('d',TTL,async()=>{throw new Error('caída');}),/caída/);
 assert.equal(await conTtl('d',TTL,async()=>'recuperado'),'recuperado');
});

test('cada clave se guarda por separado',async()=>{
 assert.equal(await conTtl('e1',TTL,async()=>1),1);
 assert.equal(await conTtl('e2',TTL,async()=>2),2);
});
