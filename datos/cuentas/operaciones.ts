// Pasos síncronos (una transacción cada uno) de cuentas y sesiones. Solo los llama el servidor (rol servicio):
// el trabajo costoso (scrypt, red, correo) ocurre antes o después, en servicio.ts.
// Un rechazo se devuelve como {error}, no se lanza: así el conteo de intentos no se revierte.
import {normalizar} from '../conversion';
import {alBorrarUsuario} from '../escritura';
import {tablas} from '../esquema';
import {ErrorDatos,fechaTexto,type Contexto,type Identidad,type Valor} from '../tipos';
export type Metodo='clave'|'google'|'codigo'|'recuperacion'|'invitacion';
export type UsuarioAuth={id:string;aud:'authenticated';role:'authenticated';email?:string;email_confirmed_at?:string;last_sign_in_at?:string;banned_until?:string;created_at:string;user_metadata:Record<string,unknown>;app_metadata:{provider:string;providers:string[]}};
export type FactorAuth={id:string;friendly_name:string;factor_type:'totp';status:'verified'|'unverified';created_at:string};
export type Regla={clave:string;max:number;segundos:number};
/** Cupo de un correo saliente: `todas` deben tener lugar y de `alguna` basta una. Se gasta solo si el correo va a salir. */
export type CupoEnvio={todas:Regla[];alguna:Regla[]};
export type NuevaSesion={token:string;previa:string|null};
type Fila=Record<string,string|number|null>;
type FilaUsuario={id:string;email:string|null;clave:string|null;raw_user_meta_data:string;email_confirmed_at:string|null;last_sign_in_at:string|null;banned_until:string|null;created_at:string};
type FilaSesion={id:string;token_hash:string;user_id:string;aal:'aal1'|'aal2';factor_id:string|null;metodo:Metodo;creada_en:string;vista_en:string;vence_en:string;limite_en:string};
type Fallo={error:string};
const HORA=3600,DIA=86400;
/** Inactividad y duración máxima. La sesión con doble factor (panel) dura menos. */
export const DURACION={aal1:{inactiva:30*DIA,maxima:90*DIA},aal2:{inactiva:DIA,maxima:7*DIA}} as const;
export const VENCE={codigo:600,recovery:600,invite:DIA,email_change:DIA,registro:7*DIA,claveNueva:900,altaFactor:1800} as const;
const INTENTOS_CODIGO=5;
/** Con la contraseña ya comprometida, 30 códigos por día dan menos de 0,01 % diario de acertar. */
const reglasFactor=(id:string):Regla[]=>[{clave:`factor:corto:${id}`,max:5,segundos:300},{clave:`factor:dia:${id}`,max:30,segundos:DIA}];

const filas=<T=Fila>(ctx:Contexto,consulta:string,...p:Valor[])=>ctx.sql.exec(consulta,...p).toArray() as T[];
const una=<T=Fila>(ctx:Contexto,consulta:string,...p:Valor[])=>filas<T>(ctx,consulta,...p)[0] as T|undefined;
const ya=(ctx:Contexto)=>fechaTexto(ctx.ahora());
const dentro=(ctx:Contexto,segundos:number)=>fechaTexto(new Date(ctx.ahora().getTime()+segundos*1000));
const menor=(a:string,b:string)=>a<b?a:b;
const usuarioPorId=(ctx:Contexto,id:string)=>una<FilaUsuario>(ctx,'select * from auth_users where id=? and deleted_at is null',id);
const usuarioPorCorreo=(ctx:Contexto,correo:string)=>una<FilaUsuario>(ctx,'select * from auth_users where lower(email)=? and deleted_at is null',correo);
const vetado=(ctx:Contexto,u:FilaUsuario)=>!!u.banned_until&&u.banned_until>ya(ctx);
const conFactor=(ctx:Contexto,id:string)=>!!una(ctx,"select 1 x from auth_mfa_factors where user_id=? and status='verified'",id);
const metadatos=(u:FilaUsuario)=>JSON.parse(u.raw_user_meta_data) as Record<string,unknown>;
const idioma=(u:FilaUsuario):'es'|'en'=>metadatos(u).idioma==='en'?'en':'es';
function textoMetadatos(datos:Record<string,unknown>){
 const texto=JSON.stringify(datos);if(texto.length>10000)throw new ErrorDatos('validation_failed','METADATOS_GRANDES');return texto;
}
const guardarMetadatos=(ctx:Contexto,id:string,datos:Record<string,unknown>)=>{ctx.sql.exec('update auth_users set raw_user_meta_data=? where id=?',textoMetadatos(datos),id);};
function verUsuario(ctx:Contexto,u:FilaUsuario):UsuarioAuth{
 const google=!!una(ctx,'select 1 x from auth_identities where user_id=?',u.id),proveedores=[...(u.clave||!google?['email']:[]),...(google?['google']:[])];
 return {id:u.id,aud:'authenticated',role:'authenticated',created_at:u.created_at,user_metadata:metadatos(u),app_metadata:{provider:proveedores[0],providers:proveedores},
  ...(u.email?{email:u.email}:{}),...(u.email_confirmed_at?{email_confirmed_at:u.email_confirmed_at}:{}),...(u.last_sign_in_at?{last_sign_in_at:u.last_sign_in_at}:{}),...(u.banned_until?{banned_until:u.banned_until}:{})};
}
const verFactores=(ctx:Contexto,id:string)=>filas<FactorAuth>(ctx,'select id,nombre friendly_name,factor_type,status,created_at from auth_mfa_factors where user_id=? order by created_at,id',id);

