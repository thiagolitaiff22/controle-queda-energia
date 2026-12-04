-- 38 · Funil do procedimento no banco (só acrescenta; não altera nem apaga dados)
-- A mesma regra da tela (function etapa no index.html) passa a existir no banco, para o BI, relatórios e robôs lerem igual.
-- 1) cópia de segurança da tabela clientes antes de mexer
create schema if not exists arquivo;
revoke all on schema arquivo from public, anon, authenticated;
create table if not exists arquivo.clientes_2026_12_04 as table public.clientes;
alter table arquivo.clientes_2026_12_04 enable row level security;

-- 2) etapa de uma ação (igual à tela): pago > alvará > embargos > resultado > pauta > protocolo > cadastrado
create or replace function public.etapa_processo(d jsonb, hoje date default (now() at time zone 'America/Manaus')::date)
returns text language sql stable set search_path = public as $$
  select case
    when d ->> 'pagamento' = 'pago' then 'pago'
    when d ->> 'pagamento' in ('alvara_expedido', 'alvara_enviado') then 'alvara'
    when d ->> 'embargos' = 'opostos' then 'embargos'
    when d ->> 'resultado' = 'ausente' or d ->> 'comparecimento' = 'faltou' then 'faltou'
    when d ->> 'resultado' in ('parcial', 'procedente') then 'procedente'
    when d ->> 'resultado' in ('improcedente', 'extinto') then 'improcedente'
    when d ->> 'resultado' = 'aguardando' or d ->> 'concluso' = 'true' then 'conclusos'
    when coalesce(d ->> 'audData', '') ~ '^\d{4}-\d{2}-\d{2}' then
      case when left(d ->> 'audData', 10)::date >= hoje then 'marcada' else 'resultado' end
    when coalesce(trim(d ->> 'processo'), '') <> '' or coalesce(d ->> 'protocolo', '') <> '' then 'protocolado'
    else 'cadastrado' end
$$;

create or replace function public.etapa_grupo(e text)
returns text language sql immutable as $$
  select case when e in ('cadastrado','protocolado','marcada','resultado') then 'andamento'
              when e in ('procedente','conclusos','faltou','improcedente') then 'resultado'
              when e in ('embargos','alvara','pago') then 'pos' end
$$;

-- 3) uma linha por ação com a etapa e quando fica apta a renovar (5 meses do protocolo; quem faltou, desde a audiência)
create or replace view public.clientes_funil with (security_invoker = on) as
select c.id,
       c.data ->> 'nome' as nome,
       regexp_replace(coalesce(c.data ->> 'cpf', ''), '\D', '', 'g') as cpf,
       c.data ->> 'processo' as processo,
       case when coalesce(c.data ->> 'protocolo', '') ~ '^\d{4}-\d{2}-\d{2}' then left(c.data ->> 'protocolo', 10)::date end as protocolo,
       case when coalesce(c.data ->> 'audData', '') ~ '^\d{4}-\d{2}-\d{2}' then left(c.data ->> 'audData', 10)::date end as audiencia,
       public.etapa_processo(c.data) as etapa,
       public.etapa_grupo(public.etapa_processo(c.data)) as grupo,
       case when coalesce(c.data ->> 'naoRenovou', '') in ('', 'false') and coalesce(c.data ->> 'protocolo', '') ~ '^\d{4}-\d{2}-\d{2}' then
         case when (c.data ->> 'resultado' = 'ausente' or c.data ->> 'comparecimento' = 'faltou') and coalesce(c.data ->> 'audData', '') ~ '^\d{4}-\d{2}-\d{2}'
              then left(c.data ->> 'audData', 10)::date
              else (left(c.data ->> 'protocolo', 10)::date + interval '5 months')::date end
       end as apto_renovar_em,
       c.data ->> 'responsavelId' as prospectador_id,
       c.atualizado_em
from public.clientes c
where coalesce(c.data ->> 'descartado', 'false') <> 'true';
revoke all on public.clientes_funil from anon;
grant select on public.clientes_funil to authenticated;

