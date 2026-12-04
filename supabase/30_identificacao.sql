-- Identificação de quem escreve no WhatsApp (workspace "Thiago Litaiff - AMAZONAS ENERGIA"). Pode rodar de novo.
-- A Ana (IA do LiderHub) não consulta o BI. A função lembrete-whatsapp (acao lh-identificar), a cada 20 segundos,
-- lê as conversas que mexeram nos últimos 10 minutos. Quando o número, ou o CPF digitado junto com o primeiro nome,
-- bate com um cliente, escreve na conversa "Encontrei seu cadastro" com a audiência ou a situação do processo,
-- e põe o contato na coluna certa. A Ana lê essa mensagem e segue o fluxo. Uma vez por conversa.
-- Liga com config regua › identificar = true (fica desligado até o teste).
-- Também religa o lh-sincronizar (pré-cadastro dos números do BI com o nome completo e a coluna; não manda mensagem).

create table if not exists public.lh_identificacao (
  contato    text primary key,          -- id do contato/conversa no LiderHub
  estado     text not null,             -- identificado | ja_avisado | aguardando | cpf_sem_cadastro | cpf_sem_nome
  metodo     text,                      -- numero | cpf
  clientes   jsonb,                     -- ids dos clientes do BI
  tentativas int not null default 0,
  atualizado timestamptz not null default now()
);
alter table public.lh_identificacao enable row level security;  -- só a função (service role) mexe

update public.config set data = data || jsonb_build_object('identificar', coalesce((data->>'identificar')::boolean, false)) where id = 'regua';

select cron.unschedule(jobid) from cron.job where jobname in ('lh-identificar', 'lh-sincronizar');
select cron.schedule('lh-identificar', '20 seconds', $job$
  select net.http_post(
    url := 'https://etmknidodbmtpvbzgvhp.supabase.co/functions/v1/lembrete-whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-regua-token', (select valor from public.segredos where nome = 'regua_token')),
    body := '{"acao":"lh-identificar"}'::jsonb,
    timeout_milliseconds := 60000
  );
$job$);
select cron.schedule('lh-sincronizar', '5 11-23 * * *', $job$
  select net.http_post(
    url := 'https://etmknidodbmtpvbzgvhp.supabase.co/functions/v1/lembrete-whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-regua-token', (select valor from public.segredos where nome = 'regua_token')),
    body := '{"acao":"lh-sincronizar"}'::jsonb,
    timeout_milliseconds := 120000
  );
$job$);

select string_agg(jobname || ' ' || schedule || ' ' || active, ' | ') as agendadores,
  (select coalesce(data->>'identificar', '-') from public.config where id = 'regua') as identificar,
  (select count(*) from public.lh_identificacao) as identificacoes
from cron.job where jobname in ('regua-avisos', 'lh-sincronizar', 'lh-identificar');
