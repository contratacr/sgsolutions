// Cliente con la forma de supabase-js (from, rpc, {data,error,count,status}) sobre BaseSG. Aún sin conectar: irá tras SG_DATOS.
//   crearClienteDatos(transporteObjeto(env.BASE_SG),{rol:'servicio'})
import type {Consulta,Operador} from '../../../datos/consultas';
import type {Respuesta} from '../../../datos/motor';
import type {Identidad} from '../../../datos/tipos';
export interface Transporte{consultar(consulta:Consulta,identidad:Identidad):Promise<Respuesta>;llamar(funcion:string,args:Record<string,unknown>|undefined,identidad:Identidad):Promise<Respuesta>}
/** Parte de DurableObjectNamespace que se usa. */
interface Espacio{idFromName(nombre:string):unknown;get(id:never):unknown}
/** Una sola instancia por entorno. El stub se pide en cada llamada: uno que falló no se recupera. */
export function transporteObjeto(espacio:Espacio):Transporte{
 const stub=()=>espacio.get(espacio.idFromName('principal') as never) as Transporte;
 return {consultar:(c,i)=>stub().consultar(c,i),llamar:(f,a,i)=>stub().llamar(f,a,i)};
}
// Sin tipos generados, igual que hoy con supabase-js.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dato=any;
export interface Resultado<T=Dato>{data:T;error:{code:string;message:string;details:null;hint:null}|null;count:number|null;status:number;statusText:string}
const soloJson=<T,>(valor:T):T=>valor===undefined?valor:JSON.parse(JSON.stringify(valor));

