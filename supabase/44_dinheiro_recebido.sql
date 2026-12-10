-- 44 (AGUARDA VALIDAÇÃO DO USUÁRIO — não aplicar antes do OK): recibo do dinheiro na renovação.
-- 1) campo_cpf_cadastrado devolve também a UC da última ação e o processo e o valor a receber da ação a pagar (recibo no app).
-- 2) campo_pix_renovacao: "dinheiro" = o cliente JÁ recebeu. Grava na ação anterior o mesmo que o botão "Pago" do
--    Financeiro (repasse em dinheiro, pagamento 'pago', arquivada) + o código do recibo assinado no app.
--    Se a ação já tinha pagamento registrado, não mexe no repasse.

CREATE OR REPLACE FUNCTION public.campo_cpf_cadastrado(p_token text, p_cpf text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'); bloqueia boolean := false; renov boolean := false; v_nome text; v_tel text; v_end text; v_uc text;
  v_proc text; v_valor numeric; v_pago boolean;
begin
  if not exists (select 1 from public.campo_acessos a where a.token = p_token and a.ativo and length(p_token) >= 20) then return null; end if;
  if length(d) <> 11 then return jsonb_build_object('bloqueado', false); end if;
  select coalesce(bool_or(coalesce(trim(c.data ->> 'processo'), '') = ''), false),
         coalesce(bool_or(coalesce(trim(c.data ->> 'processo'), '') <> ''), false)
    into bloqueia, renov
  from public.clientes c
  where regexp_replace(coalesce(c.data ->> 'cpf', ''), '\D', '', 'g') = d
    and coalesce(c.data ->> 'descartado', 'false') <> 'true';
  -- renovação: devolve nome, telefone e endereço da última ação, para o app já preencher
  if renov and not bloqueia then
    select nullif(trim(c.data ->> 'nome'), ''), nullif(trim(c.data ->> 'contato'), ''), nullif(trim(c.data ->> 'endereco'), ''), nullif(trim(c.data ->> 'uc'), '')
      into v_nome, v_tel, v_end, v_uc
    from public.clientes c
    where regexp_replace(coalesce(c.data ->> 'cpf', ''), '\D', '', 'g') = d
      and coalesce(c.data ->> 'descartado', 'false') <> 'true'
      and coalesce(trim(c.data ->> 'processo'), '') <> ''
    order by c.atualizado_em desc nulls last
    limit 1;
    -- a ação a pagar (mesma escolha do campo_pix_renovacao): processo e a parte do cliente (50% da condenação; padrão R$ 2.000)
    select trim(c.data ->> 'processo'),
           round(case when coalesce(c.data ->> 'valorCondenacao', '') ~ '^[0-9]+(\.[0-9]+)?$' and (c.data ->> 'valorCondenacao')::numeric > 0
                      then (c.data ->> 'valorCondenacao')::numeric else 2000 end * 0.5, 2),
           coalesce(c.data -> 'repasse' ->> 'data', '') <> ''
      into v_proc, v_valor, v_pago
    from public.clientes c
    where regexp_replace(coalesce(c.data ->> 'cpf', ''), '\D', '', 'g') = d
      and coalesce(c.data ->> 'descartado', 'false') <> 'true'
      and coalesce(trim(c.data ->> 'processo'), '') <> ''
    order by (coalesce(c.data -> 'repasse' ->> 'data', '') = '') desc,
             (coalesce(c.data ->> 'resultado', '') <> '') desc,
             c.atualizado_em desc nulls last
    limit 1;
  end if;
  return jsonb_build_object('bloqueado', bloqueia, 'liberaEm', null, 'renovacao', renov, 'emCadastro', bloqueia, 'nome', v_nome, 'telefone', v_tel, 'endereco', v_end, 'uc', v_uc,
                            'processo', v_proc, 'valorReceber', case when v_pago then null else v_valor end, 'jaPago', coalesce(v_pago, false));
end $function$;

-- nova assinatura com valor e código do recibo (os dois opcionais: o APK antigo continua chamando com 6 parâmetros)
DROP FUNCTION IF EXISTS public.campo_pix_renovacao(text, text, text, text, text, text);
CREATE OR REPLACE FUNCTION public.campo_pix_renovacao(p_token text, p_cpf text, p_chave text, p_tipo text, p_titular text, p_forma text,
                                                      p_valor numeric DEFAULT NULL, p_recibo text DEFAULT NULL)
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
    -- recebeu em dinheiro agora: mesmo registro do "Pago" do Financeiro; valor = o do recibo, senão 50% da condenação (padrão R$ 2.000)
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
GRANT EXECUTE ON FUNCTION public.campo_pix_renovacao(text, text, text, text, text, text, numeric, text) TO anon, authenticated;

-- a versão de 5 parâmetros (APK bem antigo) segue chamando a nova
CREATE OR REPLACE FUNCTION public.campo_pix_renovacao(p_token text, p_cpf text, p_chave text, p_tipo text, p_titular text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.campo_pix_renovacao(p_token, p_cpf, p_chave, p_tipo, coalesce(p_titular, ''), 'pix'::text, null::numeric, null::text) $function$;

-- 3) UC digitada no app (e se o cliente de renovação mudou de endereço): o envio pelo Google ainda não leva esses campos,
--    então o app grava direto no cliente criado ('campo-' || envio), só se for do próprio prospectador (ou gestor).
CREATE OR REPLACE FUNCTION public.campo_dados_extra(p_token text, p_envio text, p_uc text DEFAULT '', p_mudou text DEFAULT '')
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pid text; cid text := 'campo-' || coalesce(p_envio, ''); v_uc text := trim(coalesce(p_uc, '')); v_campos jsonb := '{}'::jsonb;
begin
  select prosp_id into pid from public.campo_acessos where token = p_token and ativo and length(p_token) >= 20;
  if pid is null then return null; end if;
  if coalesce(p_envio, '') !~ '^[A-Za-z0-9_-]{8,64}$' then return jsonb_build_object('ok', false, 'erro', 'dados'); end if;
  if not exists (select 1 from public.clientes c where c.id = cid and (c.data ->> 'responsavelId' = pid or public.campo_eh_gestor(p_token))) then
    return jsonb_build_object('ok', false, 'erro', 'sem_cliente');
  end if;
  if v_uc ~ '^\d{9,10}-\d{2}$' then v_campos := v_campos || jsonb_build_object('uc', v_uc); end if;
  if p_mudou in ('sim', 'nao') then v_campos := v_campos || jsonb_build_object('enderecoMudou', p_mudou = 'sim'); end if;
  if v_campos = '{}'::jsonb then return jsonb_build_object('ok', true, 'id', cid); end if;
  update public.clientes set data = data || v_campos || jsonb_build_object('atualizadoEm', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), atualizado_em = now() where id = cid;
  return jsonb_build_object('ok', true, 'id', cid);
end $function$;
GRANT EXECUTE ON FUNCTION public.campo_dados_extra(text, text, text, text) TO anon, authenticated;
