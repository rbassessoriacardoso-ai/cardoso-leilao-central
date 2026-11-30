-- RLS: isolamento por investidor e por setor.

create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.app_role from public.profiles p where p.user_id = auth.uid() and p.active = true
$$;

create or replace function public.current_access_level()
returns public.access_level
language sql
stable
security definer
set search_path = ''
as $$
  select p.access_level from public.profiles p where p.user_id = auth.uid() and p.active = true
$$;

create or replace function public.current_investor_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.investor_id from public.profiles p where p.user_id = auth.uid() and p.active = true
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_app_role() = 'administrador', false)
$$;

create or replace function public.has_sector_access(requested public.sector_code)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.current_app_role() = 'administrador'
    or (public.current_app_role() = 'credito' and requested = 'credito')
    or (public.current_app_role() = 'flavia' and requested in ('geral', 'regularizacao'))
    or (public.current_app_role() = 'peterson' and requested = 'debitos'),
    false
  )
$$;

create or replace function public.owns_property(requested_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.properties property
    where property.id = requested_property_id
      and property.investor_id = public.current_investor_id()
  )
$$;

revoke all on function public.current_app_role() from public;
revoke all on function public.current_access_level() from public;
revoke all on function public.current_investor_id() from public;
revoke all on function public.is_admin() from public;
revoke all on function public.has_sector_access(public.sector_code) from public;
revoke all on function public.owns_property(uuid) from public;
grant execute on function public.current_app_role(), public.current_access_level(), public.current_investor_id(), public.is_admin() to authenticated;
grant execute on function public.has_sector_access(public.sector_code), public.owns_property(uuid) to authenticated;

alter table public.investors enable row level security;
alter table public.profiles enable row level security;
alter table public.login_identifiers enable row level security;
alter table public.properties enable row level security;
alter table public.journey_steps enable row level security;
alter table public.documents enable row level security;
alter table public.registry_requirements enable row level security;
alter table public.debts enable row level security;
alter table public.credit_cases enable row level security;
alter table public.credit_documents enable row level security;
alter table public.se091 enable row level security;
alter table public.billing_steps enable row level security;
alter table public.invoice_batches enable row level security;
alter table public.invoice_batch_items enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_log enable row level security;

revoke all on all tables in schema public from anon;
revoke all on public.login_identifiers from authenticated;

grant select on public.profiles, public.investors, public.properties, public.journey_steps,
  public.documents, public.registry_requirements, public.debts, public.credit_cases,
  public.credit_documents, public.se091, public.billing_steps, public.invoice_batches,
  public.invoice_batch_items, public.app_settings, public.audit_log to authenticated;

grant insert on public.investors, public.properties, public.registry_requirements,
  public.credit_cases, public.credit_documents, public.invoice_batches,
  public.invoice_batch_items, public.app_settings to authenticated;

grant update on public.investors, public.properties, public.documents,
  public.registry_requirements, public.debts, public.credit_cases,
  public.credit_documents, public.se091, public.app_settings to authenticated;

grant usage, select on sequence public.audit_log_id_seq to authenticated;

create policy profiles_select_own_or_admin on public.profiles
for select to authenticated
using (user_id = auth.uid() or public.is_admin());

create policy investors_select_scope on public.investors
for select to authenticated
using (public.current_access_level() in ('admin', 'setor') or id = public.current_investor_id());

create policy investors_insert_admin_credit on public.investors
for insert to authenticated
with check (public.current_app_role() in ('administrador', 'credito'));

create policy investors_update_admin_credit on public.investors
for update to authenticated
using (public.current_app_role() in ('administrador', 'credito'))
with check (public.current_app_role() in ('administrador', 'credito'));

create policy properties_select_scope on public.properties
for select to authenticated
using (public.current_access_level() in ('admin', 'setor') or investor_id = public.current_investor_id());

create policy properties_insert_admin on public.properties
for insert to authenticated
with check (public.is_admin());

create policy properties_update_admin_flavia on public.properties
for update to authenticated
using (public.current_app_role() in ('administrador', 'flavia'))
with check (public.current_app_role() in ('administrador', 'flavia'));

create policy journey_steps_select_scope on public.journey_steps
for select to authenticated
using (public.current_access_level() in ('admin', 'setor') or public.owns_property(property_id));

create policy documents_select_scope on public.documents
for select to authenticated
using (
  public.has_sector_access(sector)
  or public.owns_property(property_id)
  or (public.current_app_role() = 'credito' and code in ('contrato_caixa_registrado', 'rgi_registrado'))
);

create policy documents_update_sector on public.documents
for update to authenticated
using (public.has_sector_access(sector))
with check (public.has_sector_access(sector));

create policy requirements_select_scope on public.registry_requirements
for select to authenticated
using (public.current_app_role() in ('administrador', 'flavia') or public.owns_property(property_id));

