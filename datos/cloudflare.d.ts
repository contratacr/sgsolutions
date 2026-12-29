// Lo mínimo de cloudflare:workers que usa objeto.ts; los tipos completos chocarían con los del DOM que usa Next.
declare module 'cloudflare:workers'{
 export interface EstadoObjeto{storage:{sql:import('./tipos').Sql;transactionSync<T>(accion:()=>T):T};blockConcurrencyWhile<T>(accion:()=>Promise<T>):Promise<T>}
 export abstract class DurableObject{constructor(ctx:EstadoObjeto,env:unknown);protected ctx:EstadoObjeto;protected env:unknown;}
}
