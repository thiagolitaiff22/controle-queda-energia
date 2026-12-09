-- Painel: "Adicionar" cliente com anexo dos documentos, pelo mesmo caminho do aplicativo (09/12/2026, já aplicado).
-- O painel envia os arquivos para o script do Google (ações "arquivo" e "fechar", as mesmas do aplicativo),
-- que cria a pasta em CLIENTES › PENDENTES DE PROTOCOLO, monta os PDFs e registra o cliente.
-- Para isso o painel precisa de um token de envio: o do prospectador escolhido (o mesmo do link dele,
-- sem trocar o link) ou, sem prospectador, um token interno do escritório (prosp_id = 'escritorio').
-- Só cria função (nada é apagado). Pode rodar de novo.
create or replace function public.painel_token_envio(p_prosp text default null)
returns text language plpgsql security definer set search_path to 'public' as $function$
declare t text; pid text := coalesce(nullif(trim(coalesce(p_prosp, '')), ''), 'escritorio');
begin
  if public.minha_funcao() is null then raise exception 'Entre no sistema.'; end if;
  if pid <> 'escritorio' and not exists (select 1 from public.prospectadores where id = pid) then raise exception 'Prospectador não encontrado.'; end if;
  select token into t from public.campo_acessos where prosp_id = pid and ativo order by criado_em desc limit 1;
  if t is null then
    t := replace(replace(encode(extensions.gen_random_bytes(18), 'base64'), '+', '-'), '/', '_');
    insert into public.campo_acessos (token, prosp_id, criado_por) values (t, pid, lower(auth.jwt() ->> 'email'));
  end if;
  return t;
end $function$;
revoke all on function public.painel_token_envio(text) from public, anon;
grant execute on function public.painel_token_envio(text) to authenticated;
