-- Drive: pasta das renovações (07/12/2026, já aplicado).
-- Cliente de renovação ainda sem a nova ação protocolada passa a ter a etapa 'renovar':
-- o Apps Script (google/campo.gs) guarda a pasta dele em CLIENTES › RENOVAR e, depois do protocolo, move para PROTOCOLADOS.
-- O script antigo ignora a etapa que não conhece, então pode rodar antes de publicar o script. Pode rodar de novo.
create or replace function public.campo_pastas_status(p_ids text[])
returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select coalesce(jsonb_object_agg(c.data ->> 'pastaId',
           case when coalesce(c.data ->> 'arquivado', 'false') = 'true' then 'arquivado'
                when coalesce(trim(c.data ->> 'processo'), '') <> '' then 'protocolado'
                when coalesce(c.data ->> 'renovacao', 'false') = 'true' then 'renovar'
                else 'pendente' end), '{}'::jsonb)
  from public.clientes c
  where c.data ->> 'pastaId' = any(p_ids[1:1000])
$function$;
select 'ok' as pasta_renovar;
