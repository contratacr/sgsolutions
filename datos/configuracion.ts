// Qué variables hacen falta con SG_DATOS=cloudflare y si tienen la forma correcta. Nunca devuelve un valor, ni parte de él.
export type EstadoVariable='valida'|'formato'|'ausente';
type Regla={forma:(v:string)=>boolean;/** Sin ella la base no se activa. */indispensable?:true};
const presente=(v:string)=>v.trim().length>0;
const REGLAS:Record<string,Regla>={
 SG_CUENTAS_LLAVE:{forma:v=>/^[A-Za-z0-9+/]{43}=$/.test(v),indispensable:true},
 SG_FIRMA_LLAVE:{forma:v=>v.length>=32,indispensable:true},
 PEDIDOS_ORIGEN_PUBLICO:{forma:v=>{try{const u=new URL(v);return u.protocol==='https:'&&u.origin===v;}catch{return false;}},indispensable:true},
 PEDIDOS_ENLACE_SECRET:{forma:v=>v.length>=32},
 BREVO_API_KEY:{forma:presente},
 BREVO_REMITENTE:{forma:v=>/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(v)},
 GOOGLE_CLIENT_ID:{forma:v=>/^[\w-]+\.apps\.googleusercontent\.com$/.test(v.trim())},
 GOOGLE_CLIENT_SECRET:{forma:presente},
 EUROCOMP_SYNC_ACTIVA:{forma:v=>v==='1'}
};
export function revisarConfiguracion(env:Record<string,unknown>){
 const variables=Object.fromEntries(Object.entries(REGLAS).map(([n,{forma}])=>{const v=env[n];return [n,(typeof v!=='string'||!v?'ausente':forma(v)?'valida':'formato') as EstadoVariable];}));
 const enlaces=Object.fromEntries(['ARCHIVOS','DATOS','RESPALDOS','BASE_SG'].map(n=>[n,(env[n]?'valida':'ausente') as EstadoVariable]));
 const faltan=[...Object.keys(REGLAS).filter(n=>REGLAS[n].indispensable&&variables[n]!=='valida'),...['ARCHIVOS','BASE_SG'].filter(n=>enlaces[n]!=='valida')];
 return {variables:{...variables,...enlaces},banderas:{SG_DATOS:env.SG_DATOS==='cloudflare'?'cloudflare':'supabase',SG_PAUSA:env.SG_PAUSA==='1'?'puesta':'sin pausa'},faltan};
}
