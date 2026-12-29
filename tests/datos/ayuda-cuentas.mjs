// Entorno en memoria: SQLite local, reloj controlado, correos capturados y navegadores con su propia bandeja de cookies.
import {randomBytes} from 'node:crypto';
import {abrirLocal} from '../../datos/local.ts';
import {fechaTexto} from '../../datos/tipos.ts';
import {migracionesCuentas} from '../../datos/cuentas/esquema.ts';
import {operacionesCuentas,resolverIdentidad} from '../../datos/cuentas/operaciones.ts';
import {funcionesCuentas} from '../../datos/cuentas/funciones.ts';
import {crearServicioCuentas} from '../../datos/cuentas/servicio.ts';
import {crearAuth,crearAuthAdmin} from '../../src/lib/datos/cuenta-cliente.ts';
export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const CLAVE='Segura!123',ORIGEN='https://sgsolutionscr.com';
/** Copia mínima de las tablas públicas; las reales las define el núcleo. */
const publicas=`create table perfiles(id text primary key references auth_users(id) on delete cascade,nombre text not null,rol text not null,activo integer not null,creado_en text not null);
create table estado_cuentas_usuario(usuario_id text primary key references auth_users(id) on delete cascade,estado text not null,version integer not null default 0);
create table gestiones_usuarios(id integer primary key,usuario_id text not null,actor_id text not null,accion text not null,creado_en text not null);
create table historial_roles_clientes(id integer primary key,usuario_id text not null,rol_anterior text,rol_nuevo text,asignado_por text not null,creado_en text not null);`;
export function base(){const db=abrirLocal();for(const m of migracionesCuentas)db.sql.exec(m);db.sql.exec(publicas);return db;}
export function entorno({google}={}){
 const db=base(),reloj={t:Date.parse('2026-12-29T15:00:00Z')},ahora=()=>new Date(reloj.t),correos=[],tareas=[],llamadas=[];let caido=false;
 const llamar=async(nombre,args)=>{if(caido)throw new Error('SIN_CONEXION');llamadas.push(nombre);return structuredClone(db.transaccion(()=>operacionesCuentas[nombre]({sql:db.sql,identidad:{rol:'servicio'},ahora},structuredClone(args))));};
 const servicio=crearServicioCuentas({llamar,llave:randomBytes(32).toString('base64'),origen:ORIGEN,enviar:async c=>{correos.push(c);},despues:t=>tareas.push(t()),google,ahora});
 const rpcCon=(hash,nombre,args={})=>{const f=()=>funcionesCuentas[nombre]({sql:db.sql,identidad:resolverIdentidad({sql:db.sql,ahora},hash),ahora},args);try{return {data:db.transaccion(f),error:null};}catch(e){return {data:null,error:{code:e.code,message:e.message}};}};
 function navegador(ip='190.1.1.1'){
  const galletas=new Map(),puestas=[];
  // Un cliente nuevo por solicitud, como en la app.
  const nuevo=()=>crearAuth({servicio,seguro:true,ip,cookies:{get:n=>galletas.get(n),set:(n,v,o)=>{puestas.push([n,v,o]);if(o.maxAge)galletas.set(n,v);else galletas.delete(n);}}});
  return {galletas,puestas,get auth(){return nuevo();},rpc:(n,a)=>rpcCon(nuevo().credencial(),n,a)};
 }
 return {db,reloj,ahora,correos,llamadas,servicio,llamar,navegador,rpcCon,admin:crearAuthAdmin(servicio),caer:v=>{caido=v;},
  avanzar:s=>{reloj.t+=s*1000;},esperar:()=>Promise.all(tareas),fila:(q,...p)=>db.sql.exec(q,...p).toArray()[0],
  async ultimo(){await Promise.all(tareas);return correos.at(-1);},
  async codigo(){return /\b\d{6}\b/.exec((await this.ultimo()).texto)[0];},
  async enlace(){return new URL(/https:\/\/\S+(token_hash|access_token)\S+/.exec((await this.ultimo()).texto)[0]);},
  importar:(usuarios,identidades=[])=>llamar('cuentas_importar',{usuarios:usuarios.map(u=>({created_at:'2026-01-01T00:00:00Z',email_confirmed_at:'2026-01-01T00:00:00Z',...u})),identidades}),
  perfil(usuario,rol='administrador',activo=1){db.sql.exec('insert into perfiles values(?,?,?,?,?)',usuario,'Prueba',rol,activo,fechaTexto(ahora()));},
  async cliente(correo,ip){const n=navegador(ip);await n.auth.signUp({email:correo,password:CLAVE,options:{data:{nombre_completo:'Ana Prueba',idioma:'es'}}});const r=await n.auth.verifyOtp({email:correo,token:await this.codigo(),type:'email'});if(r.error)throw new Error(r.error.code);return Object.assign(n,{id:r.data.user.id});}
 };
}
