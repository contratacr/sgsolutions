'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {navidadActiva,rutaConNieve} from '@/lib/navidad';
const CLAVE='sg-nieve-vista';
/** Respaldo si sessionStorage no está disponible (modo privado): limita a una vez por carga de la aplicación en esa pestaña. */
let vistaEnMemoria=false;
const yaVista=()=>{if(vistaEnMemoria)return true;try{return Boolean(sessionStorage.getItem(CLAVE));}catch{return false;}};
const marcarVista=()=>{vistaEnMemoria=true;try{sessionStorage.setItem(CLAVE,'1');}catch{/* queda la marca en memoria */}};
/**
 * Puerta de la nieve: decide sin pintar nada y solo después de que el navegador queda libre carga el lienzo.
 * No emite eventos de medición. Una vez por sesión y nunca en compra, pago o cuenta. Con movimiento reducido sale una versión calma de 5 s.
 */
export function NieveNavidena(){
 const ruta=usePathname(),[Lienzo,setLienzo]=useState<null|typeof import('./nieve-lienzo').NieveLienzo>(null),[calma,setCalma]=useState(false);
 const permitida=rutaConNieve(ruta);
 useEffect(()=>{
  if(Lienzo||!permitida||!navidadActiva()||yaVista())return;
  let vivo=true;
  const cargar=()=>{import('./nieve-lienzo').then(m=>{if(!vivo||yaVista())return;marcarVista();setCalma(matchMedia('(prefers-reduced-motion: reduce)').matches);setLienzo(()=>m.NieveLienzo);});};
  const ric=(window as unknown as {requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;
  const id=ric?ric(cargar,{timeout:3000}):window.setTimeout(cargar,1500);
  return()=>{vivo=false;if(ric)(window as unknown as {cancelIdleCallback:(i:number)=>void}).cancelIdleCallback(id);else clearTimeout(id);};
 },[Lienzo,permitida]);
 return Lienzo&&permitida?<Lienzo calma={calma}/>:null;
}
