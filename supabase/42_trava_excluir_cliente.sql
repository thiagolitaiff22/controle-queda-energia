-- 09/12/2026: toda a equipe tem acesso total; a única trava é excluir cliente (só administrador de verdade).
-- minha_funcao() continua devolvendo 'admin' para todo membro ativo (SQL 41).
-- sou_admin() olha a função real cadastrada em equipe.

create or replace function public.sou_admin()
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select coalesce((select funcao = 'admin' from public.equipe
    where email = lower(coalesce(auth.jwt() ->> 'email', '')) and ativo), false)
$function$;
grant execute on function public.sou_admin() to authenticated;

-- volta a função real de cada um (cópia de 09/12 antes da liberação)
update public.equipe e set funcao = b.funcao
  from arquivo.equipe_2026_12_09 b
 where b.email = e.email and e.funcao is distinct from b.funcao;
alter table public.equipe alter column funcao set default 'assistente';

-- única trava: excluir cliente
drop policy if exists admin_exclui on public.clientes;
create policy admin_exclui on public.clientes for delete to authenticated using (public.sou_admin());

-- quem não é administrador não consegue se promover nem promover ninguém
create or replace function public.proteger_funcao_equipe()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if current_user <> 'authenticated' or public.sou_admin() then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' and new.funcao = 'admin' then
    raise exception 'Só administradores cadastram outro administrador.';
  end if;
  if tg_op = 'UPDATE' and new.funcao is distinct from old.funcao then
    raise exception 'Só administradores mudam a função das pessoas.';
  end if;
  if tg_op = 'DELETE' and old.funcao = 'admin' then
    raise exception 'Só administradores excluem outro administrador.';
  end if;
  return coalesce(new, old);
end
$function$;
drop trigger if exists proteger_funcao_equipe on public.equipe;
create trigger proteger_funcao_equipe before insert or update or delete on public.equipe
  for each row execute function public.proteger_funcao_equipe();
