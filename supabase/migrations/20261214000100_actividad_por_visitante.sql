-- Actividad por visitante (solo administradores). Identificador anonimo del navegador; sin nombre ni correo en los eventos.
-- Si el visitante inicia sesion o compra, el recorrido se vincula a su cuenta en una tabla aparte (visible solo para administradores).
-- Los eventos y vinculos se eliminan a los 30 dias. NO ejecutar contra produccion sin autorizacion explicita.
begin;

-- 1) Eventos: terminos de busqueda y resultado; nuevos tipos permitidos.
alter table public.eventos_analitica add column if not exists termino text check(termino is null or length(termino)<=60);
alter table public.eventos_analitica add column if not exists resultados integer check(resultados is null or resultados>=0);
alter table public.eventos_analitica drop constraint if exists eventos_analitica_tipo_check;
alter table public.eventos_analitica add constraint eventos_analitica_tipo_check
 check(tipo in ('pagina','producto','busqueda_producto','carrito','plan','whatsapp','correo','telefono','mapa','red_social','galeria','pedido_revisado','plan_revisado','scroll','busqueda','pedido')) not valid;
-- Las vistas de producto ya se cuentan en estadisticas_diarias/productos_vistas_diarias; el disparador las contaria dos veces.
drop trigger if exists acumular_vista_producto on public.eventos_analitica;

create index if not exists eventos_analitica_visitante_fecha_idx on public.eventos_analitica(visitante,creado_en desc) where visitante is not null;
create index if not exists eventos_analitica_busqueda_idx on public.eventos_analitica(creado_en desc) where tipo='busqueda';

-- 2) Resumen por visitante: permite listar y paginar sin recorrer todos los eventos.
create table if not exists public.visitantes_actividad(
 visitante uuid primary key,primera timestamptz not null default now(),ultima timestamptz not null default now(),
 eventos integer not null default 0,busquedas integer not null default 0,campana text not null default '' check(length(campana)<=80),
 dispositivo text not null check(dispositivo in ('movil','escritorio')),idioma text not null check(idioma in ('es','en')),
 con_compra boolean not null default false
);
create index if not exists visitantes_actividad_ultima_idx on public.visitantes_actividad(ultima desc,visitante desc);
alter table public.visitantes_actividad enable row level security;
revoke all on public.visitantes_actividad from public,anon,authenticated;

-- 3) Vinculo opcional con la cuenta (solo si la persona inicio sesion o compro).
create table if not exists public.visitantes_cuentas(
 visitante uuid primary key,usuario uuid not null references auth.users(id) on delete cascade,vinculado_en timestamptz not null default now()
);
create index if not exists visitantes_cuentas_usuario_idx on public.visitantes_cuentas(usuario);
alter table public.visitantes_cuentas enable row level security;
revoke all on public.visitantes_cuentas from public,anon,authenticated;

-- 4) Registro (solo service_role: lo llama el servidor despues de comprobar el permiso de medicion).
create or replace function public.registrar_actividad(evento jsonb) returns void language plpgsql security definer set search_path='' as $$
declare v uuid;s uuid;t text;r text;d text;term text;res integer;camp text;disp text;idi text;n integer;total integer;compra boolean;
begin
 if jsonb_typeof(evento)<>'object' or pg_column_size(evento)>2048 then raise exception 'invalid_event';end if;
 if exists(select 1 from jsonb_object_keys(evento) k where k<>all(array['id','sesion','visitante','tipo','ruta','detalle','dispositivo','idioma','campana','termino','resultados'])) then raise exception 'invalid_event';end if;
 v:=(evento->>'visitante')::uuid;s:=(evento->>'sesion')::uuid;t:=evento->>'tipo';r:=evento->>'ruta';d:=coalesce(evento->>'detalle','');
 camp:=coalesce(evento->>'campana','');disp:=evento->>'dispositivo';idi:=evento->>'idioma';
 if v is null or s is null or (evento->>'id') is null then raise exception 'invalid_event';end if;
 if t<>all(array['pagina','producto','carrito','plan','plan_revisado','whatsapp','correo','telefono','mapa','red_social','galeria','pedido_revisado','busqueda','pedido']) then raise exception 'invalid_event';end if;
 if r !~ '^/(|tienda(/[a-z0-9-]{1,100})?|soporte|empresas|casos-de-exito|nosotros|contacto|pagar|finalizar-compra|terminos|privacidad)$' then raise exception 'invalid_event';end if;
 if d !~ '^[a-zA-Z0-9_.:/-]*$' or length(d)>100 then raise exception 'invalid_event';end if;
 if exists(select 1 from public.visitantes_cuentas c join public.perfiles p on p.id=c.usuario where c.visitante=v and p.rol='administrador') then return;end if;
 -- Busquedas: texto limitado; nunca correos, numeros largos (tarjetas, telefonos, cedulas) ni contrasenas.
 term:=null;res:=null;
 if t='busqueda' then
  term:=left(btrim(regexp_replace(coalesce(evento->>'termino',''),'[[:cntrl:]\s]+',' ','g')),60);
  if term='' or term like '%@%' or length(regexp_replace(term,'\D','','g'))>=9 or term ~* '(contrase|passw|clave|cvv|cvc|https?://)' then term:=null;end if;
  if term is null then return;end if;
  res:=case when (evento->>'resultados') ~ '^\d{1,6}$' then (evento->>'resultados')::integer else null end;
 end if;
 perform pg_advisory_xact_lock(hashtext(s::text));
 if (select count(*) from public.eventos_analitica where sesion=s and creado_en>now()-interval '1 minute')>=120 then raise exception 'rate_limit';end if;
 select eventos into total from public.visitantes_actividad where visitante=v;
 if coalesce(total,0)>=1500 then return;end if;
 insert into public.eventos_analitica(id,sesion,visitante,tipo,ruta,detalle,dispositivo,idioma,campana,termino,resultados)
 values((evento->>'id')::uuid,s,v,t,r,d,disp,idi,camp,term,res) on conflict(id) do nothing;
 get diagnostics n=row_count;if n=0 then return;end if;
 compra:=t='pedido' and d in ('manual','tarjeta');
 insert into public.visitantes_actividad as a(visitante,eventos,busquedas,campana,dispositivo,idioma,con_compra)
 values(v,1,(t='busqueda')::integer,camp,disp,idi,compra)
 on conflict(visitante) do update set ultima=now(),eventos=a.eventos+1,busquedas=a.busquedas+(t='busqueda')::integer,
 campana=case when a.campana='' then excluded.campana else a.campana end,con_compra=a.con_compra or compra;
 -- Retencion: 30 dias. Se limpia de forma ocasional para no cargar cada insercion.
 if random()<0.02 then
  delete from public.eventos_analitica where creado_en<now()-interval '30 days';
  delete from public.visitantes_actividad where ultima<now()-interval '30 days';
  delete from public.visitantes_cuentas c where c.vinculado_en<now()-interval '30 days' and not exists(select 1 from public.visitantes_actividad a where a.visitante=c.visitante);
 end if;
