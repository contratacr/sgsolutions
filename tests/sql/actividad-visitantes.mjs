import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.env.SG_PGLITE_MODULE??'@electric-sql/pglite');
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
create table auth.users(id uuid primary key,email text,created_at timestamptz default now(),last_sign_in_at timestamptz,deleted_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.pedidos_manuales(id uuid primary key,creado_en timestamptz,estado text,total_cobrar numeric,total_productos numeric,costo_envio numeric);
create table public.pedidos_tilopay(id uuid primary key,creado_en timestamptz,estado text,total numeric,entorno text);
create table public.catalogo_publico(id integer,contenido jsonb);`);
for(const f of ['20260909000100_perfiles','20260922000100_analitica','20261013000300_estadisticas_panel','20261013000600_popularidad_productos','20261017000100_excluir_analitica_administradores','20261214000100_actividad_por_visitante'])await db.exec(await readFile(`supabase/migrations/${f}.sql`,'utf8'));
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
await db.query("insert into auth.users(id,email) values($1,'admin@x.test'),($2,'cliente@x.test')",[id(1),id(2)]);
await db.query("insert into public.perfiles(id,nombre,rol,activo) values($1,'Administrador','administrador',true),($2,'Cliente Uno','comercial',true)",[id(1),id(2)]);
async function como(rol,usuario=''){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[usuario]);await db.exec(`set role ${rol}`);}
let n=1000;
const ev=(visitante,extra={})=>JSON.stringify({id:id(n++),sesion:id(visitante+500),visitante:id(visitante),tipo:'pagina',ruta:'/tienda',detalle:'',dispositivo:'movil',idioma:'es',campana:'',...extra});
const reg=async(...a)=>db.query('select public.registrar_actividad($1::jsonb)',[ev(...a)]);

// Solo service_role puede escribir; el navegador no.
await como('anon');await assert.rejects(()=>db.query('select public.registrar_actividad($1::jsonb)',[ev(10)]),/permission denied/);
await como('authenticated',id(2));await assert.rejects(()=>db.query('select public.registrar_actividad($1::jsonb)',[ev(10)]),/permission denied/);
await assert.rejects(()=>db.query('select * from public.eventos_analitica'),/permission denied/);
await assert.rejects(()=>db.query('select * from public.visitantes_cuentas'),/permission denied/);
await como('service_role');
// Visitante 10: campana, busqueda con y sin resultados, producto, compra.
await reg(10,{campana:'meta-lenovo',ruta:'/'});
await reg(10,{tipo:'busqueda',termino:'  Laptop   Lenovo ',resultados:4,ruta:'/tienda'});
await reg(10,{tipo:'busqueda',termino:'tarjeta grafica',resultados:0});
await reg(10,{tipo:'producto',ruta:'/tienda/lenovo-ideapad',detalle:'lenovo-ideapad'});
await reg(10,{tipo:'carrito',detalle:'lenovo-ideapad'});
await reg(10,{tipo:'pedido',ruta:'/finalizar-compra',detalle:'tarjeta'});
// Visitante 11: escritorio, ingles, sin compra, busca laptop.
await reg(11,{dispositivo:'escritorio',idioma:'en',tipo:'busqueda',termino:'laptop',resultados:3});
// Terminos sensibles: no se guarda el evento.
for(const malo of ['juan@correo.com','4111 1111 1111 1111','mi contrasena es abc','https://x.test/?t=1','88887777 12','   ',''])await reg(12,{tipo:'busqueda',termino:malo,resultados:0});
// Longitud maxima.
await reg(13,{tipo:'busqueda',termino:'a'.repeat(200),resultados:1});
// Entradas invalidas.
await assert.rejects(()=>reg(10,{ruta:'/admin'}),/invalid_event/);
await assert.rejects(()=>reg(10,{tipo:'scroll'}),/invalid_event/);
await assert.rejects(()=>reg(10,{correo:'a@b.c'}),/invalid_event/);
await assert.rejects(()=>reg(10,{detalle:'con espacio'}),/invalid_event/);
// Idempotencia por id.
const repetido=ev(14);await db.query('select public.registrar_actividad($1::jsonb)',[repetido]);await db.query('select public.registrar_actividad($1::jsonb)',[repetido]);
const filas=async sql=>{await db.exec('reset role');return (await db.query(sql)).rows;};
assert.equal((await filas("select count(*)::int c from public.eventos_analitica where visitante='"+id(14)+"'"))[0].c,1);
assert.equal((await filas("select count(*)::int c from public.eventos_analitica where visitante='"+id(12)+"'"))[0].c,0);
assert.equal((await filas("select length(termino) l from public.eventos_analitica where visitante='"+id(13)+"'"))[0].l,60);
assert.equal((await filas("select termino from public.eventos_analitica where visitante='"+id(10)+"' and resultados=4"))[0].termino,'Laptop Lenovo');
// Las vistas de producto no se cuentan dos veces: el disparador antiguo ya no existe.
assert.equal((await filas("select count(*)::int c from pg_trigger where tgname='acumular_vista_producto'"))[0].c,0);
assert.equal((await filas('select count(*)::int c from public.productos_vistas_diarias'))[0].c,0);
const r10=(await filas("select * from public.visitantes_actividad where visitante='"+id(10)+"'"))[0];
assert.equal(r10.eventos,6);assert.equal(r10.busquedas,2);assert.equal(r10.campana,'meta-lenovo');assert.equal(r10.con_compra,true);
// Vinculo con cuenta; un administrador nunca queda vinculado y sus eventos se borran.
await db.query('select public.vincular_visitante_cuenta($1,$2)',[id(10),id(2)]);
await reg(15);await db.query('select public.vincular_visitante_cuenta($1,$2)',[id(15),id(1)]);
assert.equal((await filas("select count(*)::int c from public.eventos_analitica where visitante='"+id(15)+"'"))[0].c,0);
await reg(15);assert.equal((await filas("select count(*)::int c from public.eventos_analitica where visitante='"+id(15)+"'"))[0].c,0);

// Lectura: solo administradores.
const periodo=[new Date(Date.now()-7*864e5).toISOString(),new Date(Date.now()+60e3).toISOString()];
const lista=async(extra='')=>{const r=await db.query(`select public.visitantes_panel($1,$2${extra}) as r`,periodo);return r.rows[0].r;};
await como('anon');await assert.rejects(()=>lista(),/permission denied/);
await como('authenticated',id(2));await assert.rejects(()=>lista(),/forbidden/);
await assert.rejects(()=>db.query('select public.recorrido_visitante($1)',[id(10)]),/forbidden/);
await assert.rejects(()=>db.query('select public.busquedas_recientes_panel($1,$2)',periodo),/forbidden/);
await como('authenticated',id(1));
let todos=await lista();
assert.deepEqual(todos.filas.map(f=>f.visitante).sort(),[id(10),id(11),id(13),id(14)].sort());
assert.equal(todos.filas.find(f=>f.visitante===id(10)).usuario_nombre,'Cliente Uno');
assert.equal(todos.filas.find(f=>f.visitante===id(10)).usuario_correo,'cliente@x.test');
assert.equal(todos.filas.find(f=>f.visitante===id(11)).usuario_nombre,null);
assert.equal((await lista(",'meta-lenovo'")).filas.length,1);
assert.deepEqual((await lista(",null,'escritorio'")).filas.map(f=>f.visitante),[id(11)]);
assert.deepEqual((await lista(",null,null,'en'")).filas.map(f=>f.visitante),[id(11)]);
assert.deepEqual((await lista(",null,null,null,true")).filas.map(f=>f.visitante),[id(10)]);
assert.equal((await lista(",null,null,null,false")).filas.length,3);
assert.deepEqual((await lista(",null,null,null,null,true")).filas.map(f=>f.visitante),[id(10)]);
assert.deepEqual((await lista(",null,null,null,null,null,'grafica'")).filas.map(f=>f.visitante),[id(10)]);
assert.deepEqual((await lista(",null,null,null,null,null,'LAPTOP'")).filas.map(f=>f.visitante).sort(),[id(10),id(11)].sort());
// Orden por ultima actividad y paginacion por cursor.
await db.exec('reset role');for(const [i,v] of [10,11,13,14].entries())await db.query("update public.visitantes_actividad set ultima=now()-($1||' minutes')::interval where visitante=$2",[String(i+1),id(v)]);
await como('authenticated',id(1));
const p1=await db.query('select public.visitantes_panel($1,$2,null,null,null,null,null,null,null,null,2) as r',periodo);
assert.equal(p1.rows[0].r.filas.length,2);assert.equal(p1.rows[0].r.hay_mas,true);
const ult=p1.rows[0].r.filas[1];
const p2=await db.query('select public.visitantes_panel($1,$2,null,null,null,null,null,null,$3,$4,2) as r',[...periodo,ult.ultima,ult.visitante]);
assert.equal(p2.rows[0].r.filas.length,2);assert.equal(p2.rows[0].r.hay_mas,false);
const vistos=[...p1.rows[0].r.filas,...p2.rows[0].r.filas].map(f=>f.visitante);assert.equal(new Set(vistos).size,4);
const ultimas=[...p1.rows[0].r.filas,...p2.rows[0].r.filas].map(f=>Date.parse(f.ultima));assert.deepEqual(ultimas,[...ultimas].sort((a,b)=>b-a));
// Periodo fuera de los 30 dias conservados.
await assert.rejects(()=>db.query('select public.visitantes_panel($1,$2)',[new Date(Date.now()-40*864e5).toISOString(),periodo[1]]),/invalid_period/);
// Recorrido en orden cronologico.
const rec=(await db.query('select public.recorrido_visitante($1) as r',[id(10)])).rows[0].r;
assert.deepEqual(rec.eventos.map(e=>e.tipo),['pagina','busqueda','busqueda','producto','carrito','pedido']);
assert.equal(rec.resumen.usuario_nombre,'Cliente Uno');assert.equal(rec.eventos[2].resultados,0);
assert.equal((await db.query('select public.recorrido_visitante($1) as r',[id(15)])).rows[0].r,null);
// Busquedas recientes: cantidad, visitantes distintos y marca de cero resultados.
const b=(await db.query('select public.busquedas_recientes_panel($1,$2) as r',periodo)).rows[0].r;
const lap=b.find(x=>x.termino==='laptop'),graf=b.find(x=>x.termino==='tarjeta grafica');
assert.equal(lap.cantidad,1);assert.equal(graf.sin_resultados,1);assert.equal(graf.con_dato,true);assert.equal(b.find(x=>x.termino==='laptop lenovo').visitantes,1);
assert.ok(!JSON.stringify(b).includes('@'));
// Retencion: el borrado ocasional elimina lo anterior a 30 dias.
await db.exec('reset role');await db.exec("update public.eventos_analitica set creado_en=now()-interval '31 days' where visitante='"+id(14)+"';update public.visitantes_actividad set ultima=now()-interval '31 days' where visitante='"+id(14)+"'");
await como('service_role');for(let i=0;i<400&&(await filas("select count(*)::int c from public.eventos_analitica where visitante='"+id(14)+"'"))[0].c>0;i++)await reg(16);
assert.equal((await filas("select count(*)::int c from public.eventos_analitica where visitante='"+id(14)+"'"))[0].c,0);
console.log('actividad-visitantes: correcto');
