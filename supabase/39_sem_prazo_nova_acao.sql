-- Aplicativo: sem prazo para a nova ação (07/12/2026, já aplicado).
-- Antes, o CPF de quem tinha ação protocolada há menos de 5 meses era recusado no cadastro.
-- Agora quem já tem ação protocolada pode ser cadastrado de novo a qualquer momento (entra como renovação).
-- Continua travado só o cadastro repetido de quem ainda está em cadastro, sem ação protocolada.
-- Pode rodar de novo.
create or replace function public.campo_cpf_cadastrado(p_token text, p_cpf text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare d text := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'); bloqueia boolean := false; renov boolean := false;
begin
  if not exists (select 1 from public.campo_acessos a where a.token = p_token and a.ativo and length(p_token) >= 20) then return null; end if;
  if length(d) <> 11 then return jsonb_build_object('bloqueado', false); end if;
  select coalesce(bool_or(coalesce(trim(c.data ->> 'processo'), '') = ''), false),
         coalesce(bool_or(coalesce(trim(c.data ->> 'processo'), '') <> ''), false)
    into bloqueia, renov
  from public.clientes c
  where regexp_replace(coalesce(c.data ->> 'cpf', ''), '\D', '', 'g') = d
    and coalesce(c.data ->> 'descartado', 'false') <> 'true';
  return jsonb_build_object('bloqueado', bloqueia, 'liberaEm', null, 'renovacao', renov, 'emCadastro', bloqueia);
end $function$;
select 'ok' as sem_prazo;
