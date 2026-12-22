'use client';
import {useEffect} from 'react';

/** Apariciones de Casos de éxito y Nosotros: cada bloque aparece una vez y se queda, aunque se vuelva a subir.
 *  Para cualquier celular y navegador: IntersectionObserver + transiciones CSS (transform y opacity).
 *  Si el observador no responde, todo se muestra. Sin movimiento reducido solicitado por el sistema. */
const SELECTOR='.historias .caso, .historia-categoria>span, .historia-cabecera h2, .historia-descripcion, .historia-foto, .historia-foto-pie, .historia-cierre, .casos-cta, .nosotros-principios article, .nosotros-pagina .contacto-grid';
export function RevelarCasos(){
 useEffect(()=>{
  if(!('IntersectionObserver' in window))return;
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const nodos=[...document.querySelectorAll<HTMLElement>(SELECTOR)];
  const alto=innerHeight;
  const bajos=nodos.filter(n=>n.getBoundingClientRect().top>alto*.9);
  let respondio=false;
  const obs=new IntersectionObserver(es=>{
   respondio=true;
   es.filter(e=>e.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top||a.boundingClientRect.left-b.boundingClientRect.left).forEach((e,i)=>{
    const n=e.target as HTMLElement;
    n.style.transitionDelay=`${Math.min(i,4)*80}ms`;
    n.classList.add('x-visto');obs.unobserve(n);
   });
  },{threshold:.06,rootMargin:'0px 0px -8% 0px'});
  bajos.forEach(n=>{
   n.classList.add('x-oculto');
   n.classList.add(n.matches('.historia-foto')?'x-t-foto':n.matches('.caso, .nosotros-principios article')?'x-t-caso':n.matches('.historia-cierre, .casos-cta, .contacto-grid')?'x-t-panel':'x-t-texto');
   obs.observe(n);
  });
  const seguro=setTimeout(()=>{if(!respondio)bajos.forEach(n=>n.classList.add('x-visto'));},1200);
  return()=>{clearTimeout(seguro);obs.disconnect();bajos.forEach(n=>{n.classList.remove('x-oculto','x-visto','x-t-foto','x-t-caso','x-t-panel','x-t-texto');n.style.transitionDelay='';});};
 },[]);
 return null;
}
