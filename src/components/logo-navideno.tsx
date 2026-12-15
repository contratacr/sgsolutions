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
 * Gorro de Santa decorativo puesto sobre la letra G del logo (la G ocupa del 52 % al 100 % del ancho del archivo); el gorro es grande, centrado sobre su parte superior.
 * Se posiciona en % sobre el contenedor del logo, no toca los archivos del logo y se apaga fuera de temporada.
 */
export function LogoNavideno({children}:{children:React.ReactNode}){
 const gorro=useRef<SVGSVGElement>(null),activo=navidadActiva();
 useLayoutEffect(()=>{const g=gorro.current;if(!g)return;if(debeCaer())g.dataset.cae='1';g.dataset.listo='1';},[]);
 if(!activo)return <>{children}</>;
 return <span className="logo-navideno">{children}<svg ref={gorro} className="gorro-navideno" viewBox="600 -200 700 580" aria-hidden="true" focusable="false" data-gorro-navideno="">
  <defs><linearGradient id="rojo-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f04552"/><stop offset="1" stopColor="#b30f1f"/></linearGradient><filter id="sombra-g" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#000" floodOpacity=".45"/></filter></defs>
  <g className="gorro-cuerpo"><g transform="translate(960,62) rotate(22) scale(.86)" filter="url(#sombra-g)"><path d="M-250 -25C-260 -170 -120 -270 30 -262C150 -255 250 -200 300 -110C345 -40 400 20 404 84L352 88C350 44 300 8 215 -12C150 -42 60 -30 -40 -25Z" fill="url(#rojo-g)"/>
<path d="M-230 -40C-230 -150 -140 -230 -10 -238C-70 -170 -90 -100 -90 -36Z" fill="#fff" opacity=".16"/>
<path d="M-60 -210C-20 -150 -20 -90 -40 -35" fill="none" stroke="#8f0c19" strokeWidth="8" strokeLinecap="round" opacity=".5"/><path d="M120 -225C190 -170 215 -100 200 -30" fill="none" stroke="#8f0c19" strokeWidth="7" strokeLinecap="round" opacity=".5"/><path d="M366 36C376 56 378 74 376 86" fill="none" stroke="#8f0c19" strokeWidth="5" strokeLinecap="round" opacity=".5"/><g fill="#fff"><path d="M-290 -18.48Q15.0 -62.480000000000004 320 -18.48L320 18.48Q15.0 -25.52 -290 18.48Z"/><circle cx="-290" cy="-18.5" r="30.24"/><circle cx="-257" cy="-23.0" r="30.24"/><circle cx="-224" cy="-27.0" r="30.24"/><circle cx="-191" cy="-30.4" r="30.24"/><circle cx="-158" cy="-33.4" r="30.24"/><circle cx="-125" cy="-35.8" r="30.24"/><circle cx="-92" cy="-37.8" r="30.24"/><circle cx="-59" cy="-39.2" r="30.24"/><circle cx="-26" cy="-40.1" r="30.24"/><circle cx="7" cy="-40.5" r="30.24"/><circle cx="40" cy="-40.3" r="30.24"/><circle cx="73" cy="-39.7" r="30.24"/><circle cx="106" cy="-38.5" r="30.24"/><circle cx="139" cy="-36.8" r="30.24"/><circle cx="172" cy="-34.7" r="30.24"/><circle cx="205" cy="-31.9" r="30.24"/><circle cx="238" cy="-28.7" r="30.24"/><circle cx="271" cy="-25.0" r="30.24"/><circle cx="304" cy="-20.7" r="30.24"/><circle cx="-280" cy="17.1" r="30.24"/><circle cx="-247" cy="12.7" r="30.24"/><circle cx="-214" cy="8.9" r="30.24"/><circle cx="-181" cy="5.6" r="30.24"/><circle cx="-148" cy="2.8" r="30.24"/><circle cx="-115" cy="0.5" r="30.24"/><circle cx="-82" cy="-1.3" r="30.24"/><circle cx="-49" cy="-2.6" r="30.24"/><circle cx="-16" cy="-3.3" r="30.24"/><circle cx="17" cy="-3.5" r="30.24"/><circle cx="50" cy="-3.2" r="30.24"/><circle cx="83" cy="-2.4" r="30.24"/><circle cx="116" cy="-1.1" r="30.24"/><circle cx="149" cy="0.7" r="30.24"/><circle cx="182" cy="3.1" r="30.24"/><circle cx="215" cy="5.9" r="30.24"/><circle cx="248" cy="9.3" r="30.24"/><circle cx="281" cy="13.2" r="30.24"/></g><g className="gorro-bola"><g transform="translate(62,-28)"><g fill="#fff" stroke="#c4d2df" strokeWidth="2"><circle cx="358.8" cy="130.0" r="16.0"/><circle cx="354.4" cy="143.4" r="16.0"/><circle cx="343.0" cy="151.7" r="16.0"/><circle cx="329.0" cy="151.7" r="16.0"/><circle cx="317.6" cy="143.4" r="16.0"/><circle cx="313.2" cy="130.0" r="16.0"/><circle cx="317.6" cy="116.6" r="16.0"/><circle cx="329.0" cy="108.3" r="16.0"/><circle cx="343.0" cy="108.3" r="16.0"/><circle cx="354.4" cy="116.6" r="16.0"/><circle cx="336" cy="130" r="26.599999999999998" stroke="none"/></g><g fill="#dfe8f0"><circle cx="346.64" cy="142.16" r="12.16"/><circle cx="332.2" cy="150.9" r="7.6000000000000005"/></g></g></g></g></g>
 </svg></span>;
}
