-- Correções de segurança + exclusão do LiderHub/DataJud + retirada da leitura do talão + CIN e período (04/12/2026)
-- Supabase > equipe-coder's Project > SQL Editor > New query > colar tudo > Run
begin;

create or replace function public.asaas_reservar_repasse(p_cliente text, p_rp jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  select data into d from public.clientes where id = p_cliente for update;
  if not found then return 'nao_encontrado'; end if;
  if coalesce(d -> 'repasse' ->> 'data', '') <> ''
     and coalesce(d -> 'repasse' -> 'asaas' ->> 'status', '') not in ('FAILED', 'CANCELLED') then
    return 'ja_existe';
  end if;
  update public.clientes set data = data || jsonb_build_object('repasse', p_rp,
      'atualizadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
  where id = p_cliente;
  return 'ok';
end $$;
revoke all on function public.asaas_reservar_repasse(text, jsonb) from public, anon, authenticated;
grant execute on function public.asaas_reservar_repasse(text, jsonb) to service_role;

alter table public.campo_logins add column if not exists codigo_ini text;
alter table public.campo_logins add column if not exists codigo_expira timestamptz;
alter table public.campo_logins drop column if exists senha_ver;   -- senhas visíveis antigas (já estavam vazias)

create or replace function public.campo_novo_codigo(p_prosp text, p_por text)
returns text language plpgsql security definer set search_path = public as $$
declare c text; u text;
begin
  loop
    c := lpad(((('x' || lpad(encode(extensions.gen_random_bytes(6), 'hex'), 16, '0'))::bit(64)::bigint) % 1000000)::text, 6, '0');
    exit when c !~ '^(\d)\1{5}$' and c not in ('123456', '654321', '012345', '543210', '123123');
  end loop;
  u := nullif(regexp_replace(coalesce((select data ->> 'cpf' from public.prospectadores where id = p_prosp), ''), '\D', '', 'g'), '');
  insert into public.campo_logins (usuario, prosp_id, senha_hash, senha_propria, codigo_ini, codigo_expira, atualizado_por)
  values (coalesce(u, p_prosp), p_prosp, extensions.crypt(c, extensions.gen_salt('bf')), false, c, now() + interval '7 days', p_por)
  on conflict (prosp_id) do update set senha_hash = excluded.senha_hash, senha_propria = false, codigo_ini = excluded.codigo_ini,
    codigo_expira = excluded.codigo_expira, ativo = true, erros = 0, bloqueado_ate = null, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
  return c;
end $$;
revoke all on function public.campo_novo_codigo(text, text) from public, anon, authenticated;

alter table public.campo_acessos add column if not exists expira_em timestamptz not null default (now() + interval '60 days');

create or replace function public.campo_entrar_cpf(p_cpf text, p_senha text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'); pid text; l public.campo_logins; t text; ok boolean;
begin
  pid := public.campo_prosp_do_cpf(d);
  if pid is null then return jsonb_build_object('erro', 'CPF ou senha errados. Se for o primeiro acesso, peça ao escritório o seu código.'); end if;
  select * into l from public.campo_logins where prosp_id = pid;
  if l.usuario is null then
    perform public.campo_novo_codigo(pid, 'primeiro acesso');
    return jsonb_build_object('erro', 'Primeiro acesso: peça ao escritório o seu código de 6 números e entre com ele no lugar da senha.');
  end if;
  if not l.ativo then return jsonb_build_object('erro', 'Seu acesso está desligado. Fale com o escritório.'); end if;
  if l.bloqueado_ate is not null and l.bloqueado_ate > now() then
    return jsonb_build_object('erro', 'Muitas tentativas erradas. Espere 15 minutos ou fale com o escritório.');
  end if;
  if not l.senha_propria and (l.codigo_expira is null or l.codigo_expira < now()) then
    return jsonb_build_object('erro', 'O seu código de primeiro acesso venceu. Peça um novo ao escritório.');
  end if;
  ok := l.senha_hash = extensions.crypt(coalesce(p_senha, ''), l.senha_hash);
  if not ok then
    update public.campo_logins set erros = erros + 1,
      bloqueado_ate = case when erros + 1 >= 5 then now() + interval '15 minutes' else null end
    where prosp_id = pid;
    return jsonb_build_object('erro', 'CPF ou senha errados.');
  end if;
  update public.campo_logins set erros = 0, bloqueado_ate = null, usuario = d where prosp_id = pid;
  t := replace(replace(encode(extensions.gen_random_bytes(18), 'base64'), '+', '-'), '/', '_');
  insert into public.campo_acessos (token, prosp_id, criado_por, expira_em) values (t, pid, 'login:' || d, now() + interval '60 days');
  return jsonb_build_object('token', t, 'trocar', not l.senha_propria);
end $$;
revoke all on function public.campo_entrar_cpf(text, text) from public;
grant execute on function public.campo_entrar_cpf(text, text) to anon, authenticated;

create or replace function public.campo_criar_senha(p_token text, p_senha text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pid text; l public.campo_logins;
begin
  select prosp_id into pid from public.campo_acessos where token = p_token and ativo and expira_em > now() and length(p_token) >= 20;
  if pid is null then return jsonb_build_object('erro', 'Seu acesso mudou. Entre de novo.'); end if;
  if coalesce(p_senha, '') !~ '^\d{6}$' then return jsonb_build_object('erro', 'A senha precisa ter 6 números.'); end if;
  if p_senha in ('123456', '654321', '012345', '543210') or p_senha ~ '^(\d)\1{5}$' then
    return jsonb_build_object('erro', 'Essa senha é fácil demais. Escolha outros 6 números.');
  end if;
  select * into l from public.campo_logins where prosp_id = pid;
  if l.usuario is null then return jsonb_build_object('erro', 'Entre de novo com o CPF e o código do escritório.'); end if;
  if not l.senha_propria and p_senha = coalesce(l.codigo_ini, '') then
    return jsonb_build_object('erro', 'Escolha uma senha diferente do código que o escritório mandou.');
  end if;
  update public.campo_logins set senha_hash = extensions.crypt(p_senha, extensions.gen_salt('bf')), senha_propria = true,
    codigo_ini = null, codigo_expira = null, erros = 0, bloqueado_ate = null, atualizado_em = now(), atualizado_por = 'prospectador'
  where prosp_id = pid;
  update public.campo_acessos set ativo = false where prosp_id = pid and token <> p_token and ativo;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.campo_criar_senha(text, text) from public;
grant execute on function public.campo_criar_senha(text, text) to anon, authenticated;

drop function if exists public.campo_zerar_senha(text);
create function public.campo_zerar_senha(p_prosp text)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if public.minha_funcao() is distinct from 'admin' then raise exception 'Só administradores.'; end if;
  c := public.campo_novo_codigo(p_prosp, lower(auth.jwt() ->> 'email'));
  update public.campo_acessos set ativo = false where prosp_id = p_prosp and ativo;
  return c;
end $$;
revoke all on function public.campo_zerar_senha(text) from public, anon;
grant execute on function public.campo_zerar_senha(text) to authenticated;

create or replace function public.campo_login_status(p_prosp text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.minha_funcao() = 'admin' then
    (select jsonb_build_object('usuario', usuario, 'senhaPropria', senha_propria, 'ativo', ativo,
       'bloqueado', bloqueado_ate is not null and bloqueado_ate > now(), 'atualizado_em', atualizado_em,
       'codigo', case when not senha_propria and codigo_expira > now() then codigo_ini end,
       'codigoExpira', case when not senha_propria then codigo_expira end)
     from public.campo_logins where prosp_id = p_prosp)
  end
$$;
revoke all on function public.campo_login_status(text) from public, anon;
grant execute on function public.campo_login_status(text) to authenticated;

create or replace function public.campo_gestor_novo_prosp(p_token text, p_nome text, p_cpf text, p_telefone text, p_avulso boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n text := regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g');
        d text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
        cpf_fmt text; novo text; cod text; agora text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if not public.campo_eh_gestor(p_token) then return jsonb_build_object('erro', 'Só o gestor cadastra prospectadores.'); end if;
  if length(n) < 3 then return jsonb_build_object('erro', 'Digite o nome completo.'); end if;
  if d <> '' and length(d) <> 11 then return jsonb_build_object('erro', 'CPF incompleto.'); end if;
  if not coalesce(p_avulso, false) and d = '' then return jsonb_build_object('erro', 'Para usar o aplicativo precisa do CPF (é o login).'); end if;
  if d <> '' and exists (select 1 from public.prospectadores where regexp_replace(coalesce(data ->> 'cpf', ''), '\D', '', 'g') = d) then
    return jsonb_build_object('erro', 'Este CPF já é de outro prospectador.');
  end if;
  cpf_fmt := case when d <> '' then substr(d, 1, 3) || '.' || substr(d, 4, 3) || '.' || substr(d, 7, 3) || '-' || substr(d, 10, 2) else '' end;
  novo := 'p-' || left(regexp_replace(lower(translate(n, 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')), '[^a-z0-9]+', '-', 'g'), 30)
          || '-' || substr(md5(random()::text), 1, 5);
  insert into public.prospectadores (id, data) values (novo, jsonb_build_object(
    'nome', n, 'cpf', cpf_fmt, 'telefone', left(coalesce(p_telefone, ''), 30), 'regiao', '', 'palavrasEndereco', '[]'::jsonb,
    'ativo', true, 'avulso', coalesce(p_avulso, false), 'criadoEm', agora, 'atualizadoEm', agora, 'criadoPor', 'gestor (aplicativo)'));
  if not coalesce(p_avulso, false) then cod := public.campo_novo_codigo(novo, 'gestor (aplicativo)'); end if;
  return jsonb_build_object('ok', true, 'id', novo, 'nome', n, 'codigo', cod);
end $$;
revoke all on function public.campo_gestor_novo_prosp(text, text, text, text, boolean) from public;
grant execute on function public.campo_gestor_novo_prosp(text, text, text, text, boolean) to anon, authenticated;

revoke all on function public.campo_entrar(text, text) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'campo-expirar';
select cron.schedule('campo-expirar', '0 8 * * *', $job$ update public.campo_acessos set ativo = false where ativo and expira_em < now() $job$);

drop policy if exists membro_cria on public.config;
drop policy if exists membro_altera on public.config;
drop policy if exists admin_cria on public.config;
drop policy if exists admin_altera on public.config;
create policy admin_cria on public.config for insert to authenticated with check (public.minha_funcao() = 'admin');
create policy admin_altera on public.config for update to authenticated using (public.minha_funcao() = 'admin') with check (public.minha_funcao() = 'admin');

create or replace function public.proteger_campos_admin()
returns trigger language plpgsql set search_path = public as $$
declare k text; chaves text[]; velho jsonb; existe boolean := true;
begin
  if current_user <> 'authenticated' or public.minha_funcao() = 'admin' then return new; end if;
  chaves := case tg_table_name when 'clientes' then array['recebimento', 'repasse', 'indicacaoPagaEm', 'indicacao2PagaEm']
                               else array['gestor'] end;
  if tg_op = 'UPDATE' then velho := old.data;
  else
    execute format('select data from public.%I where id = $1', tg_table_name) into velho using new.id;
    existe := velho is not null;
  end if;
  foreach k in array chaves loop
    if existe then
      if coalesce(velho ->> k, case when k = 'gestor' then 'false' else '' end)
         is distinct from coalesce(new.data ->> k, case when k = 'gestor' then 'false' else '' end) then
        raise exception 'Só administradores podem alterar "%".', k using errcode = '42501';
      end if;
    elsif (k = 'gestor' and new.data ->> k = 'true') or (k <> 'gestor' and coalesce(new.data ->> k, '') <> '') then
      raise exception 'Só administradores podem preencher "%".', k using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists proteger_campos_admin on public.clientes;
create trigger proteger_campos_admin before insert or update on public.clientes for each row execute function public.proteger_campos_admin();
drop trigger if exists proteger_campos_admin on public.prospectadores;
create trigger proteger_campos_admin before insert or update on public.prospectadores for each row execute function public.proteger_campos_admin();

revoke all on function public.campo_registrar_script(text) from public, anon, authenticated;
revoke all on function public.campo_esquecer_script() from public, anon, authenticated;

do $$
declare r record;
begin
  for r in select prosp_id from public.campo_logins where not senha_propria loop
    perform public.campo_novo_codigo(r.prosp_id, 'troca da senha 123456');
  end loop;
  for r in select p.id from public.prospectadores p
           where length(regexp_replace(coalesce(p.data ->> 'cpf', ''), '\D', '', 'g')) = 11
             and coalesce(p.data ->> 'ativo', 'true') <> 'false' and coalesce(p.data ->> 'avulso', 'false') <> 'true'
             and not exists (select 1 from public.campo_logins l where l.prosp_id = p.id) loop
    perform public.campo_novo_codigo(r.id, 'troca da senha 123456');
  end loop;
end $$;



select cron.unschedule(jobid) from cron.job
where jobname in ('regua-avisos', 'lh-identificar', 'lh-sincronizar', 'tribunal-datajud');

select cron.unschedule(jobid) from cron.job where jobname in ('regua-avisos', 'lh-identificar', 'lh-sincronizar', 'tribunal-datajud');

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

create table if not exists arquivo.clientes_integracoes (cliente_id text primary key, copiado_em timestamptz not null default now(), campos jsonb not null);
insert into arquivo.clientes_integracoes (cliente_id, campos)
select id, jsonb_strip_nulls(jsonb_build_object(
  'lhContato', data -> 'lhContato', 'lhNumero', data -> 'lhNumero', 'lhFicha', data -> 'lhFicha', 'lhEtapa', data -> 'lhEtapa',
  'lhSemWhats', data -> 'lhSemWhats', 'lhStatus', data -> 'lhStatus', 'reguaUltimo', data -> 'reguaUltimo', 'semWhatsApp', data -> 'semWhatsApp',
  'lembreteWhats', data -> 'lembreteWhats', 'tribunal', data -> 'tribunal', 'tribunalNovidade', data -> 'tribunalNovidade'))
from public.clientes
where data ?| array['lhContato', 'lhNumero', 'lhFicha', 'lhEtapa', 'lhSemWhats', 'lhStatus', 'reguaUltimo', 'semWhatsApp', 'lembreteWhats', 'tribunal', 'tribunalNovidade']
on conflict (cliente_id) do nothing;

alter table public.clientes disable trigger registrar_historico;
update public.clientes
set data = data - array['lhContato', 'lhNumero', 'lhFicha', 'lhEtapa', 'lhSemWhats', 'lhStatus', 'reguaUltimo', 'semWhatsApp', 'lembreteWhats', 'tribunal', 'tribunalNovidade']
where data ?| array['lhContato', 'lhNumero', 'lhFicha', 'lhEtapa', 'lhSemWhats', 'lhStatus', 'reguaUltimo', 'semWhatsApp', 'lembreteWhats', 'tribunal', 'tribunalNovidade'];
alter table public.clientes enable trigger registrar_historico;

drop table if exists public.lh_identificacao;
drop table if exists public.avisos_log;
delete from public.config where id = 'regua';
delete from public.segredos where nome in ('liderhub', 'datajud', 'regua_anon');
alter table public.segredos drop constraint if exists segredos_nome_check;
alter table public.segredos add constraint segredos_nome_check check (nome in ('regua_token', 'claude', 'campo_script', 'asaas'));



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

update public.clientes c set data = c.data || jsonb_build_object('periodo', public.periodo_desde(a.data ->> 'protocolo'))
from public.clientes a
where c.data ->> 'acaoAnteriorId' = a.id and coalesce(trim(c.data ->> 'periodo'), '') = ''
  and public.periodo_desde(a.data ->> 'protocolo') is not null;


select (select string_agg(coalesce(p.data ->> 'nome', l.prosp_id) || ': ' || l.codigo_ini, ' | ' order by p.data ->> 'nome') from public.campo_logins l left join public.prospectadores p on p.id = l.prosp_id where not l.senha_propria) as codigos_primeiro_acesso,
  (select exists (select 1 from public.segredos where nome = 'campo_script')) as script_google_registrado,
  (select count(*) from arquivo.avisos_log) as avisos_copiados,
  (select count(*) from arquivo.clientes_integracoes) as clientes_copiados,
  (select string_agg(nome, ', ') from public.segredos) as chaves_restantes,
  (select string_agg(jobname || ' ' || schedule, ' | ' order by jobname) from cron.job) as agendadores,
  (select count(*) from public.clientes where data ? 'acaoAnteriorId' and coalesce(data ->> 'periodo', '') <> '') as renovacoes_com_periodo;
commit;
