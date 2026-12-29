// La clase que se publica: BaseSG más la puerta de importación y las operaciones internas. worker.mjs la exporta.
import type {EstadoObjeto} from 'cloudflare:workers';
import type {Consulta} from './consultas';
import type {Operaciones as Cuentas} from './cuentas';
import {aplicarMigraciones} from './esquema';
import type {Base,Respuesta} from './motor';
import {BaseSG as Nucleo} from './objeto';
import {migracionesOperacion,operar,puerta} from './operacion';
import type {Identidad} from './tipos';

export class BaseSG extends Nucleo{
 private readonly interna:Base;
 private readonly modo?:string;
 constructor(ctx:EstadoObjeto,env:unknown){
  super(ctx,env);
  this.modo=(env as {SG_DATOS?:string}|undefined)?.SG_DATOS;
  this.interna={sql:ctx.storage.sql,transaccion:accion=>ctx.storage.transactionSync(accion)};
  void ctx.blockConcurrencyWhile(async()=>{this.interna.transaccion(()=>aplicarMigraciones({sql:this.interna.sql,ahora:()=>new Date()},migracionesOperacion));});
 }
 override consultar(consulta:Consulta,identidad:Identidad):Respuesta{return puerta(this.interna,this.modo,consulta?.accion!=='select')??super.consultar(consulta,identidad);}
 override llamar(funcion:string,args:Record<string,unknown>|undefined,identidad:Identidad):Respuesta{return puerta(this.interna,this.modo,true)??super.llamar(funcion,args,identidad);}
 override cuentas<K extends keyof Cuentas>(nombre:K,args:Parameters<Cuentas[K]>[1]):ReturnType<Cuentas[K]>{
  if(puerta(this.interna,this.modo,true))throw new Error('BASE_EN_IMPORTACION');
  return super.cuentas(nombre,args);
 }
 operar(nombre:string,args?:unknown):unknown{return operar(this.interna,nombre,args);}
}
