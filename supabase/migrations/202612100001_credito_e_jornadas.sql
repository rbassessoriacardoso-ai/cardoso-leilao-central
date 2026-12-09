-- Fase 4: crédito ligado à pessoa, com validade; crédito obrigatório antes da proposta no
-- financiado; boleto inicial com controle; jornadas revistas (formulários no financiado,
-- controle do FGTS e minuta CAIXA no FGTS).

-- 1. Status de crédito da especificação. 'Coleta' passa a se chamar 'Aguardando documentos'.
alter type public.credit_status rename value 'Coleta' to 'Aguardando documentos';
alter type public.credit_status add value if not exists 'Solicitado' before 'Aguardando documentos';
alter type public.credit_status add value if not exists 'Documentos recebidos' after 'Aguardando documentos';
alter type public.credit_status add value if not exists 'Com pendências' after 'Em análise';

-- Carta de crédito entra como anexo da pessoa.
alter type public.attachment_kind add value if not exists 'carta_credito' after 'certidao_estado_civil';

alter table public.credit_cases
  add column requested_amount numeric(14,2) check (requested_amount is null or requested_amount >= 0),
  add column approved_at date,
  add column rejection_reason text check (rejection_reason is null or length(rejection_reason) <= 500),
  add column notes text check (notes is null or length(notes) <= 2000),
  add column analyst_id uuid references auth.users(id) on delete set null;

-- Aprovado exige valor e validade; Reprovado exige motivo. A data da aprovação é gravada sozinha.
create or replace function public.guard_credit_case()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status::text = 'Aprovado' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    if coalesce(new.approved_limit, 0) <= 0 then raise exception 'Informe o valor aprovado antes de aprovar o crédito.'; end if;
    if new.validity is null then raise exception 'Informe a validade da aprovação.'; end if;
    new.approved_at := coalesce(new.approved_at, current_date);
  end if;
  if new.status::text = 'Reprovado' and (tg_op = 'INSERT' or old.status is distinct from new.status)
     and coalesce(trim(new.rejection_reason), '') = '' then
    raise exception 'Informe o motivo da reprovação.';
  end if;
  if new.status::text <> 'Aprovado' then new.approved_at := null; end if;
  if tg_op = 'UPDATE' and old.status is distinct from new.status then new.analyst_id := coalesce(auth.uid(), new.analyst_id); end if;
  return new;
end;
$$;

create trigger credit_cases_guard
before insert or update on public.credit_cases
for each row execute function public.guard_credit_case();

create or replace function public.credit_is_valid(p_investor_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.credit_cases c
    where c.investor_id = p_investor_id and c.status::text = 'Aprovado'
      and (c.validity is null or c.validity >= (now() at time zone 'America/Sao_Paulo')::date)
  );
$$;
revoke all on function public.credit_is_valid(uuid) from public;
grant execute on function public.credit_is_valid(uuid) to authenticated;

-- 2. Imóvel: financiado só com crédito aprovado e válido; modalidade não muda depois de criada.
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
  if tg_op = 'UPDATE' and new.purchase_mode is distinct from old.purchase_mode then
    raise exception 'A modalidade não pode ser trocada depois do cadastro. Cadastre o imóvel de novo com a modalidade certa.';
  end if;
  if tg_op = 'INSERT' and new.purchase_mode = 'Financiado' and not public.credit_is_valid(new.investor_id) then
    raise exception 'Financiado exige crédito aprovado e dentro da validade antes da proposta.';
  end if;
  return new;
end;
$$;

drop trigger if exists properties_guard_investor on public.properties;
create trigger properties_guard_investor
before insert or update of investor_id, purchase_mode on public.properties
for each row execute function public.guard_property_investor();

-- 3. Boleto inicial (proposta): valor, emissão, vencimento e pagamento. O comprovante é um anexo.
alter table public.properties
  add column boleto_value numeric(14,2) check (boleto_value is null or boleto_value > 0),
  add column boleto_issued_at date,
  add column boleto_due_at date,
  add column boleto_paid_at date,
  add column fgts_value numeric(14,2) check (fgts_value is null or fgts_value >= 0),
  add column own_funds_value numeric(14,2) check (own_funds_value is null or own_funds_value >= 0);

