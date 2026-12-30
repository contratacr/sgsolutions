// Primitivas estándar de node:crypto (disponibles en Workers con nodejs_compat). Aquí no se inventa criptografía.
import {compareSync} from 'bcryptjs';
import {createCipheriv,createDecipheriv,createHash,createHmac,hkdfSync,randomBytes,randomInt,scrypt,timingSafeEqual} from 'node:crypto';
/** Equivalente OWASP a N=2^17,p=1 usando solo 16 MB: un Worker tiene 128 MB en total. Los parámetros van junto al hash. */
const N=16384,R=8,P=5,LARGO=32;
const derivar=(clave:string,sal:Buffer,n:number,r:number,p:number,largo:number)=>new Promise<Buffer>((ok,mal)=>scrypt(clave,sal,largo,{N:n,r,p,maxmem:64*1024*1024},(e,v)=>e?mal(e):ok(v)));
export async function hashClave(clave:string){const sal=randomBytes(16);return `scrypt$${N}$${R}$${P}$${sal.toString('base64url')}$${(await derivar(clave,sal,N,R,P,LARGO)).toString('base64url')}`;}
/** Hash de una clave aleatoria descartada: iguala el costo cuando la cuenta no existe o no tiene contraseña. */
const senuelo=`scrypt$${N}$${R}$${P}$${'A'.repeat(22)}$${'A'.repeat(43)}`;
/** Hash bcrypt que traían las cuentas de Supabase. Se reemplaza por scrypt en el primer ingreso correcto. */
export const FORMATO_ANTERIOR=/^\$2[aby]\$(?:0[4-9]|1[0-2])\$[./A-Za-z0-9]{53}$/;
export const esAnterior=(guardado:string|null|undefined):guardado is string=>!!guardado&&FORMATO_ANTERIOR.test(guardado);
const senueloAnterior='$2a$10$'+'A'.repeat(21)+'O'+'A'.repeat(31);
/** Siempre calcula un bcrypt: que una cuenta venga del sistema anterior no se nota por el tiempo. bcrypt solo mira 72 bytes. */
export function verificarAnterior(clave:string,guardado:string|null|undefined){
 const anterior=esAnterior(guardado),igual=compareSync(clave,anterior?guardado:senueloAnterior);
 return igual&&anterior&&Buffer.byteLength(clave)<=72;
}
export async function verificarClave(clave:string,guardado:string|null|undefined){
 if(esAnterior(guardado))return verificarAnterior(clave,guardado);
 const m=/^scrypt\$(\d{4,6})\$(\d{1,2})\$(\d{1,2})\$([\w-]{22})\$([\w-]{43})$/.exec(guardado??senuelo);
 if(!m)throw new Error('CLAVE_FORMATO');
 const esperado=Buffer.from(m[5],'base64url'),calculado=await derivar(clave,Buffer.from(m[4],'base64url'),+m[1],+m[2],+m[3],esperado.length);
 return timingSafeEqual(calculado,esperado)&&!!guardado;
}
export const nuevoToken=()=>randomBytes(32).toString('base64url');
export const nuevoCodigo=()=>String(randomInt(0,1_000_000)).padStart(6,'0');
export const sha256=(valor:string)=>createHash('sha256').update(valor).digest('hex');
/** Reto S256 de PKCE. */
export const retoPkce=(verificador:string)=>createHash('sha256').update(verificador).digest('base64url');
export function iguales(a:string,b:string){const x=createHash('sha256').update(a).digest(),y=createHash('sha256').update(b).digest();return timingSafeEqual(x,y);}

/** Llaves separadas por uso (HKDF) a partir de una sola llave maestra de 32 bytes en base64. */
export function crearLlaves(maestra:string){
 const bytes=Buffer.from(maestra,'base64');if(bytes.length!==32)throw new Error('CUENTAS_LLAVE_INVALIDA');
 const sub=(uso:string)=>Buffer.from(hkdfSync('sha256',bytes,Buffer.alloc(0),`sg-cuentas/${uso}/v1`,32));
 const cifrado=sub('totp'),resumen=sub('resumen');
 return {
  /** Los códigos de 6 dígitos, correos e IP se adivinan con un hash simple: van con HMAC. */
  resumir:(...partes:string[])=>createHmac('sha256',resumen).update(JSON.stringify(partes)).digest('hex'),
  /** AES-256-GCM. `contexto` ata el secreto a su usuario y factor: no sirve copiado a otra fila. */
  cifrar(texto:string,contexto:string){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',cifrado,iv);c.setAAD(Buffer.from(contexto));const datos=Buffer.concat([c.update(texto,'utf8'),c.final()]);return ['v1',iv,datos,c.getAuthTag()].map(p=>typeof p==='string'?p:p.toString('base64url')).join('.');},
  descifrar(sobre:string,contexto:string){const [v,iv,datos,marca]=sobre.split('.');if(v!=='v1'||!marca)throw new Error('SECRETO_FORMATO');const etiqueta=Buffer.from(marca,'base64url');if(etiqueta.length!==16)throw new Error('SECRETO_FORMATO');const d=createDecipheriv('aes-256-gcm',cifrado,Buffer.from(iv,'base64url'));d.setAAD(Buffer.from(contexto));d.setAuthTag(etiqueta);return Buffer.concat([d.update(Buffer.from(datos,'base64url')),d.final()]).toString('utf8');}
 };
}
export type Llaves=ReturnType<typeof crearLlaves>;

const ALFABETO='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes:Uint8Array){let bits='';for(const b of bytes)bits+=b.toString(2).padStart(8,'0');return (bits.match(/.{1,5}/g)??[]).map(g=>ALFABETO[parseInt(g.padEnd(5,'0'),2)]).join('');}
export function deBase32(texto:string){let bits='';for(const c of texto){const i=ALFABETO.indexOf(c);if(i<0)throw new Error('BASE32');bits+=i.toString(2).padStart(5,'0');}return Buffer.from((bits.match(/.{8}/g)??[]).map(g=>parseInt(g,2)));}
export const nuevoSecretoTotp=()=>base32(randomBytes(20));
/** RFC 4226/6238: HMAC-SHA1, 6 dígitos, pasos de 30 s. */
export function codigoTotp(secreto:string,paso:number){
 const contador=Buffer.alloc(8);contador.writeBigUInt64BE(BigInt(paso));
 const h=createHmac('sha1',deBase32(secreto)).update(contador).digest(),i=h[19]&15;
 return String((h.readUInt32BE(i)&0x7fffffff)%1_000_000).padStart(6,'0');
}
/** Paso que corresponde al código, con un paso de tolerancia, o null. Quien llama exige que supere al último usado. */
export function pasoTotp(secreto:string,codigo:string,ahora:Date){
 const actual=Math.floor(ahora.getTime()/30000);let hallado:number|null=null;
 for(const paso of [actual-1,actual,actual+1])if(iguales(codigoTotp(secreto,paso),codigo))hallado=paso;
 return hallado;
}
