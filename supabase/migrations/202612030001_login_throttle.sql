-- Limite de tentativas no login por CPF.
-- Bloqueia por 15 minutos após 5 falhas do mesmo CPF (hash) ou 20 falhas do mesmo IP.
-- Tentativas recusadas pelo bloqueio contam para o limite do IP, mas não prolongam o bloqueio do CPF.
-- A tabela não tem grants para o frontend; só a Edge Function cpf-login (service_role) chama as funções.

create table public.login_attempts (
  id bigint generated always as identity primary key,
  cpf_hash text not null,
  ip text,
  success boolean not null,
  blocked boolean not null default false,
  attempted_at timestamptz not null default now()
);

create index login_attempts_cpf_idx on public.login_attempts (cpf_hash, attempted_at desc);
create index login_attempts_ip_idx on public.login_attempts (ip, attempted_at desc);

alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from anon, authenticated;

create or replace function public.login_is_blocked(p_cpf_hash text, p_ip text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.login_attempts
      where cpf_hash = p_cpf_hash and not success and not blocked
        and attempted_at > now() - interval '15 minutes'
        and attempted_at > coalesce((select max(attempted_at) from public.login_attempts
                                     where cpf_hash = p_cpf_hash and success), '-infinity')) >= 5
    or
    (p_ip is not null and (select count(*) from public.login_attempts
      where ip = p_ip and not success
        and attempted_at > now() - interval '15 minutes') >= 20);
$$;

create or replace function public.login_record_attempt(p_cpf_hash text, p_ip text, p_success boolean, p_blocked boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.login_attempts (cpf_hash, ip, success, blocked) values (p_cpf_hash, p_ip, p_success, p_blocked);
  -- Retenção mínima: tentativas com mais de 7 dias são descartadas.
  delete from public.login_attempts where attempted_at < now() - interval '7 days';
end;
$$;

revoke all on function public.login_is_blocked(text, text) from public, anon, authenticated;
revoke all on function public.login_record_attempt(text, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.login_is_blocked(text, text) to service_role;
grant execute on function public.login_record_attempt(text, text, boolean, boolean) to service_role;