create or replace function public.set_property_payment(
  p_property_id uuid, p_boleto_value numeric, p_issued date, p_due date, p_paid date,
  p_fgts_value numeric default null, p_own_funds numeric default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if public.current_app_role() not in ('administrador', 'credito', 'flavia') then
    raise exception 'Perfil sem permissão para o boleto';
  end if;
  if p_due is not null and p_issued is not null and p_due < p_issued then
    raise exception 'O vencimento não pode ser antes da emissão.';
  end if;
  update public.properties set
    boleto_value = p_boleto_value, boleto_issued_at = p_issued, boleto_due_at = p_due, boleto_paid_at = p_paid,
    fgts_value = p_fgts_value, own_funds_value = p_own_funds, updated_at = now()
  where id = p_property_id;
  if not found then raise exception 'Imóvel não encontrado'; end if;
end;
$$;
revoke all on function public.set_property_payment(uuid, numeric, date, date, date, numeric, numeric) from public;
grant execute on function public.set_property_payment(uuid, numeric, date, date, date, numeric, numeric) to authenticated;

-- 4. Jornadas. Um único modelo serve para criar imóveis novos e ajustar os existentes.
create or replace function public.journey_template(p_mode public.purchase_mode)
returns table(step_code text, label text, step_position integer, sector public.sector_code)
language sql
immutable
set search_path = ''
as $$
  select t.step_code, t.label, t.step_position, t.sector::public.sector_code from (values
    ('À vista', 'proposta_feita', 'Proposta feita', 0, 'geral'),
    ('À vista', 'lance_pago', 'Boleto pago', 1, 'geral'),
    ('À vista', 'itbi', 'ITBI', 2, 'regularizacao'),
    ('À vista', 'escritura', 'Escritura', 3, 'regularizacao'),
    ('À vista', 'entrada_registro', 'Entrada no registro', 4, 'regularizacao'),
    ('À vista', 'registro_concluido', 'Registro concluído', 5, 'regularizacao'),
    ('Financiado', 'proposta_feita', 'Proposta feita', 0, 'geral'),
    ('Financiado', 'lance_pago', 'Boleto inicial (5%) pago', 1, 'geral'),
    ('Financiado', 'formularios_assinados', 'Formulários CAIXA gerados e assinados', 2, 'credito'),
    ('Financiado', 'envio_documentos', 'Envio de documentos', 3, 'credito'),
    ('Financiado', 'conformidade_caixa', 'Conformidade CAIXA', 4, 'credito'),
    ('Financiado', 'contrato_gerado', 'Contrato gerado', 5, 'credito'),
    ('Financiado', 'contrato_assinado', 'Contrato assinado', 6, 'credito'),
    ('Financiado', 'itbi', 'ITBI', 7, 'regularizacao'),
    ('Financiado', 'entrada_registro', 'Entrada do contrato no registro', 8, 'regularizacao'),
    ('Financiado', 'registro_concluido', 'Registro concluído', 9, 'regularizacao'),
    ('FGTS', 'proposta_feita', 'Proposta feita', 0, 'geral'),
    ('FGTS', 'lance_pago', 'Boleto de 5% ou recursos próprios pago', 1, 'geral'),
    ('FGTS', 'fgts_controle', 'Controle do FGTS', 2, 'credito'),
    ('FGTS', 'minuta_gerada', 'Minuta CAIXA gerada', 3, 'credito'),
    ('FGTS', 'minuta_assinada', 'Minuta CAIXA assinada', 4, 'credito'),
    ('FGTS', 'itbi', 'ITBI', 5, 'regularizacao'),
    ('FGTS', 'escritura', 'Escritura', 6, 'regularizacao'),
    ('FGTS', 'entrada_registro', 'Entrada no registro', 7, 'regularizacao'),
    ('FGTS', 'registro_concluido', 'Registro concluído', 8, 'regularizacao')
  ) as t(mode, step_code, label, step_position, sector)
  where t.mode = p_mode::text;
$$;

create or replace function public.sync_property_journey(p_property_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mode public.purchase_mode;
begin
  select purchase_mode into mode from public.properties where id = p_property_id;
  delete from public.journey_steps j
  where j.property_id = p_property_id
    and j.step_code not in (select t.step_code from public.journey_template(mode) t);
  -- Posições temporárias (+1000) evitam conflito com a restrição (imóvel, posição) durante a troca.
  update public.journey_steps set position = position + 1000 where property_id = p_property_id;
  insert into public.journey_steps(property_id, step_code, label, position, sector)
  select p_property_id, t.step_code, t.label, t.step_position, t.sector from public.journey_template(mode) t
  on conflict (property_id, step_code) do update set label = excluded.label, position = excluded.position, sector = excluded.sector;
end;
$$;
revoke all on function public.sync_property_journey(uuid) from public;

create or replace function public.seed_property_workflow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.sync_property_journey(new.id);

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

-- Ajusta as jornadas dos imóveis que já existem (homologação só tem dados de teste).
do $$
declare
  item record;
begin
  for item in select id from public.properties loop
    perform public.sync_property_journey(item.id);
  end loop;
end;
$$;

-- 5. Regras novas ao concluir etapas: proposta do financiado com crédito válido; boleto pago
-- exige a data de pagamento registrada.
create or replace function public.set_journey_step(p_property_id uuid, p_step_code text, p_complete boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.journey_steps%rowtype;
  prop public.properties%rowtype;
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;

  select * into target from public.journey_steps
  where property_id = p_property_id and step_code = p_step_code
  for update;
  if not found then raise exception 'Etapa não encontrada'; end if;
  if not public.has_sector_access(target.sector) then raise exception 'Perfil sem permissão para esta etapa'; end if;
  select * into prop from public.properties where id = p_property_id;

  if p_complete then
    if target.position > 0 and not exists (
      select 1 from public.journey_steps
      where property_id = p_property_id and position = target.position - 1 and completed_at is not null
    ) then raise exception 'Conclua a etapa anterior primeiro'; end if;

    if p_step_code = 'proposta_feita' and prop.purchase_mode = 'Financiado' and not public.credit_is_valid(prop.investor_id) then
      raise exception 'O crédito deste cliente não está aprovado ou venceu. Renove a aprovação antes da proposta.';
    end if;

    if p_step_code = 'lance_pago' and prop.boleto_paid_at is null then
      raise exception 'Registre a data de pagamento do boleto antes de concluir esta etapa.';
    end if;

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
