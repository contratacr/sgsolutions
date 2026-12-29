// Único punto que cierra compras, solicitudes, cuentas y panel con SG_PAUSA=1. Lo llama worker.mjs antes que a Next, en los dos
// orígenes de datos. Funciona por lista de lo permitido: una ruta o acción nueva queda cerrada sin hacer nada.
// Con SG_DATOS=cloudflare hay una segunda barrera en datos/objeto-operacion.ts: la base rechaza la escritura aunque llegue.
export interface EntornoPausa{SG_PAUSA?:string;SG_DATOS?:string}
/** id de la acción de servidor → nombre de la función. Los genera cada compilación. */
export type AccionesServidor=Record<string,{exportedName?:string}>;
/** Cambiar de idioma y cerrar sesión no guardan nada del negocio. */
const SIEMPRE=['cambiarIdioma','cerrarSesion','cerrarSesionCliente'];
const PERMITIDAS={
 // El panel se puede consultar para ver si queda algún pago con tarjeta en curso.
 supabase:[...SIEMPRE,'iniciarSesion','verificarAutenticador'],
 // Los administradores crean su contraseña, entran y registran su doble factor. BaseSG limita cada operación a ellos.
 cloudflare:[...SIEMPRE,'iniciarSesion','verificarAutenticador','prepararAutenticador','accederCliente','actualizarClaveCliente','administrarUsuario']
};
/** Contadores que el navegador envía solo: se descartan sin error. */
const CONTADORES=['/api/actividad','/api/actividad/cuenta','/api/estadisticas','/api/publicidad/evento'];
/** Tarea del cron: con la pausa solo concilia tarjetas (la ruta lo decide). */
const INTERNA='/api/interno/medicion/procesar';
const comunes={'Cache-Control':'no-store','Retry-After':'900'};

export function responderPausa(solicitud:Request,env:EntornoPausa,acciones:AccionesServidor):Response|null{
 if(env.SG_PAUSA!=='1')return null;
 const {pathname}=new URL(solicitud.url),/* Una sola barra al inicio: «//otro.sitio» sería una redirección externa. */ruta='/'+pathname.replace(/^\/+|\/+$/g,''),nuevo=env.SG_DATOS==='cloudflare';
 if(['GET','HEAD','OPTIONS'].includes(solicitud.method)){
  // Este enlace crea la sesión y a veces la cuenta. En la base nueva hace falta para la contraseña de los administradores.
  return ruta==='/cuenta/confirmar'&&!nuevo?new Response(null,{status:303,headers:{...comunes,Location:'/cuenta'}}):null;
 }
 if(ruta===INTERNA)return null;
 const id=solicitud.headers.get('next-action');
 if(id){
  const nombre=Object.hasOwn(acciones,id)?acciones[id].exportedName:undefined;
  if(nombre&&PERMITIDAS[nuevo?'cloudflare':'supabase'].includes(nombre))return null;
  // Next recarga la página al recibir esta cabecera: la persona ve el aviso en vez de una pantalla de error.
  return new Response(null,{status:200,headers:{...comunes,'x-action-redirect':ruta+';push'}});
 }
 if(CONTADORES.includes(ruta))return new Response(null,{status:204,headers:comunes});
 if(ruta.startsWith('/api/'))return Response.json({error:'mantenimiento'},{status:503,headers:comunes});
 // Formularios sin JavaScript. El retorno de Google es la única ruta de este tipo que no es una página.
 return new Response(null,{status:303,headers:{...comunes,Location:ruta==='/cuenta/google'?'/cuenta':ruta}});
}
