// Ayuda compartida: Supabase simulado en loopback con datos ficticios, R2 de miniflare y BaseSG sobre node:sqlite.
import {createServer} from 'node:http';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {migracionesCuentas} from '../../datos/cuentas';
import {migraciones,aplicarMigraciones,tablas} from '../../datos/esquema';
import {abrirLocal} from '../../datos/local';
import {consultar,llamar} from '../../datos/motor';
import {migracionesOperacion,operar} from '../../datos/operacion';

export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const bytes=(n,tipo='webp')=>{const b=new Uint8Array(n).fill(7);b.set({webp:[82,73,70,70],jpg:[255,216,255],pdf:[37,80,68,70],png:[137,80,78,71]}[tipo]);return b;};

export function baseLocal(){
 const local=abrirLocal(),base={...local,ahora:()=>new Date()};
 base.transaccion(()=>aplicarMigraciones({sql:base.sql,ahora:base.ahora},[...migraciones,...migracionesCuentas,...migracionesOperacion]));
 // structuredClone imita el paso por RPC.
 return {base,operar:async(n,a)=>structuredClone(operar(base,n,a===undefined?{}:structuredClone(a))),
  consultar:async(c,i)=>structuredClone(consultar(base,c,i)),llamar:async(f,a,i)=>structuredClone(llamar(base,f,a,i)),cerrar:local.cerrar};
}
export async function abrirR2(){
 const mf=new Miniflare(convertV4MiniflareOptions({cf:false,modules:true,script:'export default {fetch(){return new Response()}}',compatibilityDate:'2026-09-09',r2Buckets:['ARCHIVOS','RESPALDOS']}));
 return {r2:await mf.getR2Bucket('ARCHIVOS'),respaldos:await mf.getR2Bucket('RESPALDOS'),cerrar:()=>mf.dispose()};
}

export async function supabaseSimulado(){
 const datos={tablas:{},usuarios:[],archivos:{'imagenes-admin':{},'comprobantes-pedidos':{},'soporte-privado':{}},extra:{},pedidas:[],alPedir:null};
 const listadoSinIdentidades=new Set();
 const servidor=createServer((req,res)=>{
  let cuerpo='';req.on('data',d=>cuerpo+=d).on('end',()=>{
   const url=new URL(req.url,'http://x'),ruta=decodeURIComponent(url.pathname.slice(1));
   datos.pedidas.push(ruta);
   const json=(v,s=200)=>{res.writeHead(s,{'content-type':'application/json'});res.end(JSON.stringify(v));};
   if(req.headers.apikey!=='llave-ficticia')return json({},401);
   if(datos.alPedir?.(ruta,url)===false)return json({},500);
   let m;
   if(ruta==='rest/v1/')return json({definitions:Object.fromEntries([...Object.keys(tablas),...Object.keys(datos.extra)].map(t=>[t,{}]))});
   if((m=/^rest\/v1\/(\w+)$/.exec(ruta))){
    const orden=(url.searchParams.get('order')??'').split(',').filter(Boolean),desde=Number(url.searchParams.get('offset')??0),n=Number(url.searchParams.get('limit')??1000);
    const filas=[...(datos.tablas[m[1]]??datos.extra[m[1]]??[])].sort((a,b)=>{for(const c of orden){const x=a[c],y=b[c];if(x!==y)return x<y?-1:1;}return 0;});
    return json(filas.slice(desde,desde+n));
   }
   if(ruta==='auth/v1/admin/users'){const p=Number(url.searchParams.get('page')),n=Number(url.searchParams.get('per_page'));return json({users:datos.usuarios.slice((p-1)*n,p*n).map(u=>listadoSinIdentidades.has(u.id)?{...u,identities:null}:u)});}
   if((m=/^auth\/v1\/admin\/users\/(.+)$/.exec(ruta)))return json(datos.usuarios.find(u=>u.id===m[1]));
   if(ruta==='storage/v1/bucket')return json(Object.keys(datos.archivos).map(i=>({id:i})));
   if((m=/^storage\/v1\/object\/list\/(.+)$/.exec(ruta))){
    const {prefix,offset,limit}=JSON.parse(cuerpo),nombres=new Map();
    for(const [r,a] of Object.entries(datos.archivos[m[1]])){
     if(prefix&&!r.startsWith(`${prefix}/`))continue;
     const resto=prefix?r.slice(prefix.length+1):r,i=resto.indexOf('/');
     if(i<0)nombres.set(resto,{name:resto,id:'x',updated_at:a.version,metadata:{mimetype:a.tipo,size:a.datos.length}});else nombres.set(resto.slice(0,i),{name:resto.slice(0,i),id:null});
    }
    return json([...nombres.values()].slice(offset,offset+limit));
   }
   if((m=/^storage\/v1\/object\/([^/]+)\/(.+)$/.exec(ruta))){const a=datos.archivos[m[1]]?.[m[2]];if(!a)return json({},404);res.writeHead(200);return res.end(Buffer.from(a.datos));}
   json({},404);
  });
 });
 await new Promise(r=>servidor.listen(0,'127.0.0.1',r));
 const url=`http://127.0.0.1:${servidor.address().port}`;
 return {url,datos,listadoSinIdentidades,env:{SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:'llave-ficticia'},cerrar:()=>new Promise(r=>servidor.close(r))};
}

