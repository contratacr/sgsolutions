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
 return <span className="logo-navideno">{children}<svg ref={gorro} className="gorro-navideno" viewBox="0 0 130 100" aria-hidden="true" focusable="false" data-gorro-navideno="">
  <g className="gorro-cuerpo">
   <path d="M10 62C10 30 32 8 60 9c26 1 46 16 52 40 3 12 4 22 3 30l-14 1c0-10-2-18-6-24-8-12-22-12-34-4z" fill="#d51a2c"/>
   <path d="M14 60C16 36 34 16 56 13c-10 10-14 26-14 47z" fill="#ef4a55" opacity=".55"/>
   <path d="M62 22c8 6 10 20 6 36" fill="none" stroke="#a80f20" strokeWidth="2.4" strokeLinecap="round"/>
   <path d="M96 38c8 6 11 20 10 38" fill="none" stroke="#a80f20" strokeWidth="2.2" strokeLinecap="round" opacity=".6"/>
   <path d="M3 72c0-8 5-12 13-12h54c8 0 12 5 12 12s-4 13-12 13H16C8 85 3 80 3 72z" fill="#fff" stroke="#b9c8d6" strokeWidth="1.3"/>
   <path d="M12 68c8-2 26-3 46-3" fill="none" stroke="#dbe5ee" strokeWidth="2.4" strokeLinecap="round"/>
   <g className="gorro-bola"><circle cx="108" cy="88" r="10.5" fill="#fff" stroke="#b9c8d6" strokeWidth="1.3"/><circle cx="105" cy="85" r="3.6" fill="#e3ebf2"/></g>
  </g>
 </svg></span>;
}