/** Sesión vigente de un usuario que sigue existiendo y sin veto. */
function sesionViva(ctx:Contexto,hash:string|null|undefined){
 if(!hash)return null;
 const s=una<FilaSesion>(ctx,'select * from auth_sessions where token_hash=? and vence_en>?',hash,ya(ctx)),u=s&&usuarioPorId(ctx,s.user_id);
 return s&&u&&!vetado(ctx,u)?{s,u}:null;
}
/**
 * Identidad que corresponde a una sesión en este instante. La app no la usa: resuelve la identidad una vez por solicitud
 * (cuentas_sesion) y la envía ya resuelta, así que una revocación rige desde la solicitud siguiente, no a mitad de una en curso.
 * Las funciones del panel vuelven a comprobar la sesión y el factor dentro de su transacción (esAdministradorActivo).
 */
export function resolverIdentidad(ctx:Contexto,hash:string|null|undefined):Identidad{
 const v=sesionViva(ctx,hash);
 return v?{rol:'usuario',usuarioId:v.u.id,sesionId:v.s.id,aal:v.s.aal}:{rol:'anon'};
}
/** Borra lo vencido. Siempre escribe algo: así la espera por el guardado en disco es igual haya cuenta o no. */
function depurar(ctx:Contexto){
 ctx.sql.exec("insert or replace into auth_intentos values('depurado',1,?)",dentro(ctx,HORA));
 for(const t of ['auth_altas_factor','auth_sessions','auth_enlaces','auth_registros','auth_intentos','auth_usos'])ctx.sql.exec(`delete from ${t} where vence_en<=?`,ya(ctx));
}
/** Siempre crea identificador y token nuevos y borra la sesión que traía el navegador: evita la fijación de sesión. */
function crearSesion(ctx:Contexto,usuarioId:string,metodo:Metodo,n:NuevaSesion,factor:string|null=null){
 depurar(ctx);
 if(n.previa)ctx.sql.exec('delete from auth_sessions where token_hash=?',n.previa);
 const aal=factor?'aal2':'aal1',d=DURACION[aal];
 ctx.sql.exec('insert into auth_sessions values(?,?,?,?,?,?,?,?,?,?)',crypto.randomUUID(),n.token,usuarioId,aal,factor,metodo,ya(ctx),ya(ctx),dentro(ctx,d.inactiva),dentro(ctx,d.maxima));
}
/** Entrada nueva (no una rotación): también marca el último acceso. */
function entrar(ctx:Contexto,u:FilaUsuario,metodo:Metodo,n:NuevaSesion){
 crearSesion(ctx,u.id,metodo,n);ctx.sql.exec('update auth_users set last_sign_in_at=? where id=?',ya(ctx),u.id);
 return {usuario:verUsuario(ctx,usuarioPorId(ctx,u.id)!)};
}
/** Ventana fija. Se cuenta ANTES de comprobar, para que los intentos simultáneos no se cuelen. */
function consumir(ctx:Contexto,reglas:Regla[]){
 const actuales=reglas.map(r=>una<{cuenta:number}>(ctx,'select cuenta from auth_intentos where clave=? and vence_en>?',r.clave,ya(ctx))?.cuenta??0);
 if(reglas.some((r,i)=>actuales[i]>=r.max))return false;
 reglas.forEach((r,i)=>actuales[i]?ctx.sql.exec('update auth_intentos set cuenta=cuenta+1 where clave=?',r.clave):ctx.sql.exec('insert or replace into auth_intentos values(?,1,?)',r.clave,dentro(ctx,r.segundos)));
 return true;
}
const hayCupo=(ctx:Contexto,c?:CupoEnvio)=>!c||c.alguna.some(r=>consumir(ctx,[...c.todas,r]));
const devolver=(ctx:Contexto,claves:string[])=>claves.forEach(c=>ctx.sql.exec('update auth_intentos set cuenta=max(cuenta-1,0) where clave=?',c));
/** Marca de un solo uso (token de Google ya canjeado). */
function marcarUso(ctx:Contexto,hash:string,vence:string){
 if(una(ctx,'select 1 x from auth_usos where hash=?',hash))return false;
 ctx.sql.exec('insert into auth_usos values(?,0,?)',hash,vence);return true;
}
/** El correo quedó demostrado: se descartan los registros pendientes y sus claves. */
function confirmarCorreo(ctx:Contexto,u:FilaUsuario,clave:string|null){
 ctx.sql.exec('update auth_users set email_confirmed_at=?,clave=? where id=?',ya(ctx),clave,u.id);
 ctx.sql.exec('delete from auth_registros where user_id=?',u.id);
}
const cerrarTodo=(ctx:Contexto,id:string)=>{ctx.sql.exec('delete from auth_sessions where user_id=?',id);ctx.sql.exec('delete from auth_enlaces where user_id=?',id);};
/**
 * El primer factor de quien tiene perfil de administrador (activo o no) exige un permiso de un solo uso: con el buzón o con
 * Google no basta. Lo abre otro administrador con doble factor (funciones.ts) o permitirAltaFactor; importar nunca lo crea.
 */
