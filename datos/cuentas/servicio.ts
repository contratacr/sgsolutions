// Orquesta cuentas en el servidor: criptografía costosa, Google y correo fuera de la transacción; el resto, en operaciones.ts.
import {crearLlaves,hashClave,iguales,nuevoCodigo,nuevoSecretoTotp,nuevoToken,pasoTotp,sha256,verificarAnterior,verificarClave,esAnterior} from './cripto';
import {correoCuenta,type CorreoCuenta,type PlantillaCuenta} from './correo';
import {canjearCodigo,ErrorGoogle,urlGoogle,verificarIdToken,type ConfigGoogle} from './google';
import {fechaTexto} from '../tipos';
import type {CupoEnvio,Operaciones,Regla} from './operaciones';
/** Ejecuta una operación en el objeto con identidad de servicio, en una transacción. */
export type Llamar=<K extends keyof Operaciones>(nombre:K,args:Parameters<Operaciones[K]>[1])=>Promise<ReturnType<Operaciones[K]>>;
export type ConfigCuentas={
 llamar:Llamar;
 /** SG_CUENTAS_LLAVE: 32 bytes en base64. */
 llave:string;
 /** Origen público; los enlaces de los correos no pueden salir de él. */
 origen:string;
 enviar:(correo:CorreoCuenta)=>Promise<unknown>;
 /** Trabajo posterior a la respuesta (`after` de Next): que enviar un correo no delate, por el tiempo, que la cuenta existe. */
 despues:(tarea:()=>Promise<void>)=>void;
 google?:ConfigGoogle|null;
 ahora?:()=>Date;
};
/** `navegador`: cookie firmada de un navegador que ya entró. `registro`: resumen del registro pendiente de este navegador. */
type Previa={sesion:string|null;ip:string|null;navegador?:string|null;registro?:string|null};
export class ErrorCuentas extends Error{constructor(public readonly code:string){super(code);this.name='AuthApiError';}}
const CUARTO=900,HORA=3600;
/** Vigencia de la cookie de navegador conocido. */
export const DURA_NAVEGADOR=180*86400;
/** Un hogar recibe un /64 completo de IPv6: se limita por red, no por dirección. */
export function redIp(ip:string|null,grupos=4){
 if(!ip)return 'desconocida';
 const v4=/(\d+\.\d+\.\d+\.\d+)$/.exec(ip);if(v4)return v4[1];
 const [a,b]=ip.toLowerCase().split('%')[0].split('::'),izq=a?a.split(':'):[],der=b?b.split(':'):[];
 return (b===undefined?izq:[...izq,...Array(Math.max(0,8-izq.length-der.length)).fill('0'),...der]).slice(0,grupos).map(g=>g.replace(/^0+(?=.)/,'')).join(':');
}
export function normalizarCorreo(valor:unknown){
 const v=typeof valor==='string'?valor.trim().toLowerCase():'';
 if(!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v)||v.length>254)throw new ErrorCuentas('email_address_invalid');
 return v;
}
/** Mismos requisitos que src/lib/cuenta-validacion.ts; se repiten aquí porque son la última barrera. */
function exigirClave(v:unknown):asserts v is string{
 if(typeof v!=='string'||v.length<8||v.length>128||![/[A-Z]/,/[a-z]/,/[0-9]/,/[!@#$%^&*()_+\-=[\]{};'":|<>?,./`~\\]/].every(r=>r.test(v)))throw new ErrorCuentas('weak_password');
}
function bien<T>(r:T):Exclude<T,{error:string}>{
 if(r&&typeof r==='object'&&'error' in r)throw new ErrorCuentas(String((r as {error:string}).error));
 return r as Exclude<T,{error:string}>;
}
export function crearServicioCuentas(c:ConfigCuentas){
 const llaves=crearLlaves(c.llave),ahora=c.ahora??(()=>new Date()),origen=new URL(c.origen).origin,{llamar}=c;
 const regla=(tipo:string,valor:string,max:number,segundos:number):Regla=>({clave:llaves.resumir('limite',tipo,valor,String(segundos)),max,segundos});
 /** Límite por red y, en IPv6, otro del doble por /48: un solo cliente puede rotar los 65 536 /64 que contiene. */
 const porRed=(tipo:string,ip:string|null,max:number,segundos:number)=>[regla(tipo,redIp(ip),max,segundos),...(ip?.includes(':')&&!redIp(ip).includes('.')?[regla(tipo+'-48',redIp(ip,3),max*2,segundos)]:[])];
 type Uso='registro'|'recuperacion'|'cambio';
 /** Lo que puede pedir cada quien. Cuenta solicitudes, haya cuenta o no, y por eso puede responder 429 sin revelar nada. */
 const reglasPedir=(uso:Uso,correo:string,ip:string|null,conocido?:string|null)=>[regla('pide-'+uso,correo+' '+(conocido??redIp(ip)),1,60),regla('pide-'+uso,correo+' '+(conocido??redIp(ip)),6,HORA),...(conocido?[]:porRed('correo-ip',ip,20,HORA))];
 /**
  * Lo que puede recibir un buzón: se gasta solo al enviar y agotarlo no se nota en la respuesta. Pasadas las 6 por hora sigue
  * saliendo uno cada 10 minutos, que es lo que dura un código o enlace: quien insista a propósito no deja a la persona sin uno vigente.
  */
 const cupo=(uso:Uso,clave:string):CupoEnvio=>({todas:[regla('envia-'+uso,clave,1,60)],alguna:[regla('envia-'+uso,clave,6,HORA),regla('envia-'+uso,clave,1,600)]});
 const firmaNavegador=(id:string,vence:string,correo:string)=>llaves.resumir('navegador',id,vence,correo);
 /** Identificador del navegador si su cookie es auténtica, vigente y de este correo. Solo da un cupo aparte: no reemplaza ninguna comprobación. */
 function conocido(valor:string|null|undefined,correo:string){
  const [id,vence,firma]=(valor??'').split('.');
  return id&&firma&&Number(vence)*1000>ahora().getTime()&&iguales(firma,firmaNavegador(id,vence,correo))?id:null;
 }
 const firmaFlujo=(estado:string,verificador:string,nonce:string,vence:string)=>llaves.resumir('oauth',estado,verificador,nonce,vence);
 const codigoHash=(correo:string,codigo:string)=>llaves.resumir('codigo',correo,codigo);
 const secreto=()=>{const token=nuevoToken();return {token,hash:sha256(token)};};
 const sesionNueva=(previa:string|null)=>{const s=secreto();return {token:s.token,nueva:{token:s.hash,previa}};};
 function destino(pedido:string|undefined,ruta:string){
  try{const u=new URL(pedido??'');if(u.origin===origen&&['/cuenta/confirmar','/admin/activar'].includes(u.pathname))return u;}catch{/* Se usa la ruta propia. */}
  return new URL(ruta,origen);
 }
 const enviar=(plantilla:PlantillaCuenta,correo:string,idioma:'es'|'en',datos:{codigo?:string;enlace?:string}={})=>c.enviar(correoCuenta(plantilla,correo,idioma,{...datos,sitio:origen}));
 /** El fallo queda en el registro sin correos ni códigos. */
 const luego=(tarea:()=>Promise<unknown>)=>c.despues(async()=>{try{await tarea();}catch(e){console.error('CORREO_CUENTA_FALLIDO',e instanceof Error?e.name:'');}});
 const avisar=(plantilla:PlantillaCuenta,correo:string|null,idioma:'es'|'en')=>{if(correo)luego(()=>enviar(plantilla,correo,idioma));};
 async function limitar(reglas:Regla[]){if(!await llamar('cuentas_consumir',{reglas}))throw new ErrorCuentas('over_email_send_rate_limit');}
 async function ingresoGoogle(idToken:string,nonce:string,previa:string|null){
  let g;
  try{g=await verificarIdToken(c.google!,idToken,nonce,ahora());}catch(e){if(e instanceof ErrorGoogle)throw new ErrorCuentas('bad_jwt');throw e;}
  const s=sesionNueva(previa),r=bien(await llamar('cuentas_ingreso_google',{sub:g.sub,correo:g.correo,autoridad:g.autoridad,metadatos:g.metadatos,marca:g.marca,marcaVence:fechaTexto(g.vence),nueva:s.nueva}));
  if(r.vinculado)avisar('identity_linked_notification',r.usuario.email??null,r.idioma);
  return {token:s.token,usuario:r.usuario};
 }
 /** Los envíos del panel tienen su propio cupo: nadie de afuera puede gastarlo. */
 const limitarPanel=(correo:string)=>limitar([regla('envia-panel',correo,1,60),regla('envia-panel',correo,6,HORA)]);
 return {
  sesion:(sesion:string)=>llamar('cuentas_sesion',{sesion}),
  salir:(sesion:string,alcance:'global'|'local'|'others')=>llamar('cuentas_salir',{sesion,alcance}),
  /** Cookie para un navegador que acaba de entrar con este correo. */
  navegador(correo:string){const id=nuevoToken(),vence=String(Math.floor(ahora().getTime()/1000)+DURA_NAVEGADOR);return [id,vence,firmaNavegador(id,vence,correo.toLowerCase())].join('.');},
  /** Devuelve también el registro que liga este navegador, haya cuenta o no. */
  async registrar(a:{correo:string;clave:unknown;metadatos:Record<string,unknown>},{ip}:Previa){
   const correo=normalizarCorreo(a.correo);exigirClave(a.clave);await limitar(reglasPedir('registro',correo,ip));
   const registro=secreto(),codigo=nuevoCodigo(),clave=await hashClave(a.clave);
   const r=await llamar('cuentas_registrar',{correo,clave,metadatos:a.metadatos,registro:registro.hash,codigo:codigoHash(correo,codigo),envio:cupo('registro',correo)});
   if(r.enviar)luego(()=>enviar('confirmation',correo,r.idioma,{codigo}));
   return {registro:registro.token};
  },
  async reenviar(entrada:string,registroPrevio:string|null,{ip}:Previa){
   const correo=normalizarCorreo(entrada);await limitar(reglasPedir('registro',correo,ip));
   const registro=secreto(),codigo=nuevoCodigo(),r=await llamar('cuentas_reenviar',{correo,registro:registroPrevio,nuevoRegistro:registro.hash,codigo:codigoHash(correo,codigo),envio:cupo('registro',correo)});
   if(r.enviar)luego(()=>enviar('confirmation',correo,r.idioma,{codigo}));
   return {registro:registro.token};
  },
  async verificarCodigo(entrada:string,codigo:string,registro:string|null,{sesion,ip}:Previa){
   const correo=normalizarCorreo(entrada),s=sesionNueva(sesion);if(!/^\d{6}$/.test(codigo))throw new ErrorCuentas('otp_expired');
   const r=bien(await llamar('cuentas_verificar_codigo',{correo,codigo:codigoHash(correo,codigo),registro,nueva:s.nueva,reglas:porRed('codigo-ip',ip,30,CUARTO),ajenos:[regla('codigo-ajeno',correo,10,HORA)]}));
   return {token:s.token,usuario:r.usuario};
  },
  /** Siempre calcula un bcrypt y dos scrypt completos (cuenta y registro pendiente), exista o no la cuenta. */
  async ingresar(entrada:string,clave:unknown,{sesion,ip,navegador,registro:previo}:Previa):Promise<{token:string;usuario:import('./operaciones').UsuarioAuth}|{sinConfirmar:string}>{
   const correo=normalizarCorreo(entrada),red=redIp(ip),propio=conocido(navegador,correo);if(typeof clave!=='string'||!clave||clave.length>256)throw new ErrorCuentas('invalid_credentials');
   // Un navegador conocido solo gasta su propio cupo: los intentos de terceros no lo dejan afuera.
   const reglas=propio?[regla('ingreso-navegador',propio,8,CUARTO)]:[regla('ingreso-par',correo+' '+red,8,CUARTO),...(ip?.includes(':')&&!red.includes('.')?[regla('ingreso-par-48',correo+' '+redIp(ip,3),24,HORA)]:[]),...porRed('ingreso-ip',ip,30,CUARTO),regla('ingreso-cuenta',correo,50,HORA)];
   const p=bien(await llamar('cuentas_preparar_ingreso',{correo,reglas,registro:previo}));
   const vieja=verificarAnterior(clave,p.clave),nueva=await verificarClave(clave,esAnterior(p.clave)?null:p.clave),cuenta=vieja||nueva,pendiente=await verificarClave(clave,p.pendiente),hash=cuenta?p.clave:pendiente?p.pendiente:null;
   if(!p.usuario||!hash)throw new ErrorCuentas('invalid_credentials');
   const s=sesionNueva(sesion),registro=secreto(),r=await llamar('cuentas_completar_ingreso',{usuario:p.usuario,clave:hash,nueva:s.nueva,registro:registro.hash,devolver:reglas.map(x=>x.clave),...(vieja?{renovada:await hashClave(clave)}:{})});
   if('error' in r&&r.error==='email_not_confirmed')return {sinConfirmar:registro.token};
   return {token:s.token,usuario:bien(r).usuario};
  },
  async recuperar(entrada:string,redirectTo:string|undefined,{ip,navegador}:Previa){
   const correo=normalizarCorreo(entrada),propio=conocido(navegador,correo);await limitar(reglasPedir('recuperacion',correo,ip,propio));
   const e=secreto(),r=bien(await llamar('cuentas_crear_enlace',{correo,tipo:'recovery',hash:e.hash,envio:cupo('recuperacion',propio??correo)})),url=destino(redirectTo,'/cuenta/confirmar');
   url.searchParams.set('token_hash',e.token);url.searchParams.set('type','recovery');
   if(r.enviar)luego(()=>enviar('recovery',correo,r.idioma,{enlace:url.href}));
  },
  async usarEnlace(token:string,tipo:'recovery'|'invite',{sesion}:Previa){
   const s=sesionNueva(sesion),r=bien(await llamar('cuentas_usar_enlace',{hash:sha256(token),tipo,nueva:s.nueva}));return {token:s.token,usuario:r.usuario};
  },
  async confirmarCorreo(token:string){
   const r=bien(await llamar('cuentas_confirmar_correo',{hash:sha256(token)}));if(r.aplicado)avisar('email_changed_notification',r.anterior,r.idioma);
  },
  async cambiarClave(clave:unknown,sesion:string|null){
   exigirClave(clave);const {clave:anterior}=bien(await llamar('cuentas_autorizar_clave',{sesion}));
   if(anterior&&await verificarClave(clave,anterior))throw new ErrorCuentas('same_password');
   const s=sesionNueva(sesion),r=bien(await llamar('cuentas_cambiar_clave',{sesion:sesion!,anterior,clave:await hashClave(clave),nueva:s.nueva}));
   avisar('password_changed_notification',r.correo,r.idioma);return {token:s.token,usuario:r.usuario};
  },
  async cambiarCorreo(entrada:string,redirectTo:string|undefined,{sesion,ip}:Previa){
   const nuevo=normalizarCorreo(entrada),a=secreto(),b=secreto();
   const r=bien(await llamar('cuentas_pedir_correo',{sesion,nuevo,hashActual:a.hash,hashNuevo:b.hash,reglas:reglasPedir('cambio',nuevo,ip),envio:cupo('cambio',nuevo)}));
   const enlace=(t:string)=>{const u=destino(redirectTo,'/cuenta/confirmar');u.searchParams.set('token_hash',t);u.searchParams.set('type','email_change');return u.href;};
   if(r.actual)luego(()=>enviar('email_change',r.actual!,r.idioma,{enlace:enlace(a.token)}));
   if(r.escribirNuevo)luego(()=>enviar('email_change',nuevo,r.idioma,{enlace:enlace(b.token)}));
   return r.usuario;
  },
  metadatos:async(sesion:string|null,datos:Record<string,unknown>)=>bien(await llamar('cuentas_metadatos',{sesion,datos})).usuario,

  /** `flujo` va firmado y con vencimiento en una cookie httpOnly de este navegador. No escribe en la base: cualquiera puede llamarlo. */
  async iniciarGoogle(){
   if(!c.google?.secreto)throw new ErrorCuentas('provider_disabled');
   const estado=nuevoToken(),verificador=nuevoToken(),nonce=nuevoToken(),vence=String(Math.floor(ahora().getTime()/1000)+600);
   return {url:urlGoogle(c.google,origen+'/cuenta/confirmar',estado,verificador,nonce),flujo:[estado,verificador,nonce,vence,firmaFlujo(estado,verificador,nonce,vence)].join('.')};
  },
  async terminarGoogle(codigo:string,estado:string|null|undefined,flujo:string|null,{sesion,ip}:Previa){
   if(!c.google?.secreto)throw new ErrorCuentas('provider_disabled');
   const [esperado,verificador,nonce,vence,firma]=(flujo??'').split('.');
   if(!estado||!firma||!iguales(firma,firmaFlujo(esperado,verificador,nonce,vence))||!iguales(estado,esperado)||Number(vence)*1000<=ahora().getTime())throw new ErrorCuentas('bad_oauth_state');
   bien(await llamar('cuentas_consumir_oauth',{estado:sha256('oauth:'+estado),vence:fechaTexto(new Date(Number(vence)*1000)),reglas:porRed('oauth-ip',ip,60,CUARTO)}));
   let id;try{id=await canjearCodigo(c.google,codigo,origen+'/cuenta/confirmar',verificador);}catch(e){if(e instanceof ErrorGoogle)throw new ErrorCuentas('bad_jwt');throw e;}
   return ingresoGoogle(id,nonce,sesion);
  },
  /** Botón de Google (GIS): el token lleva sha256(nonce) y la app entrega el nonce original de su cookie. */
  async ingresarIdToken(token:string,nonce:string|undefined,{sesion}:Previa){
   if(!c.google)throw new ErrorCuentas('provider_disabled');if(!nonce)throw new ErrorCuentas('bad_jwt');
   return ingresoGoogle(token,sha256(nonce),sesion);
  },

  async crearFactor(sesion:string|null,nombre:string,emisor:string,cuenta:string){
   const id=crypto.randomUUID(),clave=nuevoSecretoTotp();bien(await llamar('cuentas_crear_factor',{sesion,id,nombre:nombre.slice(0,80),secreto:llaves.cifrar(clave,`totp:${id}`)}));
   return {id,secreto:clave,uri:`otpauth://totp/${encodeURIComponent(emisor)}:${encodeURIComponent(cuenta)}?${new URLSearchParams({secret:clave,issuer:emisor,algorithm:'SHA1',digits:'6',period:'30'}).toString().replaceAll('+','%20')}`};
  },
  async verificarFactor(sesion:string|null,factor:string,codigo:string){
   const f=bien(await llamar('cuentas_preparar_factor',{sesion,factor}));
   const paso=/^\d{6}$/.test(codigo)?pasoTotp(llaves.descifrar(f.secreto,`totp:${factor}`),codigo,ahora()):null;if(paso===null)throw new ErrorCuentas('mfa_verification_failed');
   const s=sesionNueva(sesion),r=bien(await llamar('cuentas_verificar_factor',{sesion:sesion!,factor,secreto:f.secreto,paso,nueva:s.nueva}));
   if(r.alta)avisar('mfa_factor_enrolled_notification',r.correo,r.idioma);return {token:s.token,usuario:r.usuario};
  },
  async quitarFactor(sesion:string|null,factor:string){const r=bien(await llamar('cuentas_quitar_factor',{sesion,factor}));if(r.verificado)avisar('mfa_factor_unenrolled_notification',r.correo,r.idioma);},

  /** Solo después de verificar al administrador (exigirAdminMfa). Aquí sí se espera el correo: el panel debe saber si falló. */
  admin:{
   ver:async(usuario:string)=>bien(await llamar('cuentas_admin_ver',{usuario})),
   actualizar:async(usuario:string,a:{datos?:Record<string,unknown>;correo?:string;confirmar?:boolean;vetoSegundos?:number|null})=>bien(await llamar('cuentas_admin_actualizar',{usuario,...a,...(a.correo?{correo:normalizarCorreo(a.correo)}:{})})).usuario,
   borrar:async(usuario:string)=>{bien(await llamar('cuentas_admin_borrar',{usuario}));},
   async quitarFactor(usuario:string,factor:string){const r=bien(await llamar('cuentas_admin_quitar_factor',{usuario,factor}));avisar('mfa_factor_unenrolled_notification',r.correo,r.idioma);},
   async enlace(entrada:string,tipo:'recovery'|'invite',redirectTo?:string){
    const correo=normalizarCorreo(entrada);await limitarPanel(correo);
    const e=secreto(),r=bien(await llamar('cuentas_crear_enlace',{correo,tipo,hash:e.hash})),url=destino(redirectTo,tipo==='invite'?'/admin/activar':'/cuenta/confirmar');
    // La página de activación lee estos nombres del fragmento, que nunca viaja en la solicitud ni en registros.
    if(tipo==='invite')url.hash=new URLSearchParams({access_token:e.token,refresh_token:e.token,type:'invite'}).toString();
    else{url.searchParams.set('token_hash',e.token);url.searchParams.set('type','recovery');}
    if(r.enviar)await enviar(tipo,correo,r.idioma,{enlace:url.href});
   },
   async reenviar(entrada:string){
    const correo=normalizarCorreo(entrada);await limitarPanel(correo);
    const codigo=nuevoCodigo(),r=await llamar('cuentas_reenviar',{correo,registro:null,nuevoRegistro:secreto().hash,codigo:codigoHash(correo,codigo)});
    if(r.enviar)await enviar('confirmation',correo,r.idioma,{codigo});
   }
  }
 };
}
export type ServicioCuentas=ReturnType<typeof crearServicioCuentas>;
