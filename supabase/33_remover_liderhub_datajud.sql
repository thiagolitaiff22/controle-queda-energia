-- Remove as integrações LiderHub (WhatsApp) e DataJud (tribunal). Pedido do usuário em 04/12/2026.
-- Guarda CÓPIA de tudo no esquema "arquivo" (fora do alcance do site e do aplicativo) antes de apagar.
-- Rodar no Supabase: SQL Editor › colar › Run. Depois apagar a Edge Function lembrete-whatsapp em Edge Functions.
-- As chaves do LiderHub e do DataJud são apagadas sem cópia (se um dia voltar, gera-se uma chave nova nos dois serviços).

-- 1) para os agendadores das duas integrações (o do Asaas e o de expirar acessos continuam)
select cron.unschedule(jobid) from cron.job
where jobname in ('regua-avisos', 'lh-identificar', 'lh-sincronizar', 'tribunal-datajud');

-- 2) cópias
create schema if not exists arquivo;
revoke all on schema arquivo from public, anon, authenticated;

do $$ begin
  if to_regclass('public.avisos_log') is not null then
    execute 'create table if not exists arquivo.avisos_log as table public.avisos_log with no data';
    execute 'insert into arquivo.avisos_log select * from public.avisos_log';
  end if;
  if to_regclass('public.lh_identificacao') is not null then
    execute 'create table if not exists arquivo.lh_identificacao as table public.lh_identificacao with no data';
    execute 'insert into arquivo.lh_identificacao select * from public.lh_identificacao';
  end if;
end $$;

create table if not exists arquivo.config_regua (copiado_em timestamptz not null default now(), data jsonb);
insert into arquivo.config_regua (data) select data from public.config where id = 'regua';

-- campos que a régua, o LiderHub e o DataJud gravavam em cada cliente
create table if not exists arquivo.clientes_integracoes (cliente_id text primary key, copiado_em timestamptz not null default now(), campos jsonb not null);
insert into arquivo.clientes_integracoes (cliente_id, campos)
select id, jsonb_strip_nulls(jsonb_build_object(
  'lhContato', data -> 'lhContato', 'lhNumero', data -> 'lhNumero', 'lhFicha', data -> 'lhFicha', 'lhEtapa', data -> 'lhEtapa',
  'lhSemWhats', data -> 'lhSemWhats', 'lhStatus', data -> 'lhStatus', 'reguaUltimo', data -> 'reguaUltimo', 'semWhatsApp', data -> 'semWhatsApp',
  'lembreteWhats', data -> 'lembreteWhats', 'tribunal', data -> 'tribunal', 'tribunalNovidade', data -> 'tribunalNovidade'))
from public.clientes
where data ?| array['lhContato', 'lhNumero', 'lhFicha', 'lhEtapa', 'lhSemWhats', 'lhStatus', 'reguaUltimo', 'semWhatsApp', 'lembreteWhats', 'tribunal', 'tribunalNovidade']
on conflict (cliente_id) do nothing;

-- 3) tira esses campos dos clientes (sem encher o histórico de alterações com isso)
alter table public.clientes disable trigger registrar_historico;
update public.clientes
set data = data - array['lhContato', 'lhNumero', 'lhFicha', 'lhEtapa', 'lhSemWhats', 'lhStatus', 'reguaUltimo', 'semWhatsApp', 'lembreteWhats', 'tribunal', 'tribunalNovidade']
where data ?| array['lhContato', 'lhNumero', 'lhFicha', 'lhEtapa', 'lhSemWhats', 'lhStatus', 'reguaUltimo', 'semWhatsApp', 'lembreteWhats', 'tribunal', 'tribunalNovidade'];
alter table public.clientes enable trigger registrar_historico;

-- 4) apaga tabelas, configuração e chaves das duas integrações
drop table if exists public.lh_identificacao;
drop table if exists public.avisos_log;
delete from public.config where id = 'regua';
delete from public.segredos where nome in ('liderhub', 'datajud', 'regua_anon');
-- 'regua_token' fica: é a chave interna que o agendador do Asaas usa
alter table public.segredos drop constraint if exists segredos_nome_check;
alter table public.segredos add constraint segredos_nome_check check (nome in ('regua_token', 'claude', 'campo_script', 'asaas'));

-- 5) conferência
select (select count(*) from arquivo.avisos_log) as avisos_copiados,
       (select count(*) from arquivo.clientes_integracoes) as clientes_copiados,
       (select count(*) from public.clientes where data ?| array['lhContato', 'tribunal', 'reguaUltimo']) as clientes_com_resto,
       (select string_agg(nome, ', ') from public.segredos) as chaves_restantes,
       (select string_agg(jobname || ' ' || schedule, ' | ' order by jobname) from cron.job) as agendadores;
