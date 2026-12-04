-- Régua com os áudios do Dr. Thiago (05/11/2026). Pode rodar de novo.
-- Marcação (áudio + convite) → 2 dias depois, só para quem não confirmou (áudio) → 5 dias antes (áudio + convite) → véspera (áudio).
-- Os áudios são templates do LiderHub (workspace "Thiago Litaiff - AMAZONAS ENERGIA").
alter table public.avisos_log drop constraint if exists avisos_log_etapa_check;
alter table public.avisos_log add constraint avisos_log_etapa_check check (etapa in ('h3', 'h1', 'avulso', 'designacao', 'd2', 'd10', 'h10', 'h5', 'teste'));
alter table public.avisos_log drop constraint if exists avisos_log_status_check;
alter table public.avisos_log add constraint avisos_log_status_check check (status in ('enviado', 'erro', 'sem_whatsapp', 'confirmado'));

update public.config set data = data || jsonb_build_object(
  'audios', jsonb_build_object(
    'designacao', 'bfb2d3f1-38c6-4ead-99ff-148d9682ba29',   -- aviso_1: audiência marcada
    'd2',         '804cc165-f885-4299-ab69-93ae2c1c2b55',   -- audio_3: quem não respondeu
    'h5',         '65688ce5-c45c-4885-bddd-5e1e69fc1fda',   -- aviso_4: 5 dias antes
    'h1',         '5ee94e7a-2f7c-45a9-bd2a-2691d2b556b2'),  -- aviso_5: véspera
  'audioOk', '865d0034-b36d-491e-b383-2a0eabadc8d5',        -- audio_2: agradecimento (a Ana manda quando o cliente confirma)
  'statusConfirmado', '7683c001-46bb-4ad4-a1cf-77115dfd9989' -- AE 2 · Presença confirmada
) where id = 'regua';

select 'audios=' || (data->'audios')::text || ' | confirmado=' || (data->>'statusConfirmado') || ' | ativo=' || coalesce(data->>'ativo','false') || ' | etapas: ' || (select pg_get_constraintdef(oid) from pg_constraint where conname = 'avisos_log_etapa_check') as r from public.config where id = 'regua';
