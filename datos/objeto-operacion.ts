// La clase que se publica: BaseSG más la puerta de importación y las operaciones internas. worker.mjs la exporta.
import type {EstadoObjeto} from 'cloudflare:workers';
import type {Consulta} from './consultas';
import type {Operaciones as Cuentas} from './cuentas';
import {aplicarMigraciones} from './esquema';
import {consultar,llamar,type Base,type Respuesta} from './motor';
import {BaseSG as Nucleo} from './objeto';
import {FUNCIONES_EN_PAUSA,cuentasEnPausa,migracionesOperacion,operar,puerta,soloLectura} from './operacion';
import type {Identidad} from './tipos';

export class BaseSG extends Nucleo{
 private readonly interna:Base;
 private readonly modo?:string;
 /** Segunda barrera de SG_PAUSA (la primera es src/lib/pausa-web.ts): aunque una llamada llegue aquí, no escribe. */
 private readonly pausa:boolean;
 constructor(ctx:EstadoObjeto,env:unknown){
  super(ctx,env);
  const vars=env as {SG_DATOS?:string;SG_PAUSA?:string}|undefined;this.modo=vars?.SG_DATOS;this.pausa=vars?.SG_PAUSA==='1';
  this.interna={sql:ctx.storage.sql,transaccion:accion=>ctx.storage.transactionSync(accion)};
  void ctx.blockConcurrencyWhile(async()=>{this.interna.transaccion(()=>aplicarMigraciones({sql:this.interna.sql,ahora:()=>new Date()},migracionesOperacion));});
 }
 override consultar(consulta:Consulta,identidad:Identidad):Respuesta{
  return puerta(this.interna,this.modo,consulta?.accion!=='select',this.pausa)??(this.pausa?consultar(soloLectura(this.interna),consulta,identidad):super.consultar(consulta,identidad));
 }
 override llamar(funcion:string,args:Record<string,unknown>|undefined,identidad:Identidad):Respuesta{
  return puerta(this.interna,this.modo,true,this.pausa)??(this.pausa&&!FUNCIONES_EN_PAUSA.includes(funcion)?llamar(soloLectura(this.interna),funcion,args,identidad):super.llamar(funcion,args,identidad));
 }
 override cuentas<K extends keyof Cuentas>(nombre:K,args:Parameters<Cuentas[K]>[1]):ReturnType<Cuentas[K]>{
  if(puerta(this.interna,this.modo,true,this.pausa))throw new Error('BASE_EN_IMPORTACION');
  return super.cuentas(nombre,this.pausa?cuentasEnPausa(this.interna,nombre,args):args);
 }
 operar(nombre:string,args?:unknown):unknown{return operar(this.interna,nombre,args);}
}
