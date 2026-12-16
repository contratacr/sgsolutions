'use client';
import {useEffect,useRef,type ReactNode} from 'react';

/**
 * Secciones que se cubren unas a otras (efecto de hojas apiladas): cada hoja se queda fija al llegar al final de su contenido,
 * la siguiente sube y la tapa, y la de abajo se encoge un poco y se oscurece mientras queda cubierta.
 * Mejora progresiva: sin JavaScript o con movimiento reducido las secciones se ven una debajo de otra, completas y en orden.
 * Solo escribe transform y opacity (variable --cubierta), por eso no mueve el diseño.
 */
export function PilaHojas({children}:{children:ReactNode}){
 const raiz=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const el=raiz.current;if(!el)return;
  const reducido=matchMedia('(prefers-reduced-motion: reduce)');
  if(reducido.matches)return;
  const hojas=[...el.querySelectorAll<HTMLElement>(':scope > .hoja')];
  if(hojas.length<2)return;
  el.setAttribute('data-hojas','activas');
  const topes=()=>hojas.forEach(h=>h.style.setProperty('--tope',`${Math.min(0,innerHeight-h.offsetHeight)}px`));
  let cuadro=0;const ultimo=new Map<HTMLElement,number>();
  const pintar=()=>{
   cuadro=0;
   hojas.forEach((h,i)=>{
    const sig=hojas[i+1];if(!sig)return;
    // Solo cuenta cuando esta hoja ya está fija arriba y la siguiente empieza a subir sobre ella.
    const c=Math.max(0,Math.min(1,1-sig.getBoundingClientRect().top/innerHeight));
    const v=h.getBoundingClientRect().bottom<=innerHeight+1?c:0;
    if(Math.abs(v-(ultimo.get(h)??-1))<.004)return;
    ultimo.set(h,v);
    h.style.setProperty('--cubierta',v.toFixed(3));
    if(v>0)h.setAttribute('data-cubierta','');else h.removeAttribute('data-cubierta');
   });
  };
  const pedir=()=>{if(!cuadro)cuadro=requestAnimationFrame(pintar);};
  const medir=()=>{topes();pedir();};
  const ro=new ResizeObserver(medir);hojas.forEach(h=>ro.observe(h));
  medir();
  addEventListener('scroll',pedir,{passive:true});addEventListener('resize',medir);
  const apagar=()=>{if(reducido.matches){el.removeAttribute('data-hojas');}};
  reducido.addEventListener('change',apagar);
  return()=>{ro.disconnect();removeEventListener('scroll',pedir);removeEventListener('resize',medir);reducido.removeEventListener('change',apagar);if(cuadro)cancelAnimationFrame(cuadro);el.removeAttribute('data-hojas');hojas.forEach(h=>{h.style.removeProperty('--tope');h.style.removeProperty('--cubierta');h.removeAttribute('data-cubierta');});};
 },[]);
 return <div ref={raiz} className="pila-hojas">{children}</div>;
}
