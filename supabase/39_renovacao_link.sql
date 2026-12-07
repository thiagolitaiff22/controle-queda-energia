-- Link de renovação (renovar.html): o próprio cliente manda nome, CPF, telefone, forma de pagamento,
-- procuração assinada e talão de luz. Sem login. Cai no Cadastro do BI como renovação, para a equipe conferir.
-- Segurança: o link não grava direto em nenhuma tabela; só pelas funções abaixo, com limites de tamanho e de quantidade.
-- Os arquivos ficam em renovacao_arquivos (só a equipe lê, pela função renovacao_arquivo_ler).
-- Pode rodar de novo.

create table if not exists public.renovacao_arquivos (
  id uuid primary key default gen_random_uuid(),
  envio text not null,
  cliente_id text,
  tipo text not null check (tipo in ('procuracao', 'luz')),
  nome text not null,
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  tamanho int not null,
  conteudo bytea not null,
  criado_em timestamptz not null default now()
);
create index if not exists renovacao_arquivos_envio on public.renovacao_arquivos (envio);
create index if not exists renovacao_arquivos_criado on public.renovacao_arquivos (criado_em);
alter table public.renovacao_arquivos enable row level security;
revoke all on public.renovacao_arquivos from anon, authenticated;
-- nenhuma policy: ninguém lê ou grava direto; só pelas funções

