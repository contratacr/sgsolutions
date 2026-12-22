// Auth simulado que tarda en responder, para ver los esqueletos de ruta. No hay cuentas ni datos reales.
import http from 'node:http';
const usuario={id:'00000000-0000-4000-8000-000000000061',aud:'authenticated',email:'lento@example.com',email_confirmed_at:'2026-10-15T00:00:00Z',app_metadata:{provider:'email'},user_metadata:{nombre_completo:'Ana Prueba'},created_at:'2026-10-15T00:00:00Z'};
http.createServer(async(req,res)=>{
 for await(const parte of req)void parte;
 const url=new URL(req.url,'http://127.0.0.1:3161');res.setHeader('Content-Type','application/json');
 if(url.pathname==='/auth/v1/settings')return res.end(JSON.stringify({external:{google:false,facebook:false}}));
 if(url.pathname==='/auth/v1/user'){
  if(!req.headers.authorization?.includes('.fixture')){res.statusCode=401;return res.end('{"message":"No test session"}');}
  if(req.headers.authorization.includes('.fixture-lento'))await new Promise(r=>setTimeout(r,8000));
  return res.end(JSON.stringify(usuario));
 }
 // La demora va en las consultas de la página, no en getUser: el diseño raíz también llama a getUser y retrasaría todo, incluido el esqueleto.
 if(['/rest/v1/rpc/cuenta_habilitada','/rest/v1/rpc/es_administrador_identificado'].includes(url.pathname))await new Promise(r=>setTimeout(r,3000));
 if(url.pathname==='/rest/v1/rpc/cuenta_habilitada')return res.end('true');
 if(url.pathname==='/rest/v1/perfiles')return res.end('[]');
 if(url.pathname.startsWith('/rest/v1/rpc/es_administrador'))return res.end('false');
 if(url.pathname.startsWith('/rest/v1/rpc/mis_pedidos'))return res.end('[]');
 if(url.pathname==='/rest/v1/perfiles_compra_clientes')return res.end('[]');
 res.statusCode=404;res.end('{}');
}).listen(3161,'127.0.0.1');