const sinPermisoAlta=(ctx:Contexto,id:string)=>!!una(ctx,"select 1 x from perfiles where id=? and rol='administrador'",id)&&!una(ctx,'select 1 x from auth_altas_factor where user_id=? and vence_en>?',id,ya(ctx));
/** Abre el permiso si es un administrador vigente y confirmado que aún no tiene factor. */
export function abrirAltaFactor(ctx:Contexto,usuario:string|null|undefined,por:string){
 const u=usuario?usuarioPorId(ctx,usuario):undefined;
 if(!u||!u.email_confirmed_at||vetado(ctx,u)||!una(ctx,"select 1 x from perfiles where id=? and rol='administrador' and activo=1",u.id))throw new ErrorDatos('P0001','USUARIO_NO_EXISTE');
 if(conFactor(ctx,u.id))throw new ErrorDatos('P0001','FACTOR_EXISTENTE');
 const vence_en=dentro(ctx,VENCE.altaFactor);ctx.sql.exec('insert or replace into auth_altas_factor values(?,?,?)',u.id,por,vence_en);return {usuario:u.id,vence_en};
}
export const cerrarAltaFactor=(ctx:Contexto,id:string)=>{ctx.sql.exec('delete from auth_altas_factor where user_id=?',id);};
/** Para el mecanismo de operación del objeto (primer administrador tras importar). No es RPC ni operación de cuentas: la web no la alcanza. */
export function permitirAltaFactor(ctx:Contexto,a:{usuario?:string;correo?:string}){
 if(ctx.identidad.rol!=='servicio')throw new ErrorDatos('42501','SIN_PERMISO');
 return abrirAltaFactor(ctx,a.usuario??(a.correo?usuarioPorCorreo(ctx,a.correo.trim().toLowerCase())?.id:null),'operacion');
}
/**
 * Registro que nadie confirmó ni usó: no ocupa el correo frente a quien demuestre tener ese buzón. Ante cualquier dato
 * (pedidos, favoritos, perfil, estado, historial, Google, invitación o veto) se considera ocupado y no se toca.
 */
function sinDatos(ctx:Contexto,u:FilaUsuario){
 if(u.email_confirmed_at||u.clave||u.last_sign_in_at||u.banned_until)return false;
 const propias=[...Object.entries(tablas).flatMap(([t,d])=>d.foraneas.filter(f=>f.tabla==='auth.users').map(f=>[t,f.columna])),['gestiones_usuarios','usuario_id'],['gestiones_usuarios','actor_id'],['historial_roles_clientes','usuario_id'],['auth_identities','user_id'],['auth_mfa_factors','user_id'],['auth_sessions','user_id'],['auth_enlaces','user_id']];
 return !propias.some(([t,c])=>una(ctx,`select 1 x from ${t} where ${c}=? limit 1`,u.id));
}
/** ¿Puede esta sesión cambiar la clave? Recién llegada por enlace de correo, o con doble factor. */
function puedeCambiarClave(ctx:Contexto,s:FilaSesion){
 return s.aal==='aal2'||['recuperacion','invitacion'].includes(s.metodo)&&s.creada_en>dentro(ctx,-VENCE.claveNueva);
}