/** Datos ficticios que cruzan claves foráneas, documentos grandes, URL propias y ajenas, cuentas y archivos. */
export function sembrar(simulado){
 const {datos,url}=simulado,propia=n=>`${url}/storage/v1/object/public/imagenes-admin/${n}`,ahora='2026-12-01T10:00:00+00:00';
 const ajenas=['https://otroproyecto.supabase.co/storage/v1/object/public/imagenes-admin/a.webp','https://eurocompcr.com/upload/x.jpg',`${url}/storage/v1/object/public/otro-bucket/a.webp`,`${url}.ejemplo.com/storage/v1/object/public/imagenes-admin/a.webp`,`Ver ${url}/storage/v1/object/public/imagenes-admin/a.webp`];
 const productos=Array.from({length:2500},(_,i)=>({id:`p-${i}`,imagen:i%100?`/imagenes/p${i}.webp`:propia(`foto-${i}.webp`),texto:'ñandú 😀 '.repeat(80)}));
 datos.usuarios=[
  {id:id(1),email:'admin@ejemplo.test',created_at:'2026-01-01T00:00:00Z',email_confirmed_at:'2026-01-01T00:05:00Z',user_metadata:{nombre:'Persona Ficticia'},app_metadata:{providers:['email']},identities:[]},
  {id:id(2),email:'cliente@ejemplo.test',created_at:'2026-02-01T00:00:00.123456Z',email_confirmed_at:'2026-02-01T00:00:00Z',user_metadata:{idioma:'en'},app_metadata:{providers:['google']},identities:[{id:'sub-ficticio-1',provider:'google',identity_data:{sub:'sub-ficticio-1',email:'cliente@ejemplo.test'},created_at:'2026-02-01T00:00:00Z'}]}];
 simulado.listadoSinIdentidades.add(id(2));
 datos.tablas={
  perfiles:[{id:id(1),nombre:'Admin Ficticio',rol:'administrador',activo:true,creado_en:ahora}],
  catalogo_publico:[{id:1,contenido:{productos,ajenas},version:id(900)}],
  catalogo_privado:[{id:1,contenido:{productos},revision:7}],
  referencias_pedido:[{operacion_id:id(10),numero:41}],
  solicitudes_asesoria:[{id:id(10),creado_en:ahora,estado:'solicitada',idioma:'es',articulos:[{imagen:propia('item.webp?v=2')}],token:'t'.repeat(20),vence_en:null,pedido_id:null,contacto:{nombre:'Persona Ficticia'},numero:12,eliminado_en:null,origen:'asesoria',archivado_en:null,referencia_numero:41,archivado_motivo:null}],
  soporte_empresas:[{id:id(20),numero:3,version:2,archivado:false,creado_en:ahora,actualizado_en:ahora,razon_social:'Ñandú SA',identificacion:'x-1',telefono:'',correo:'',direccion:''}],
  soporte_equipos:[{id:id(21),numero:1,version:1,archivado:false,creado_en:ahora,actualizado_en:ahora,nombre:'PC',tipo:'PC',marca:'',modelo:'',numero_serie:'S1',estado:'operativo',empresa_id:id(20),cliente_nombre:''}],
  soporte_tickets:[{id:id(22),numero:5,version:1,archivado:false,creado_en:ahora,actualizado_en:ahora,asunto:'Caso',descripcion:'Detalle',categoria:'',prioridad:'media',estado:'pendiente',solucion:'',empresa_id:id(20),equipo_id:id(21),tecnico_id:id(1)}],
  soporte_adjuntos:[{id:id(23),ticket_id:id(22),ruta:`${id(22)}/${id(24)}.png`,nombre:'captura.png',tipo:'image/png',bytes:500,creado_en:ahora}],
  estadisticas_diarias:Array.from({length:450},(_,i)=>({fecha:'2026-12-01',tipo:'pagina',ruta:`/tienda/r${String(i).padStart(3,'0')}`,detalle:'',dispositivo:'movil',idioma:'es',cantidad:i}))
 };
 datos.archivos['imagenes-admin']={'foto-0.webp':{tipo:'image/webp',version:'v1',datos:bytes(300)},'item.webp':{tipo:'image/webp',version:'v1',datos:bytes(400)}};
 datos.archivos['comprobantes-pedidos']={[`${id(30)}/${id(31)}.pdf`]:{tipo:'application/pdf',version:'v1',datos:bytes(600,'pdf')}};
 datos.archivos['soporte-privado']={[`${id(22)}/${id(24)}.png`]:{tipo:'image/png',version:'v1',datos:bytes(500,'png')}};
 return {ajenas,productos};
}