create policy requirements_insert_regularization on public.registry_requirements
for insert to authenticated
with check (public.current_app_role() in ('administrador', 'flavia'));

create policy requirements_update_regularization on public.registry_requirements
for update to authenticated
using (public.current_app_role() in ('administrador', 'flavia'))
with check (public.current_app_role() in ('administrador', 'flavia'));

create policy debts_select_scope on public.debts
for select to authenticated
using (public.current_app_role() in ('administrador', 'peterson') or public.owns_property(property_id));

create policy debts_update_sector on public.debts
for update to authenticated
using (public.current_app_role() in ('administrador', 'peterson'))
with check (public.current_app_role() in ('administrador', 'peterson'));

create policy credit_cases_select_scope on public.credit_cases
for select to authenticated
using (public.current_app_role() in ('administrador', 'credito') or investor_id = public.current_investor_id());

create policy credit_cases_insert_sector on public.credit_cases
for insert to authenticated
with check (public.current_app_role() in ('administrador', 'credito'));

create policy credit_cases_update_sector on public.credit_cases
for update to authenticated
using (public.current_app_role() in ('administrador', 'credito'))
with check (public.current_app_role() in ('administrador', 'credito'));

create policy credit_documents_select_scope on public.credit_documents
for select to authenticated
using (public.current_app_role() in ('administrador', 'credito') or investor_id = public.current_investor_id());

create policy credit_documents_insert_sector on public.credit_documents
for insert to authenticated
with check (public.current_app_role() in ('administrador', 'credito'));

create policy credit_documents_update_sector on public.credit_documents
for update to authenticated
using (public.current_app_role() in ('administrador', 'credito'))
with check (public.current_app_role() in ('administrador', 'credito'));

create policy se091_select_scope on public.se091
for select to authenticated
using (public.current_app_role() in ('administrador', 'credito') or public.owns_property(property_id));

create policy se091_write_credit on public.se091
for insert to authenticated
with check (public.current_app_role() in ('administrador', 'credito'));

create policy se091_update_credit on public.se091
for update to authenticated
using (public.current_app_role() in ('administrador', 'credito'))
with check (public.current_app_role() in ('administrador', 'credito'));

create policy billing_steps_select_admin on public.billing_steps
for select to authenticated
using (public.is_admin());

create policy invoice_batches_select_admin on public.invoice_batches
for select to authenticated
using (public.is_admin());

create policy invoice_batches_insert_admin on public.invoice_batches
for insert to authenticated
with check (public.is_admin());

create policy invoice_items_select_admin on public.invoice_batch_items
for select to authenticated
using (public.is_admin());

create policy invoice_items_insert_admin on public.invoice_batch_items
for insert to authenticated
with check (public.is_admin());

create policy settings_select_staff on public.app_settings
for select to authenticated
using (public.current_access_level() in ('admin', 'setor'));

create policy settings_insert_admin on public.app_settings
for insert to authenticated
with check (public.is_admin());

create policy settings_update_admin on public.app_settings
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy audit_select_scope on public.audit_log
for select to authenticated
using (
  public.is_admin()
  or (public.current_app_role() = 'credito' and sector = 'credito')
  or (public.current_app_role() = 'flavia' and sector in ('geral', 'regularizacao'))
  or (public.current_app_role() = 'peterson' and sector = 'debitos')
);

create or replace function public.validate_se091()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.documentation_sent_at is not null then
    if not exists (
      select 1 from public.journey_steps
      where property_id = new.property_id and step_code = 'registro_concluido' and completed_at is not null
    ) then
      raise exception 'O registro precisa estar concluído antes do SE 091';
    end if;
    if exists (
      select 1 from public.registry_requirements
      where property_id = new.property_id and resolved_at is null
    ) then
      raise exception 'Há exigências de cartório pendentes';
    end if;
    if (select count(*) from public.documents where property_id = new.property_id and code in ('contrato_caixa_registrado', 'rgi_registrado') and checked_at is not null) <> 2 then
      raise exception 'Contrato CAIXA registrado e RGI registrado são obrigatórios';
    end if;
  end if;
  new.updated_by = auth.uid();
  return new;
end;
$$;

create trigger se091_validate_before_write
before insert or update on public.se091
for each row execute function public.validate_se091();

