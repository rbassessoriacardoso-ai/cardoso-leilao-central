-- Fase 7: Financeiro (só administrador).
-- Apto a faturar só depois do RGI e do IPTU arquivados (fim da jornada); recebimento com valor e data.

alter table public.properties
  add column if not exists commission_received_value numeric(14,2) check (commission_received_value is null or commission_received_value >= 0),
  add column if not exists commission_received_at date;

-- Mesma regra da tela: jornada concluída até o IPTU, sem exigência aberta e documentos obrigatórios conferidos.
create or replace function public.billing_ready(p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1 from public.journey_steps
      where property_id = p_property_id and step_code = 'registro_concluido' and completed_at is not null)
    and exists (
      select 1 from public.journey_steps
      where property_id = p_property_id and step_code = 'iptu_atualizado' and completed_at is not null)
    and not exists (
      select 1 from public.registry_requirements where property_id = p_property_id and resolved_at is null)
    and not exists (
      select 1 from public.documents where property_id = p_property_id and required = true and checked_at is null);
$$;
revoke all on function public.billing_ready(uuid) from public;
grant execute on function public.billing_ready(uuid) to authenticated;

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
    if p_step_code = 'comissao_recebida' then raise exception 'Registre o recebimento com valor e data'; end if;
    if not public.billing_ready(p_property_id) then
      raise exception 'O imóvel só fica apto a faturar com o registro concluído e o RGI e o IPTU arquivados.';
    end if;
    if target.position > 0 and not exists (
      select 1 from public.billing_steps where property_id = p_property_id and position = target.position - 1 and completed_at is not null
    ) then raise exception 'Conclua a etapa anterior do faturamento'; end if;
    update public.billing_steps set completed_at = now(), completed_by = auth.uid() where id = target.id;
  else
    update public.billing_steps set completed_at = null, completed_by = null
    where property_id = p_property_id and position >= target.position;
    update public.properties set commission_received_value = null, commission_received_at = null
    where id = p_property_id;
  end if;
end;
$$;

create or replace function public.register_commission_receipt(p_property_id uuid, p_value numeric, p_received_at date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Apenas o administrador pode registrar recebimentos'; end if;
  if p_value is null or p_value <= 0 then raise exception 'Informe o valor recebido.'; end if;
  if p_received_at is null then raise exception 'Informe a data do recebimento.'; end if;
  if not exists (
    select 1 from public.billing_steps
    where property_id = p_property_id and step_code = 'nota_fiscal_enviada' and completed_at is not null
  ) then raise exception 'Envie a nota fiscal antes de registrar o recebimento.'; end if;
  update public.properties set commission_received_value = p_value, commission_received_at = p_received_at, updated_at = now()
  where id = p_property_id;
  update public.billing_steps set completed_at = now(), completed_by = auth.uid()
  where property_id = p_property_id and step_code = 'comissao_recebida';
end;
$$;
revoke all on function public.register_commission_receipt(uuid, numeric, date) from public;
grant execute on function public.register_commission_receipt(uuid, numeric, date) to authenticated;
