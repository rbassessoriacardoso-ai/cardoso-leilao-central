-- Cardoso Leilão – Central do Investidor V0.3
-- Estrutura normalizada. Nenhum dado real ou credencial é incluído nesta migração.

create extension if not exists pgcrypto with schema extensions;

create type public.access_level as enum ('admin', 'setor', 'investidor');
create type public.app_role as enum ('administrador', 'credito', 'flavia', 'peterson', 'investidor');
create type public.sector_code as enum ('geral', 'credito', 'regularizacao', 'debitos', 'faturamento');
create type public.purchase_mode as enum ('À vista', 'FGTS', 'Financiado');
create type public.credit_status as enum ('Coleta', 'Em análise', 'Aprovado', 'Reprovado');

create table public.investors (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (length(trim(display_name)) between 2 and 160),
  external_ref text unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 2 and 160),
  access_level public.access_level not null,
  app_role public.app_role not null,
  investor_id uuid unique references public.investors(id) on delete restrict,
  cpf_last4 text check (cpf_last4 is null or cpf_last4 ~ '^[0-9]{4}$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_level_role_consistent check (
    (app_role = 'administrador' and access_level = 'admin' and investor_id is null)
    or (app_role in ('credito', 'flavia', 'peterson') and access_level = 'setor' and investor_id is null)
    or (app_role = 'investidor' and access_level = 'investidor' and investor_id is not null)
  )
);

-- Somente Edge Functions com chave secreta podem ler/escrever esta tabela.
-- O hash é HMAC-SHA-256 do CPF com um segredo fora do banco e não permite login sem o CPF original.
create table public.login_identifiers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  cpf_hash text not null unique check (cpf_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now()
);

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  investor_id uuid not null references public.investors(id) on delete restrict,
  name text not null check (length(trim(name)) between 3 and 200),
  caixa_property_ref text unique,
  purchase_mode public.purchase_mode not null,
  sale_value numeric(14,2) not null check (sale_value > 0),
  commission_rate numeric(5,2) not null default 5 check (commission_rate between 0 and 100),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.journey_steps (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  step_code text not null,
  label text not null,
  position integer not null check (position >= 0),
  sector public.sector_code not null,
  completed_at timestamptz,
  completed_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (property_id, step_code),
  unique (property_id, position)
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  code text not null,
  label text not null,
  sector public.sector_code not null,
  required boolean not null default true,
  checked_at timestamptz,
  checked_by uuid references auth.users(id) on delete set null,
  storage_path text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, code)
);

create table public.registry_requirements (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  description text not null check (length(trim(description)) between 3 and 1000),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.debts (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  kind text not null check (kind in ('IPTU', 'Condomínio')),
  responsibility text not null default 'Compartilhada' check (responsibility in ('CAIXA', 'Arrematante', 'Compartilhada', 'Sem débitos')),
  payment_confirmed boolean not null default false,
  certificate_confirmed boolean not null default false,
  notes text,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, kind)
);

