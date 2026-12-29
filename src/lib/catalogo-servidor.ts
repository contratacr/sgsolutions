import 'server-only';
import {aplicarMinimosVenta} from './politica-visibilidad-productos';
import {completarSoftwarePublico} from './incorporar-software';
import {incorporarEmpresariales} from './incorporar-empresariales';
import {completarExistencias} from './existencias-catalogo';
import {cache} from 'react';
import {conTtl} from './cache-ttl';
import {leerContenidoCatalogo,type ClienteCatalogo} from './catalogo-cache';
import {crearClienteAnonimo} from './supabase/anonimo';
import {migrarCatalogoManual,catalogoPublicoManual} from './catalogo-manual';
import inicial from './catalogo-inicial.json';
import {esquemaCatalogo,publicarCatalogo,actualizarOfertasPublicas,type CatalogoAdmin,type CatalogoPublico} from './catalogo-modelo';
import {crearClienteServidor} from './supabase/servidor';
import {leerLocal} from './admin-local';
let inicialValidado:CatalogoAdmin|undefined;
export function obtenerCatalogoInicial(){
 return inicialValidado??=incorporarEmpresariales(migrarCatalogoManual(esquemaCatalogo.parse(inicial)));
}
async function armarCatalogo(contenido:Parameters<typeof catalogoPublicoManual>[0]|null|undefined):Promise<CatalogoPublico>{
  const c=actualizarOfertasPublicas(completarSoftwarePublico(contenido?await completarExistencias(catalogoPublicoManual(contenido)):publicarCatalogo(obtenerCatalogoInicial()),obtenerCatalogoInicial()));
  if(c.versionEmpresarial===1)return c;
  const empresas=publicarCatalogo(obtenerCatalogoInicial()).productos.filter(p=>p.coleccion==='empresas');
  const ids=new Set(c.productos.map(p=>p.id));
  return {...c,productos:[...c.productos,...empresas.filter(p=>!ids.has(p.id))]};
}

const EN_IMPORTACION='BASE_EN_IMPORTACION';
const solicitud=cache(()=>({enActualizacion:false}));
/** true si, al pintar esta página, la base propia rechazó la lectura por estar importándose. Consultar después de leerCatalogoRapido. */
export const sitioEnActualizacion=()=>solicitud().enActualizacion;

const leerCatalogoCompleto=cache(async():Promise<CatalogoPublico>=>{
  const local=await leerLocal('catalogo');if(local)return publicarCatalogo(incorporarEmpresariales(migrarCatalogoManual(esquemaCatalogo.parse(local.contenido))));
  const cliente=await crearClienteServidor();
  if(!cliente) return publicarCatalogo(obtenerCatalogoInicial());
  const {contenido,error}=await leerContenidoCatalogo(cliente as unknown as ClienteCatalogo);
  // Con la base en importación no se muestra el catálogo inicial: tendría productos y precios viejos.
  if(error?.code===EN_IMPORTACION)throw new Error(EN_IMPORTACION);
  if(error) console.error('CATALOGO_LECTURA_NO_DISPONIBLE',error.code);
  return armarCatalogo(contenido as Parameters<typeof armarCatalogo>[0]);
});

function paraLaVenta(completo:CatalogoPublico){const c=aplicarMinimosVenta(completo);return {...c,productos:c.productos.filter(p=>!(p.origen==='manual'&&p.stockDisponible===0))};}
export const leerCatalogoPublico=cache(async()=>paraLaVenta(await leerCatalogoCompleto()));

// La lectura compartida no usa las cookies del visitante y falla en voz alta: así nunca se guarda el respaldo para los demás.
async function leerCatalogoCompartido(){
 const cliente=crearClienteAnonimo();
 if(!cliente)return paraLaVenta(publicarCatalogo(obtenerCatalogoInicial()));
 const {contenido,error}=await leerContenidoCatalogo(cliente as unknown as ClienteCatalogo);
 if(error||!contenido)throw new Error(error?.code===EN_IMPORTACION?EN_IMPORTACION:'CATALOGO_NO_DISPONIBLE');
 return paraLaVenta(await armarCatalogo(contenido as Parameters<typeof armarCatalogo>[0]));
}

/** Para pintar páginas: reutiliza la lectura entre solicitudes durante 30 s. Compra, asesoría y panel usan leerCatalogoPublico (siempre fresco). */
export const leerCatalogoRapido=cache(async()=>(process.env.SG_ENTORNO==='local'?leerCatalogoPublico():conTtl('catalogo-publico',30_000,leerCatalogoCompartido)).catch(async error=>{if(error instanceof Error&&error.message===EN_IMPORTACION)solicitud().enActualizacion=true;console.error('CATALOGO_COMPARTIDO_NO_DISPONIBLE',error instanceof Error?error.message:'desconocido');return paraLaVenta(await armarCatalogo(null));}));

// Only for authenticated administrators preparing an assisted order.
export async function leerProductosAsesoria(){
 const {sesionLocal}=await import('./admin-local');
 const local=await sesionLocal();
 let datos:CatalogoAdmin;
 if(local){const guardado=await leerLocal('catalogo');datos=guardado?migrarCatalogoManual(esquemaCatalogo.parse(guardado.contenido)):obtenerCatalogoInicial();}
 else{
  const cliente=await crearClienteServidor();if(!cliente)throw new Error('SIN_PERMISO');
  const {data:{user}}=await cliente.auth.getUser();if(!user)throw new Error('SIN_PERMISO');
  const {data:perfil}=await cliente.from('perfiles').select('rol,activo').eq('id',user.id).maybeSingle();
  if(!perfil?.activo||perfil.rol!=='administrador')throw new Error('SIN_PERMISO');
  const mfa=await cliente.rpc('es_administrador_activo');if(mfa.error||mfa.data!==true)throw new Error('SIN_PERMISO');
  const {data,error}=await cliente.from('catalogo_privado').select('contenido').eq('id',1).maybeSingle();
  if(error)throw new Error('CATALOGO_NO_DISPONIBLE');
  datos=data?migrarCatalogoManual(esquemaCatalogo.parse(data.contenido)):obtenerCatalogoInicial();
 }
 datos=incorporarEmpresariales(datos);
 const publicados=new Map(datos.productos.map(p=>[p.id,p.publicado]));
 return publicarCatalogo({...datos,productos:datos.productos.map(p=>({...p,publicado:true}))},true).productos.map(p=>({...p,publicado:publicados.get(p.id)??false}));
}
