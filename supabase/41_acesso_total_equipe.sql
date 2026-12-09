-- 09/12/2026: acesso total para toda a equipe (sem bloqueio de administrador). Aplicado pelo conector.
-- Cópia do estado anterior: arquivo.equipe_2026_12_09 e arquivo.minha_funcao_2026_12_09.
create schema if not exists arquivo;
create table if not exists arquivo.equipe_2026_12_09 as select * from public.equipe;
create table if not exists arquivo.minha_funcao_2026_12_09 as select pg_get_functiondef('public.minha_funcao()'::regprocedure) as definicao;

create or replace function public.minha_funcao()
 returns text
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select 'admin'::text from public.equipe
  where email = lower(coalesce(auth.jwt() ->> 'email', '')) and ativo
$function$;

alter table public.equipe alter column funcao set default 'admin';
update public.equipe set funcao = 'admin' where funcao is distinct from 'admin';
