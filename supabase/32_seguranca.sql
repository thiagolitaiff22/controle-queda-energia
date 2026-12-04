-- Correções de segurança da auditoria de 04/12/2026 (falhas críticas e altas). Pode rodar de novo.
-- Rodar no Supabase: SQL Editor › colar este arquivo › Run. Rodar ANTES de publicar as funções asaas e lembrete-whatsapp novas.
--
--  C1  Pix: reserva do repasse no banco antes de chamar o Asaas (não sai Pix em dobro)
--  C2  Aplicativo: fim da senha 123456. O primeiro acesso usa um código de 6 números, aleatório, válido por 7 dias,
--      que o administrador vê no BI (Prospectadores › Aplicativo). A lista dos códigos sai no fim deste arquivo.
--  A3  Aplicativo: o acesso vence em 60 dias; criar ou zerar a senha derruba os acessos antigos
--  A1  Permissões no banco: só administrador grava as configurações, mexe em recebimento/repasse/pagamento de
--      indicação e marca prospectador como gestor (antes isso só era escondido na tela)
--  (A régua e a identificação no WhatsApp saem junto com o LiderHub: ver 33_remover_liderhub_datajud.sql)
--  A6  O registro do script do Google deixa de ser aberto ao público

-- =====================================================================
-- C1. Pix: reserva atômica do repasse (só a função asaas, com a chave de serviço, chama)
-- =====================================================================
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

-- =====================================================================
-- C2. Aplicativo: código de primeiro acesso no lugar da senha 123456
-- =====================================================================
alter table public.campo_logins add column if not exists codigo_ini text;
alter table public.campo_logins add column if not exists codigo_expira timestamptz;
alter table public.campo_logins drop column if exists senha_ver;   -- senhas visíveis antigas (já estavam vazias)

-- uso interno: gera (ou troca) o código de 6 números do prospectador e devolve o código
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

-- A3. acesso do aplicativo com validade
alter table public.campo_acessos add column if not exists expira_em timestamptz not null default (now() + interval '60 days');

-- aplicativo: entra com CPF e senha (ou o código de primeiro acesso). Devolve {token, trocar} ou {erro}.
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
  -- cada entrada ganha um acesso novo, com validade
  t := replace(replace(encode(extensions.gen_random_bytes(18), 'base64'), '+', '-'), '/', '_');
  insert into public.campo_acessos (token, prosp_id, criado_por, expira_em) values (t, pid, 'login:' || d, now() + interval '60 days');
  return jsonb_build_object('token', t, 'trocar', not l.senha_propria);
end $$;
revoke all on function public.campo_entrar_cpf(text, text) from public;
grant execute on function public.campo_entrar_cpf(text, text) to anon, authenticated;

-- aplicativo: o prospectador cria a própria senha (6 números); os outros acessos dele caem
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

-- administrador: zera a senha. Gera um código novo (devolvido) e derruba todos os acessos do prospectador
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

-- administrador: situação do acesso; o código de primeiro acesso aparece enquanto vale (a senha própria nunca volta)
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

-- gestor (aplicativo): cadastra prospectador; quem usa o aplicativo já recebe o código de primeiro acesso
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

-- entrada antiga por usuário e senha (o aplicativo não usa mais): fechada
revoke all on function public.campo_entrar(text, text) from public, anon, authenticated;

-- A3. acessos vencidos caem todo dia às 4h de Manaus
select cron.unschedule(jobid) from cron.job where jobname = 'campo-expirar';
select cron.schedule('campo-expirar', '0 8 * * *', $job$ update public.campo_acessos set ativo = false where ativo and expira_em < now() $job$);

-- =====================================================================
-- A1. Permissões de administrador no banco
-- =====================================================================
-- configurações (régua, LiderHub, IA, textos enviados aos clientes): só administrador grava
drop policy if exists membro_cria on public.config;
drop policy if exists membro_altera on public.config;
drop policy if exists admin_cria on public.config;
drop policy if exists admin_altera on public.config;
create policy admin_cria on public.config for insert to authenticated with check (public.minha_funcao() = 'admin');
create policy admin_altera on public.config for update to authenticated using (public.minha_funcao() = 'admin') with check (public.minha_funcao() = 'admin');

-- campos que só o administrador mexe. Vale para quem grava pelo site (papel authenticated);
-- as funções do aplicativo, do gestor e as Edge Functions continuam funcionando.
create or replace function public.proteger_campos_admin()
returns trigger language plpgsql set search_path = public as $$
declare k text; chaves text[]; velho jsonb; existe boolean := true;
begin
  if current_user <> 'authenticated' or public.minha_funcao() = 'admin' then return new; end if;
  chaves := case tg_table_name when 'clientes' then array['recebimento', 'repasse', 'indicacaoPagaEm', 'indicacao2PagaEm']
                               else array['gestor'] end;
  if tg_op = 'UPDATE' then velho := old.data;
  else
    -- o site salva o formulário com "upsert": compara com o registro que já existe, se houver
    execute format('select data from public.%I where id = $1', tg_table_name) into velho using new.id;
    existe := velho is not null;
  end if;
  foreach k in array chaves loop
    if existe then
      -- vazio, null e ausente contam como iguais; "gestor" ausente conta como false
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

-- =====================================================================
-- A6. Registro do script do Google: não é mais aberto ao público
-- (o script do escritório já está registrado; para trocar de script, apagar a linha 'campo_script' em segredos pelo SQL Editor
--  e inserir o código novo das propriedades do script)
-- =====================================================================
revoke all on function public.campo_registrar_script(text) from public, anon, authenticated;
revoke all on function public.campo_esquecer_script() from public, anon, authenticated;

-- =====================================================================
-- C2 (continuação). Troca a senha 123456 de quem ainda não criou a própria senha por um código
-- =====================================================================
do $$
declare r record;
begin
  -- quem já tem login mas ainda está na senha inicial
  for r in select prosp_id from public.campo_logins where not senha_propria loop
    perform public.campo_novo_codigo(r.prosp_id, 'troca da senha 123456');
  end loop;
  -- quem tem CPF, usa o aplicativo e nunca entrou
  for r in select p.id from public.prospectadores p
           where length(regexp_replace(coalesce(p.data ->> 'cpf', ''), '\D', '', 'g')) = 11
             and coalesce(p.data ->> 'ativo', 'true') <> 'false' and coalesce(p.data ->> 'avulso', 'false') <> 'true'
             and not exists (select 1 from public.campo_logins l where l.prosp_id = p.id) loop
    perform public.campo_novo_codigo(r.id, 'troca da senha 123456');
  end loop;
end $$;

-- conferência e códigos para mandar aos prospectadores que ainda não criaram a senha
select string_agg(coalesce(p.data ->> 'nome', l.prosp_id) || ': código ' || l.codigo_ini || ' (vale até ' ||
         to_char(l.codigo_expira at time zone 'America/Manaus', 'DD/MM') || ')', ' | ' order by p.data ->> 'nome') as codigos_primeiro_acesso,
       (select exists (select 1 from public.segredos where nome = 'campo_script')) as script_google_registrado,
       (select string_agg(jobname || ' ' || schedule, ' | ' order by jobname) from cron.job) as agendadores
from public.campo_logins l left join public.prospectadores p on p.id = l.prosp_id
where not l.senha_propria;
