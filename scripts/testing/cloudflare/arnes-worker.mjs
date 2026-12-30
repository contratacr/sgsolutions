// El Worker de producción compilado, en miniflare, con Supabase, Tilopay, Brevo y Meta simulados en memoria.
// Toda salida de red cae en outbound(): nada llega a internet. Los secretos son ficticios.
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {ORDEN_TABLAS} from '../../../datos/operacion.ts';
import {baseLocal,id} from '../../../tests/datos/importar-ayuda.mjs';
import {catalogoFicticio} from './datos-ficticios.mjs';
export const RAIZ=path.resolve(import.meta.dirname,'../../..');
export {id};
export const SB='https://base.invalid',SRV='servicio-ficticia-de-mas-de-32-caracteres',ANON='anon-publica',SITIO='https://sgsolutionscr.com';
const ahoraT=()=>new Date().toISOString();
const J=(v,s=200,h={})=>new Response(v===undefined||s===204||s===304?null:JSON.stringify(v),{status:s,headers:{'content-type':'application/json',...h}});
const jwt=(sub,aal)=>[{alg:'none'},{sub,aal,role:'authenticated',exp:Math.floor(Date.now()/1000)+3000,session_id:sub}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')+'.firma';
export async function crearMundo(){
 const b=baseLocal(),srv={rol:'servicio'},sql=b.base.sql;
 const {privado,visible}=await catalogoFicticio();
 const bien=r=>{if(r.error)throw Error(JSON.stringify(r.error));return r.data;};
 bien(await b.llamar('sincronizar_catalogo',{privado,visible,revision_esperada:0},srv));
 const contenido=JSON.parse(readFileSync(path.join(RAIZ,'src/lib/contenido-base.json')));
 for(const t of ['contenido_privado','contenido_publico'])bien(await b.consultar({tabla:t,accion:'upsert',filas:{id:1,contenido}},srv));
 const f='2026-12-01T00:00:00.000000+00:00',lejos='2027-06-01T00:00:00.000000+00:00';
 for(const [n,c] of [[1,'admin@ejemplo.test'],[2,'cliente@ejemplo.test']])sql.exec('insert into auth_users(id,email,email_confirmed_at,created_at,raw_user_meta_data) values(?,?,?,?,?)',id(n),c,f,f,'{"nombre_completo":"Persona '+n+'"}');
 bien(await b.consultar({tabla:'perfiles',accion:'upsert',filas:{id:id(1),nombre:'Admin',rol:'administrador',activo:true}},srv));
 sql.exec("insert into auth_mfa_factors(id,user_id,status,secreto,created_at) values(?,?,'verified','x',?)",id(71),id(1),f);
 sql.exec('insert into auth_sessions values(?,?,?,?,?,?,?,?,?,?)',id(1),'h1',id(1),'aal2',id(71),'clave',f,f,lejos,lejos);
 sql.exec('insert into auth_sessions values(?,?,?,?,?,?,?,?,?,?)',id(2),'h2',id(2),'aal1',null,'clave',f,f,lejos,lejos);
 return {b,archivos:{},registro:[],correos:[],meta:[],pagos:{},tarjeta:'aprobada',sql};
}
const usuarioApi=(m,u)=>{const f=m.sql.exec('select * from auth_users where id=?',u).toArray()[0];return f&&{id:f.id,aud:'authenticated',role:'authenticated',email:f.email,email_confirmed_at:f.email_confirmed_at,created_at:f.created_at,user_metadata:JSON.parse(f.raw_user_meta_data),app_metadata:{provider:'email',providers:['email']},identities:[],factors:u===id(1)?[{id:id(71),factor_type:'totp',status:'verified',friendly_name:'x',created_at:f.created_at,updated_at:f.created_at}]:[]};};
const sesion=(m,u)=>({access_token:jwt(u,u===id(1)?'aal2':'aal1'),token_type:'bearer',expires_in:3000,expires_at:Math.floor(Date.now()/1000)+3000,refresh_token:'r',user:usuarioApi(m,u)});
export const cookieSesion=(m,n)=>`sb-base-auth-token=base64-${Buffer.from(JSON.stringify(sesion(m,id(n)))).toString('base64url')}`;
async function supabase(m,req,u,cuerpo){
 const aut=(req.headers.get('authorization')??'').replace('Bearer ',''),llave=req.headers.get('apikey');
 let ident={rol:'anon'},quien=null;
 if(aut===SRV)ident={rol:'servicio'};else if(aut.includes('.')){const p=JSON.parse(Buffer.from(aut.split('.')[1],'base64url'));quien=p.sub;ident={rol:'usuario',usuarioId:p.sub,sesionId:p.sub,aal:p.aal};}
 else if(llave===SRV&&!aut)ident={rol:'servicio'};
 const ruta=decodeURIComponent(u.pathname.slice(1)),json=()=>cuerpo.length?JSON.parse(cuerpo.toString()):{};
 const salida=(r,una,head)=>{if(r.error)return J(r.error,r.status);const h={};if(r.count!=null)h['content-range']='0-0/'+r.count;return J(head?undefined:r.data,200,h);};
 let q;
 if(ruta==='rest/v1/rpc/exportar_credenciales_cuentas')return llave===SRV?J(m.credenciales??[]):J({},403);
 if((q=/^rest\/v1\/rpc\/(\w+)$/.exec(ruta))){const r=await m.b.llamar(q[1],json(),ident);return r.error?J(r.error,r.status):J(r.data??null);}
 if(ruta==='rest/v1/')return J({definitions:Object.fromEntries(ORDEN_TABLAS.map(t=>[t,{properties:{}}]))});
 if((q=/^rest\/v1\/(\w+)$/.exec(ruta))){
  const c={tabla:q[1],filtros:[]},pref=req.headers.get('prefer')??'',acc=req.headers.get('accept')??'';
  for(const [k,v] of u.searchParams){
   if(k==='select')c.columnas=v;else if(k==='order')c.orden=v.split(',').map(o=>{const [col,...x]=o.split('.');return {columna:col,ascendente:!x.includes('desc'),...(x.includes('nullsfirst')?{nulosPrimero:true}:x.includes('nullslast')?{nulosPrimero:false}:{})};});
   else if(k==='limit')c.limite=+v;else if(k==='offset')c.desde=+v;else if(k==='on_conflict')c.enConflicto=v;else if(k==='columns');
   else if(k==='or')c.filtros.push({o:v.replace(/^\(|\)$/g,'')});
   else{let [op,...r]=v.split('.'),neg=false;if(op==='not'){neg=true;op=r.shift();}let val=r.join('.');if(op==='is')val={null:null,true:true,false:false}[val];if(op==='in')val=val.slice(1,-1).split(',').map(x=>x.replace(/^"|"$/g,''));if(op.endsWith('like'))val=val.replaceAll('*','%');c.filtros.push({columna:k,operador:op,valor:val,...(neg?{negado:true}:{})});}
  }
  if(pref.includes('count=exact'))c.contar=true;
  const met=req.method;c.accion={GET:'select',HEAD:'select',POST:pref.includes('resolution=')?'upsert':'insert',PATCH:'update',DELETE:'delete'}[met];
  if(met==='HEAD')c.soloConteo=true;if(pref.includes('ignore-duplicates'))c.ignorarDuplicados=true;
  if(['POST','PATCH'].includes(met))c.filas=json();if(met!=='GET'&&met!=='HEAD'&&!pref.includes('return=representation'))delete c.columnas;
  if(acc.includes('pgrst.object'))c.una='single';
  return salida(await m.b.consultar(c,ident),0,met==='HEAD');
 }
 if(ruta==='auth/v1/user'){if(!quien)return J({code:'no_authorization'},401);if(req.method==='PUT'){const d=json();if(d.data)m.sql.exec('update auth_users set raw_user_meta_data=? where id=?',JSON.stringify({...usuarioApi(m,quien).user_metadata,...d.data}),quien);}return J(usuarioApi(m,quien));}
 if(ruta==='auth/v1/token'){const g=u.searchParams.get('grant_type'),d=json();if(g==='password')return d.password==='Local!2345'?J(sesion(m,d.email.startsWith('admin')?id(1):id(2))):J({code:'invalid_credentials',error_code:'invalid_credentials',msg:'x'},400);if(g==='pkce'||g==='id_token')return J(sesion(m,id(2)));return J(sesion(m,id(2)));}
 if(ruta==='auth/v1/verify')return J(sesion(m,id(2)));
 if(ruta==='auth/v1/settings')return J({external:{google:true,facebook:false}});
 if(ruta==='auth/v1/signup')return J({id:id(9),email:json().email});
 if(ruta==='auth/v1/recover'||ruta==='auth/v1/logout'||ruta==='auth/v1/resend')return J({});
 if(ruta==='auth/v1/admin/users'){const p=+u.searchParams.get('page'),n=+u.searchParams.get('per_page');const t=m.sql.exec('select id from auth_users order by id').toArray();return J({users:t.slice((p-1)*n,p*n).map(x=>usuarioApi(m,x.id))});}
 if((q=/^auth\/v1\/admin\/users\/(.+)$/.exec(ruta)))return J(usuarioApi(m,q[1]));
 if(ruta==='storage/v1/bucket')return J(['imagenes-admin','comprobantes-pedidos','soporte-privado'].map(i=>({id:i,name:i})));
 if((q=/^storage\/v1\/object\/list\/([^/]+)$/.exec(ruta))){const {prefix,offset,limit}=json(),n=new Map();for(const [k,a] of Object.entries(m.archivos)){if(!k.startsWith(q[1]+'/'))continue;const r=k.slice(q[1].length+1);if(prefix&&!r.startsWith(prefix+'/'))continue;const s=prefix?r.slice(prefix.length+1):r,i=s.indexOf('/');n.set(i<0?s:s.slice(0,i),i<0?{name:s,id:'x',updated_at:a.v,metadata:{mimetype:a.tipo,size:a.datos.length}}:{name:s.slice(0,i),id:null});}return J([...n.values()].slice(offset,offset+limit));}
 if((q=/^storage\/v1\/object\/sign\/(.+)$/.exec(ruta)))return J({signedURL:'/object/sign/'+q[1]+'?token=t'});
 if((q=/^storage\/v1\/object\/(?:authenticated\/|public\/)?([^/]+\/.+)$/.exec(ruta))){if(req.method==='POST'){let datos=cuerpo;m.archivos[q[1]]={tipo:req.headers.get('content-type'),datos,v:ahoraT()};return J({Key:q[1],Id:'x'});}const a=m.archivos[q[1]];return a?new Response(a.datos,{headers:{'content-type':a.tipo}}):J({},404);}
 if(ruta.startsWith('storage/v1/object/')&&req.method==='DELETE'){return J([]);}
 return J({code:'MOCK',message:'no simulado '+req.method+' '+ruta},501);
}
export async function outbound(m,req){
 const u=new URL(req.url),cuerpo=['GET','HEAD'].includes(req.method)?Buffer.alloc(0):Buffer.from(await req.arrayBuffer());
 let r;
 if(u.origin===SB)r=await supabase(m,req,u,cuerpo);
 else if(u.host==='api.brevo.com'){m.correos.push(JSON.parse(cuerpo));r=J({messageId:'x'},201);}
 else if(u.host==='app.tilopay.com'){const c=JSON.parse(cuerpo);
  if(u.pathname.endsWith('/login'))r=J({access_token:'t'});
  else if(u.pathname.endsWith('/processPayment')){m.pagos[c.orderNumber]=c;r=J({type:'100',url:'https://secure.tilopay.com/x?orden='+c.orderNumber});}
  else{const p=m.pagos[c.orderNumber];r=J({type:'200',response:p&&m.tarjeta!=='sin'?[{orderNumber:c.orderNumber,amount:p.amount,currency:p.currency,environment:'Prod',code:m.tarjeta==='aprobada'?'1':'2',id_tilopay:'9'}]:[]});}}
 else if(u.host==='graph.facebook.com'){m.meta.push(JSON.parse(cuerpo));r=J({events_received:1});}
 else if(/eurocomp/.test(u.host)){r=new Response('',{status:503});}
 else r=J({bloqueado:u.href},502);
 m.registro.push({m:req.method,u:u.href.replace(SB,'SB'),c:/image|multipart|octet/.test(req.headers.get('content-type')??'')?'<'+cuerpo.length+'>':cuerpo.toString(),a:(req.headers.get('authorization')??'').replace(/\..*/,'').slice(0,30),s:r.status,...(r.status===501?{t:await r.clone().text()}:{})});
 return r;
}
const sonda=`import w from './worker.js';export * from './worker.js';export default {async fetch(req,env,ctx){
 const u=new URL(req.url);
 if(u.pathname==='/__cron'){const t=[];w.scheduled({cron:u.searchParams.get('c')},env,{waitUntil:p=>t.push(p)});const r=await Promise.allSettled(t);return Response.json(r.map(x=>x.status+':'+String(x.value??x.reason??'')));}
 if(u.pathname==='/__base'){const {m,a}=await req.json();try{return Response.json(await env.BASE_SG.get(env.BASE_SG.idFromName('principal'))[m](...a)??null);}catch(e){return Response.json({excepcion:e.message});}}
 const h=new Headers(req.headers);h.set('host',u.host);return w.fetch(new Request(req,{headers:h}),env,ctx);}}`;
export const VARS={SG_ENTORNO:'produccion',PEDIDOS_ORIGEN_PUBLICO:SITIO,SUPABASE_URL:SB,SUPABASE_SERVICE_ROLE_KEY:SRV,CUENTAS_SUPABASE_URL:SB,CUENTAS_SUPABASE_ANON_KEY:ANON,PEDIDOS_MANUALES_ACTIVOS:'1',PEDIDOS_ENLACE_SECRET:'e'.repeat(40),BREVO_API_KEY:'x',BREVO_REMITENTE:'tienda@ejemplo.test',TILOPAY_MODO:'produccion',TILOPAY_API_USER:'x',TILOPAY_API_PASSWORD:'x',TILOPAY_API_KEY:'x',TILOPAY_PRODUCCION_VERIFICADA_EN:'2026-12-01T00:00:00Z',TILOPAY_ENTORNO_RESPUESTA:'Prod',TILOPAY_RETORNO_URL:SITIO+'/api/pagos/tilopay/resultado',SG_MEDICION_PROCESADOR_SECRET:'p'.repeat(40),META_DATASET_ID:'1234567',META_ACCESS_TOKEN:'x',META_GRAPH_VERSION:'v23.0',SG_META_ACTIVO:'1',EUROCOMP_SYNC_ACTIVA:'1',EUROCOMP_WEB_SERVICE_ID:'1',EUROCOMP_PASSWORD:'x'};
/** Entorno sin llaves propias: ni la compilación ni wrangler deben ver credenciales reales. */
const LIMPIO=hogar=>({PATH:process.env.PATH,HOME:hogar,CI:'1',WRANGLER_SEND_METRICS:'false',NEXT_PUBLIC_SUPABASE_URL:SB,NEXT_PUBLIC_SUPABASE_ANON_KEY:ANON});
const correr=(orden,args,env)=>{const r=spawnSync(orden,args,{cwd:RAIZ,env,encoding:'utf8',maxBuffer:64e6});if(r.status!==0)throw new Error(`${orden} ${args.join(' ')}\n${(r.stdout+r.stderr).slice(-4000)}`);};
/** Compila el sitio (salvo reutilizar) y arma el mismo paquete que se publicaría, en `destino`. */
export function compilar(destino,{reutilizar=false}={}){
 mkdirSync(destino,{recursive:true});
 if(!reutilizar)correr('npm',['run','build:worker'],LIMPIO(destino));
 correr(process.execPath,[path.join(RAIZ,'node_modules/wrangler/bin/wrangler.js'),'deploy','--dry-run','--outdir',destino],LIMPIO(destino));
 return {codigo:path.join(destino,'worker.js'),raiz:RAIZ,base:true};
}
/** Abre el Worker con esas variables. La misma `carpeta` conserva BaseSG y R2 entre una versión y la siguiente. */
export async function abrir(m,compilado,extra={},carpeta){
 const {codigo,raiz,base:conBase}=compilado,vars={...VARS,...extra};for(const k in vars)if(vars[k]===undefined)delete vars[k];
 const mf=new Miniflare(convertV4MiniflareOptions({name:'sgsolutions',cf:false,modules:[{type:'ESModule',path:'sonda.js',contents:sonda},{type:'ESModule',path:'worker.js',contents:readFileSync(codigo,'utf8')}],
  compatibilityDate:'2026-09-09',compatibilityFlags:['nodejs_compat','global_fetch_strictly_public'],bindings:vars,serviceBindings:{WORKER_SELF_REFERENCE:'sgsolutions'},
  r2Buckets:['RESPALDOS','DATOS',...(conBase?['ARCHIVOS']:[])],...(conBase?{durableObjects:{BASE_SG:{className:'BaseSG',useSQLite:true}}}:{}),
  assets:{directory:path.join(raiz,'.open-next/assets'),binding:'ASSETS',routerConfig:{has_user_worker:true}},outboundService:r=>outbound(m,r),...(carpeta?{resourcePersistencePath:carpeta}:{}),
  handleRuntimeStdio:(o,e)=>{for(const s of [o,e])s.on('data',d=>(m.log??=[]).push(d.toString()));}}));
 await mf.ready;
 const pedir=(ruta,o={})=>mf.dispatchFetch(SITIO+ruta,{redirect:'manual',...o,headers:{host:'sgsolutionscr.com','cf-connecting-ip':'198.51.100.7',...(o.headers??{})}});
 return {mf,raiz,conBase,pedir,cron:async c=>(await pedir('/__cron?c='+encodeURIComponent(c))).json(),
  base:async(m,...a)=>(await pedir('/__base',{method:'POST',body:JSON.stringify({m,a})})).json(),cerrar:()=>mf.dispose()};
}
