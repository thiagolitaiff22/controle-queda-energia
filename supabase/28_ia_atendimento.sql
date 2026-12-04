-- IA de atendimento no LiderHub (workspace "Thiago Litaiff - AMAZONAS ENERGIA"). Pode rodar de novo.
-- 1) A régua passa a pôr cada contato avisado com a IA e na coluna "AE 1 · Aviso de audiência",
--    e grava a FICHA DO CLIENTE como nota interna (o cliente não vê).
-- 2) O agendador lh-sincronizar (de hora em hora) atualiza a ficha e a coluna depois da audiência:
--    aguardando sentença, ganhou, perdeu, faltou, pago. Não manda mensagem ao cliente.
-- Falta depois: escolher o número em Configurações › Integrações › LiderHub e ligar a régua (o usuário faz).

insert into public.config (id, data) values ('regua', '{}'::jsonb) on conflict (id) do nothing;
update public.config set data = data || jsonb_build_object(
  'agente', '8de46cf5-52be-45e5-a71a-cf1a4907f7b5',          -- ATENDIMENTO · DR. THIAGO LITAIFF (AM ENERGIA)
  'statusAviso', '7c38103b-cbc4-4660-8771-e5b145dcd47c',     -- AE 1 · Aviso de audiência
  'statusEtapa', jsonb_build_object(
    'sentenca', 'de4ac1f1-1e66-4e04-bd82-f694f402bc62',      -- AE 4 · Aguardando sentença
    'ganhou',   '188257b3-79ff-4d3b-b9cc-b739d74bf91b',      -- AE 5 · Ganhou · aguardando pagamento
    'pago',     'ac78336c-6dd8-4906-bae0-fa129f31a2a8',      -- AE 6 · Pago
    'faltou',   'ffc374cd-5038-4281-ba28-15f6be411ba5',      -- AE 7 · Faltou · pode renovar
    'perdeu',   '449eec80-c118-4691-8073-f80203a946d5'))     -- AE 8 · Perdeu
where id = 'regua';

select cron.unschedule(jobid) from cron.job where jobname = 'lh-sincronizar';
select cron.schedule('lh-sincronizar', '5 11-23 * * *', $job$
  select net.http_post(
    url := 'https://etmknidodbmtpvbzgvhp.supabase.co/functions/v1/lembrete-whatsapp',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-regua-token', (select valor from public.segredos where nome = 'regua_token')),
    body := '{"acao":"lh-sincronizar"}'::jsonb,
    timeout_milliseconds := 120000
  );
$job$);

select string_agg(jobname || ' ' || schedule || ' ' || active, ' | ') as agendadores,
  (select data->>'agente' from public.config where id = 'regua') as agente,
  (select coalesce(data->>'ativo', 'false') || ' / conexao=' || coalesce(data->>'conexao', '-') from public.config where id = 'regua') as regua,
  (select count(*) from public.segredos where nome in ('liderhub', 'regua_token')) as segredos
from cron.job where jobname in ('regua-avisos', 'lh-sincronizar');
