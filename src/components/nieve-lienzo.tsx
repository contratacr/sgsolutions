'use client';
import {useEffect,useRef,useState} from 'react';
const DURACION_MS=12000,ESPERA_FINAL_MS=8000,DESVANECER_MS=1500;
type Capa={n:number;nm:number;r:[number,number];v:[number,number];a:[number,number];desenfoque:number;giro:number;deriva:number};
// Lejanos: pequeños, tenues y lentos. Cercanos: pocos, algo mayores y con ligero desenfoque.
const CAPAS:Capa[]=[
 {n:14,nm:8,r:[6,9],v:[42,60],a:[.6,.72],desenfoque:1,giro:.25,deriva:10},
 {n:11,nm:7,r:[11,15],v:[75,105],a:[.75,.88],desenfoque:0,giro:.4,deriva:16},
 {n:3,nm:1,r:[15,20],v:[130,165],a:[.85,.95],desenfoque:.9,giro:.6,deriva:24},
];
type Copo={x:number;y:number;r:number;v:number;a:number;rot:number;giro:number;f:number;w:number;deriva:number;espera:number;sprite:HTMLCanvasElement;activo:boolean};
const rnd=(a:number,b:number)=>a+Math.random()*(b-a);
/** Cristal de 6 brazos; 0 estrella con ramitas, 1 hexágono fino, 2 copo simple. Trazo azulado ancho debajo y blanco encima. */
function dibujarCopo(c:CanvasRenderingContext2D,R:number,forma:number,color:string,ancho:number){
 c.strokeStyle=color;c.lineCap='round';c.lineJoin='round';c.lineWidth=ancho;
 c.beginPath();
 for(let i=0;i<6;i++){
  c.save();c.rotate(i*Math.PI/3);
  if(forma===1){c.moveTo(0,0);c.lineTo(R*.55,0);c.moveTo(R*.55,0);c.lineTo(R*.9,0);}
  else{c.moveTo(0,0);c.lineTo(R,0);}
  if(forma===0){for(const k of [.4,.68]){c.moveTo(R*k,0);c.lineTo(R*(k+.2),R*.2);c.moveTo(R*k,0);c.lineTo(R*(k+.2),-R*.2);}}
  if(forma===2){c.moveTo(R*.62,0);c.lineTo(R*.84,R*.17);c.moveTo(R*.62,0);c.lineTo(R*.84,-R*.17);}
  c.restore();
 }
 if(forma===1){for(const k of [.55,.8]){for(let i=0;i<6;i++){const g=i*Math.PI/3;c[i?'lineTo':'moveTo'](Math.cos(g)*R*k,Math.sin(g)*R*k);}c.closePath();}}
 c.stroke();
}
function crearSprite(R:number,forma:number,desenfoque:number,dpr:number){
 const lado=Math.ceil((R*2+10)*dpr),s=document.createElement('canvas');s.width=s.height=lado;
 const c=s.getContext('2d')!;c.scale(dpr,dpr);c.translate(lado/dpr/2,lado/dpr/2);
 if(desenfoque&&'filter' in c)c.filter=`blur(${desenfoque}px)`;
 const grosor=Math.max(1.3,R*.17);
 c.shadowColor='rgba(40,80,130,.35)';c.shadowBlur=R*.3;c.shadowOffsetY=R*.1;
 dibujarCopo(c,R,forma,'rgba(70,115,165,.9)',grosor+2);
 c.shadowColor='transparent';c.shadowBlur=0;c.shadowOffsetY=0;
 dibujarCopo(c,R,forma,'#fff',grosor);
 return s;
}
/** Nieve ligera en un lienzo: copos de cristal en 3 capas, ~12 s por sesión; los que ya caen terminan de bajar y se apaga todo. */
export function NieveLienzo(){
 const lienzo=useRef<HTMLCanvasElement>(null),[fin,setFin]=useState(false),[saliendo,setSaliendo]=useState(false);
 useEffect(()=>{
  const el=lienzo.current,c=el?.getContext('2d');if(!el||!c)return;
  const movil=innerWidth<700,dpr=Math.min(devicePixelRatio||1,1.5);let ancho=0,alto=0,cuadro=0,antes=0,reloj=0,generando=true;
  const copos:Copo[]=[];
  const medir=()=>{ancho=innerWidth;alto=innerHeight;el.width=ancho*dpr;el.height=alto*dpr;};
  medir();
  for(const capa of CAPAS)for(let i=0;i<(movil?capa.nm:capa.n);i++){
   const r=rnd(...capa.r);
   copos.push({x:rnd(0,ancho),y:-r*2.5,r,v:rnd(...capa.v),a:rnd(...capa.a),rot:rnd(0,6.28),giro:rnd(-capa.giro,capa.giro),f:rnd(0,6.28),w:rnd(.35,.8),deriva:capa.deriva,espera:rnd(0,DURACION_MS*.55)/1000,sprite:crearSprite(r,i%3,capa.desenfoque,dpr),activo:false});
  }
  let t0=0;
  const pintar=(t:number)=>{
   const dt=Math.min((t-(antes||t))/1000,.05);antes=t;reloj+=dt;t0=t0||t;
   c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,ancho,alto);
   let vivos=0;
   const viento=Math.sin(reloj*.35)*9;
   for(const p of copos){
    if(!p.activo){if(!generando||reloj<p.espera)continue;p.activo=true;p.x=rnd(0,ancho);p.y=-p.r*2.5;}
    p.y+=p.v*dt;p.f+=p.w*dt;p.x+=(Math.sin(p.f)*p.deriva+viento*(p.r/12))*dt;p.rot+=p.giro*dt;
    if(p.y>alto+p.r*2){if(generando){p.y=-p.r*2.5;p.x=rnd(0,ancho);}else{p.activo=false;p.espera=Infinity;continue;}}
    vivos++;
    const resto=Math.min(1,(alto-p.y)/(alto*.2));if(resto<=0)continue;
    c.globalAlpha=p.a*resto;c.setTransform(dpr,0,0,dpr,0,0);c.translate(p.x,p.y);c.rotate(p.rot);
    const l=p.sprite.width/dpr;c.drawImage(p.sprite,-l/2,-l/2,l,l);c.setTransform(dpr,0,0,dpr,0,0);
   }
   c.globalAlpha=1;
   if(!generando&&!vivos){cancelAnimationFrame(cuadro);setFin(true);return;}
   cuadro=requestAnimationFrame(pintar);
  };
  const t1=window.setTimeout(()=>{generando=false;},DURACION_MS);
  const t2=window.setTimeout(()=>setSaliendo(true),DURACION_MS+ESPERA_FINAL_MS);
  const t3=window.setTimeout(()=>{cancelAnimationFrame(cuadro);setFin(true);},DURACION_MS+ESPERA_FINAL_MS+DESVANECER_MS);
  const detener=()=>{cancelAnimationFrame(cuadro);clearTimeout(t1);clearTimeout(t2);clearTimeout(t3);};
  const oculta=()=>{if(document.hidden){detener();setFin(true);}};
  document.addEventListener('visibilitychange',oculta);addEventListener('resize',medir);
  cuadro=requestAnimationFrame(pintar);
  return()=>{detener();document.removeEventListener('visibilitychange',oculta);removeEventListener('resize',medir);};
 },[]);
 if(fin)return null;
 return <canvas ref={lienzo} className="nieve-navidena" data-saliendo={saliendo?'1':undefined} aria-hidden="true"/>;
}
