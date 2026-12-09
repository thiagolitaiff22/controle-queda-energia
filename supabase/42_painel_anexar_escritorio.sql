-- Ficha do cliente: "+ Anexar" no documento pendente (09/12/2026).
-- O painel manda o arquivo pelo script do Google com o token do prospectador do cliente.
-- Cliente sem prospectador usa o token interno do escritório (prosp_id = 'escritorio', de painel_token_envio),
-- que passa a alcançar qualquer cliente nestas duas funções. Só troca funções (nada é apagado). Pode rodar de novo.
create or replace function public.campo_pasta_cliente(p_token text, p_cliente text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('pastaId', c.data ->> 'pastaId', 'nome', c.data ->> 'nome')
  from public.campo_acessos a join public.clientes c on (c.data ->> 'responsavelId' = a.prosp_id or a.prosp_id = 'escritorio')
  where a.token = p_token and a.ativo and length(p_token) >= 20 and c.id = p_cliente
$$;
revoke all on function public.campo_pasta_cliente(text, text) from public;
grant execute on function public.campo_pasta_cliente(text, text) to anon, authenticated;

create or replace function public.campo_completar(p_token text, p_cliente text, p_docs jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pid text; atual jsonb; resta jsonb; enviados jsonb;
begin
  select prosp_id into pid from public.campo_acessos where token = p_token and ativo and length(p_token) >= 20;
  if pid is null then raise exception 'Acesso inválido.'; end if;
  select data into atual from public.clientes where id = p_cliente and (data ->> 'responsavelId' = pid or pid = 'escritorio');
  if atual is null then raise exception 'Cliente não encontrado.'; end if;
  enviados := case when jsonb_typeof(p_docs) = 'array' then p_docs else '[]'::jsonb end;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into resta
  from jsonb_array_elements_text(coalesce(atual -> 'faltaDocs', '[]'::jsonb)) x
  where not enviados ? x;
  update public.clientes set data = (data - 'faltaDocs')
    || case when jsonb_array_length(resta) > 0 then jsonb_build_object('faltaDocs', resta) else '{}'::jsonb end
    || jsonb_build_object('conferirDados', true, 'docsCompletadosEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
         'campoDocs', coalesce(data -> 'campoDocs', '[]'::jsonb) || enviados,
         'atualizadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
  where id = p_cliente;
  return resta;
end $$;
revoke all on function public.campo_completar(text, text, jsonb) from public;
grant execute on function public.campo_completar(text, text, jsonb) to anon, authenticated;
