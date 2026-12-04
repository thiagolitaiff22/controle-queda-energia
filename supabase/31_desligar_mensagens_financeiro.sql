-- Passo 1 da reestruturação (04/12/2026): DESLIGA, sem apagar nada.
-- Para os agendamentos das mensagens automáticas aos clientes (régua, identificação e sincronização do LiderHub)
-- e do extrato do Asaas. A consulta diária ao tribunal (DataJud) continua.
-- Reversível: para religar, rode de novo os trechos de cron.schedule dos arquivos 26, 29 e 30.
-- Rodar no Supabase: SQL Editor › colar › Run.

-- 1) agendadores
select cron.unschedule(jobid) from cron.job
where jobname in ('regua-avisos', 'lh-identificar', 'lh-sincronizar', 'asaas-extrato');

-- 2) chaves de liga/desliga da régua e da identificação (caso alguém chame a função pelo site)
update public.config
set data = data || jsonb_build_object('ativo', false, 'identificar', false, 'desligadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
where id = 'regua';

-- 3) conferência: deve sobrar só o tribunal-datajud
select string_agg(jobname || ' ' || schedule || ' ' || active, ' | ' order by jobname) as agendadores_restantes
from cron.job;
