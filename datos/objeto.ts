// Durable Object BaseSG: una sola instancia por entorno, con toda la base en su SQLite.
import {DurableObject,type EstadoObjeto} from 'cloudflare:workers';
import type {Consulta} from './consultas';
import {ejecutarCuentas,migracionesCuentas,type Operaciones} from './cuentas';
import {aplicarMigraciones,migraciones} from './esquema';
import {consultar,llamar,type Base,type Respuesta} from './motor';
import type {Identidad} from './tipos';
const todas=[...migraciones,...migracionesCuentas];
/** La identidad la pone el servidor tras validar la sesión; el binding no es accesible desde fuera del Worker. */
export class BaseSG extends DurableObject{
 private readonly base:Base;
 constructor(ctx:EstadoObjeto,env:unknown){
  super(ctx,env);
  this.base={sql:ctx.storage.sql,transaccion:accion=>ctx.storage.transactionSync(accion)};
  void ctx.blockConcurrencyWhile(async()=>{this.base.transaccion(()=>aplicarMigraciones({sql:this.base.sql,ahora:()=>new Date()},todas));});
 }
 consultar(consulta:Consulta,identidad:Identidad):Respuesta{return consultar(this.base,consulta,identidad);}
 llamar(funcion:string,args:Record<string,unknown>|undefined,identidad:Identidad):Respuesta{return llamar(this.base,funcion,args,identidad);}
 cuentas<K extends keyof Operaciones>(nombre:K,args:Parameters<Operaciones[K]>[1]):ReturnType<Operaciones[K]>{return ejecutarCuentas(this.base,nombre,args);}
}
