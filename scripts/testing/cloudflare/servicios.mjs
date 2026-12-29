// Eurocomp, Brevo, Tilopay y Google simulados en loopback. Ninguna solicitud sale de la Mac.
import {createServer} from 'node:http';
import {exportJWK,generateKeyPair,SignJWT} from 'jose';
export async function abrirServicios({puerto,articulos,clienteGoogle}){
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const jwks={keys:[{...await exportJWK(publicKey),kid:'local',alg:'RS256',use:'sig'}]};
 const estado={correos:[],pagos:{},tarjeta:'aprobada',tarjetas:{},correoCaido:false,consultas:0};
 const xml=lista=>`<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:t="urn:server"><s:Body><result>0</result>${lista.map(a=>`<item xsi:type="t:items_Row"><codigo>${a.codigo}</codigo><parte>${a.codigo}</parte><descripcion>${a.nombre}</descripcion><marca>LOCAL</marca><familia>TARJETAS DE RED</familia><FamiliaPadre>COMPONENTES DE PC</FamiliaPadre><precio>${a.costo}</precio><currency_code>USD</currency_code><stock>${a.stock}</stock></item>`).join('')}</s:Body></s:Envelope>`;
 const servidor=createServer(async(req,res)=>{
  let texto='';for await(const x of req)texto+=x;
  const {pathname}=new URL(req.url,'http://127.0.0.1');
  const enviar=(v,s=200,tipo='application/json')=>{res.writeHead(s,{'content-type':tipo});res.end(tipo==='application/json'?JSON.stringify(v):v);};
  if(pathname==='/eurocomp'){
   if(/wsc_send_|orden|preventa/.test(texto))return enviar({error:'escritura prohibida'},500);
   estado.consultas++;const uno=articulos.filter(a=>texto.includes(a.codigo));
   return enviar(xml(/all_items/.test(texto)?articulos:uno),200,'text/xml');
  }
  if(pathname==='/brevo'){if(estado.correoCaido)return enviar({},503);estado.correos.push(JSON.parse(texto));return enviar({messageId:'local-'+estado.correos.length},201);}
  if(pathname==='/tilopay/login')return enviar({access_token:'local'});
  if(pathname==='/tilopay/processPayment'){const p=JSON.parse(texto);estado.pagos[p.orderNumber]=p;return enviar({type:'100',url:'https://secure.tilopay.com/local?orden='+p.orderNumber});}
  if(pathname==='/tilopay/consult'){
   const {orderNumber}=JSON.parse(texto),p=estado.pagos[orderNumber];
   return enviar({type:'200',response:p&&(estado.tarjetas[orderNumber]??estado.tarjeta)!=='sin_respuesta'?[{orderNumber,amount:p.amount,currency:p.currency,environment:'Test',code:(estado.tarjetas[orderNumber]??estado.tarjeta)==='aprobada'?'1':'2',id_tilopay:'local'}]:[]});
  }
  if(pathname==='/google/oauth2/v3/certs')return enviar(jwks);
  if(pathname==='/control/google'){
   const d=JSON.parse(texto);
   return enviar({credential:await new SignJWT({email:d.email,email_verified:true,name:d.name??'Persona Google',nonce:d.nonce}).setProtectedHeader({alg:'RS256',kid:'local'}).setSubject(d.sub).setIssuer('https://accounts.google.com').setAudience(d.aud??clienteGoogle).setIssuedAt().setExpirationTime('10m').sign(privateKey)});
  }
  if(pathname==='/control/estado'){if(req.method==='POST'){const {tarjetas,...resto}=JSON.parse(texto);Object.assign(estado,resto);Object.assign(estado.tarjetas,tarjetas);}return enviar(estado);}
  enviar({error:'operación simulada desconocida'},404);
 });
 await new Promise((bien,mal)=>{servidor.once('error',mal);servidor.listen(puerto,'127.0.0.1',bien);});
 return {estado,cerrar:()=>new Promise(fin=>{servidor.close(fin);servidor.closeAllConnections();})};
}
