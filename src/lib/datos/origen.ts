// Único lugar que decide de dónde salen los datos. Sin la variable (o con otro valor) todo sigue en Supabase.
/** SG_DATOS=cloudflare: base BaseSG, cuentas propias y archivos en R2. Se lee en cada llamada: es una variable del Worker, no de la compilación. */
export const usaCloudflare=()=>process.env.SG_DATOS==='cloudflare';
export const COOKIE_SESION='sg-sesion';
/** ¿Trae el navegador una cookie de sesión de cuenta? No la valida: solo evita consultar cuando no hay ninguna. */
export function traeSesionCuenta(cookies:{name:string}[]){
 return cookies.some(c=>usaCloudflare()?c.name===COOKIE_SESION||c.name==='__Host-'+COOKIE_SESION:/^sb-.*-auth-token(?:\.\d+)?$/.test(c.name));
}
/**
 * Llave de las firmas propias del sitio (permiso de conteo y contexto de publicidad). Hasta ahora era la llave de servicio
 * de Supabase; con la base nueva es SG_FIRMA_LLAVE. Sin ella no se firma nada: la medición se apaga, no se debilita.
 */
export function llaveFirma(){
 if(!usaCloudflare())return process.env.SUPABASE_SERVICE_ROLE_KEY;
 const llave=process.env.SG_FIRMA_LLAVE;return llave&&llave.length>=32?llave:undefined;
}
