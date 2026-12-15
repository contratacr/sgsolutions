'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {navidadActiva,rutaConNieve} from '@/lib/navidad';
const CLAVE='sg-nieve-vista';
/**
 * Puerta de la nieve: decide sin pintar nada y solo después de que el navegador queda libre carga el lienzo.
 * No emite eventos de medición. Una vez por sesión, nunca con movimiento reducido y nunca en compra, pago o cuenta.
 */
export function NieveNavidena(){
 const ruta=usePathname(),[Lienzo,setLienzo]=useState<null|typeof import('./nieve-lienzo').NieveLienzo>(null);
 const permitida=rutaConNieve(ruta);
 useEffect(()=>{
  if(Lienzo||!permitida||!navidadActiva()||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  try{if(sessionStorage.getItem(CLAVE))return;}catch{return;}
  let vivo=true;
  const cargar=()=>{import('./nieve-lienzo').then(m=>{if(!vivo)return;try{if(sessionStorage.getItem(CLAVE))return;sessionStorage.setItem(CLAVE,'1');}catch{return;}setLienzo(()=>m.NieveLienzo);});};
  const ric=(window as unknown as {requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;
  const id=ric?ric(cargar,{timeout:3000}):window.setTimeout(cargar,1500);
  return()=>{vivo=false;if(ric)(window as unknown as {cancelIdleCallback:(i:number)=>void}).cancelIdleCallback(id);else clearTimeout(id);};
 },[Lienzo,permitida]);
 return Lienzo&&permitida?<Lienzo/>:null;
}
