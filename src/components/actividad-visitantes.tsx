import Link from 'next/link';
import {getLocale,getTranslations} from 'next-intl/server';
import {actividadPanel,rangoActividad,type VisitanteResumen} from '@/lib/actividad-servidor';
import type {FiltrosActividad} from '@/lib/actividad-modelo';
const CAMPOS=['periodo','desde','hasta','campana','dispositivo','idioma','compra','cuenta','termino'] as const;
function enlace(f:FiltrosActividad,dias:string|undefined,cambios:Record<string,string|undefined>){
 const q=new URLSearchParams();if(dias)q.set('dias',dias);
 const base:Record<string,string|undefined>={periodo:f.periodo,desde:f.periodo==='rango'?f.desde:undefined,hasta:f.periodo==='rango'?f.hasta:undefined,campana:f.campana,dispositivo:f.dispositivo,idioma:f.idioma,compra:f.compra?'1':undefined,cuenta:f.cuenta?'1':undefined,termino:f.termino};
 for(const [k,v] of Object.entries({...base,...cambios}))if(v)q.set(k,v);
 return `/panel/estadisticas?${q.toString()}`;
}
/** Visitantes y su recorrido (solo administradores). Los filtros viven en la URL; la lista se pagina por cursor. */
export async function ActividadVisitantes({filtros:f,dias}:{filtros:FiltrosActividad;dias?:string}){
 const t=await getTranslations('Actividad'),idioma=await getLocale(),formato=idioma==='en'?'en-US':'es-CR';
 const datos=await actividadPanel(f);
 const hora=(iso:string)=>new Intl.DateTimeFormat(formato,{dateStyle:'medium',timeStyle:'short',timeZone:'America/Costa_Rica'}).format(new Date(iso));
 const solo=(iso:string)=>new Intl.DateTimeFormat(formato,{timeStyle:'medium',timeZone:'America/Costa_Rica'}).format(new Date(iso));
 const hoy=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Costa_Rica'}).format(new Date()),minimo=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Costa_Rica'}).format(rangoActividad({periodo:'30'}).desde);
 const nombre=(v:VisitanteResumen)=>v.usuario_nombre?`${v.usuario_nombre}${v.usuario_correo?` (${v.usuario_correo})`:''}`:null;
 const etiquetaTipo=(tipo:string)=>t.has('tipos.'+tipo)?t('tipos.'+tipo):tipo;
 const campanas=[...new Set((datos?.lista.filas??[]).map(v=>v.campana).filter(Boolean))];
 const activos=CAMPOS.filter(c=>c!=='periodo'&&(f as Record<string,unknown>)[c]).length>0||f.periodo!=='30';
 return <section id="actividad" className="estadisticas-actividad" aria-labelledby="actividad-titulo">
  <h2 id="actividad-titulo" className="estadisticas-grupo">{t('titulo')}</h2>
  <p className="estadisticas-nota">{t('privacidad')}</p>
  <form method="get" action="/panel/estadisticas" className="actividad-filtros" aria-label={t('filtros')}>
   {dias&&<input type="hidden" name="dias" value={dias}/>}
   <label>{t('periodo')}<select name="periodo" defaultValue={f.periodo}><option value="hoy">{t('hoy')}</option><option value="7">{t('dias7')}</option><option value="30">{t('dias30')}</option><option value="rango">{t('personalizado')}</option></select></label>
   <label>{t('desde')}<input type="date" name="desde" min={minimo} max={hoy} defaultValue={f.desde}/></label>
   <label>{t('hasta')}<input type="date" name="hasta" min={minimo} max={hoy} defaultValue={f.hasta}/></label>
   <label>{t('campana')}<input name="campana" list="actividad-campanas" maxLength={60} defaultValue={f.campana} autoComplete="off"/><datalist id="actividad-campanas">{campanas.map(c=><option key={c} value={c}/>)}</datalist></label>
   <label>{t('dispositivo')}<select name="dispositivo" defaultValue={f.dispositivo??''}><option value="">{t('todos')}</option><option value="movil">{t('movil')}</option><option value="escritorio">{t('escritorio')}</option></select></label>
   <label>{t('idioma')}<select name="idioma" defaultValue={f.idioma??''}><option value="">{t('todos')}</option><option value="es">{t('es')}</option><option value="en">{t('en')}</option></select></label>
   <label className="actividad-termino">{t('buscarTermino')}<input type="search" name="termino" maxLength={60} defaultValue={f.termino} autoComplete="off"/></label>
   <label className="actividad-marca"><input type="checkbox" name="compra" value="1" defaultChecked={f.compra}/>{t('conCompra')}</label>
   <label className="actividad-marca"><input type="checkbox" name="cuenta" value="1" defaultChecked={f.cuenta}/>{t('conCuenta')}</label>
   <div className="actividad-acciones"><button type="submit">{t('aplicar')}</button>{activos&&<Link href={dias?`/panel/estadisticas?dias=${dias}#actividad`:'/panel/estadisticas#actividad'}>{t('limpiar')}</Link>}</div>
  </form>
  {!datos?<p className="estadisticas-nota" role="status">{t('noDisponible')}</p>:<>
   <div className="actividad-bloques">
    <section className="estadisticas-lista" aria-labelledby="busquedas-titulo"><h3 id="busquedas-titulo">{t('busquedasRecientes')}</h3>
     {datos.busquedas.length===0?<p>{t('sinBusquedas')}</p>:<ol>{datos.busquedas.map(b=><li key={b.termino}><Link href={enlace(f,dias,{termino:b.termino,cursor:undefined,visitante:undefined})+'#actividad'} aria-current={f.termino?.toLowerCase()===b.termino?'true':undefined}><span>{b.termino}</span></Link><small>{t('busquedaDetalle',{cantidad:b.cantidad,visitantes:b.visitantes,ultima:hora(b.ultima)})}{b.con_dato&&b.sin_resultados>0&&<strong className="actividad-alerta"> {t('sinResultados',{cantidad:b.sin_resultados})}</strong>}</small></li>)}</ol>}
    </section>
    <section className="estadisticas-lista" aria-labelledby="visitantes-titulo"><h3 id="visitantes-titulo">{t('visitantes')}</h3>
     {datos.lista.filas.length===0?<p>{t('sinVisitantes')}</p>:<ol>{datos.lista.filas.map(v=><li key={v.visitante}><Link href={enlace(f,dias,{visitante:v.visitante,cursor:f.cursor})+'#recorrido'} aria-current={f.visitante===v.visitante?'true':undefined}><span>{nombre(v)??t('anonimo',{id:v.visitante.slice(0,8)})}</span></Link><small>{t('visitanteDetalle',{ultima:hora(v.ultima),eventos:v.eventos,dispositivo:t(v.dispositivo),idioma:t(v.idioma)})}{v.campana&&<> · {t('campanaDe',{campana:v.campana})}</>}{v.con_compra&&<strong className="actividad-compra"> · {t('compra')}</strong>}</small></li>)}</ol>}
     <p className="actividad-paginas">{f.cursor&&<Link href={enlace(f,dias,{cursor:undefined})+'#actividad'}>{t('primeraPagina')}</Link>}{datos.lista.hay_mas&&datos.lista.filas.length>0&&<Link href={enlace(f,dias,{cursor:`${datos.lista.filas.at(-1)!.ultima}_${datos.lista.filas.at(-1)!.visitante}`})+'#actividad'}>{t('siguiente')}</Link>}</p>
    </section>
   </div>
   {f.visitante&&<section id="recorrido" className="actividad-recorrido" aria-labelledby="recorrido-titulo"><h3 id="recorrido-titulo">{t('recorrido')}</h3>
    {!datos.recorrido?<p>{t('recorridoNoEncontrado')}</p>:<>
     <p>{nombre(datos.recorrido.resumen)?<strong>{nombre(datos.recorrido.resumen)}</strong>:t('anonimo',{id:datos.recorrido.resumen.visitante.slice(0,8)})} · {t('primeraVez',{fecha:hora(datos.recorrido.resumen.primera)})}{datos.recorrido.resumen.campana&&<> · {t('campanaDe',{campana:datos.recorrido.resumen.campana})}</>}</p>
     <ol className="actividad-linea">{datos.recorrido.eventos.map(e=><li key={e.id}><time dateTime={e.creado_en}>{solo(e.creado_en)}</time><span><strong>{etiquetaTipo(e.tipo)}</strong>{' '}{e.tipo==='busqueda'?<>«{e.termino}»{e.resultados===0&&<em className="actividad-alerta"> {t('sinResultadosUno')}</em>}{typeof e.resultados==='number'&&e.resultados>0&&<> ({t('resultados',{cantidad:e.resultados})})</>}</>:e.detalle&&e.tipo!=='pagina'?e.detalle:e.tipo==='pagina'?e.ruta:''}</span></li>)}</ol>
     {datos.recorrido.eventos.length>=300&&<p className="estadisticas-nota">{t('recorridoParcial')}</p>}
    </>}
   </section>}
  </>}
 </section>;
}
