-- 45 (11/12/2026): alerta de pagamento repetido.
-- campo_pix_recibo: se o app informar Pix ou dinheiro para uma ação que JÁ FOI PAGA, não altera nada do pagamento
-- e grava um alerta em data.pagAlertas (o Financeiro do BI mostra para conferir). Só aditivo: CREATE OR REPLACE, sem DROP.
-- Também marca os casos suspeitos de 09-11/12 (pago como Pix no BI mas a forma depois virou dinheiro, ou o app mandou chave depois de pago).
CREATE OR REPLACE FUNCTION public.campo_pix_recibo(p_token text, p_cpf text, p_chave text, p_tipo text, p_titular text, p_forma text,
                                                   p_valor numeric, p_recibo text)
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
  -- 45: a ação escolhida JÁ FOI PAGA e o app manda um RECIBO de dinheiro (segundo pagamento de verdade): não mexe no pagamento;
  -- registra um alerta de possível pagamento repetido para o Financeiro conferir
  if coalesce(v_data -> 'repasse' ->> 'data', '') <> '' and v_forma = 'dinheiro' and coalesce(p_recibo, '') <> '' then
    select coalesce(p.data ->> 'nome', v_prosp) into v_por from public.prospectadores p where p.id = v_prosp;
    update public.clientes set data = data || jsonb_build_object(
        'pagAlertas', coalesce(data -> 'pagAlertas', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'em', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'tipo', 'app_apos_pago', 'via', 'app',
          'forma', v_forma, 'valor', p_valor, 'recibo', coalesce(p_recibo, ''), 'chave', case when v_forma = 'pix' then trim(p_chave) else '' end,
          'por', coalesce(v_por, v_prosp, 'app'), 'pagoAntes', v_data -> 'repasse')),
        'atualizadoEm', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), atualizado_em = now()
    where id = v_id;
    return jsonb_build_object('ok', true, 'id', v_id, 'pago', false, 'ja_pago', true, 'pago_em', v_data -> 'repasse' ->> 'data');
  end if;
  v_campos := jsonb_build_object('formaReceber', v_forma, 'pixEm', v_hoje, 'pixVia', 'app',
                                 'atualizadoEm', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  if v_forma = 'pix' then
    v_campos := v_campos || jsonb_build_object('pixChave', trim(p_chave), 'pixTipo', p_tipo, 'pixTitular', trim(coalesce(p_titular, '')));
  elsif coalesce(v_data -> 'repasse' ->> 'data', '') = '' then
    -- recebeu em dinheiro agora: mesmo registro do "Pago" do Financeiro; valor = o do recibo, senão 50% da condenação
    select coalesce(p.data ->> 'nome', v_prosp) into v_por from public.prospectadores p where p.id = v_prosp;
    v_valor := case when coalesce(p_valor, 0) > 0 then p_valor
                    when coalesce(v_data ->> 'valorCondenacao', '') ~ '^[0-9]+(\.[0-9]+)?$' and (v_data ->> 'valorCondenacao')::numeric > 0
                    then (v_data ->> 'valorCondenacao')::numeric * 0.5 else 1000 end;
    v_campos := v_campos || jsonb_build_object(
      'repasse', jsonb_build_object('data', v_hoje, 'valor', round(v_valor, 2), 'forma', 'dinheiro', 'chavePix', '', 'terceiroNome', '',
                                    'por', coalesce(v_por, v_prosp, 'app'), 'via', 'app', 'recibo', coalesce(p_recibo, '')),
      'pagamento', 'pago', 'arquivado', true, 'arquivadoEm', v_hoje);
    v_pago := true;
  end if;
  update public.clientes set data = data || v_campos, atualizado_em = now() where id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'pago', v_pago);
end $function$;
GRANT EXECUTE ON FUNCTION public.campo_pix_recibo(text, text, text, text, text, text, numeric, text) TO anon, authenticated;

-- 45b (11/12/2026, a pedido do Thiago): os 10 casos marcados na revisão NÃO eram pagamentos repetidos (erro da detecção).
-- Removidos (tipo 'revisao_11_12'). Regra corrigida: só alerta quando há dois pagamentos gravados de verdade
-- (recibo de dinheiro do app numa ação já paga, ou tentativa de Pago no BI numa ação já paga).
UPDATE public.clientes SET data = data - 'pagAlertas', atualizado_em = now()
WHERE data ? 'pagAlertas' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(data -> 'pagAlertas') e WHERE e ->> 'tipo' <> 'revisao_11_12');
