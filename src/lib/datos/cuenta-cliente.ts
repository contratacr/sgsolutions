// Objeto `auth` con la forma de supabase-js que usa la app: {data,error}, códigos y status.
// Sin `next` ni `server-only` para poder probarlo en Node; lo crea el servidor y va detrás de SG_DATOS.
import {renderSVG} from 'uqr';
import {sha256} from '../../../datos/cuentas/cripto';
import {DURA_NAVEGADOR,ErrorCuentas,type ServicioCuentas} from '../../../datos/cuentas/servicio';
import type {Identidad} from '../../../datos/tipos';
import type {FactorAuth,UsuarioAuth} from '../../../datos/cuentas/operaciones';
export type AlmacenCookies={get(nombre:string):string|undefined;set(nombre:string,valor:string,opciones:{httpOnly:true;secure:boolean;sameSite:'lax';path:'/';maxAge:number}):void};
export type ErrorAuth={name:string;message:string;status:number;code?:string};
export type Contexto={servicio:ServicioCuentas;cookies:AlmacenCookies;/** Verdadero salvo en http local. */seguro:boolean;/** cf-connecting-ip, nunca x-forwarded-for. */ip:string|null};
type Respuesta<T,V={[K in keyof T]:null}>=Promise<{data:T;error:null}|{data:V;error:ErrorAuth}>;
const ESTADOS:Record<string,number>={over_request_rate_limit:429,over_email_send_rate_limit:429,weak_password:422,same_password:422,email_exists:422,mfa_verification_failed:422,too_many_enrolled_mfa_factors:422,otp_expired:403,session_not_found:403,bad_jwt:403,identity_requires_password:403,insufficient_aal:401,mfa_enrollment_not_allowed:403,mfa_factor_not_found:404,user_not_found:404};
const SIN_SESION:ErrorAuth={name:'AuthSessionMissingError',message:'Auth session missing!',status:400};
const convertir=(e:unknown):ErrorAuth=>e instanceof ErrorCuentas?{name:'AuthApiError',message:e.code,code:e.code,status:ESTADOS[e.code]??400}:{name:'AuthRetryableFetchError',message:'Servicio de cuentas no disponible',status:0};
const DIA=86400;
export function crearAuth({servicio,cookies,seguro,ip}:Contexto){
 // El prefijo __Host- obliga a Secure, Path=/ y sin Domain: un subdominio no puede imponer la cookie.
 const nombre=(n:string)=>(seguro?'__Host-':'')+n,SESION=nombre('sg-sesion'),REGISTRO=nombre('sg-registro'),OAUTH=nombre('sg-oauth'),NAVEGADOR=nombre('sg-navegador');
 const poner=(n:string,valor:string,maxAge:number)=>cookies.set(n,valor,{httpOnly:true,secure:seguro,sameSite:'lax',path:'/',maxAge});
 const leer=(n:string)=>{const v=cookies.get(n);return v&&v.length<=300?v:null;};
 const resumen=(n:string)=>{const v=leer(n);return v?sha256(v):null;};
 const previa=()=>({sesion:resumen(SESION),ip,navegador:leer(NAVEGADOR),registro:resumen(REGISTRO)});
 let memoria:ReturnType<ServicioCuentas['sesion']>|null=null;
 const consultar=()=>{const h=resumen(SESION);return memoria??=h?servicio.sesion(h):Promise.resolve(null);};
 function abrir(r:{token:string;usuario:UsuarioAuth}){memoria=null;poner(SESION,r.token,90*DIA);if(r.usuario.email)poner(NAVEGADOR,servicio.navegador(r.usuario.email),DURA_NAVEGADOR);return {user:r.usuario,session:{user:r.usuario}};}
 async function intentar<T,V>(vacio:V,accion:()=>Promise<T>):Promise<{data:T;error:null}|{data:V;error:ErrorAuth}>{try{return {data:await accion(),error:null};}catch(e){return {data:vacio,error:convertir(e)};}}
 const nadie={user:null,session:null},entrada=(accion:()=>Promise<{token:string;usuario:UsuarioAuth}>)=>intentar(nadie,async()=>abrir(await accion()));
 return {
  /** Resumen del token para que el objeto resuelva la identidad (resolverIdentidad). El token nunca sale de aquí. */
  credencial:()=>resumen(SESION),
  /** Para crearClienteDatos(transporte,auth.identidad). Un fallo del servicio se propaga: no se confunde con «sin sesión». */
  async identidad():Promise<Identidad>{const s=await consultar();return s?{rol:'usuario',usuarioId:s.usuario.id,sesionId:s.sesion.id,aal:s.sesion.aal}:{rol:'anon'};},
  async getUser():Respuesta<{user:UsuarioAuth}>{
   try{const s=await consultar();return s?{data:{user:s.usuario},error:null}:{data:{user:null},error:SIN_SESION};}catch(e){return {data:{user:null},error:convertir(e)};}
  },
  getSession:()=>intentar({session:null},async()=>{const s=await consultar();return {session:s?{user:s.usuario}:null};}),
  signInWithPassword:({email,password}:{email:string;password:string})=>entrada(async()=>{
   const r=await servicio.ingresar(email,password,previa());
   if('sinConfirmar' in r){poner(REGISTRO,r.sinConfirmar,7*DIA);throw new ErrorCuentas('email_not_confirmed');}
   return r;
  }),
  /** Nunca indica si el correo ya tenía cuenta: `user` siempre es null hasta confirmar. */
  signUp:({email,password,options}:{email:string;password:string;options?:{emailRedirectTo?:string;data?:Record<string,unknown>}})=>intentar(nadie,async()=>{poner(REGISTRO,(await servicio.registrar({correo:email,clave:password,metadatos:options?.data??{}},previa())).registro,7*DIA);return nadie;}),
  resend:({email}:{type:'signup';email:string;options?:{emailRedirectTo?:string}})=>intentar(nadie,async()=>{poner(REGISTRO,(await servicio.reenviar(email,resumen(REGISTRO),previa())).registro,7*DIA);return nadie;}),
  resetPasswordForEmail:(email:string,opciones?:{redirectTo?:string})=>intentar(null,async()=>{await servicio.recuperar(email,opciones?.redirectTo,previa());return {};}),
  async verifyOtp(a:{email:string;token:string;type:'email'|'signup'}|{token_hash:string;type:string}){
   if('token' in a){const r=await entrada(()=>servicio.verificarCodigo(a.email,a.token,resumen(REGISTRO),previa()));if(!r.error)poner(REGISTRO,'',0);return r;}
   if(a.type==='email_change')return intentar(nadie,async()=>{await servicio.confirmarCorreo(a.token_hash);memoria=null;return nadie;});
   return entrada(async()=>{if(a.type!=='recovery')throw new ErrorCuentas('otp_expired');return servicio.usarEnlace(a.token_hash,'recovery',previa());});
  },
  /** Activación de administradores: el enlace trae un token de un solo uso con los nombres que ya lee la página. */
  setSession:({access_token}:{access_token:string;refresh_token:string})=>entrada(()=>servicio.usarEnlace(access_token,'invite',previa())),
  async updateUser(a:{password?:string;email?:string;data?:Record<string,unknown>},opciones?:{emailRedirectTo?:string}){
   if(!resumen(SESION))return {data:{user:null},error:SIN_SESION};
   return intentar({user:null},async()=>{
    let user:UsuarioAuth|null=null;
    if(a.data)user=await servicio.metadatos(resumen(SESION),a.data);
    if(a.email)user=await servicio.cambiarCorreo(a.email,opciones?.emailRedirectTo,previa());
    if(a.password!==undefined)user=abrir(await servicio.cambiarClave(a.password,resumen(SESION))).user;
    memoria=null;return {user:user!};
   });
  },
  /** Como en supabase-js, sin indicar alcance cierra la sesión en todos los dispositivos. */
  async signOut({scope='global'}:{scope?:'global'|'local'|'others'}={}):Promise<{error:ErrorAuth|null}>{
   const h=resumen(SESION);let error:ErrorAuth|null=null;
   try{if(h)await servicio.salir(h,scope);}catch(e){error=convertir(e);}
   if(scope!=='others'){memoria=null;if(h)poner(SESION,'',0);}
   return {error};
  },
  signInWithOAuth:({provider}:{provider:string;options?:{redirectTo?:string;skipBrowserRedirect?:boolean;scopes?:string}})=>intentar({provider,url:null},async()=>{
   if(provider!=='google')throw new ErrorCuentas('provider_disabled');
   const r=await servicio.iniciarGoogle();poner(OAUTH,r.flujo,600);return {provider,url:r.url};
  }),
  /** A diferencia de supabase-js necesita también el `state` de la URL; sin él se rechaza. */
  exchangeCodeForSession:(codigo:string,estado?:string|null)=>entrada(()=>{const flujo=leer(OAUTH);if(flujo)poner(OAUTH,'',0);return servicio.terminarGoogle(codigo,estado,flujo,previa());}),
  signInWithIdToken:({provider,token,nonce}:{provider:string;token:string;nonce?:string})=>entrada(()=>{if(provider!=='google')throw new ErrorCuentas('provider_disabled');return servicio.ingresarIdToken(token,nonce,previa());}),
  mfa:{
   async listFactors():Respuesta<{all:FactorAuth[];totp:FactorAuth[];phone:never[]},null>{
    try{const s=await consultar();return s?{data:{all:s.factores,totp:s.factores.filter(f=>f.status==='verified'),phone:[]},error:null}:{data:null,error:SIN_SESION};}catch(e){return {data:null,error:convertir(e)};}
   },
   enroll:({issuer='SG Solutions',friendlyName='SG Solutions'}:{factorType:'totp';issuer?:string;friendlyName?:string})=>intentar(null,async()=>{
    const s=await consultar();if(!s)throw new ErrorCuentas('session_not_found');
    const f=await servicio.crearFactor(resumen(SESION),friendlyName,issuer,s.usuario.email??s.usuario.id);memoria=null;
    return {id:f.id,type:'totp' as const,friendly_name:friendlyName,totp:{qr_code:'data:image/svg+xml;utf-8,'+renderSVG(f.uri),secret:f.secreto,uri:f.uri}};
   }),
   challengeAndVerify:({factorId,code}:{factorId:string;code:string})=>intentar(null,async()=>abrir(await servicio.verificarFactor(resumen(SESION),factorId,code))),
   unenroll:({factorId}:{factorId:string})=>intentar(null,async()=>{await servicio.quitarFactor(resumen(SESION),factorId);memoria=null;return {id:factorId};})
  }
 };
}
/** Reemplaza a `clienteGestionUsuarios()`. Usar solo después de `exigirAdminMfa()`; no lee cookies ni sesión. */
export function crearAuthAdmin(servicio:ServicioCuentas){
 async function intentar<T,V>(vacio:V,accion:()=>Promise<T>):Promise<{data:T;error:null}|{data:V;error:ErrorAuth}>{try{return {data:await accion(),error:null};}catch(e){return {data:vacio,error:convertir(e)};}}
 return {
  resetPasswordForEmail:(email:string,o?:{redirectTo?:string})=>intentar(null,async()=>{await servicio.admin.enlace(email,'recovery',o?.redirectTo);return {};}),
  resend:({email}:{type:'signup';email:string;options?:{emailRedirectTo?:string}})=>intentar({user:null,session:null},async()=>{await servicio.admin.reenviar(email);return {user:null,session:null};}),
  admin:{
   getUserById:(id:string)=>intentar({user:null},async()=>{const r=await servicio.admin.ver(id);return {user:{...r.usuario,factors:r.factores}};}),
   updateUserById:(id:string,a:{user_metadata?:Record<string,unknown>;email?:string;email_confirm?:boolean;ban_duration?:string})=>intentar({user:null},async()=>{
    const horas=a.ban_duration===undefined?undefined:a.ban_duration==='none'?null:/^(\d{1,7})h$/.exec(a.ban_duration)?.[1];
    if(a.ban_duration!==undefined&&horas===undefined)throw new ErrorCuentas('validation_failed');
    return {user:await servicio.admin.actualizar(id,{datos:a.user_metadata,correo:a.email,confirmar:a.email_confirm,...(horas===undefined?{}:{vetoSegundos:horas===null?null:Number(horas)*3600})})};
   }),
   deleteUser:(id:string)=>intentar({user:null},async()=>{await servicio.admin.borrar(id);return {user:null};}),
   /** Envía el enlace de activación a un administrador importado (o crea la cuenta si no existe). */
   inviteUserByEmail:(email:string,o?:{redirectTo?:string})=>intentar({user:null},async()=>{await servicio.admin.enlace(email,'invite',o?.redirectTo);return {user:null};}),
   mfa:{deleteFactor:({id,userId}:{id:string;userId:string})=>intentar(null,async()=>{await servicio.admin.quitarFactor(userId,id);return {id};})}
  }
 };
}