create or replace function public.set_journey_step(p_property_id uuid, p_step_code text, p_complete boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.journey_steps%rowtype;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;

  select * into target from public.journey_steps
  where property_id = p_property_id and step_code = p_step_code
  for update;
  if not found then raise exception 'Etapa não encontrada'; end if;
  if not public.has_sector_access(target.sector) then raise exception 'Perfil sem permissão para esta etapa'; end if;

  if p_complete then
    if target.position > 0 and not exists (
      select 1 from public.journey_steps
      where property_id = p_property_id and position = target.position - 1 and completed_at is not null
    ) then raise exception 'Conclua a etapa anterior primeiro'; end if;

    if p_step_code = 'lance_pago' and (
      select count(*) from public.documents
      where property_id = p_property_id
        and code in ('proposta_caixa', 'certidao_onus_rgi', 'boleto_lance', 'comprovante_pagamento')
        and checked_at is not null
    ) <> 4 then raise exception 'Complete os documentos iniciais antes do pagamento do lance'; end if;

    if p_step_code = 'registro_concluido' and exists (
      select 1 from public.registry_requirements where property_id = p_property_id and resolved_at is null
    ) then raise exception 'Resolva as exigências do cartório antes de concluir o registro'; end if;

    update public.journey_steps set completed_at = now(), completed_by = auth.uid()
    where id = target.id;
  else
    update public.journey_steps set completed_at = null, completed_by = null
    where property_id = p_property_id and position >= target.position;
    update public.billing_steps set completed_at = null, completed_by = null
    where property_id = p_property_id;
    update public.se091 set documentation_sent_at = null, guarantee_release_confirmed_at = null, updated_by = auth.uid()
    where property_id = p_property_id;
  end if;
end;
$$;

create or replace function public.set_billing_step(p_property_id uuid, p_step_code text, p_complete boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.billing_steps%rowtype;
begin
  if not public.is_admin() then raise exception 'Apenas o administrador pode alterar o faturamento'; end if;
  select * into target from public.billing_steps
  where property_id = p_property_id and step_code = p_step_code
  for update;
  if not found then raise exception 'Etapa de faturamento não encontrada'; end if;

  if p_complete then
    if p_step_code = 'nota_fiscal_emitida' then raise exception 'Registre a nota fiscal por um lote'; end if;
    if not exists (select 1 from public.journey_steps where property_id = p_property_id and step_code = 'registro_concluido' and completed_at is not null)
      or exists (select 1 from public.registry_requirements where property_id = p_property_id and resolved_at is null)
      or exists (select 1 from public.documents where property_id = p_property_id and required = true and checked_at is null)
    then raise exception 'Registro e documentos finais precisam estar concluídos'; end if;
    if target.position > 0 and not exists (
      select 1 from public.billing_steps where property_id = p_property_id and position = target.position - 1 and completed_at is not null
    ) then raise exception 'Conclua a etapa anterior do faturamento'; end if;
    update public.billing_steps set completed_at = now(), completed_by = auth.uid() where id = target.id;
  else
    update public.billing_steps set completed_at = null, completed_by = null
    where property_id = p_property_id and position >= target.position;
  end if;
end;
$$;

create or replace function public.create_invoice_batch(p_invoice_number text, p_property_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch_id uuid;
  v_property_id uuid;
  item_amount numeric(14,2);
  total numeric(14,2) := 0;
begin
  if not public.is_admin() then raise exception 'Apenas o administrador pode registrar notas fiscais'; end if;
  if coalesce(array_length(p_property_ids, 1), 0) = 0 then raise exception 'Selecione pelo menos um imóvel'; end if;
  if length(trim(p_invoice_number)) = 0 then raise exception 'Informe o número da nota fiscal'; end if;

  insert into public.invoice_batches(invoice_number, amount, created_by)
  values (trim(p_invoice_number), 0, auth.uid()) returning id into batch_id;

  foreach v_property_id in array p_property_ids loop
    if not exists (
      select 1 from public.billing_steps
      where billing_steps.property_id = v_property_id and step_code = 'ateste_autorizado' and completed_at is not null
    ) then raise exception 'Imóvel sem ateste autorizado: %', v_property_id; end if;
    if exists (
      select 1 from public.billing_steps
      where billing_steps.property_id = v_property_id and step_code = 'nota_fiscal_emitida' and completed_at is not null
    ) then raise exception 'Imóvel já faturado: %', v_property_id; end if;

    select round(sale_value * commission_rate / 100, 2) into item_amount
    from public.properties where id = v_property_id;
    if item_amount is null then raise exception 'Imóvel não encontrado: %', v_property_id; end if;

    insert into public.invoice_batch_items(batch_id, property_id, amount)
    values (batch_id, v_property_id, item_amount);
    update public.billing_steps set completed_at = now(), completed_by = auth.uid()
    where billing_steps.property_id = v_property_id and step_code = 'nota_fiscal_emitida';
    total := total + item_amount;
  end loop;

  update public.invoice_batches set amount = total where id = batch_id;
  return batch_id;
end;
$$;

revoke all on function public.set_journey_step(uuid, text, boolean) from public;
revoke all on function public.set_billing_step(uuid, text, boolean) from public;
revoke all on function public.create_invoice_batch(text, uuid[]) from public;
grant execute on function public.set_journey_step(uuid, text, boolean) to authenticated;
grant execute on function public.set_billing_step(uuid, text, boolean) to authenticated;
grant execute on function public.create_invoice_batch(text, uuid[]) to authenticated;
