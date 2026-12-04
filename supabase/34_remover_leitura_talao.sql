-- Retira a leitura do talão de luz pela IA (pedido do usuário em 04/12/2026). Pode rodar de novo.
-- O endereço e a UC que a IA já preencheu continuam nos clientes (são dados do cliente). Sai só a marca da leitura
-- ("leituraIA", guardada antes no esquema arquivo) e a função que o script do Google usava para gravar a leitura.
-- Rodar no Supabase: SQL Editor › colar › Run, junto com a publicação do script do Google novo.

create schema if not exists arquivo;
revoke all on schema arquivo from public, anon, authenticated;

create table if not exists arquivo.clientes_leitura_ia (cliente_id text primary key, copiado_em timestamptz not null default now(), leitura_ia text);
insert into arquivo.clientes_leitura_ia (cliente_id, leitura_ia)
select id, data ->> 'leituraIA' from public.clientes where data ? 'leituraIA'
on conflict (cliente_id) do nothing;

alter table public.clientes disable trigger registrar_historico;
update public.clientes set data = data - 'leituraIA' where data ? 'leituraIA';
alter table public.clientes enable trigger registrar_historico;

drop function if exists public.campo_preencher_pasta(text, text, jsonb);

select (select count(*) from arquivo.clientes_leitura_ia) as leituras_copiadas,
       (select count(*) from public.clientes where data ? 'leituraIA') as restantes;
