'use client';
import {useEffect,useRef,type ReactNode} from 'react';

/**
 * Hojas apiladas: cada sección se queda fija al llegar al final de su contenido y la siguiente sube y la tapa.
 * Lo que se mueve con el scroll lo hace el navegador (sticky y animation-timeline en CSS), sin código por fotograma en JavaScript,
 * para que no se pegue en iPhone. Aquí solo se hace lo que ocurre una vez o con el ratón:
 * títulos que se encienden, tarjetas que se enderezan y fotos que se aclaran al entrar (data-visto), e inclinación hacia el puntero.
 * Mejora progresiva: sin JavaScript o con movimiento reducido todo se ve completo, una sección debajo de otra.
 */
/** Hojas apiladas + entradas. */
export function PilaHojas({children}:{children:ReactNode}){return <Movimiento hojas>{children}</Movimiento>;}

/** Solo las entradas de una vez y la inclinación con ratón (sin hojas apiladas). */
export function Movimiento({children,hojas:conHojas=false}:{children:ReactNode;hojas?:boolean}){
 const raiz=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const el=raiz.current;if(!el)return;
  const reducido=matchMedia('(prefers-reduced-motion: reduce)');
  if(reducido.matches)return;
  const hojas=conHojas?[...el.querySelectorAll<HTMLElement>(':scope > .hoja')]:[];
  if(conHojas&&hojas.length<2)return;
  el.setAttribute('data-mov','activo');
  if(conHojas)el.setAttribute('data-hojas','activas');
  // Lo que ya está a la vista al cargar no se anima: queda en su estado final sin transición.
  el.setAttribute('data-arrancando','');
  const topes=()=>hojas.forEach(h=>h.style.setProperty('--tope',`${Math.min(0,innerHeight-h.offsetHeight)}px`));
  const ro=new ResizeObserver(topes);hojas.forEach(h=>ro.observe(h));
  topes();addEventListener('resize',topes);
  const objetivos=[...el.querySelectorAll<HTMLElement>('h2, .plan, .servicio, .proyecto-imagen, .ubicacion-foto')];
  const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.setAttribute('data-visto','');io.unobserve(e.target);}}),{rootMargin:'0px 0px -12% 0px'});
  objetivos.forEach(o=>io.observe(o));
  const fin=requestAnimationFrame(()=>requestAnimationFrame(()=>el.removeAttribute('data-arrancando')));
  // Inclinación hacia el puntero: solo con ratón (no táctil). El transform lo escribe CSS a partir de --rx y --ry.
  const activa=new Set<HTMLElement>();
  const quitar=(o:HTMLElement)=>{o.style.setProperty('--rx','0deg');o.style.setProperty('--ry','0deg');o.removeAttribute('data-giro');activa.delete(o);};
  const mover=(e:PointerEvent)=>{
   if(e.pointerType!=='mouse')return;
   const t=(e.target as Element).closest<HTMLElement>('.plan, .servicio');
   activa.forEach(o=>{if(o!==t)quitar(o);});
   if(!t)return;
   const r=t.getBoundingClientRect();
   t.style.setProperty('--ry',`${(((e.clientX-r.left)/r.width-.5)*7).toFixed(2)}deg`);
   t.style.setProperty('--rx',`${(-((e.clientY-r.top)/r.height-.5)*5).toFixed(2)}deg`);
   t.setAttribute('data-giro','');activa.add(t);
  };
  const salir=()=>[...activa].forEach(quitar);
  if(matchMedia('(hover: hover) and (pointer: fine)').matches){el.addEventListener('pointermove',mover);el.addEventListener('pointerleave',salir);}
  // Con teclado, una hoja fija puede quedar con el control enfocado bajo la siguiente: se sube hasta destaparlo.
  const destapar=(e:FocusEvent)=>{
   const t=e.target as HTMLElement;
   requestAnimationFrame(()=>{
    if(!t.matches(':focus-visible'))return;
    const siguiente=t.closest('.hoja')?.nextElementSibling;if(!siguiente)return;
    const r=t.getBoundingClientRect(),tapa=r.bottom-siguiente.getBoundingClientRect().top;
    if(tapa>0)scrollBy({top:-(tapa+24),behavior:'instant'});
   });
  };
  if(conHojas)el.addEventListener('focusin',destapar);
  const apagar=()=>{if(reducido.matches){el.removeAttribute('data-hojas');el.removeAttribute('data-mov');}};
  reducido.addEventListener('change',apagar);
  return()=>{
   cancelAnimationFrame(fin);ro.disconnect();io.disconnect();removeEventListener('resize',topes);reducido.removeEventListener('change',apagar);
   el.removeEventListener('pointermove',mover);el.removeEventListener('pointerleave',salir);el.removeEventListener('focusin',destapar);
   el.removeAttribute('data-hojas');el.removeAttribute('data-mov');el.removeAttribute('data-arrancando');
   hojas.forEach(h=>h.style.removeProperty('--tope'));
   objetivos.forEach(o=>{o.removeAttribute('data-visto');o.removeAttribute('data-giro');o.style.removeProperty('--rx');o.style.removeProperty('--ry');});
  };
 },[conHojas]);
 return <div ref={raiz} className={conHojas?'pila-hojas':'mov-pagina'}>{children}</div>;
}