end;$$;
revoke all on function public.registrar_actividad(jsonb) from public,anon,authenticated;
grant execute on function public.registrar_actividad(jsonb) to service_role;

-- Vinculo con la cuenta. Un administrador nunca se vincula: se eliminan los eventos de ese navegador.
create or replace function public.vincular_visitante_cuenta(p_visitante uuid,p_usuario uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.perfiles where id=p_usuario and (rol='administrador' or activo is false)) then
  delete from public.eventos_analitica where visitante=p_visitante;delete from public.visitantes_actividad where visitante=p_visitante;
  -- El vinculo queda como marca de exclusion: registrar_actividad descarta futuros eventos de este navegador.
  if p_usuario is not null and exists(select 1 from public.perfiles where id=p_usuario and rol='administrador') then
   insert into public.visitantes_cuentas(visitante,usuario) values(p_visitante,p_usuario) on conflict(visitante) do update set usuario=excluded.usuario,vinculado_en=now();
  end if;
  return;
 end if;
 insert into public.visitantes_cuentas(visitante,usuario) values(p_visitante,p_usuario)
 on conflict(visitante) do update set usuario=excluded.usuario,vinculado_en=now();
end;$$;
revoke all on function public.vincular_visitante_cuenta(uuid,uuid) from public,anon,authenticated;
grant execute on function public.vincular_visitante_cuenta(uuid,uuid) to service_role;

-- 5) Lectura para administradores. Rango maximo: los 30 dias conservados; paginacion por cursor (sin OFFSET).
create or replace function public.visitantes_panel(
 p_desde timestamptz,p_hasta timestamptz,p_campana text default null,p_dispositivo text default null,p_idioma text default null,
 p_con_compra boolean default null,p_con_cuenta boolean default null,p_termino text default null,
 p_cursor_ultima timestamptz default null,p_cursor_visitante uuid default null,p_limite integer default 25) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare lim integer:=least(greatest(coalesce(p_limite,25),1),50);filas jsonb;extra boolean;term text:=nullif(btrim(coalesce(p_termino,'')),'');