-- 1) cada arquivo sobe sozinho (base64, até 6 MB), ligado ao código do envio
create or replace function public.renovacao_arquivo(p_envio text, p_tipo text, p_nome text, p_mime text, p_b64 text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare b bytea; nid uuid;
begin
  if coalesce(p_envio, '') !~ '^[A-Za-z0-9_-]{12,64}$' then raise exception 'Envio inválido.'; end if;
  if p_tipo not in ('procuracao', 'luz') then raise exception 'Documento inválido.'; end if;
  if p_mime not in ('application/pdf', 'image/jpeg', 'image/png') then raise exception 'Envie foto ou PDF.'; end if;
  if length(coalesce(p_b64, '')) > 8200000 then raise exception 'Arquivo grande demais (máximo 6 MB).'; end if;
  if exists (select 1 from public.renovacao_arquivos where envio = p_envio and cliente_id is not null) then raise exception 'Este envio já foi concluído.'; end if;
  if (select count(*) from public.renovacao_arquivos where envio = p_envio) >= 12 then raise exception 'Arquivos demais neste envio.'; end if;
  if (select count(*) from public.renovacao_arquivos where criado_em > now() - interval '1 hour') >= 300 then raise exception 'Muitos envios agora. Tente de novo mais tarde.'; end if;
  b := decode(p_b64, 'base64');
  if length(b) < 1000 then raise exception 'Arquivo vazio ou ilegível.'; end if;
  insert into public.renovacao_arquivos (envio, tipo, nome, mime, tamanho, conteudo)
  values (p_envio, p_tipo, left(regexp_replace(coalesce(p_nome, 'documento'), '[^[:alnum:] ._-]', '', 'g'), 80), p_mime, length(b), b)
  returning id into nid;
  -- limpeza: arquivos de envios que nunca foram concluídos (mais de 2 dias)
  delete from public.renovacao_arquivos where cliente_id is null and criado_em < now() - interval '2 days';
  return nid;
end $$;
revoke all on function public.renovacao_arquivo(text, text, text, text, text) from public;
grant execute on function public.renovacao_arquivo(text, text, text, text, text) to anon, authenticated;

-- 2) conclui: cria o cliente no Cadastro (renovação quando o CPF já teve ação protocolada)
create or replace function public.renovacao_enviar(p_envio text, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cid text := 'link-' || p_envio; d text := regexp_replace(coalesce(p_dados ->> 'cpf', ''), '\D', '', 'g');
        nome text := left(regexp_replace(trim(coalesce(p_dados ->> 'nome', '')), '\s+', ' ', 'g'), 200);
        tel text := regexp_replace(coalesce(p_dados ->> 'contato', ''), '\D', '', 'g');
        pg jsonb := case when jsonb_typeof(p_dados -> 'pagamento') = 'object' then p_dados -> 'pagamento' else '{}'::jsonb end;
        forma text := coalesce(pg ->> 'forma', ''); ant_id text; ant_data jsonb := '{}'::jsonb; pend text; docs jsonb; tem_proc boolean; tem_luz boolean;
        nota text := ''; pagtxt text; dv1 int; dv2 int; s int; i int; libera date;
begin
  if coalesce(p_envio, '') !~ '^[A-Za-z0-9_-]{12,64}$' then raise exception 'Envio inválido.'; end if;
  if exists (select 1 from public.clientes where id = cid) then return jsonb_build_object('ok', true, 'repetido', true); end if;
  if length(nome) < 5 or nome !~ ' ' then raise exception 'Digite o nome completo.'; end if;
  -- CPF válido (dígitos verificadores)
  if length(d) <> 11 or d ~ '^(\d)\1{10}$' then raise exception 'CPF inválido.'; end if;
  s := 0; for i in 1..9 loop s := s + substr(d, i, 1)::int * (11 - i); end loop; dv1 := (s * 10) % 11 % 10;
  s := 0; for i in 1..10 loop s := s + substr(d, i, 1)::int * (12 - i); end loop; dv2 := (s * 10) % 11 % 10;
  if dv1 <> substr(d, 10, 1)::int or dv2 <> substr(d, 11, 1)::int then raise exception 'CPF inválido.'; end if;
  if length(tel) < 10 or length(tel) > 13 then raise exception 'Telefone inválido. Use DDD e número.'; end if;
  if forma not in ('pix', 'conta', 'outra') then raise exception 'Escolha a forma de pagamento.'; end if;
  if forma = 'pix' and length(trim(coalesce(pg ->> 'chavePix', ''))) < 4 then raise exception 'Digite a chave Pix.'; end if;
  if forma = 'conta' and (coalesce(trim(pg ->> 'banco'), '') = '' or coalesce(trim(pg ->> 'agencia'), '') = '' or coalesce(trim(pg ->> 'conta'), '') = '') then raise exception 'Preencha banco, agência e conta.'; end if;
  if forma = 'outra' and length(trim(coalesce(pg ->> 'obs', ''))) < 3 then raise exception 'Explique a forma de pagamento.'; end if;
  select bool_or(tipo = 'procuracao'), bool_or(tipo = 'luz') into tem_proc, tem_luz from public.renovacao_arquivos where envio = p_envio and cliente_id is null;
  if not coalesce(tem_proc, false) then raise exception 'Falta a procuração assinada.'; end if;
  if not coalesce(tem_luz, false) then raise exception 'Falta o talão de luz.'; end if;
  -- limites: o mesmo CPF no máximo 3 vezes por dia pelo link; no total, 60 por hora
  if (select count(*) from public.clientes where data ->> 'origem' = 'link' and regexp_replace(coalesce(data ->> 'cpf', ''), '\D', '', 'g') = d
        and (data ->> 'criadoEm') > to_char((now() - interval '1 day') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) >= 3
    then raise exception 'Já recebemos seus dados hoje. A equipe vai entrar em contato.'; end if;
  if (select count(*) from public.clientes where data ->> 'origem' = 'link'
        and (data ->> 'criadoEm') > to_char((now() - interval '1 hour') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) >= 60
    then raise exception 'Muitos envios agora. Tente de novo mais tarde.'; end if;
  -- já está em cadastro (sem processo) com este CPF: não duplica
  select c.id into pend from public.clientes c
   where regexp_replace(coalesce(c.data ->> 'cpf', ''), '\D', '', 'g') = d and coalesce(c.data ->> 'descartado', 'false') <> 'true'
     and coalesce(trim(c.data ->> 'processo'), '') = '' and coalesce(c.data ->> 'arquivado', 'false') <> 'true' limit 1;
  if pend is not null then raise exception 'Seu cadastro já está com a equipe. Em breve entraremos em contato.'; end if;
  -- ação anterior (a mais recente protocolada)
  select c.id, c.data into ant_id, ant_data from public.clientes c
   where regexp_replace(coalesce(c.data ->> 'cpf', ''), '\D', '', 'g') = d and coalesce(c.data ->> 'descartado', 'false') <> 'true'
     and coalesce(trim(c.data ->> 'processo'), '') <> ''
   order by c.data ->> 'protocolo' desc nulls last limit 1;
  pagtxt := case forma
    when 'pix' then 'Pix (' || coalesce(nullif(pg ->> 'tipoChave', ''), 'chave') || '): ' || left(trim(pg ->> 'chavePix'), 120)
    when 'conta' then 'Conta: ' || left(trim(pg ->> 'banco'), 60) || ' · ag. ' || left(trim(pg ->> 'agencia'), 20) || ' · conta ' || left(trim(pg ->> 'conta'), 30)
      || coalesce(' · ' || nullif(left(trim(pg ->> 'titular'), 80), ''), '')
    else 'Outra: ' || left(trim(pg ->> 'obs'), 300) end;
  nota := 'Enviado pelo próprio cliente no link de renovação.' || chr(10) || 'Pagamento: ' || pagtxt || chr(10);
  if ant_id is null then nota := nota || 'CPF sem ação anterior no escritório: conferir se é cliente novo.' || chr(10);
  else
    if coalesce(ant_data ->> 'protocolo', '') ~ '^\d{4}-\d{2}-\d{2}' and coalesce(ant_data ->> 'comparecimento', '') <> 'faltou' and coalesce(ant_data ->> 'resultado', '') <> 'ausente' then
      libera := (left(ant_data ->> 'protocolo', 10)::date + interval '5 months')::date;
      if libera > (now() at time zone 'America/Manaus')::date then nota := nota || 'Atenção: a ação anterior só completa 5 meses em ' || to_char(libera, 'DD/MM/YYYY') || '.' || chr(10); end if;
    end if;
    nota := nota || 'Cliente de renovação: os documentos pessoais estão na pasta da ação anterior.' || chr(10);
  end if;
  select jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'nome', a.nome, 'mime', a.mime, 'tamanho', a.tamanho) order by a.tipo, a.criado_em)
    into docs from public.renovacao_arquivos a where a.envio = p_envio and a.cliente_id is null;
  insert into public.clientes (id, data) values (cid, jsonb_strip_nulls(jsonb_build_object(
      'nome', nome, 'cpf', substr(d, 1, 3) || '.' || substr(d, 4, 3) || '.' || substr(d, 7, 3) || '-' || substr(d, 10, 2),
      'contato', left(p_dados ->> 'contato', 40),
      'rg', coalesce(ant_data ->> 'rg', null), 'endereco', coalesce(ant_data ->> 'endereco', null), 'nascimento', coalesce(ant_data ->> 'nascimento', null),
      'responsavelId', ant_data ->> 'responsavelId',
      'pagamento', jsonb_strip_nulls(jsonb_build_object('forma', forma, 'tipoChave', left(pg ->> 'tipoChave', 20), 'chavePix', left(trim(pg ->> 'chavePix'), 120),
                     'banco', left(trim(pg ->> 'banco'), 60), 'agencia', left(trim(pg ->> 'agencia'), 20), 'conta', left(trim(pg ->> 'conta'), 30),
                     'titular', left(trim(pg ->> 'titular'), 80), 'obs', left(trim(pg ->> 'obs'), 300))),
      'linkDocs', docs, 'obs', left(nota, 2000),
      'origem', 'link', 'conferirDados', true,
      'renovacao', case when ant_id is not null then true end, 'acaoAnteriorId', ant_id,
      'criadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'atualizadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))));
  update public.renovacao_arquivos set cliente_id = cid where envio = p_envio and cliente_id is null;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.renovacao_enviar(text, jsonb) from public;
grant execute on function public.renovacao_enviar(text, jsonb) to anon, authenticated;

-- 3) BI: a equipe abre o arquivo (base64)
create or replace function public.renovacao_arquivo_ler(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  if public.minha_funcao() is null then raise exception 'Sem acesso.'; end if;
  select nome, mime, encode(conteudo, 'base64') b64 into r from public.renovacao_arquivos where id = p_id;
  if not found then return null; end if;
  return jsonb_build_object('nome', r.nome, 'mime', r.mime, 'b64', r.b64);
end $$;
revoke all on function public.renovacao_arquivo_ler(uuid) from public;
grant execute on function public.renovacao_arquivo_ler(uuid) to authenticated;

select 'ok' as renovacao_link;
