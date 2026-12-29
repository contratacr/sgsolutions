// Entorno en memoria: SQLite local, reloj controlado, correos capturados y navegadores con su propia bandeja de cookies.
import {randomBytes} from 'node:crypto';
import {abrirLocal} from '../../datos/local.ts';
import {fechaTexto} from '../../datos/tipos.ts';
import {aplicarMigraciones} from '../../datos/esquema.ts';
import {llamarFuncion} from '../../datos/funciones/index.ts';
import {ejecutarCuentas,migracionesCuentas,resolverIdentidad} from '../../datos/cuentas/index.ts';
import {crearServicioCuentas} from '../../datos/cuentas/servicio.ts';
import {crearAuth,crearAuthAdmin} from '../../src/lib/datos/cuenta-cliente.ts';
export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const CLAVE='Segura!123',ORIGEN='https://sgsolutionscr.com';
export function base(ahora=()=>new Date()){const db=abrirLocal();for(const lista of [undefined,migracionesCuentas])aplicarMigraciones({sql:db.sql,ahora},lista);return db;}
export function entorno({google}={}){
 const db=base(),reloj={t:Date.parse('2026-12-29T15:00:00Z')},ahora=()=>new Date(reloj.t),correos=[],tareas=[],llamadas=[],argumentos={};let caido=false;
 const llamar=async(nombre,args)=>{if(caido)throw new Error('SIN_CONEXION');llamadas.push(nombre);argumentos[nombre]=args;return structuredClone(ejecutarCuentas({...db,ahora},nombre,structuredClone(args)));};
 const servicio=crearServicioCuentas({llamar,llave:randomBytes(32).toString('base64'),origen:ORIGEN,enviar:async c=>{correos.push(c);},despues:t=>tareas.push(t()),google,ahora});
 const rpcCon=(hash,nombre,args={})=>{const f=()=>llamarFuncion({sql:db.sql,identidad:resolverIdentidad({sql:db.sql,ahora},hash),ahora},nombre,args);try{return {data:db.transaccion(f),error:null};}catch(e){return {data:null,error:{code:e.code,message:e.message}};}};
 function navegador(ip='190.1.1.1'){
  const galletas=new Map(),puestas=[];
  // Un cliente nuevo por solicitud, como en la app.
  const nuevo=()=>crearAuth({servicio,seguro:true,ip,cookies:{get:n=>galletas.get(n),set:(n,v,o)=>{puestas.push([n,v,o]);if(o.maxAge)galletas.set(n,v);else galletas.delete(n);}}});
  return {galletas,puestas,get auth(){return nuevo();},rpc:(n,a)=>rpcCon(nuevo().credencial(),n,a)};
 }
 return {db,reloj,ahora,correos,llamadas,argumentos,servicio,llamar,navegador,rpcCon,admin:crearAuthAdmin(servicio),caer:v=>{caido=v;},
  avanzar:s=>{reloj.t+=s*1000;},esperar:()=>Promise.all(tareas),fila:(q,...p)=>db.sql.exec(q,...p).toArray()[0],
  async ultimo(){await Promise.all(tareas);return correos.at(-1);},
  async codigo(){return /\b\d{6}\b/.exec((await this.ultimo()).texto)[0];},
  async enlace(){return new URL(/https:\/\/\S+(token_hash|access_token)\S+/.exec((await this.ultimo()).texto)[0]);},
  importar:(usuarios,identidades=[])=>llamar('cuentas_importar',{usuarios:usuarios.map(u=>({created_at:'2026-01-01T00:00:00Z',email_confirmed_at:'2026-01-01T00:00:00Z',...u})),identidades}),
  perfil(usuario,rol='administrador',activo=1){db.sql.exec('insert into perfiles values(?,?,?,?,?)',usuario,'Prueba',rol,activo,fechaTexto(ahora()));},
  /** Permiso de alta del primer factor, como lo abre la operación interna del objeto. */
  async permiso(usuario){const {permitirAltaFactor}=await import('../../datos/cuentas/index.ts');return db.transaccion(()=>permitirAltaFactor({sql:db.sql,identidad:{rol:'servicio'},ahora},{usuario}));},
  async cliente(correo,ip){const n=navegador(ip);await n.auth.signUp({email:correo,password:CLAVE,options:{data:{nombre_completo:'Ana Prueba',idioma:'es'}}});const r=await n.auth.verifyOtp({email:correo,token:await this.codigo(),type:'email'});if(r.error)throw new Error(r.error.code);return Object.assign(n,{id:r.data.user.id});}
 };
}