abstract class Pendiente<T> implements PromiseLike<Resultado<T>>{
 private senal?:AbortSignal;private lanzar=false;
 protected abstract enviar():Promise<Respuesta>;
 abortSignal(senal:AbortSignal){this.senal=senal;return this;}
 throwOnError(){this.lanzar=true;return this;}
 private async resolver():Promise<Resultado<T>>{
  let r:Respuesta;
  try{
   this.senal?.throwIfAborted();
   const envio=this.enviar(),senal=this.senal;
   r=await(senal?Promise.race([envio,new Promise<never>((_,no)=>senal.addEventListener('abort',()=>no(senal.reason),{once:true}))]):envio);
  }catch(error){
   // Corte o espera agotada: status 0, como una red caída; quien llama decide si reintenta.
   r={data:null,error:{code:'',message:error instanceof Error&&/^(Abort|Timeout)Error$/.test(error.name)?`${error.name}: ${error.message}`:'CONEXION_DATOS',details:null,hint:null},count:null,status:0};
  }
  if(r.error&&this.lanzar)throw Object.assign(new Error(r.error.message),r.error);
  return {...r,data:r.data as T,statusText:''};
 }
 then<A=Resultado<T>,B=never>(si?:((valor:Resultado<T>)=>A|PromiseLike<A>)|null,no?:((motivo:unknown)=>B|PromiseLike<B>)|null){return this.resolver().then(si,no);}
}
class ConsultaDatos<T=Dato> extends Pendiente<T>{
 constructor(private readonly transporte:Transporte,private readonly identidad:()=>Identidad|Promise<Identidad>,private readonly consulta:Consulta){super();}
 protected async enviar(){return this.transporte.consultar(this.consulta,await this.identidad());}
 private filtrar(columna:string,operador:Operador,valor:unknown,negado?:boolean){(this.consulta.filtros??=[]).push({columna,operador,valor:soloJson(valor),...(negado?{negado}:{})});return this;}
 /** Tras una escritura, pide las filas afectadas. */
 select(columnas='*'){this.consulta.columnas=columnas;return this;}
 eq(columna:string,valor:unknown){return this.filtrar(columna,'eq',valor);}
 neq(columna:string,valor:unknown){return this.filtrar(columna,'neq',valor);}
 gt(columna:string,valor:unknown){return this.filtrar(columna,'gt',valor);}
 gte(columna:string,valor:unknown){return this.filtrar(columna,'gte',valor);}
 lt(columna:string,valor:unknown){return this.filtrar(columna,'lt',valor);}
 lte(columna:string,valor:unknown){return this.filtrar(columna,'lte',valor);}
 is(columna:string,valor:boolean|null){return this.filtrar(columna,'is',valor);}
 in(columna:string,valores:readonly unknown[]){return this.filtrar(columna,'in',[...valores]);}
 like(columna:string,patron:string){return this.filtrar(columna,'like',patron);}
 ilike(columna:string,patron:string){return this.filtrar(columna,'ilike',patron);}
 not(columna:string,operador:Operador,valor:unknown){return this.filtrar(columna,operador,valor,true);}
 filter(columna:string,operador:Operador,valor:unknown){return this.filtrar(columna,operador,valor);}
 match(valores:Record<string,unknown>){for(const [c,v] of Object.entries(valores))this.eq(c,v);return this;}
 or(condiciones:string){(this.consulta.filtros??=[]).push({o:condiciones});return this;}
 order(columna:string,{ascending=true,nullsFirst}:{ascending?:boolean;nullsFirst?:boolean}={}){(this.consulta.orden??=[]).push({columna,ascendente:ascending,...(nullsFirst===undefined?{}:{nulosPrimero:nullsFirst})});return this;}
 limit(cantidad:number){this.consulta.limite=cantidad;return this;}
 range(desde:number,hasta:number){this.consulta.desde=desde;this.consulta.limite=hasta-desde+1;return this;}
 single(){this.consulta.una='single';return this;}
 maybeSingle(){this.consulta.una='maybeSingle';return this;}
 returns<N>(){return this as unknown as ConsultaDatos<N>;}
 overrideTypes<N>(){return this as unknown as ConsultaDatos<N>;}
}
class LlamadaDatos<T=Dato> extends Pendiente<T>{
 constructor(private readonly transporte:Transporte,private readonly identidad:()=>Identidad|Promise<Identidad>,private readonly funcion:string,private readonly args?:Record<string,unknown>){super();}
 protected async enviar(){return this.transporte.llamar(this.funcion,soloJson(this.args),await this.identidad());}
}
interface OpcionesConteo{count?:'exact'}
/** identidad: fija, o una función que la resuelva por solicitud a partir de la sesión ya validada. */
export function crearClienteDatos(transporte:Transporte,identidad:Identidad|(()=>Identidad|Promise<Identidad>)){
 const quien=typeof identidad==='function'?identidad:()=>identidad;
 return {
  from(tabla:string){
   const nueva=(consulta:Omit<Consulta,'tabla'>)=>new ConsultaDatos(transporte,quien,{tabla,...consulta});
   const contar=(o?:OpcionesConteo)=>o?.count?{contar:true}:{};
   return {
    select:(columnas='*',o?:OpcionesConteo&{head?:boolean})=>nueva({accion:'select',columnas,...contar(o),...(o?.head?{soloConteo:true}:{})}),
    insert:(filas:object|object[],o?:OpcionesConteo)=>nueva({accion:'insert',filas:soloJson(filas) as Consulta['filas'],...contar(o)}),
    update:(cambios:object,o?:OpcionesConteo)=>nueva({accion:'update',filas:soloJson(cambios) as Consulta['filas'],...contar(o)}),
    upsert:(filas:object|object[],o:OpcionesConteo&{onConflict?:string;ignoreDuplicates?:boolean}={})=>nueva({accion:'upsert',filas:soloJson(filas) as Consulta['filas'],...(o.onConflict?{enConflicto:o.onConflict}:{}),...(o.ignoreDuplicates?{ignorarDuplicados:true}:{}),...contar(o)}),
    delete:(o?:OpcionesConteo)=>nueva({accion:'delete',...contar(o)})
   };
  },
  rpc:(funcion:string,args?:Record<string,unknown>)=>new LlamadaDatos(transporte,quien,funcion,args)
 };
}
export type ClienteDatos=ReturnType<typeof crearClienteDatos>;
