-- 24/12/2026: sistema novo. Só um computador por vez faz a tarefa automática do cliente
-- (gerar a petição, conferir a pasta da renovação). Devolve true para quem reservou. Só acrescenta.
create or replace function public.cliente_reservar(p_id text, p_campo text, p_minutos integer)
returns boolean language plpgsql set search_path to 'public' as $$
declare n integer;
begin
  if public.minha_funcao() is null then return false; end if;
  if p_campo not in ('peticaoReservaEm', 'pastaConfEm') then raise exception 'campo inválido'; end if;
  update public.clientes
     set data = data || jsonb_build_object(p_campo, to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
   where id = p_id
     and (coalesce(data ->> p_campo, '') = '' or (data ->> p_campo)::timestamptz < now() - make_interval(mins => p_minutos));
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.cliente_reservar(text, text, integer) from public, anon;
grant execute on function public.cliente_reservar(text, text, integer) to authenticated;
