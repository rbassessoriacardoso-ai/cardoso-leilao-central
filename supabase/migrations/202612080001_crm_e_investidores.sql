-- Fase 2: CRM, investidores negociados e imóvel cadastrado na ficha do cliente.
-- A pessoa é cadastrada uma única vez em public.investors. Enquanto está no CRM ela é
-- um lead (crm_stage diferente de 'Negociado'); ao ser marcada como negociada passa a
-- aparecer em Investidores, com o mesmo registro, histórico e análise de crédito.

create type public.crm_stage as enum ('Novo', 'Em atendimento', 'Em negociação', 'Pendente de retorno', 'Negociado', 'Perdido');
create type public.lead_interest as enum ('À vista', 'Financiado', 'FGTS', 'Ambos');
create type public.lead_purpose as enum ('Moradia', 'Investimento');

alter table public.investors
  add column crm_stage public.crm_stage not null default 'Novo',
  add column cpf text check (cpf is null or cpf ~ '^[0-9]{11}$'),
  add column mobile text check (mobile is null or length(mobile) <= 30),
  add column phone text check (phone is null or length(phone) <= 30),
  add column email text check (email is null or (length(email) <= 160 and email like '%@%')),
  add column interest public.lead_interest,
  add column purpose public.lead_purpose,
  add column origin text check (origin is null or length(origin) <= 80),
  add column city text check (city is null or length(city) <= 80),
  add column state text check (state is null or state ~ '^[A-Z]{2}$'),
  add column notes text check (notes is null or length(notes) <= 2000),
  add column last_contact_at date,
  add column next_contact_at date,
  add column lost_reason text check (lost_reason is null or length(lost_reason) <= 300),
  add column converted_at timestamptz,
  add column owner_id uuid references auth.users(id) on delete set null default auth.uid();

-- Quem já existia antes do CRM já é cliente negociado.
update public.investors set crm_stage = 'Negociado', converted_at = coalesce(converted_at, created_at);

-- Um CPF só pode existir uma vez: evita cadastro duplicado entre CRM e Investidores.
create unique index investors_cpf_unique on public.investors (cpf) where cpf is not null;
create index investors_crm_stage_idx on public.investors (crm_stage);

alter table public.properties
  add column address text check (address is null or length(address) <= 200),
  add column city text check (city is null or length(city) <= 80),
  add column state text check (state is null or state ~ '^[A-Z]{2}$'),
  add column cep text check (cep is null or cep ~ '^[0-9]{8}$'),
  add column property_type text check (property_type is null or length(property_type) <= 40),
  add column registry_number text check (registry_number is null or length(registry_number) <= 40),
  add column registry_office text check (registry_office is null or length(registry_office) <= 120),
  add column proposal_date date,
  add column auction_date date;

-- A análise de crédito deixa de ser aberta automaticamente para todo contato novo.
-- Ela nasce quando alguém pede a análise (mesmo de um lead, sem imóvel) ou quando a
-- pessoa vira negociada.
create or replace function public.seed_investor_credit_case()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.crm_stage = 'Negociado' then
    insert into public.credit_cases (investor_id) values (new.id) on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists investors_seed_credit_case on public.investors;
create trigger investors_seed_credit_case
after insert or update of crm_stage on public.investors
for each row execute function public.seed_investor_credit_case();

-- Marca a data da conversão e impede que um negociado volte para o funil por engano
-- depois de já ter imóvel vinculado.
create or replace function public.guard_investor_stage()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.crm_stage = 'Negociado' and (tg_op = 'INSERT' or old.crm_stage is distinct from 'Negociado') then
    new.converted_at := coalesce(new.converted_at, now());
  end if;
  if tg_op = 'UPDATE' and old.crm_stage = 'Negociado' and new.crm_stage <> 'Negociado'
     and exists (select 1 from public.properties where investor_id = new.id and active) then
    raise exception 'Este cliente já tem imóvel vinculado e não pode voltar para o CRM.';
  end if;
  return new;
end;
$$;

create trigger investors_guard_stage
before insert or update of crm_stage on public.investors
for each row execute function public.guard_investor_stage();

