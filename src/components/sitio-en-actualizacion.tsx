'use client';
import {useTranslations} from 'next-intl';
import {EstadoPagina} from './estado-pagina';
/** Ocupa el lugar de la página mientras la base propia se está cargando (docs/migracion-cloudflare.md). */
export function SitioEnActualizacion(){
 const t=useTranslations('Error');
 return <EstadoPagina codigo="!" reintentar={()=>location.reload()} textos={{etiqueta:t('etiqueta'),titulo:t('actualizacionTitulo'),descripcion:t('actualizacionDescripcion'),volver:t('volver'),tienda:t('tienda'),reintentar:t('reintentar')}}/>;
}
