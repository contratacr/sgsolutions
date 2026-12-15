'use client';
import {useLayoutEffect,useRef} from 'react';
import {navidadActiva} from '@/lib/navidad';
const CLAVE='sg-gorro-visto';
let cae:boolean|undefined,primera=0;
/** Una sola vez por sesión, y solo en los logos que aparecen junto con el primero, el gorro cae y rebota. */
function debeCaer(){
 if(cae!==undefined)return cae&&performance.now()-primera<2000;
 cae=false;primera=performance.now();
 try{if(!sessionStorage.getItem(CLAVE)){sessionStorage.setItem(CLAVE,'1');cae=true;}}catch{}
 return cae;
}
/**
 * Gorro de Santa decorativo puesto sobre la letra G del logo (la G ocupa del 52 % al 100 % del ancho del archivo).
 * Se posiciona en % sobre el contenedor del logo, no toca los archivos del logo y se apaga fuera de temporada.
 */
export function LogoNavideno({children}:{children:React.ReactNode}){
 const gorro=useRef<SVGSVGElement>(null),activo=navidadActiva();
 useLayoutEffect(()=>{const g=gorro.current;if(!g)return;if(debeCaer())g.dataset.cae='1';g.dataset.listo='1';},[]);
 if(!activo)return <>{children}</>;
 return <span className="logo-navideno">{children}<svg ref={gorro} className="gorro-navideno" viewBox="0 0 120 90" aria-hidden="true" focusable="false" data-gorro-navideno="">
  <g className="gorro-cuerpo">
   <path d="M12 70C14 38 38 10 70 10c24 0 36 16 38 34 1 9 0 18-2 28z" fill="#d51a2c"/>
   <path d="M16 66C20 40 40 18 66 15c-12 8-18 26-20 52z" fill="#ef4a55" opacity=".55"/>
   <path d="M64 24c10 8 14 24 12 44" fill="none" stroke="#a80f20" strokeWidth="2.6" strokeLinecap="round"/>
   <path d="M88 20c8 8 12 24 10 48" fill="none" stroke="#a80f20" strokeWidth="2.2" strokeLinecap="round" opacity=".6"/>
   <path d="M3 76c0-8 6-12 14-12h86c8 0 13 5 13 12s-5 13-13 13H16C8 89 3 84 3 76z" fill="#fff" stroke="#b9c8d6" strokeWidth="1.3"/>
   <path d="M12 72c10-3 30-4 52-4" fill="none" stroke="#dbe5ee" strokeWidth="2.4" strokeLinecap="round"/>
   <g className="gorro-bola"><path d="M100 22c6 6 8 12 8 18" fill="none" stroke="#d51a2c" strokeWidth="9" strokeLinecap="round"/><circle cx="108" cy="48" r="10.5" fill="#fff" stroke="#b9c8d6" strokeWidth="1.3"/><circle cx="105" cy="45" r="3.6" fill="#e3ebf2"/></g>
  </g>
 </svg></span>;
}