-- Imóvel só existe vinculado ao CPF de um cliente negociado.
create or replace function public.guard_property_investor()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  buyer record;
begin
  select crm_stage, cpf into buyer from public.investors where id = new.investor_id;
  if buyer.crm_stage is distinct from 'Negociado' then
    raise exception 'Marque o cliente como negociado antes de vincular um imóvel.';
  end if;
  if buyer.cpf is null then
    raise exception 'Informe o CPF do cliente antes de vincular um imóvel.';
  end if;
  return new;
end;
$$;

create trigger properties_guard_investor
before insert or update of investor_id on public.properties
for each row execute function public.guard_property_investor();

-- Leads ficam visíveis só para Administrador e Crédito (que pode analisar crédito antes
-- da compra). Regularização e Débitos veem apenas clientes negociados.
drop policy investors_select_scope on public.investors;
create policy investors_select_scope on public.investors
for select to authenticated
using (
  public.current_app_role() in ('administrador', 'credito')
  or (public.current_access_level() = 'setor' and crm_stage = 'Negociado')
  or id = public.current_investor_id()
);

-- Dados de contato e CPF não vão para o histórico (o histórico guarda só o que mudou de etapa).
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  payload jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  old_payload jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end;
  new_payload jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end;
  record_key text;
  target_sector public.sector_code := 'geral';
  target_investor uuid;
  target_property uuid;
  actor text;
  summary_text text;
begin
  old_payload := old_payload - array['email', 'phone', 'mobile', 'cpf', 'pis', 'notes', 'storage_path', 'metadata'];
  new_payload := new_payload - array['email', 'phone', 'mobile', 'cpf', 'pis', 'notes', 'storage_path', 'metadata'];
  record_key := coalesce(payload ->> 'id', payload ->> 'property_id', payload ->> 'investor_id', payload ->> 'key', 'desconhecido');

  if tg_table_name = 'investors' then
    -- Mantido no setor de crédito para que leads não apareçam no histórico de Regularização.
    target_sector := 'credito'; target_investor := (payload ->> 'id')::uuid;
    summary_text := (payload ->> 'display_name') || ' · ' || (payload ->> 'crm_stage');
  elsif tg_table_name = 'properties' then
    target_sector := 'geral'; target_investor := (payload ->> 'investor_id')::uuid; summary_text := payload ->> 'name';
  elsif tg_table_name in ('journey_steps', 'documents') then
    target_sector := (payload ->> 'sector')::public.sector_code; target_property := (payload ->> 'property_id')::uuid; summary_text := coalesce(payload ->> 'label', payload ->> 'step_code');
  elsif tg_table_name = 'registry_requirements' then
    target_sector := 'regularizacao'; target_property := (payload ->> 'property_id')::uuid; summary_text := payload ->> 'description';
  elsif tg_table_name = 'debts' then
    target_sector := 'debitos'; target_property := (payload ->> 'property_id')::uuid; summary_text := payload ->> 'kind';
  elsif tg_table_name in ('credit_cases', 'credit_documents') then
    target_sector := 'credito'; target_investor := (payload ->> 'investor_id')::uuid; summary_text := coalesce(payload ->> 'label', 'Dossiê de crédito');
  elsif tg_table_name = 'se091' then
    target_sector := 'credito'; target_property := (payload ->> 'property_id')::uuid; summary_text := 'SE 091';
  elsif tg_table_name = 'billing_steps' then
    target_sector := 'faturamento'; target_property := (payload ->> 'property_id')::uuid; summary_text := payload ->> 'label';
  elsif tg_table_name in ('invoice_batches', 'invoice_batch_items') then
    target_sector := 'faturamento'; summary_text := coalesce(payload ->> 'invoice_number', 'Lote de nota fiscal');
  elsif tg_table_name = 'app_settings' then
    target_sector := 'geral'; summary_text := payload ->> 'key';
  end if;

  if target_investor is null and target_property is not null then
    select investor_id into target_investor from public.properties where id = target_property;
  end if;
  select display_name into actor from public.profiles where user_id = auth.uid();

  insert into public.audit_log(
    actor_user_id, actor_name, table_name, record_id, action, sector,
    investor_id, summary, old_data, new_data
  ) values (
    auth.uid(), coalesce(actor, 'Sistema'), tg_table_name, record_key, tg_op,
    target_sector, target_investor, summary_text, old_payload, new_payload
  );
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
