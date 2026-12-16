'use client';
import {useEffect,useRef,type ReactNode} from 'react';

const clamp01=(x:number)=>Math.max(0,Math.min(1,x));

/**
 * Secciones que se cubren unas a otras (hojas apiladas) más tres detalles ligados al scroll:
 * - títulos que se encienden de gris a oscuro (--l),
 * - tarjetas que se enderezan al entrar (--g) y, solo con ratón, se inclinan hacia el puntero (--rx, --ry),
 * - fotos que entran desenfocadas y se aclaran una vez (data-visto).
 * Mejora progresiva: sin JavaScript o con movimiento reducido todo se ve completo, una sección debajo de otra.
 * Solo se escriben variables CSS, transform y opacity; nada mueve el diseño.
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
  const titulos=[...el.querySelectorAll<HTMLElement>('.hoja h2')];
  const tarjetas=[...el.querySelectorAll<HTMLElement>('.plan, .servicio')];
  const fotos=[...el.querySelectorAll<HTMLElement>('.proyecto-imagen')];
  const topes=()=>hojas.forEach(h=>h.style.setProperty('--tope',`${Math.min(0,innerHeight-h.offsetHeight)}px`));
  let cuadro=0;const ultimo=new Map<HTMLElement,number>();const sobre=new Set<HTMLElement>();
  const escribir=(h:HTMLElement,nombre:string,v:number,dec=3)=>{const k=h.dataset[`u${nombre}`];const s=v.toFixed(dec);if(k===s)return;h.dataset[`u${nombre}`]=s;h.style.setProperty(`--${nombre}`,s);};
  const pintar=()=>{
   cuadro=0;const H=innerHeight;
   hojas.forEach((h,i)=>{
    const sig=hojas[i+1];if(!sig)return;
    // Solo cuenta cuando esta hoja ya está fija arriba y la siguiente empieza a subir sobre ella.
    const c=clamp01(1-sig.getBoundingClientRect().top/H);
    const v=h.getBoundingClientRect().bottom<=H+1?c:0;
    if(Math.abs(v-(ultimo.get(h)??-1))<.004)return;
    ultimo.set(h,v);
    h.style.setProperty('--cubierta',v.toFixed(3));
    if(v>0)h.setAttribute('data-cubierta','');else h.removeAttribute('data-cubierta');
   });
   titulos.forEach(t=>{const r=t.getBoundingClientRect();if(r.bottom<-50||r.top>H+50)return;escribir(t,'l',clamp01((H*.9-r.top)/(H*.4)));});
   tarjetas.forEach(t=>{
    const r=t.getBoundingClientRect();if(r.bottom<-50||r.top>H+300)return;
    const g=clamp01((H*1.02-r.top)/(H*.5));escribir(t,'g',g);
    // Mientras se endereza o hay puntero encima se usa transform; terminado, vuelve a none para no crear capas de más.
    if(g<.999||sobre.has(t))t.setAttribute('data-giro','');else t.removeAttribute('data-giro');
   });
   fotos.forEach(f=>{if(f.hasAttribute('data-visto'))return;if(f.getBoundingClientRect().top<H*.88)f.setAttribute('data-visto','');});
  };
  const pedir=()=>{if(!cuadro)cuadro=requestAnimationFrame(pintar);};
  const medir=()=>{topes();pedir();};
  const ro=new ResizeObserver(medir);hojas.forEach(h=>ro.observe(h));
  medir();
  addEventListener('scroll',pedir,{passive:true});addEventListener('resize',medir);
  // Inclinación hacia el puntero: solo con ratón (no táctil). El transform lo escribe CSS a partir de --rx y --ry.
  const mover=(e:PointerEvent)=>{
   if(e.pointerType!=='mouse')return;
   const t=(e.target as Element).closest<HTMLElement>('.plan, .servicio');
   sobre.forEach(o=>{if(o!==t){o.style.setProperty('--rx','0deg');o.style.setProperty('--ry','0deg');sobre.delete(o);pedir();}});
   if(!t)return;
   const r=t.getBoundingClientRect();
   const x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;
   t.style.setProperty('--ry',`${(x*7).toFixed(2)}deg`);t.style.setProperty('--rx',`${(-y*5).toFixed(2)}deg`);
   if(!sobre.has(t)){sobre.add(t);t.setAttribute('data-giro','');}
  };
  const salir=()=>{sobre.forEach(o=>{o.style.setProperty('--rx','0deg');o.style.setProperty('--ry','0deg');});sobre.clear();pedir();};
  const fino=matchMedia('(hover: hover) and (pointer: fine)').matches;
  if(fino){el.addEventListener('pointermove',mover);el.addEventListener('pointerleave',salir);}
  const apagar=()=>{if(reducido.matches)el.removeAttribute('data-hojas');};
  reducido.addEventListener('change',apagar);
  return()=>{
   ro.disconnect();removeEventListener('scroll',pedir);removeEventListener('resize',medir);reducido.removeEventListener('change',apagar);
   el.removeEventListener('pointermove',mover);el.removeEventListener('pointerleave',salir);
   if(cuadro)cancelAnimationFrame(cuadro);el.removeAttribute('data-hojas');
   hojas.forEach(h=>{h.style.removeProperty('--tope');h.style.removeProperty('--cubierta');h.removeAttribute('data-cubierta');});
   titulos.forEach(t=>t.style.removeProperty('--l'));
   tarjetas.forEach(t=>{t.style.removeProperty('--g');t.style.removeProperty('--rx');t.style.removeProperty('--ry');t.removeAttribute('data-giro');});
   fotos.forEach(f=>f.removeAttribute('data-visto'));
  };
 },[]);
 return <div ref={raiz} className="pila-hojas">{children}</div>;
}