const operaciones={
 cuentas_consumir:(ctx:Contexto,a:{reglas:Regla[]})=>consumir(ctx,a.reglas),
 cuentas_sesion(ctx:Contexto,a:{sesion:string}){
  const v=sesionViva(ctx,a.sesion);if(!v)return null;
  // Renueva la inactividad como mucho una vez por hora, para no escribir en cada página.
  if(v.s.vista_en<dentro(ctx,-HORA))ctx.sql.exec('update auth_sessions set vista_en=?,vence_en=? where id=?',ya(ctx),menor(dentro(ctx,DURACION[v.s.aal].inactiva),v.s.limite_en),v.s.id);
  return {usuario:verUsuario(ctx,v.u),factores:verFactores(ctx,v.u.id),sesion:{id:v.s.id,aal:v.s.aal,metodo:v.s.metodo}};
 },
 cuentas_salir(ctx:Contexto,a:{sesion:string;alcance:'global'|'local'|'others'}){
  const s=una<FilaSesion>(ctx,'select * from auth_sessions where token_hash=?',a.sesion);if(!s)return;
  if(a.alcance==='local')ctx.sql.exec('delete from auth_sessions where id=?',s.id);
  else ctx.sql.exec('delete from auth_sessions where user_id=? and (?=1 or id<>?)',s.user_id,a.alcance==='global'?1:0,s.id);
 },
 /**
  * `clave` es la de la cuenta y `pendiente` la de un registro (primero el de este navegador). El servicio comprueba siempre las dos:
  * registrarse e ingresar con esa clave responde «sin confirmar» exista o no una cuenta con el correo.
  */
 cuentas_preparar_ingreso(ctx:Contexto,a:{correo:string;reglas:Regla[];registro?:string|null}):Fallo|{clave:string|null;pendiente:string|null;usuario:string|null}{
  if(!consumir(ctx,a.reglas))return {error:'over_request_rate_limit'};
  const u=usuarioPorCorreo(ctx,a.correo);if(!u)return {clave:null,pendiente:null,usuario:null};
  const r=una<{clave:string}>(ctx,'select clave from auth_registros where user_id=? and clave is not null and vence_en>? order by secreto_hash=? desc,creado_en desc,rowid desc limit 1',u.id,ya(ctx),a.registro??'');
  return {clave:u.email_confirmed_at?u.clave:null,pendiente:r?.clave??null,usuario:u.id};
 },
 /** `clave` es el hash ya comprobado: si cambió mientras se calculaba, no entra. `renovada` reemplaza uno del sistema anterior. */
 cuentas_completar_ingreso(ctx:Contexto,a:{usuario:string;clave:string;nueva:NuevaSesion;registro:string;devolver:string[];renovada?:string}):Fallo|{usuario:UsuarioAuth}{
  const u=usuarioPorId(ctx,a.usuario);if(!u)return {error:'invalid_credentials'};
  if(!u.email_confirmed_at||u.clave!==a.clave){
   // Demostró la clave de un registro: este navegador queda ligado a él y, si la cuenta no existía, podrá confirmarlo con el código.
   return ctx.sql.exec('update auth_registros set secreto_hash=? where user_id=? and clave=? returning 1 x',a.registro,u.id,a.clave).toArray().length?{error:'email_not_confirmed'}:{error:'invalid_credentials'};
  }
  if(vetado(ctx,u))return {error:'user_banned'};
  if(a.renovada)ctx.sql.exec('update auth_users set clave=? where id=? and clave=?',a.renovada,u.id,a.clave);
  devolver(ctx,a.devolver);return entrar(ctx,u,'clave',a.nueva);
 },
 /**
  * La clave queda pendiente en el registro hasta que alguien demuestre tener el correo. También se anota si la cuenta ya existe:
  * no la modifica, y hace que el ingreso posterior responda igual. `enviar` sí distingue los casos y no debe salir del servidor.
  */
 cuentas_registrar(ctx:Contexto,a:{correo:string;clave:string;metadatos:Record<string,unknown>;registro:string;codigo:string;envio?:CupoEnvio}):{enviar:boolean;idioma:'es'|'en'}{
  depurar(ctx);const lengua=a.metadatos.idioma==='en'?'en':'es',datos=textoMetadatos(a.metadatos);
  let u=usuarioPorCorreo(ctx,a.correo);
  if(!u){const id=crypto.randomUUID();ctx.sql.exec('insert into auth_users(id,email,created_at) values(?,?,?)',id,a.correo,ya(ctx));guardarMetadatos(ctx,id,a.metadatos);u=usuarioPorId(ctx,id)!;}
  // Un código que no se envía nace vencido: registrarse muchas veces no da más intentos de adivinar.
  const enviar=!u.email_confirmed_at&&!vetado(ctx,u)&&hayCupo(ctx,a.envio);
  ctx.sql.exec('insert into auth_registros values(?,?,?,?,?,?,0,?,?)',a.registro,u.id,a.clave,datos,a.codigo,enviar?dentro(ctx,VENCE.codigo):ya(ctx),ya(ctx),dentro(ctx,VENCE.registro));
  return {enviar,idioma:lengua};
 },
 cuentas_reenviar(ctx:Contexto,a:{correo:string;registro:string|null;nuevoRegistro:string;codigo:string;envio?:CupoEnvio}):{enviar:boolean;idioma:'es'|'en'}{
  depurar(ctx);const u=usuarioPorCorreo(ctx,a.correo);if(!u)return {enviar:false,idioma:'es'};
  const enviar=!u.email_confirmed_at&&!vetado(ctx,u)&&hayCupo(ctx,a.envio);
  const propio=a.registro&&una(ctx,'select 1 x from auth_registros where secreto_hash=? and user_id=?',a.registro,u.id);
  if(propio&&!enviar)ctx.sql.exec('update auth_registros set secreto_hash=? where secreto_hash=?',a.nuevoRegistro,a.registro);// Conserva el código ya enviado.
  else if(propio)ctx.sql.exec('update auth_registros set secreto_hash=?,codigo_hash=?,codigo_vence_en=?,intentos=0 where secreto_hash=?',a.nuevoRegistro,a.codigo,dentro(ctx,VENCE.codigo),a.registro);
  else ctx.sql.exec('insert into auth_registros values(?,?,null,null,?,?,0,?,?)',a.nuevoRegistro,u.id,a.codigo,enviar?dentro(ctx,VENCE.codigo):ya(ctx),ya(ctx),dentro(ctx,VENCE.registro));
  return {enviar,idioma:idioma(u)};
 },
 /**
  * El código demuestra el correo; la clave solo se toma del registro hecho en ESTE navegador.
  * Así, quien registre antes un correo ajeno no deja su propia clave en la cuenta de la víctima.
  * Cada navegador gasta los intentos de su propio registro. Un código enviado a otro registro también sirve (la persona usa
  * el último que recibió), pero con un cupo aparte por correo, `ajenos`: agotarlo no afecta al código propio de nadie.
  */
 cuentas_verificar_codigo(ctx:Contexto,a:{correo:string;codigo:string;registro:string|null;nueva:NuevaSesion;reglas:Regla[];ajenos:Regla[]}):Fallo|{usuario:UsuarioAuth}{
  if(!consumir(ctx,a.reglas))return {error:'over_request_rate_limit'};
  const u=usuarioPorCorreo(ctx,a.correo);if(!u||u.email_confirmed_at)return {error:'otp_expired'};
  const activos=filas<{secreto_hash:string;codigo_hash:string}>(ctx,'select secreto_hash,codigo_hash from auth_registros where user_id=? and codigo_vence_en>? and intentos<?',u.id,ya(ctx),INTENTOS_CODIGO);
  if(!activos.some(r=>r.secreto_hash===a.registro&&r.codigo_hash===a.codigo)&&!(consumir(ctx,a.ajenos)&&activos.some(r=>r.codigo_hash===a.codigo))){
   ctx.sql.exec('update auth_registros set intentos=intentos+1 where secreto_hash=? and user_id=?',a.registro,u.id);return {error:'otp_expired'};
  }
  if(vetado(ctx,u))return {error:'user_banned'};
  const propio=a.registro?una<{clave:string|null;metadatos:string|null}>(ctx,'select clave,metadatos from auth_registros where secreto_hash=? and user_id=?',a.registro,u.id):undefined;
  if(propio?.metadatos)guardarMetadatos(ctx,u.id,JSON.parse(propio.metadatos));
  confirmarCorreo(ctx,u,propio?.clave??null);cerrarTodo(ctx,u.id);
  return entrar(ctx,u,propio?.clave?'clave':'codigo',a.nueva);
 },
 cuentas_crear_enlace(ctx:Contexto,a:{correo:string;tipo:'recovery'|'invite';hash:string;envio?:CupoEnvio}):Fallo|{enviar:boolean;idioma:'es'|'en'}{
  depurar(ctx);let u=usuarioPorCorreo(ctx,a.correo);
  if(a.tipo==='invite'){
   if(u?.clave)return {error:'email_exists'};
   if(!u){const id=crypto.randomUUID();ctx.sql.exec('insert into auth_users(id,email,created_at) values(?,?,?)',id,a.correo,ya(ctx));u=usuarioPorId(ctx,id)!;}
  }
  if(!u||vetado(ctx,u)||!hayCupo(ctx,a.envio))return {enviar:false,idioma:'es'};
  ctx.sql.exec('insert into auth_enlaces(hash,tipo,user_id,correo,vence_en) values(?,?,?,?,?)',a.hash,a.tipo,u.id,a.correo,dentro(ctx,VENCE[a.tipo]));
  return {enviar:true,idioma:idioma(u)};
 },
 cuentas_usar_enlace(ctx:Contexto,a:{hash:string;tipo:'recovery'|'invite';nueva:NuevaSesion}):Fallo|{usuario:UsuarioAuth}{
  const e=una<{user_id:string;correo:string}>(ctx,'select user_id,correo from auth_enlaces where hash=? and tipo=? and vence_en>?',a.hash,a.tipo,ya(ctx));
  const u=e&&usuarioPorId(ctx,e.user_id);if(!u||u.email?.toLowerCase()!==e!.correo)return {error:'otp_expired'};
  ctx.sql.exec('delete from auth_enlaces where user_id=? and tipo in (\'recovery\',\'invite\')',u.id);
  if(vetado(ctx,u))return {error:'user_banned'};
  if(!u.email_confirmed_at)confirmarCorreo(ctx,u,null);
  return entrar(ctx,u,a.tipo==='recovery'?'recuperacion':'invitacion',a.nueva);
 },
 cuentas_autorizar_clave(ctx:Contexto,a:{sesion:string|null}):Fallo|{clave:string|null}{
  const v=sesionViva(ctx,a.sesion);if(!v)return {error:'session_not_found'};
  return puedeCambiarClave(ctx,v.s)?{clave:v.u.clave}:{error:'reauthentication_needed'};
 },
 /** Cierra todas las sesiones y enlaces, y devuelve una sesión nueva. No toca los factores ni sube el nivel de acceso. */
 cuentas_cambiar_clave(ctx:Contexto,a:{sesion:string;anterior:string|null;clave:string;nueva:NuevaSesion}):Fallo|{usuario:UsuarioAuth;correo:string|null;idioma:'es'|'en'}{
  const v=sesionViva(ctx,a.sesion);if(!v)return {error:'session_not_found'};
  if(!puedeCambiarClave(ctx,v.s)||v.u.clave!==a.anterior)return {error:'reauthentication_needed'};
  ctx.sql.exec('update auth_users set clave=? where id=?',a.clave,v.u.id);cerrarTodo(ctx,v.u.id);
  crearSesion(ctx,v.u.id,'clave',a.nueva,v.s.factor_id);
  return {usuario:verUsuario(ctx,usuarioPorId(ctx,v.u.id)!),correo:v.u.email,idioma:idioma(v.u)};
 },
 cuentas_metadatos(ctx:Contexto,a:{sesion:string|null;datos:Record<string,unknown>}):Fallo|{usuario:UsuarioAuth}{
  const v=sesionViva(ctx,a.sesion);if(!v)return {error:'session_not_found'};
  guardarMetadatos(ctx,v.u.id,{...metadatos(v.u),...a.datos});return {usuario:verUsuario(ctx,usuarioPorId(ctx,v.u.id)!)};
 },
 /** Exige confirmar desde los dos buzones. Si el correo ya es de otra cuenta, o agotó su cupo, responde igual pero no le escribe. */
 cuentas_pedir_correo(ctx:Contexto,a:{sesion:string|null;nuevo:string;hashActual:string;hashNuevo:string;reglas:Regla[];envio?:CupoEnvio}):Fallo|{usuario:UsuarioAuth;actual:string|null;escribirNuevo:boolean;idioma:'es'|'en'}{
  const v=sesionViva(ctx,a.sesion);if(!v)return {error:'session_not_found'};
  if(v.s.aal!=='aal2'&&conFactor(ctx,v.u.id))return {error:'insufficient_aal'};
  if(!consumir(ctx,a.reglas))return {error:'over_email_send_rate_limit'};
  depurar(ctx);const otra=usuarioPorCorreo(ctx,a.nuevo),escribirNuevo=(!otra||sinDatos(ctx,otra))&&hayCupo(ctx,a.envio);
  ctx.sql.exec("delete from auth_enlaces where user_id=? and tipo='email_change'",v.u.id);
  for(const [hash,lado] of [[a.hashActual,'actual'],[a.hashNuevo,'nuevo']])ctx.sql.exec("insert into auth_enlaces values(?,'email_change',?,?,?,?,0,?)",hash,v.u.id,v.u.email??'',a.nuevo,lado,dentro(ctx,VENCE.email_change));
  return {usuario:verUsuario(ctx,v.u),actual:v.u.email,escribirNuevo,idioma:idioma(v.u)};
 },
 cuentas_confirmar_correo(ctx:Contexto,a:{hash:string}):Fallo|{aplicado:boolean;anterior:string|null;idioma:'es'|'en'}{
  const e=una<{user_id:string;correo:string;nuevo:string}>(ctx,"select user_id,correo,nuevo from auth_enlaces where hash=? and tipo='email_change' and confirmado=0 and vence_en>?",a.hash,ya(ctx));
  const u=e&&usuarioPorId(ctx,e.user_id);if(!u||vetado(ctx,u)||(u.email??'')!==e!.correo)return {error:'otp_expired'};
  ctx.sql.exec('update auth_enlaces set confirmado=1 where hash=?',a.hash);
  if(una(ctx,"select 1 x from auth_enlaces where user_id=? and tipo='email_change' and confirmado=0",u.id))return {aplicado:false,anterior:null,idioma:idioma(u)};
  const otra=usuarioPorCorreo(ctx,e!.nuevo);if(otra&&!sinDatos(ctx,otra))return {error:'otp_expired'};
  if(otra)ctx.sql.exec('delete from auth_users where id=?',otra.id);// Registro abandonado: el buzón acaba de demostrar que es de esta persona.
  ctx.sql.exec('update auth_users set email=? where id=?',e!.nuevo,u.id);ctx.sql.exec('delete from auth_enlaces where user_id=?',u.id);
  return {aplicado:true,anterior:u.email,idioma:idioma(u)};
 },
 /** El `state` viaja firmado en la cookie; aquí solo se marca como usado. Iniciar el acceso no escribe nada. */
 cuentas_consumir_oauth(ctx:Contexto,a:{estado:string;vence:string;reglas:Regla[]}):Fallo|{ok:true}{
  if(!consumir(ctx,a.reglas))return {error:'over_request_rate_limit'};
  depurar(ctx);return marcarUso(ctx,a.estado,a.vence)?{ok:true}:{error:'bad_oauth_state'};
 },
 /**
  * Identidad por `sub`, nunca por correo. Si el correo ya tiene cuenta confirmada se vincula solo cuando Google
  * es la autoridad de ese buzón; si no, debe entrar con su contraseña. A un administrador no se le vincula nunca por correo.
  */
 cuentas_ingreso_google(ctx:Contexto,a:{sub:string;correo:string;autoridad:boolean;metadatos:Record<string,unknown>;marca:string;marcaVence:string;nueva:NuevaSesion}):Fallo|{usuario:UsuarioAuth;vinculado:boolean;idioma:'es'|'en'}{
  if(!marcarUso(ctx,a.marca,a.marcaVence))return {error:'bad_jwt'};
  const identidad=una<{user_id:string}>(ctx,"select user_id from auth_identities where proveedor='google' and sub=?",a.sub);
  let u=identidad?usuarioPorId(ctx,identidad.user_id):usuarioPorCorreo(ctx,a.correo),vinculado=false;
  if(identidad&&!u)return {error:'bad_jwt'};
  if(u&&vetado(ctx,u))return {error:'user_banned'};
  if(!identidad){
   if(u&&una(ctx,"select 1 x from perfiles where id=? and rol='administrador'",u.id))return {error:'identity_requires_password'};
   if(u?.email_confirmed_at){
    if(!a.autoridad)return {error:'identity_requires_password'};
    vinculado=true;
   }else if(u){
    // Registro sin confirmar: nadie demostró ese correo. Se descarta su clave pendiente y sus datos.
    confirmarCorreo(ctx,u,null);cerrarTodo(ctx,u.id);guardarMetadatos(ctx,u.id,{});
   }else{const id=crypto.randomUUID();ctx.sql.exec('insert into auth_users(id,email,email_confirmed_at,created_at) values(?,?,?,?)',id,a.correo,ya(ctx),ya(ctx));u=usuarioPorId(ctx,id)!;}
   ctx.sql.exec("insert into auth_identities values('google',?,?,?,?)",a.sub,u.id,a.correo,ya(ctx));
  }
  u=usuarioPorId(ctx,u!.id)!;guardarMetadatos(ctx,u.id,{...a.metadatos,...metadatos(u)});
  return {...entrar(ctx,u,'google',a.nueva),vinculado,idioma:idioma(u)};
 },
 /** Alta de factor: primer factor validado (clave o Google, no un enlace) y sin factor previo, salvo que ya tenga doble factor. A un administrador se le exige además el permiso de alta. */
 cuentas_crear_factor(ctx:Contexto,a:{sesion:string|null;id:string;secreto:string;nombre:string}):Fallo|{ok:true}{
  const v=sesionViva(ctx,a.sesion);if(!v)return {error:'session_not_found'};
  if(v.s.aal!=='aal2'){
   if(conFactor(ctx,v.u.id))return {error:'insufficient_aal'};
   if(v.s.metodo!=='clave'&&v.s.metodo!=='google')return {error:'reauthentication_needed'};
   if(sinPermisoAlta(ctx,v.u.id))return {error:'mfa_enrollment_not_allowed'};
  }
  if(verFactores(ctx,v.u.id).length>=10)return {error:'too_many_enrolled_mfa_factors'};
  ctx.sql.exec('insert into auth_mfa_factors(id,user_id,nombre,secreto,created_at) values(?,?,?,?,?)',a.id,v.u.id,a.nombre,a.secreto,ya(ctx));
  return {ok:true};
 },
 cuentas_preparar_factor(ctx:Contexto,a:{sesion:string|null;factor:string}):Fallo|{secreto:string;usuario:string}{
  const v=sesionViva(ctx,a.sesion);if(!v)return {error:'session_not_found'};
  if(!consumir(ctx,reglasFactor(v.u.id)))return {error:'over_request_rate_limit'};
  const f=una<{secreto:string}>(ctx,'select secreto from auth_mfa_factors where id=? and user_id=?',a.factor,v.u.id);
  return f?{secreto:f.secreto,usuario:v.u.id}:{error:'mfa_factor_not_found'};
 },
 /** Repite todas las condiciones dentro de la transacción y exige un paso mayor al último: un código sirve una sola vez. */
 cuentas_verificar_factor(ctx:Contexto,a:{sesion:string;factor:string;secreto:string;paso:number;nueva:NuevaSesion}):Fallo|{usuario:UsuarioAuth;alta:boolean;correo:string|null;idioma:'es'|'en'}{
  const v=sesionViva(ctx,a.sesion);if(!v)return {error:'session_not_found'};
  const f=una<{status:string;ultimo_paso:number}>(ctx,'select status,ultimo_paso from auth_mfa_factors where id=? and user_id=? and secreto=?',a.factor,v.u.id,a.secreto);
  if(!f)return {error:'mfa_factor_not_found'};
  const alta=f.status!=='verified';
  if(alta&&v.s.aal!=='aal2'&&(conFactor(ctx,v.u.id)||v.s.metodo!=='clave'&&v.s.metodo!=='google'))return {error:'insufficient_aal'};
  if(alta&&v.s.aal!=='aal2'&&sinPermisoAlta(ctx,v.u.id))return {error:'mfa_enrollment_not_allowed'};
  if(a.paso<=f.ultimo_paso)return {error:'mfa_verification_failed'};
  ctx.sql.exec("update auth_mfa_factors set ultimo_paso=?,status='verified' where id=?",a.paso,a.factor);
  cerrarAltaFactor(ctx,v.u.id);
  if(alta)ctx.sql.exec("delete from auth_sessions where user_id=? and aal='aal1'",v.u.id);
  devolver(ctx,reglasFactor(v.u.id).map(r=>r.clave));crearSesion(ctx,v.u.id,v.s.metodo,a.nueva,a.factor);
  return {usuario:verUsuario(ctx,v.u),alta,correo:v.u.email,idioma:idioma(v.u)};
 },
 cuentas_quitar_factor(ctx:Contexto,a:{sesion:string|null;factor:string}):Fallo|{verificado:boolean;correo:string|null;idioma:'es'|'en'}{
  const v=sesionViva(ctx,a.sesion);if(!v)return {error:'session_not_found'};
  const f=una<{status:string}>(ctx,'select status from auth_mfa_factors where id=? and user_id=?',a.factor,v.u.id);if(!f)return {error:'mfa_factor_not_found'};
  if(f.status==='verified'&&v.s.aal!=='aal2')return {error:'insufficient_aal'};
  ctx.sql.exec('delete from auth_mfa_factors where id=?',a.factor);// Las sesiones que nacieron de ese factor caen en cascada.
  return {verificado:f.status==='verified',correo:v.u.email,idioma:idioma(v.u)};
 },
 cuentas_admin_ver(ctx:Contexto,a:{usuario:string}):Fallo|{usuario:UsuarioAuth;factores:FactorAuth[]}{
  const u=usuarioPorId(ctx,a.usuario);return u?{usuario:verUsuario(ctx,u),factores:verFactores(ctx,u.id)}:{error:'user_not_found'};
 },
 cuentas_admin_actualizar(ctx:Contexto,a:{usuario:string;datos?:Record<string,unknown>;correo?:string;confirmar?:boolean;vetoSegundos?:number|null}):Fallo|{usuario:UsuarioAuth}{
  const u=usuarioPorId(ctx,a.usuario);if(!u)return {error:'user_not_found'};
  if(a.correo&&a.correo!==u.email?.toLowerCase()){
   if(usuarioPorCorreo(ctx,a.correo))return {error:'email_exists'};
   ctx.sql.exec('update auth_users set email=?,email_confirmed_at=? where id=?',a.correo,a.confirmar?ya(ctx):null,u.id);
   ctx.sql.exec('delete from auth_registros where user_id=?',u.id);cerrarTodo(ctx,u.id);
  }
  if(a.datos)guardarMetadatos(ctx,u.id,{...metadatos(u),...a.datos});
  if(a.vetoSegundos!==undefined){
   ctx.sql.exec('update auth_users set banned_until=? where id=?',a.vetoSegundos===null?null:dentro(ctx,a.vetoSegundos),u.id);
   if(a.vetoSegundos!==null)cerrarTodo(ctx,u.id);
  }
  return {usuario:verUsuario(ctx,usuarioPorId(ctx,u.id)!)};
 },
 cuentas_admin_borrar(ctx:Contexto,a:{usuario:string}):Fallo|{ok:true}{
  if(!usuarioPorId(ctx,a.usuario))return {error:'user_not_found'};
  alBorrarUsuario(ctx,a.usuario);// Pedidos y soporte se conservan sin dueño; perfil, favoritos y datos de compra se eliminan.
  ctx.sql.exec('delete from auth_users where id=?',a.usuario);return {ok:true};
 },
 /** Recuperación supervisada: quita el doble factor y cierra todas las sesiones. Para que un administrador registre otro, quien supervisa llama después a permitir_alta_factor. */
 cuentas_admin_quitar_factor(ctx:Contexto,a:{usuario:string;factor:string}):Fallo|{correo:string|null;idioma:'es'|'en'}{
  const u=usuarioPorId(ctx,a.usuario);
  if(!u||!ctx.sql.exec('delete from auth_mfa_factors where id=? and user_id=? returning id',a.factor,a.usuario).toArray().length)return {error:'mfa_factor_not_found'};
  ctx.sql.exec('delete from auth_sessions where user_id=?',u.id);return {correo:u.email,idioma:idioma(u)};
 },
 /** Conserva los uuid. Sin claves ni factores: cada persona los crea de nuevo. Repetirla no pisa lo ya creado. Un administrador debe venir confirmado. */
 cuentas_importar(ctx:Contexto,a:{usuarios:{id:string;email:string|null;raw_user_meta_data?:Record<string,unknown>|null;email_confirmed_at?:string|null;last_sign_in_at?:string|null;banned_until?:string|null;created_at:string}[];identidades?:{sub:string;user_id:string;email?:string|null;created_at:string}[]}){
  const fecha=(v:string|null|undefined)=>normalizar('fecha',v) as string|null;
  for(const u of a.usuarios)ctx.sql.exec('insert into auth_users(id,email,raw_user_meta_data,email_confirmed_at,last_sign_in_at,banned_until,created_at) values(?,?,?,?,?,?,?) on conflict(id) do nothing',normalizar('uuid',u.id) as string,u.email?.toLowerCase()??null,JSON.stringify(u.raw_user_meta_data??{}),fecha(u.email_confirmed_at),fecha(u.last_sign_in_at),fecha(u.banned_until),fecha(u.created_at));
  for(const i of a.identidades??[])ctx.sql.exec("insert into auth_identities values('google',?,?,?,?) on conflict(proveedor,sub) do nothing",i.sub,normalizar('uuid',i.user_id) as string,i.email?.toLowerCase()??null,fecha(i.created_at));
  if(una(ctx,"select 1 x from perfiles p join auth_users u on u.id=p.id where p.rol='administrador' and u.email_confirmed_at is null"))throw new ErrorDatos('P0001','ADMINISTRADOR_SIN_CONFIRMAR');
  return {usuarios:una<{n:number}>(ctx,'select count(*) n from auth_users')!.n,identidades:una<{n:number}>(ctx,'select count(*) n from auth_identities')!.n};
 }
};
export type Operaciones=typeof operaciones;
/** Registro para el objeto. Rechaza cualquier identidad que no sea la del servidor. */
export const operacionesCuentas=Object.fromEntries(Object.entries(operaciones).map(([nombre,f])=>[nombre,(ctx:Contexto,args:Record<string,unknown>)=>{
 if(ctx.identidad.rol!=='servicio')throw new ErrorDatos('42501',`permission denied for function ${nombre}`);
 return (f as (c:Contexto,a:never)=>unknown)(ctx,args as never);
}])) as {[K in keyof Operaciones]:(ctx:Contexto,args:Record<string,unknown>)=>ReturnType<Operaciones[K]>};
/** Preguntas del núcleo (datos/enganche.ts). */
export const existeUsuario=(ctx:Contexto,id:string)=>!!una(ctx,'select 1 x from auth_users where id=?',id);
export const correoConfirmado=(ctx:Contexto,id:string)=>una<{email:string|null}>(ctx,'select email from auth_users where id=? and deleted_at is null and email_confirmed_at is not null',id)?.email??null;