begin
 if not public.es_administrador_activo() then raise exception 'forbidden';end if;
 if p_desde is null or p_hasta is null or p_desde<now()-interval '31 days' or p_hasta<p_desde then raise exception 'invalid_period';end if;
 with base as (
  select a.*,c.usuario from public.visitantes_actividad a left join public.visitantes_cuentas c on c.visitante=a.visitante
  where a.ultima>=p_desde and a.ultima<p_hasta
   and (p_cursor_ultima is null or (a.ultima,a.visitante)<(p_cursor_ultima,p_cursor_visitante))
   and (p_campana is null or p_campana='' or a.campana=p_campana)
   and (p_dispositivo is null or p_dispositivo='' or a.dispositivo=p_dispositivo)
   and (p_idioma is null or p_idioma='' or a.idioma=p_idioma)
   and (p_con_compra is null or a.con_compra=p_con_compra)
   and (p_con_cuenta is null or (c.usuario is not null)=p_con_cuenta)
   and (term is null or exists(select 1 from public.eventos_analitica e where e.visitante=a.visitante and e.tipo='busqueda' and e.creado_en>=p_desde-interval '30 days' and position(lower(term) in lower(e.termino))>0))
  order by a.ultima desc,a.visitante desc limit lim+1),
 pagina as (select * from base order by ultima desc,visitante desc limit lim)
 select coalesce(jsonb_agg(jsonb_build_object('visitante',p.visitante,'primera',p.primera,'ultima',p.ultima,'eventos',p.eventos,'busquedas',p.busquedas,
  'campana',p.campana,'dispositivo',p.dispositivo,'idioma',p.idioma,'con_compra',p.con_compra,
  'usuario_nombre',pf.nombre,'usuario_correo',u.email) order by p.ultima desc,p.visitante desc),'[]'::jsonb),(select count(*)>lim from base)
 into filas,extra from pagina p left join public.perfiles pf on pf.id=p.usuario left join auth.users u on u.id=p.usuario
 where not exists(select 1 from public.perfiles x where x.id=p.usuario and x.rol='administrador');
 return jsonb_build_object('filas',filas,'hay_mas',extra);
end;$$;
revoke all on function public.visitantes_panel(timestamptz,timestamptz,text,text,text,boolean,boolean,text,timestamptz,uuid,integer) from public,anon;
grant execute on function public.visitantes_panel(timestamptz,timestamptz,text,text,text,boolean,boolean,text,timestamptz,uuid,integer) to authenticated;

create or replace function public.recorrido_visitante(p_visitante uuid,p_limite integer default 300) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare lim integer:=least(greatest(coalesce(p_limite,300),1),500);resumen jsonb;eventos jsonb;
begin
 if not public.es_administrador_activo() then raise exception 'forbidden';end if;
 select jsonb_build_object('visitante',a.visitante,'primera',a.primera,'ultima',a.ultima,'eventos',a.eventos,'campana',a.campana,'dispositivo',a.dispositivo,'idioma',a.idioma,
  'con_compra',a.con_compra,'usuario_nombre',pf.nombre,'usuario_correo',u.email) into resumen
 from public.visitantes_actividad a left join public.visitantes_cuentas c on c.visitante=a.visitante left join public.perfiles pf on pf.id=c.usuario left join auth.users u on u.id=c.usuario
 where a.visitante=p_visitante and not exists(select 1 from public.perfiles x where x.id=c.usuario and x.rol='administrador');
 if resumen is null then return null;end if;
 select coalesce(jsonb_agg(to_jsonb(e) order by e.creado_en,e.id),'[]'::jsonb) into eventos from
 (select id,creado_en,tipo,ruta,detalle,termino,resultados,campana from public.eventos_analitica where visitante=p_visitante order by creado_en desc,id desc limit lim) e;
 return jsonb_build_object('resumen',resumen,'eventos',eventos);
end;$$;
revoke all on function public.recorrido_visitante(uuid,integer) from public,anon;
grant execute on function public.recorrido_visitante(uuid,integer) to authenticated;

create or replace function public.busquedas_recientes_panel(p_desde timestamptz,p_hasta timestamptz,p_campana text default null,p_dispositivo text default null,p_idioma text default null,p_limite integer default 20) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare lim integer:=least(greatest(coalesce(p_limite,20),1),50);resultado jsonb;
begin
 if not public.es_administrador_activo() then raise exception 'forbidden';end if;
 if p_desde is null or p_hasta is null or p_desde<now()-interval '31 days' or p_hasta<p_desde then raise exception 'invalid_period';end if;
 select coalesce(jsonb_agg(to_jsonb(f)),'[]'::jsonb) into resultado from (
  select lower(e.termino) as termino,count(*) as cantidad,max(e.creado_en) as ultima,count(distinct e.visitante) as visitantes,
   count(*) filter(where e.resultados=0) as sin_resultados,(count(e.resultados)>0) as con_dato
  from public.eventos_analitica e
  where e.tipo='busqueda' and e.termino is not null and e.creado_en>=p_desde and e.creado_en<p_hasta
   and (p_campana is null or p_campana='' or e.campana=p_campana) and (p_dispositivo is null or p_dispositivo='' or e.dispositivo=p_dispositivo) and (p_idioma is null or p_idioma='' or e.idioma=p_idioma)
   and not exists(select 1 from public.visitantes_cuentas c join public.perfiles x on x.id=c.usuario where c.visitante=e.visitante and x.rol='administrador')
  group by lower(e.termino) order by max(e.creado_en) desc limit lim) f;
 return resultado;
end;$$;
revoke all on function public.busquedas_recientes_panel(timestamptz,timestamptz,text,text,text,integer) from public,anon;
grant execute on function public.busquedas_recientes_panel(timestamptz,timestamptz,text,text,text,integer) to authenticated;
commit;
