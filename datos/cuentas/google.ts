// Google: OAuth 2.0 con código + PKCE + state + nonce, y verificación completa del ID token con jose.
import {createRemoteJWKSet,customFetch,jwtVerify,type JWTVerifyGetKey} from 'jose';
import {iguales,retoPkce,sha256} from './cripto';
export type ConfigGoogle={clienteId:string;secreto?:string;jwks?:JWTVerifyGetKey;fetch?:typeof fetch};
export type IdentidadGoogle={sub:string;correo:string;autoridad:boolean;metadatos:Record<string,unknown>;marca:string;vence:Date};
export class ErrorGoogle extends Error{}
// jose guarda las llaves en memoria y las renueva cuando aparece un `kid` nuevo.
let remotas:JWTVerifyGetKey|undefined;
const llaves=(c:ConfigGoogle)=>c.jwks??(remotas??=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'),{timeoutDuration:5000,...(c.fetch?{[customFetch]:c.fetch}:{})}));
export function urlGoogle(c:ConfigGoogle,retorno:string,estado:string,verificador:string,nonce:string){
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 url.search=new URLSearchParams({client_id:c.clienteId,redirect_uri:retorno,response_type:'code',scope:'openid email profile',state:estado,nonce,code_challenge:retoPkce(verificador),code_challenge_method:'S256',prompt:'select_account'}).toString();
 return url.href;
}
export async function canjearCodigo(c:ConfigGoogle,codigo:string,retorno:string,verificador:string){
 if(!c.secreto)throw new ErrorGoogle('SIN_SECRETO');
 const r=await (c.fetch??fetch)('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},redirect:'manual',signal:AbortSignal.timeout(10000),body:new URLSearchParams({grant_type:'authorization_code',client_id:c.clienteId,client_secret:c.secreto,code:codigo,redirect_uri:retorno,code_verifier:verificador})});
 if(r.status>=500)throw new Error('GOOGLE_NO_DISPONIBLE');
 const datos=r.ok?await r.json() as {id_token?:unknown}:null;
 if(typeof datos?.id_token!=='string')throw new ErrorGoogle('CODIGO_INVALIDO');
 return datos.id_token;
}
/** Firma RS256 con las llaves de Google, iss, aud, exp, nonce y email_verified. Una caída de Google se distingue de un token inválido. */
export async function verificarIdToken(c:ConfigGoogle,token:string,nonce:string,ahora:Date):Promise<IdentidadGoogle>{
 let p;
 try{p=(await jwtVerify(token,llaves(c),{algorithms:['RS256'],issuer:['https://accounts.google.com','accounts.google.com'],audience:c.clienteId,requiredClaims:['sub','exp','iat','nonce','email'],currentDate:ahora})).payload;}
 catch(e){const codigo=(e as {code?:string}).code??'';if(/^ERR_(JWT|JWS|JOSE_ALG|JOSE_NOT)/.test(codigo)||codigo==='ERR_JWKS_NO_MATCHING_KEY'||codigo==='ERR_JWKS_MULTIPLE_MATCHING_KEYS')throw new ErrorGoogle('TOKEN_INVALIDO');throw e;}
 const correo=String(p.email).trim().toLowerCase();
 if(typeof p.aud!=='string'||typeof p.sub!=='string'||!p.sub||typeof p.nonce!=='string'||!iguales(p.nonce,nonce)||p.email_verified!==true||!/^[^\s@]+@[^\s@]+$/.test(correo)||correo.length>254)throw new ErrorGoogle('TOKEN_INVALIDO');
 const texto=(v:unknown)=>typeof v==='string'&&v?v.slice(0,300):undefined;
 return {sub:p.sub,correo,
  // Google solo administra el buzón si es Gmail o un dominio de Workspace (`hd`). En otros, el correo pudo cambiar de dueño.
  autoridad:correo.endsWith('@gmail.com')||typeof p.hd==='string'&&correo.endsWith('@'+p.hd.toLowerCase()),
  metadatos:Object.fromEntries(Object.entries({full_name:texto(p.name),name:texto(p.name),avatar_url:texto(p.picture)}).filter(([,v])=>v)),
  // Por contenido y no por texto: la firma admite varias escrituras en base64url. El nonce es único en cada acceso.
  marca:sha256('google-id-token:'+JSON.stringify([p.sub,p.nonce])),vence:new Date((p.exp as number)*1000+60000)};
}