create table public.credit_cases (
  investor_id uuid primary key references public.investors(id) on delete cascade,
  email text,
  phone text,
  profession text,
  income numeric(14,2) check (income is null or income >= 0),
  pis text,
  married boolean not null default false,
  job text not null default 'CLT' check (job in ('CLT', 'Autônomo', 'Outro')),
  spouse_job text not null default 'CLT' check (spouse_job in ('CLT', 'Autônomo', 'Outro')),
  ir boolean not null default false,
  spouse_ir boolean not null default false,
  status public.credit_status not null default 'Coleta',
  approved_limit numeric(14,2) not null default 0 check (approved_limit >= 0),
  validity date,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.credit_documents (
  id uuid primary key default gen_random_uuid(),
  investor_id uuid not null references public.investors(id) on delete cascade,
  label text not null check (length(trim(label)) between 2 and 240),
  complete boolean not null default false,
  storage_path text,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (investor_id, label)
);

create table public.se091 (
  property_id uuid primary key references public.properties(id) on delete cascade,
  documentation_sent_at timestamptz,
  guarantee_release_confirmed_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint se091_confirmation_order check (guarantee_release_confirmed_at is null or documentation_sent_at is not null)
);

create table public.billing_steps (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  step_code text not null,
  label text not null,
  position integer not null check (position >= 0),
  completed_at timestamptz,
  completed_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (property_id, step_code),
  unique (property_id, position)
);

create table public.invoice_batches (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique check (length(trim(invoice_number)) between 1 and 80),
  amount numeric(14,2) not null default 0 check (amount >= 0),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.invoice_batch_items (
  batch_id uuid not null references public.invoice_batches(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete restrict,
  amount numeric(14,2) not null check (amount >= 0),
  primary key (batch_id, property_id),
  unique (property_id)
);

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (key, value) values
  ('extra_documents', '[]'::jsonb),
  ('credit_extra_documents', '[]'::jsonb);

create table public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_name text,
  table_name text not null,
  record_id text not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  sector public.sector_code not null default 'geral',
  investor_id uuid references public.investors(id) on delete set null,
  summary text,
  old_data jsonb,
  new_data jsonb
);

create index properties_investor_idx on public.properties(investor_id);
create index journey_steps_property_idx on public.journey_steps(property_id, position);
create index documents_property_idx on public.documents(property_id);
create index registry_requirements_property_idx on public.registry_requirements(property_id);
create index debts_property_idx on public.debts(property_id);
create index audit_log_investor_sector_idx on public.audit_log(investor_id, sector, occurred_at desc);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare
  target text;
begin
  foreach target in array array[
    'investors', 'profiles', 'properties', 'journey_steps', 'documents',
    'registry_requirements', 'debts', 'credit_cases', 'credit_documents',
    'se091', 'billing_steps', 'app_settings'
  ] loop
    execute format('create trigger %I_touch_updated_at before update on public.%I for each row execute function public.touch_updated_at()', target, target);
  end loop;
end;
$$;

create or replace function public.seed_investor_credit_case()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.credit_cases (investor_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger investors_seed_credit_case
after insert on public.investors
for each row execute function public.seed_investor_credit_case();

create or replace function public.seed_property_workflow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.purchase_mode = 'À vista' then
    insert into public.journey_steps(property_id, step_code, label, position, sector) values
      (new.id, 'proposta_feita', 'Proposta feita', 0, 'geral'),
      (new.id, 'lance_pago', 'Lance pago', 1, 'geral'),
      (new.id, 'itbi', 'ITBI', 2, 'regularizacao'),
      (new.id, 'escritura', 'Escritura', 3, 'regularizacao'),
      (new.id, 'entrada_registro', 'Entrada no registro', 4, 'regularizacao'),
      (new.id, 'registro_concluido', 'Registro concluído', 5, 'regularizacao');
  elsif new.purchase_mode = 'FGTS' then
    insert into public.journey_steps(property_id, step_code, label, position, sector) values
      (new.id, 'proposta_feita', 'Proposta feita', 0, 'geral'),
      (new.id, 'lance_pago', 'Lance pago', 1, 'geral'),
      (new.id, 'formulario_caixa', 'Formulário CAIXA', 2, 'credito'),
      (new.id, 'conformidade_caixa', 'Conformidade CAIXA', 3, 'credito'),
      (new.id, 'minuta_gerada', 'Minuta gerada', 4, 'credito'),
      (new.id, 'minuta_assinada', 'Minuta assinada', 5, 'credito'),
      (new.id, 'itbi', 'ITBI', 6, 'regularizacao'),
      (new.id, 'escritura', 'Escritura', 7, 'regularizacao'),
      (new.id, 'entrada_registro', 'Entrada no registro', 8, 'regularizacao'),
      (new.id, 'registro_concluido', 'Registro concluído', 9, 'regularizacao');
  else
    insert into public.journey_steps(property_id, step_code, label, position, sector) values
      (new.id, 'proposta_feita', 'Proposta feita', 0, 'geral'),
      (new.id, 'lance_pago', 'Lance pago', 1, 'geral'),
      (new.id, 'envio_documentos', 'Envio de documentos', 2, 'credito'),
      (new.id, 'conformidade_caixa', 'Conformidade CAIXA', 3, 'credito'),
      (new.id, 'contrato_gerado', 'Contrato gerado', 4, 'credito'),
      (new.id, 'contrato_assinado', 'Contrato assinado', 5, 'credito'),
      (new.id, 'itbi', 'ITBI', 6, 'regularizacao'),
      (new.id, 'entrada_registro', 'Entrada no registro', 7, 'regularizacao'),
      (new.id, 'registro_concluido', 'Registro concluído', 8, 'regularizacao');
  end if;

  insert into public.documents(property_id, code, label, sector) values
    (new.id, 'proposta_caixa', 'Proposta CAIXA', 'geral'),
    (new.id, 'certidao_onus_rgi', 'Certidão de ônus reais (RGI)', 'regularizacao'),
    (new.id, 'boleto_lance', 'Boleto do lance', 'geral'),
    (new.id, 'comprovante_pagamento', 'Comprovante de pagamento', 'geral'),
    (new.id, 'rgi_registrado', 'RGI registrado em nome do comprador', 'regularizacao'),
    (new.id, 'iptu_atualizado', 'IPTU atualizado em nome do comprador', 'regularizacao');

  insert into public.documents(property_id, code, label, sector)
  select new.id, 'extra_' || substr(md5(extra.label), 1, 20), extra.label, 'regularizacao'::public.sector_code
  from public.app_settings setting
  cross join lateral jsonb_array_elements_text(setting.value) as extra(label)
  where setting.key = 'extra_documents';

  if new.purchase_mode = 'Financiado' then
    insert into public.documents(property_id, code, label, sector)
    values (new.id, 'contrato_caixa_registrado', 'Contrato CAIXA registrado', 'regularizacao');
    insert into public.se091(property_id) values (new.id);
  end if;

  insert into public.debts(property_id, kind, responsibility) values
    (new.id, 'IPTU', 'Compartilhada'),
    (new.id, 'Condomínio', 'CAIXA');

  insert into public.billing_steps(property_id, step_code, label, position) values
    (new.id, 'conferencia_gerencial', 'Conferência gerencial', 0),
    (new.id, 'documentacao_enviada_caixa', 'Documentação enviada à CAIXA (manual)', 1),
    (new.id, 'ateste_autorizado', 'Ateste autorizado', 2),
    (new.id, 'nota_fiscal_emitida', 'Nota fiscal emitida', 3),
    (new.id, 'nota_fiscal_enviada', 'Nota fiscal enviada', 4),
    (new.id, 'comissao_recebida', 'Comissão recebida', 5);

  return new;
end;
$$;

create trigger properties_seed_workflow
after insert on public.properties
for each row execute function public.seed_property_workflow();

create or replace function public.sync_extra_property_documents()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.key = 'extra_documents' then
    insert into public.documents(property_id, code, label, sector)
    select property.id, 'extra_' || substr(md5(extra.label), 1, 20), extra.label, 'regularizacao'::public.sector_code
    from public.properties property
    cross join lateral jsonb_array_elements_text(new.value) as extra(label)
    on conflict (property_id, code) do nothing;
  end if;
  return new;
end;
$$;

create trigger app_settings_sync_extra_documents
after insert or update of value on public.app_settings
for each row execute function public.sync_extra_property_documents();
