-- CIN (Carteira de Identidade Nacional): quando o cliente tem CIN, a foto do CPF não é cobrada (a CIN já traz o CPF).
-- O aplicativo manda p_dados.identidade = 'cin'; o cadastro guarda "identidade": "cin" e tira o CPF da lista do que falta.
-- Período da ação (novo fluxo, 04/12/2026): cliente antigo = mesmo CPF com ação anterior; o período da nova ação começa
-- na data do protocolo da ação anterior ("MÊS DE ANO ATÉ A PRESENTE DATA"). Cliente novo: a equipe preenche o período.
-- Pedido do usuário em 04/12/2026. Mesma função do arquivo 25, com a CIN e o período. Pode rodar de novo.

create or replace function public.periodo_desde(p_data text)
returns text language sql immutable as $$
  select case when coalesce(p_data, '') ~ '^\d{4}-\d{2}' then
    (array['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'])[substr(p_data, 6, 2)::int]
    || ' DE ' || substr(p_data, 1, 4) || ' ATÉ A PRESENTE DATA' end
$$;

create or replace function public.campo_cadastrar(p_token text, p_envio text, p_dados jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare pid text; cid text; falta jsonb; alvo text := nullif(trim(coalesce(p_dados ->> 'atribuirA', '')), ''); nota text := '';
        d text := regexp_replace(coalesce(p_dados ->> 'cpf', ''), '\D', '', 'g'); ant text; ant_prot text;
        cin boolean := coalesce(p_dados ->> 'identidade', '') = 'cin';
begin
  select prosp_id into pid from public.campo_acessos where token = p_token and ativo and length(p_token) >= 20;
  if pid is null then raise exception 'Link inválido ou cancelado.'; end if;
  if coalesce(p_envio, '') !~ '^[A-Za-z0-9_-]{8,64}$' then raise exception 'Envio inválido.'; end if;
  if alvo is not null and alvo <> pid then
    if public.campo_eh_gestor(p_token) and exists (select 1 from public.prospectadores where id = alvo) then
      nota := 'Atribuído pelo gestor a ' || (select data ->> 'nome' from public.prospectadores where id = alvo) || '.' || chr(10);
      pid := alvo;
    end if;
  end if;
  cid := 'campo-' || p_envio;
  if length(d) = 11 then
    select c.id, c.data ->> 'protocolo' into ant, ant_prot from public.clientes c
    where c.id <> cid and regexp_replace(coalesce(c.data ->> 'cpf', ''), '\D', '', 'g') = d
      and coalesce(c.data ->> 'descartado', 'false') <> 'true' and coalesce(trim(c.data ->> 'processo'), '') <> ''
    order by c.data ->> 'protocolo' desc nulls last limit 1;
  end if;
  if ant is not null then nota := nota || 'Cliente de renovação: só o talão de luz atualizado é novo; os demais documentos estão na pasta da ação anterior.' || chr(10); end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into falta
  from jsonb_array_elements_text(case when jsonb_typeof(p_dados -> 'faltam') = 'array' then p_dados -> 'faltam' else '[]'::jsonb end) x
  where x in ('procuracao', 'rg_frente', 'cpf', 'luz', 'cliente') and (ant is null or x = 'luz') and not (cin and x = 'cpf');
  insert into public.clientes (id, data) values (cid,
    jsonb_strip_nulls(jsonb_build_object(
      'nome', left(coalesce(nullif(trim(p_dados ->> 'nome'), ''), 'Cliente sem nome (conferir)'), 200),
      'cpf', left(p_dados ->> 'cpf', 20), 'rg', left(p_dados ->> 'rg', 40),
      'endereco', left(p_dados ->> 'endereco', 300), 'contato', left(p_dados ->> 'contato', 40),
      'nascimento', left(p_dados ->> 'nascimento', 20),
      'pastaUrl', left(p_dados ->> 'pastaUrl', 300), 'pastaId', left(p_dados ->> 'pastaId', 100),
      'campoDocs', p_dados -> 'docs', 'campoLocal', p_dados -> 'local', 'obs', left(nota || coalesce(p_dados ->> 'leitura', ''), 2000),
      'faltaDocs', case when jsonb_array_length(falta) > 0 then falta end,
      'identidade', case when cin then 'cin' end,
      'fotoCliente', case when left(p_dados ->> 'foto', 23) = 'data:image/jpeg;base64,' and length(p_dados ->> 'foto') < 120000 then p_dados ->> 'foto' end,
      'responsavelId', pid, 'origem', 'campo', 'conferirDados', true,
      'renovacao', case when ant is not null then true end, 'acaoAnteriorId', ant,
      'periodo', case when ant is not null then public.periodo_desde(ant_prot) end,
      'criadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'atualizadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))))
  on conflict (id) do nothing;
  return cid;
end $$;
revoke all on function public.campo_cadastrar(text, text, jsonb) from public;
grant execute on function public.campo_cadastrar(text, text, jsonb) to anon, authenticated;

-- renovações já cadastradas sem período: preenche a partir do protocolo da ação anterior
update public.clientes c set data = c.data || jsonb_build_object('periodo', public.periodo_desde(a.data ->> 'protocolo'))
from public.clientes a
where c.data ->> 'acaoAnteriorId' = a.id and coalesce(trim(c.data ->> 'periodo'), '') = ''
  and public.periodo_desde(a.data ->> 'protocolo') is not null;

select 'ok' as cin_e_periodo,
       (select count(*) from public.clientes where data ? 'acaoAnteriorId' and coalesce(data ->> 'periodo', '') <> '') as renovacoes_com_periodo;