-- 4) contagem por etapa (o funil)
create or replace view public.funil_resumo with (security_invoker = on) as
select e.ordem, e.etapa, public.etapa_grupo(e.etapa) as grupo, count(f.id) as total
from (values (1,'cadastrado'),(2,'protocolado'),(3,'marcada'),(4,'resultado'),(5,'procedente'),(6,'conclusos'),
             (7,'faltou'),(8,'improcedente'),(9,'embargos'),(10,'alvara'),(11,'pago')) e(ordem, etapa)
left join public.clientes_funil f on f.etapa = e.etapa
group by e.ordem, e.etapa order by e.ordem;
revoke all on public.funil_resumo from anon;
grant select on public.funil_resumo to authenticated;

-- 5) linha do tempo: os marcos de cada ação, tirados do histórico que o banco já grava a cada alteração (com data e autor)
create or replace view public.clientes_eventos with (security_invoker = on) as
select h.cliente_id, h.em, h.por, 'cadastro'::text as marco, null::jsonb as de, h.mudancas -> 'nome' as para
from public.clientes_historico h where h.acao = 'criado'
union all
select h.cliente_id, h.em, h.por,
       case k when 'processo' then 'processo' when 'protocolo' then 'protocolo' when 'audData' then 'pauta'
              when 'resultado' then 'resultado' when 'comparecimento' then 'comparecimento' when 'concluso' then 'concluso'
              when 'embargos' then 'embargos' when 'pagamento' then 'pagamento' when 'recebimento' then 'dinheiro na conta'
              when 'repasse' then 'repasse' when 'descartado' then 'descarte' when 'arquivado' then 'arquivamento' end,
       h.mudancas -> k -> 0, h.mudancas -> k -> 1
from public.clientes_historico h, jsonb_object_keys(h.mudancas) k
where h.acao = 'alterado'
  and k in ('processo','protocolo','audData','resultado','comparecimento','concluso','embargos','pagamento','recebimento','repasse','descartado','arquivado')
  and (h.mudancas -> k -> 0) is distinct from (h.mudancas -> k -> 1)
  and coalesce(h.mudancas -> k ->> 1, '') <> coalesce(h.mudancas -> k ->> 0, '');
revoke all on public.clientes_eventos from anon;
grant select on public.clientes_eventos to authenticated;

-- 6) robô de protocolo: grava nº do processo e data do protocolo com conferência (usa as permissões de quem está logado)
create or replace function public.protocolo_registrar(p_cliente text, p_processo text, p_protocolo date default null)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare d text := regexp_replace(coalesce(p_processo, ''), '\D', '', 'g'); atual jsonb; fmt text; dt date := coalesce(p_protocolo, (now() at time zone 'America/Manaus')::date);
begin
  if public.minha_funcao() is null then return jsonb_build_object('erro', 'Sem permissão.'); end if;
  if length(d) <> 20 then return jsonb_build_object('erro', 'Número do processo precisa ter 20 dígitos (padrão CNJ).'); end if;
  if dt > (now() at time zone 'America/Manaus')::date or dt < date '2020-01-01' then return jsonb_build_object('erro', 'Data do protocolo inválida.'); end if;
  select data into atual from public.clientes where id = p_cliente for update;
  if not found then return jsonb_build_object('erro', 'Cliente não encontrado.'); end if;
  fmt := substr(d,1,7)||'-'||substr(d,8,2)||'.'||substr(d,10,4)||'.'||substr(d,14,1)||'.'||substr(d,15,2)||'.'||substr(d,17,4);
  if coalesce(trim(atual ->> 'processo'), '') <> '' and regexp_replace(atual ->> 'processo', '\D', '', 'g') <> d then
    return jsonb_build_object('erro', 'Este cliente já tem outro processo (' || (atual ->> 'processo') || '). Nada foi alterado.');
  end if;
  update public.clientes set data = data || jsonb_build_object('processo', fmt, 'protocolo', to_char(dt, 'YYYY-MM-DD'),
      'atualizadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
  where id = p_cliente;
  return jsonb_build_object('ok', true, 'processo', fmt, 'protocolo', to_char(dt, 'YYYY-MM-DD'));
end $$;
revoke all on function public.protocolo_registrar(text, text, date) from public, anon;
grant execute on function public.protocolo_registrar(text, text, date) to authenticated;

select * from public.funil_resumo;
