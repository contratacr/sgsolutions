// Copia privada del mayorista y su publicación en la tienda.
// PUBLICACION_OCUPADA (55P03) no puede ocurrir aquí: las llamadas al objeto corren de una en una y no hay candado que esperar.
// La app conserva su reintento, que sigue haciendo falta para CONFLICTO y para los fallos de red.
import {cuentas} from '../enganche';
import {buscarUna} from '../escritura';
import type {Contexto} from '../tipos';
import {esServicio,exigirAdministrador,guardarUnica,publicar} from './catalogo';
import {definirFuncion} from './index';
import {falla,momento} from './inventario';
import {campo,contiene,elementos,texto} from './json';

function exigirAdministradorOServicio(ctx:Contexto){if(!esServicio(ctx)&&!cuentas().esAdministradorActivo(ctx))throw falla('SIN_PERMISO');}
const leer=(ctx:Contexto)=>buscarUna(ctx,'eurocomp_privado','id=1');
const conArticulos=(v:unknown)=>{const a=campo(v,'articulos');return Array.isArray(a)&&a.length>0;};

function iniciar(ctx:Contexto,token:unknown,espera:number){
 const intento=leer(ctx)?.intento;
 if(typeof intento==='string'&&intento>momento(ctx,-espera))throw falla('ESPERA');
 guardarUnica(ctx,'eurocomp_privado',{intento:momento(ctx),token});
 return true;
}
definirFuncion('iniciar_eurocomp',(ctx,{nuevo_token})=>{
 exigirAdministrador(ctx);
 if(nuevo_token===null)throw falla('VALIDACION');
 return iniciar(ctx,nuevo_token,5*60000);
});
definirFuncion('iniciar_eurocomp_programado',(ctx,{nuevo_token})=>{
 if(!esServicio(ctx))throw falla('SIN_PERMISO');
 return iniciar(ctx,nuevo_token,3600000);
});
definirFuncion('guardar_eurocomp',(ctx,{token_esperado,nuevo_catalogo})=>{
 exigirAdministrador(ctx);
 if(!Array.isArray(campo(nuevo_catalogo,'articulos'))||!contiene(nuevo_catalogo,'fecha'))throw falla('VALIDACION');
 const actual=leer(ctx);
 if(!actual||token_esperado===null||actual.token!==token_esperado)throw falla('CONFLICTO');
 guardarUnica(ctx,'eurocomp_privado',{catalogo:nuevo_catalogo});
});
definirFuncion('preparar_publicacion_eurocomp',(ctx,{token_esperado,nuevo_catalogo})=>{
 exigirAdministradorOServicio(ctx);
 const actual=leer(ctx);
 if(!actual||token_esperado===null||actual.token!==token_esperado)throw falla('TOKEN_OBSOLETO');
 if(actual.copia_token===token_esperado)return true;
 if(!conArticulos(nuevo_catalogo)||!contiene(nuevo_catalogo,'fecha'))throw falla('VALIDACION');
 guardarUnica(ctx,'eurocomp_privado',{catalogo:nuevo_catalogo,copia_token:token_esperado});
 return true;
});
definirFuncion('publicar_eurocomp',(ctx,{token_esperado,nuevo_catalogo,privado,visible,revision_esperada})=>{
 exigirAdministradorOServicio(ctx);
 const actual=leer(ctx);
 if(!actual||token_esperado===null||actual.token!==token_esperado)throw falla('TOKEN_OBSOLETO');
 // Si se perdió la respuesta, repetir el token no pisa ediciones ni repone unidades vendidas después.
 if(actual.publicado_token===token_esperado&&actual.publicado_revision!==null)return actual.publicado_revision;
 if(nuevo_catalogo===null){if(actual.copia_token!==token_esperado)throw falla('COPIA_NO_PREPARADA');}
 else if(!conArticulos(nuevo_catalogo))throw falla('VALIDACION');
 const publicos=campo(visible,'productos');
 if(!Array.isArray(campo(privado,'productos'))||!Array.isArray(publicos))throw falla('VALIDACION');
 // Los costos y ajustes comerciales nunca llegan al catálogo público.
 if(contiene(visible,'ajustes')||publicos.some(p=>['eurocomp','costoUsd','costoCrc','proveedor'].some(c=>contiene(p,c))))throw falla('VALIDACION');
 const revision=publicar(ctx,'catalogo',privado,visible,revision_esperada);
 guardarUnica(ctx,'eurocomp_privado',{...(nuevo_catalogo===null?{}:{catalogo:nuevo_catalogo,copia_token:token_esperado}),publicado_token:token_esperado,publicado_revision:revision,publicado_en:momento(ctx)});
 return revision;
});

const camposBusqueda=['codigo','parte','nombre','marca','familia'];
definirFuncion('consultar_eurocomp',(ctx,{busqueda,pagina_solicitada})=>{
 exigirAdministrador(ctx);
 const catalogo=leer(ctx)?.catalogo;
 if(catalogo===null||catalogo===undefined)return null;
 const articulos=elementos(campo(catalogo,'articulos')),termino=[...String(busqueda??'')].slice(0,150).join('').toLowerCase();
 const encontrados=termino?articulos.filter(a=>camposBusqueda.some(c=>(texto(a,c)??'').toLowerCase().includes(termino))):articulos;
 const paginas=Math.max(1,Math.ceil(encontrados.length/20)),pagina=Math.max(1,Math.min(paginas,Number(pagina_solicitada??1)));
 return {fecha:texto(catalogo,'fecha'),total:articulos.length,resultados:encontrados.length,pagina,paginas,articulos:encontrados.slice((pagina-1)*20,pagina*20)};
});
