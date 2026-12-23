'use client';
import {useEffect,useState,type CSSProperties} from 'react';
// Se generan copos nuevos hasta los 7 s, los que ya caen siguen bajando y todo se funde para terminar a los 10 s (tope duro 10.5 s).
const DURACION_S=7,SALIDA_MS=8500,TOTAL_MS=10000,DESVANECER_MS=1500;
// Versión calma para quien pidió reducir el movimiento: mitad de copos, caída ~40 % más lenta, sin deriva ni giro y solo 5 s en total.
const CALMA_TOTAL_MS=5000;
type Capa={n:number;nm:number;r:[number,number];caida:[number,number];a:[number,number];desenfoque:number;giro:number;deriva:number};
// Lejanos: pequeños, tenues y lentos. Cercanos: pocos, algo mayores y con ligero desenfoque. caida = segundos para cruzar la pantalla.
const CAPAS:Capa[]=[
 {n:24,nm:12,r:[3.5,5],caida:[16,20],a:[.6,.75],desenfoque:.6,giro:90,deriva:10},
 {n:20,nm:10,r:[6,8.5],caida:[8,11],a:[.75,.88],desenfoque:0,giro:140,deriva:16},
 {n:6,nm:4,r:[9.5,12],caida:[5,7],a:[.85,.95],desenfoque:.6,giro:180,deriva:22},
];
type Copo={id:number;sprite:string;tam:number;x:number;a:number;dur:number;retraso:number;vueltas:number;deriva:number;dd:number;r0:number;r1:number;escala:number};
const rnd=(a:number,b:number)=>a+Math.random()*(b-a);
/** Un modelo de copo, intercalado con puntos: cristal de 6 brazos con dos ramitas en V por brazo. Trazo azulado ancho debajo y blanco encima. */
function dibujarCopo(c:CanvasRenderingContext2D,R:number,color:string,ancho:number){
 c.strokeStyle=color;c.lineCap='round';c.lineJoin='round';c.lineWidth=ancho;
 c.beginPath();
 for(let i=0;i<6;i++){
  c.save();c.rotate(i*Math.PI/3);
  c.moveTo(0,0);c.lineTo(R,0);
  for(const k of [.4,.68]){c.moveTo(R*k,0);c.lineTo(R*(k+.2),R*.2);c.moveTo(R*k,0);c.lineTo(R*(k+.2),-R*.2);}
  c.restore();
 }
 c.stroke();
}
/** Se dibuja una sola vez; el borde y la sombra quedan horneados en la imagen. */
function crearSprite(R:number,desenfoque:number,dpr:number){
 const lado=Math.ceil((R*2+10)*dpr),s=document.createElement('canvas');s.width=s.height=lado;
 const c=s.getContext('2d')!;c.scale(dpr,dpr);c.translate(lado/dpr/2,lado/dpr/2);
 if(desenfoque&&'filter' in c)c.filter=`blur(${desenfoque}px)`;
 const grosor=Math.max(1.1,R*.16);
 c.shadowColor='rgba(40,80,130,.35)';c.shadowBlur=R*.3;c.shadowOffsetY=R*.1;
 dibujarCopo(c,R,'rgba(70,115,165,.9)',grosor+2);
 c.shadowColor='transparent';c.shadowBlur=0;c.shadowOffsetY=0;
 dibujarCopo(c,R,'#fff',grosor);
 return {url:s.toDataURL(),tam:lado/dpr};
}
/** Punto de nieve: disco blanco con borde azulado, para que también se vea sobre fondo claro. */
function crearPunto(R:number,desenfoque:number,dpr:number){
 const lado=Math.ceil((R*2+8)*dpr),s=document.createElement('canvas');s.width=s.height=lado;
 const c=s.getContext('2d')!;c.scale(dpr,dpr);c.translate(lado/dpr/2,lado/dpr/2);
 if(desenfoque&&'filter' in c)c.filter=`blur(${desenfoque}px)`;
 c.shadowColor='rgba(40,80,130,.35)';c.shadowBlur=R*.6;
 c.beginPath();c.arc(0,0,R,0,Math.PI*2);c.fillStyle='#fff';c.fill();
 c.shadowColor='transparent';c.lineWidth=.8;c.strokeStyle='rgba(70,115,165,.55)';c.stroke();
 return {url:s.toDataURL(),tam:lado/dpr};
}
function generar(calma:boolean):Copo[]{
 const movil=innerWidth<700,dpr=Math.min(devicePixelRatio||1,2),lista:Copo[]=[];let id=0;
 for(const capa of CAPAS){
  // Tres tamaños por capa: el copo es el mismo dibujo y la imagen se reutiliza.
  const sprites=[0,1,2].map(i=>crearSprite(capa.r[0]+(capa.r[1]-capa.r[0])*(i/2),capa.desenfoque,dpr));
  const puntos=[0,1,2].map(i=>crearPunto((capa.r[0]+(capa.r[1]-capa.r[0])*(i/2))*.38,capa.desenfoque,dpr));
  for(let i=0;i<Math.ceil((movil?capa.nm:capa.n)/(calma?2:1));i++){
   // Intercalados: de cada cinco, dos son copos y tres son puntos.
   const sp=(i%5===0||i%5===2?sprites:puntos)[Math.floor(Math.random()*3)],dur=rnd(...capa.caida)*(calma?1.4:1),retraso=calma||Math.random()<.6?-rnd(0,dur*.75):rnd(0,DURACION_S*.55);
   const giro=calma?0:rnd(-capa.giro,capa.giro),r0=rnd(0,360);
   lista.push({id:id++,sprite:sp.url,tam:sp.tam,x:rnd(0,innerWidth),a:rnd(...capa.a),dur,retraso,vueltas:calma?1:Math.max(1,Math.ceil((DURACION_S-retraso)/dur)),deriva:rnd(3,6),dd:calma?0:rnd(.6,1)*capa.deriva*(Math.random()<.5?-1:1),r0,r1:r0+giro,escala:rnd(.9,1.1)});
  }
 }
 return lista;
}
/**
 * Nieve ligera hecha con elementos compuestos en la GPU (translate3d y keyframes), sin trabajo por fotograma en JavaScript.
 * ~10 s por sesión: cada copo repite su caída hasta los 7 s y después los que ya caen terminan de bajar con fundido; al acabar se retira todo.
 */
