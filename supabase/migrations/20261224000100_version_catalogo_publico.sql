-- Permite saber si el catálogo público cambió sin descargarlo completo.
alter table public.catalogo_publico add column if not exists version uuid not null default gen_random_uuid();

create or replace function public.renovar_version_catalogo_publico() returns trigger
language plpgsql set search_path = '' as $$
begin
 new.version := gen_random_uuid();
 return new;
end $$;

drop trigger if exists renovar_version on public.catalogo_publico;
create trigger renovar_version before update on public.catalogo_publico
for each row execute function public.renovar_version_catalogo_publico();
