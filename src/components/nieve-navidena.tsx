'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {navidadActiva,rutaConNieve} from '@/lib/navidad';
const CLAVE='sg-nieve-vista';
/** Respaldo si sessionStorage no está disponible (modo privado): limita a una vez por carga de la aplicación en esa pestaña. */
let vistaEnMemoria=false;
const yaVista=()=>{if(vistaEnMemoria)return true;try{return Boolean(sessionStorage.getItem(CLAVE));}catch{return false;}};
const marcarVista=()=>{vistaEnMemoria=true;try{sessionStorage.setItem(CLAVE,'1');}catch{/* queda la marca en memoria */}};
/** En la portada el chunk del lienzo se pide en cuanto se ejecuta este módulo, en paralelo a la hidratación y sin bloquear el primer pintado. */
const precarga=typeof window!=='undefined'&&location.pathname==='/'&&navidadActiva()?import('./nieve-lienzo'):null;
/**
 * Puerta de la nieve: decide sin pintar nada y arranca de inmediato al montar en la página principal.
 * No emite eventos de medición. Solo en la página principal y una vez por sesión. Con movimiento reducido sale una versión calma de 5 s.
 */
export function NieveNavidena(){
 const ruta=usePathname(),[Lienzo,setLienzo]=useState<null|typeof import('./nieve-lienzo').NieveLienzo>(null),[calma,setCalma]=useState(false);
 const permitida=rutaConNieve(ruta);
 useEffect(()=>{
  if(Lienzo||!permitida||!navidadActiva()||yaVista())return;
  let vivo=true;
  const cargar=()=>{(precarga??import('./nieve-lienzo')).then(m=>{if(!vivo||yaVista())return;marcarVista();setCalma(matchMedia('(prefers-reduced-motion: reduce)').matches);setLienzo(()=>m.NieveLienzo);});};
  cargar();
  return()=>{vivo=false;};
 },[Lienzo,permitida]);
 return Lienzo&&permitida?<Lienzo calma={calma}/>:null;
}