export function NieveLienzo({calma=false}:{calma?:boolean}){
 // Este componente solo se monta en el navegador, después de la carga diferida, por eso puede leer la ventana al iniciar.
 const [copos]=useState<Copo[]>(()=>generar(calma)),[fin,setFin]=useState(false),[saliendo,setSaliendo]=useState(false),[terminados,setTerminados]=useState(0);
 useEffect(()=>{
  const t2=window.setTimeout(()=>setSaliendo(true),calma?CALMA_TOTAL_MS-DESVANECER_MS:SALIDA_MS);
  const t3=window.setTimeout(()=>setFin(true),calma?CALMA_TOTAL_MS:TOTAL_MS);
  const oculta=()=>{if(document.hidden)setFin(true);};
  document.addEventListener('visibilitychange',oculta);
  return()=>{clearTimeout(t2);clearTimeout(t3);document.removeEventListener('visibilitychange',oculta);};
 },[calma]);
 if(fin||terminados>=copos.length)return null;
 return <div className="nieve-navidena" data-saliendo={saliendo?'1':undefined} data-calma={calma?'1':undefined} aria-hidden="true">{copos.map(p=><span key={p.id} className="nieve-copo" onAnimationEnd={e=>{if(e.target===e.currentTarget)setTerminados(n=>n+1);}} style={{'--x':`${p.x}px`,'--a':p.a,'--t':`${p.tam}px`,'--dur':`${p.dur}s`,'--ret':`${p.retraso}s`,'--n':p.vueltas,'--dd2':`${p.deriva}s`,animationDuration:`${p.dur}s`,animationDelay:`${p.retraso}s`,animationIterationCount:p.vueltas} as CSSProperties}><i style={{backgroundImage:`url(${p.sprite})`,'--dd':`${p.dd}px`,'--r0':`${p.r0}deg`,'--r1':`${p.r1}deg`,'--s':p.escala,animationDuration:`${p.deriva}s`} as CSSProperties}/></span>)}</div>;
}
