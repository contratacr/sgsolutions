'use client';
import {useEffect,useRef,useState} from 'react';
const DURACION_MS=12000,DESVANECER_MS=1500;
type Copo={x:number;y:number;r:number;v:number;a:number;f:number;w:number};
/** Nieve ligera en un lienzo: ~12 s por sesión, se desvanece y libera animación y temporizadores. */
export function NieveLienzo(){
 const lienzo=useRef<HTMLCanvasElement>(null),[fin,setFin]=useState(false),[saliendo,setSaliendo]=useState(false);
 useEffect(()=>{
  const el=lienzo.current,c=el?.getContext('2d');if(!el||!c)return;
  const movil=innerWidth<700,dpr=Math.min(devicePixelRatio||1,1.5);let ancho=0,alto=0,cuadro=0,antes=0;
  const copos:Copo[]=[];
  const medir=()=>{ancho=innerWidth;alto=innerHeight;el.width=ancho*dpr;el.height=alto*dpr;c.setTransform(dpr,0,0,dpr,0,0);};
  medir();
  for(let i=0;i<(movil?18:36);i++)copos.push({x:Math.random()*ancho,y:Math.random()*alto*1.2-alto*.2,r:1.8+Math.random()*2.4,v:28+Math.random()*34,a:.6+Math.random()*.1,f:Math.random()*6.28,w:.5+Math.random()*.8});
  const pintar=(t:number)=>{
   const dt=Math.min((t-(antes||t))/1000,.05);antes=t;c.clearRect(0,0,ancho,alto);
   for(const p of copos){
    p.y+=p.v*dt;p.f+=p.w*dt;p.x+=Math.sin(p.f)*14*dt;
    if(p.y>alto+8){p.y=-8;p.x=Math.random()*ancho;}
    c.beginPath();c.arc(p.x,p.y,p.r,0,6.2832);c.fillStyle=`rgba(255,255,255,${p.a})`;c.shadowColor='rgba(40,70,110,.45)';c.shadowBlur=3;c.fill();
    c.shadowBlur=0;c.lineWidth=.8;c.strokeStyle='rgba(70,105,145,.35)';c.stroke();
   }
   cuadro=requestAnimationFrame(pintar);
  };
  const detener=()=>{cancelAnimationFrame(cuadro);clearTimeout(t1);clearTimeout(t2);};
  const t1=window.setTimeout(()=>setSaliendo(true),DURACION_MS),t2=window.setTimeout(()=>{cancelAnimationFrame(cuadro);setFin(true);},DURACION_MS+DESVANECER_MS);
  const oculta=()=>{if(document.hidden){detener();setFin(true);}};
  document.addEventListener('visibilitychange',oculta);addEventListener('resize',medir);
  cuadro=requestAnimationFrame(pintar);
  return()=>{detener();document.removeEventListener('visibilitychange',oculta);removeEventListener('resize',medir);};
 },[]);
 if(fin)return null;
 return <canvas ref={lienzo} className="nieve-navidena" data-saliendo={saliendo?'1':undefined} aria-hidden="true"/>;
}
