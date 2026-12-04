-- 37 · Lista de clientes sem a foto
-- O BI baixava a tabela clientes inteira, com a foto do rosto (até 120 KB por cliente) dentro do campo data.
-- Esta view entrega o mesmo conteúdo sem a foto e com a marca temFoto; a foto passa a ser lida só quando
-- alguém abre o card ou a ficha do cliente (select data->>'fotoCliente' ... where id = ...).
-- security_invoker: a view respeita as mesmas regras de acesso (RLS) da tabela clientes, para quem estiver logado.
-- Não altera nem apaga nenhum dado.

create or replace view public.clientes_lista
with (security_invoker = on) as
select
  c.id,
  (c.data - 'fotoCliente')
    || case when c.data ? 'fotoCliente' and coalesce(c.data ->> 'fotoCliente', '') <> ''
            then jsonb_build_object('temFoto', true) else '{}'::jsonb end as data,
  c.atualizado_em,
  c.atualizado_por
from public.clientes c;

revoke all on public.clientes_lista from anon;
grant select on public.clientes_lista to authenticated;

select 'ok' as clientes_lista;
