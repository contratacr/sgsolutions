import {contactoSitio} from '@/lib/contacto-sitio-servidor';
import {Palabras} from '@/components/palabras';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft, Layers, Network, Images, ShieldCheck, Monitor } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Soluciones, Proyectos, Contacto, Planes } from '@/components/secciones';
import {AsesoriaWhatsApp} from '@/components/asesoria-whatsapp';
import {PilaHojas} from '@/components/pila-hojas';
export async function generateMetadata() { const t = await getTranslations('Empresas'); return {title: t('etiqueta'), description: t('descripcion')}; }
export default async function Empresas() {
 const {imagenes}=await contactoSitio();
  const t = await getTranslations('Empresas'); const n = await getTranslations('Navegacion'); const se = await getTranslations('SolucionesEmpresariales'); const c = await getTranslations('Casos');
  const iconos=[Network,ShieldCheck,Monitor];
  return <main id="contenido" className="empresas-editorial"><PilaHojas><div className="hoja"><section className="empresa-portada"><div className="empresa-portada-imagen"><Image src={imagenes.empresasPortada} alt={t('foto')} fill priority sizes="(max-width: 760px) 100vw, 65vw"/></div><div className="contenedor empresa-portada-contenido"><Link className="empresa-volver" href="/"><ArrowLeft size={14}/>{n('volver')}</Link><p className="etiqueta etiqueta-clara">{t('etiqueta')}</p><h1><Palabras texto={t('titulo')}/></h1><p className="empresa-descripcion">{t('descripcion')}</p><div className="empresa-portada-acciones"><AsesoriaWhatsApp etiqueta="asesorar" texto={t('asesoriaWhatsapp')} detalle={se('consultaEmpresa')}/><a className="boton boton-contorno empresa-boton-planes" href="#planes">{t('accion')}<Layers size={18} aria-hidden="true"/></a></div></div></section><nav className="empresa-necesidades contenedor" aria-label={t('necesidades')}>{[1,2,3].map(i => {const Icono=iconos[i-1];return <a key={i} href={`#solucion-${i}`}><span>{`0${i}`}</span><div><strong>{t(`necesidad${i}`)}</strong><p>{t(`necesidad${i}Texto`)}</p></div><Icono size={19} aria-hidden="true"/></a>;})}</nav></div><div className="hoja"><Planes/></div><div className="hoja hoja-suave"><Soluciones/></div><div className="hoja hoja-oscura"><Proyectos/><div className="contenedor casos-enlace"><Link className="boton boton-contorno" href="/casos-de-exito">{c('ver')}<Images size={18} aria-hidden="true"/></Link></div></div><div className="hoja"><Contacto/></div></PilaHojas></main>;
}
