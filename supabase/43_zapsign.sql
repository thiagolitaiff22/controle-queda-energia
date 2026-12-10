-- 43 · procuração assinada no ZapSign pelo app de campo (aplicado 10/12/2026 pelo conector)
-- o token da API fica no Vault com o nome 'zapsign_token' (criado à parte, não versionado)
create table if not exists public.campo_zapsign (
  doc_token text primary key,
  signer_token text,
  sign_url text,
  prosp_id text not null,
  cpf text not null,
  nome text,
  status text not null default 'pending',
  criado_em timestamptz not null default now(),
  assinado_em timestamptz
);
create index if not exists campo_zapsign_cpf on public.campo_zapsign (cpf, prosp_id, criado_em desc);
alter table public.campo_zapsign enable row level security;
revoke all on public.campo_zapsign from anon, authenticated;

create or replace function public.zapsign_token() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'zapsign_token' limit 1
$$;
revoke all on function public.zapsign_token() from public, anon, authenticated;
grant execute on function public.zapsign_token() to service_role;
