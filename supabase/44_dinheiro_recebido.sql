-- 44: no app, na renovação, "Dinheiro" = o cliente JÁ recebeu em dinheiro.
-- Grava na ação anterior o mesmo que o botão "Pago" do Financeiro: repasse (forma dinheiro), pagamento 'pago' e arquiva.
-- Se a ação já tinha pagamento registrado, não mexe no repasse.
CREATE OR REPLACE FUNCTION public.campo_pix_renovacao(p_token text, p_cpf text, p_chave text, p_tipo text, p_titular text, p_forma text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'); v_id text; v_forma text := case when p_forma = 'dinheiro' then 'dinheiro' else 'pix' end; v_campos jsonb;
  v_prosp text; v_por text; v_hoje text := to_char(now() at time zone 'America/Manaus', 'YYYY-MM-DD'); v_data jsonb; v_valor numeric; v_pago boolean := false;
begin
  select a.prosp_id into v_prosp from public.campo_acessos a where a.token = p_token and a.ativo and length(p_token) >= 20;
  if not found then return null; end if;
  if length(d) <> 11 then return jsonb_build_object('ok', false, 'erro', 'dados'); end if;
  if v_forma = 'pix' and length(trim(coalesce(p_chave, ''))) < 3 then return jsonb_build_object('ok', false, 'erro', 'dados'); end if;
  if coalesce(p_tipo, '') not in ('cpf', 'celular', 'email', 'aleatoria', 'cnpj') then p_tipo := 'cpf'; end if;
  select c.id, c.data into v_id, v_data
  from public.clientes c
  where regexp_replace(coalesce(c.data ->> 'cpf', ''), '\D', '', 'g') = d
    and coalesce(c.data ->> 'descartado', 'false') <> 'true'
    and coalesce(trim(c.data ->> 'processo'), '') <> ''
  order by (coalesce(c.data -> 'repasse' ->> 'data', '') = '') desc,
           (coalesce(c.data ->> 'resultado', '') <> '') desc,
           c.atualizado_em desc nulls last
  limit 1;
  if v_id is null then return jsonb_build_object('ok', false, 'erro', 'sem_acao'); end if;
  v_campos := jsonb_build_object('formaReceber', v_forma, 'pixEm', v_hoje, 'pixVia', 'app',
                                 'atualizadoEm', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  if v_forma = 'pix' then
    v_campos := v_campos || jsonb_build_object('pixChave', trim(p_chave), 'pixTipo', p_tipo, 'pixTitular', trim(coalesce(p_titular, '')));
  elsif coalesce(v_data -> 'repasse' ->> 'data', '') = '' then
    -- recebeu em dinheiro agora: mesmo registro do "Pago" do Financeiro (valor = 50% da condenação; padrão R$ 2.000)
    select coalesce(p.data ->> 'nome', v_prosp) into v_por from public.prospectadores p where p.id = v_prosp;
    v_valor := case when coalesce(v_data ->> 'valorCondenacao', '') ~ '^[0-9]+(\.[0-9]+)?$' and (v_data ->> 'valorCondenacao')::numeric > 0
                    then (v_data ->> 'valorCondenacao')::numeric else 2000 end;
    v_campos := v_campos || jsonb_build_object(
      'repasse', jsonb_build_object('data', v_hoje, 'valor', round(v_valor * 0.5, 2), 'forma', 'dinheiro', 'chavePix', '', 'terceiroNome', '',
                                    'por', coalesce(v_por, v_prosp, 'app'), 'via', 'app'),
      'pagamento', 'pago', 'arquivado', true, 'arquivadoEm', v_hoje);
    v_pago := true;
  end if;
  update public.clientes set data = data || v_campos, atualizado_em = now() where id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'pago', v_pago);
end $function$;
