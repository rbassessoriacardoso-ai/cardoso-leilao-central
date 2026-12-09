-- Fase 5: regularização documental e SE 091.
-- ITBI com guia e vencimento, escritura, entrada no registro com protocolo, exigências do
-- cartório com status e prazo, IPTU atualizado e arquivamento de RGI e IPTU. O SE 091 nasce
-- quando o registro do financiado é concluído.

-- 1. Campos da regularização no imóvel.
alter table public.properties
  add column if not exists itbi_value numeric(14,2) check (itbi_value is null or itbi_value >= 0),
  add column if not exists itbi_issued_at date,
  add column if not exists itbi_due_at date,
  add column if not exists itbi_paid_at date,
  add column if not exists escritura_signed_at date,
  add column if not exists registry_protocol text check (registry_protocol is null or length(registry_protocol) <= 60),
  add column if not exists registry_entered_at date,
  add column if not exists iptu_registration text check (iptu_registration is null or length(iptu_registration) <= 60);

create or replace function public.set_property_regularization(
  p_property_id uuid,
  p_itbi_value numeric, p_itbi_issued date, p_itbi_due date, p_itbi_paid date,
  p_escritura_at date, p_protocol text, p_entered_at date, p_iptu_registration text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Autenticação obrigatória'; end if;
  if public.current_app_role() not in ('administrador', 'flavia') then
    raise exception 'Perfil sem permissão para a regularização';
  end if;
  if p_itbi_due is not null and p_itbi_issued is not null and p_itbi_due < p_itbi_issued then
    raise exception 'O vencimento do ITBI não pode ser antes da emissão da guia.';
  end if;
  update public.properties set
    itbi_value = p_itbi_value, itbi_issued_at = p_itbi_issued, itbi_due_at = p_itbi_due, itbi_paid_at = p_itbi_paid,
    escritura_signed_at = p_escritura_at,
    registry_protocol = nullif(trim(coalesce(p_protocol, '')), ''),
    registry_entered_at = p_entered_at,
    iptu_registration = nullif(trim(coalesce(p_iptu_registration, '')), ''),
    updated_at = now()
  where id = p_property_id;
  if not found then raise exception 'Imóvel não encontrado'; end if;
end;
$$;
revoke all on function public.set_property_regularization(uuid, numeric, date, date, date, date, text, date, text) from public;
grant execute on function public.set_property_regularization(uuid, numeric, date, date, date, date, text, date, text) to authenticated;

-- 2. Exigências do cartório com status e prazo. resolved_at continua valendo e fica em sintonia.
alter table public.registry_requirements
  add column if not exists status text not null default 'aberta' check (status in ('aberta', 'em_cumprimento', 'cumprida')),
  add column if not exists due_at date,
  add column if not exists notes text check (notes is null or length(notes) <= 1000);

update public.registry_requirements set status = 'cumprida' where resolved_at is not null and status <> 'cumprida';

create or replace function public.sync_requirement_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Quem só mexe em resolved_at (telas antigas) continua funcionando.
  if tg_op = 'UPDATE' and new.resolved_at is distinct from old.resolved_at and new.status = old.status then
    new.status := case when new.resolved_at is null then 'aberta' else 'cumprida' end;
  end if;
  if new.status = 'cumprida' then
    new.resolved_at := coalesce(new.resolved_at, now());
    new.resolved_by := coalesce(new.resolved_by, auth.uid());
  else
    new.resolved_at := null;
    new.resolved_by := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists registry_requirements_sync_status on public.registry_requirements;
create trigger registry_requirements_sync_status
before insert or update on public.registry_requirements
for each row execute function public.sync_requirement_status();

-- 3. Jornadas: todas terminam com o IPTU atualizado e arquivado.
create or replace function public.journey_template(p_mode public.purchase_mode)
returns table(step_code text, label text, step_position integer, sector public.sector_code)
language sql
immutable
set search_path = ''
as $$
  select t.step_code, t.label, t.step_position, t.sector::public.sector_code from (values
    ('À vista', 'proposta_feita', 'Proposta feita', 0, 'geral'),
    ('À vista', 'lance_pago', 'Boleto pago', 1, 'geral'),
    ('À vista', 'itbi', 'ITBI pago', 2, 'regularizacao'),
    ('À vista', 'escritura', 'Escritura assinada', 3, 'regularizacao'),
    ('À vista', 'entrada_registro', 'Entrada no registro', 4, 'regularizacao'),
    ('À vista', 'registro_concluido', 'Registro concluído e RGI arquivado', 5, 'regularizacao'),
    ('À vista', 'iptu_atualizado', 'IPTU atualizado e arquivado', 6, 'regularizacao'),
    ('Financiado', 'proposta_feita', 'Proposta feita', 0, 'geral'),
    ('Financiado', 'lance_pago', 'Boleto inicial (5%) pago', 1, 'geral'),
    ('Financiado', 'formularios_assinados', 'Formulários CAIXA gerados e assinados', 2, 'credito'),
    ('Financiado', 'envio_documentos', 'Envio de documentos', 3, 'credito'),
    ('Financiado', 'conformidade_caixa', 'Conformidade CAIXA', 4, 'credito'),
    ('Financiado', 'contrato_gerado', 'Contrato gerado', 5, 'credito'),
    ('Financiado', 'contrato_assinado', 'Contrato assinado', 6, 'credito'),
    ('Financiado', 'itbi', 'ITBI pago', 7, 'regularizacao'),
    ('Financiado', 'entrada_registro', 'Entrada do contrato no registro', 8, 'regularizacao'),
    ('Financiado', 'registro_concluido', 'Registro concluído e RGI arquivado', 9, 'regularizacao'),
    ('Financiado', 'iptu_atualizado', 'IPTU atualizado e arquivado', 10, 'regularizacao'),
    ('FGTS', 'proposta_feita', 'Proposta feita', 0, 'geral'),
    ('FGTS', 'lance_pago', 'Boleto de 5% ou recursos próprios pago', 1, 'geral'),
    ('FGTS', 'fgts_controle', 'Controle do FGTS', 2, 'credito'),
    ('FGTS', 'minuta_gerada', 'Minuta CAIXA gerada', 3, 'credito'),
    ('FGTS', 'minuta_assinada', 'Minuta CAIXA assinada', 4, 'credito'),
    ('FGTS', 'itbi', 'ITBI pago', 5, 'regularizacao'),
    ('FGTS', 'escritura', 'Escritura assinada', 6, 'regularizacao'),
    ('FGTS', 'entrada_registro', 'Entrada no registro', 7, 'regularizacao'),
    ('FGTS', 'registro_concluido', 'Registro concluído e RGI arquivado', 8, 'regularizacao'),
    ('FGTS', 'iptu_atualizado', 'IPTU atualizado e arquivado', 9, 'regularizacao')
  ) as t(mode, step_code, label, step_position, sector)
  where t.mode = p_mode::text;
$$;

do $$
declare
  item record;
begin
  for item in select id from public.properties loop
    perform public.sync_property_journey(item.id);
  end loop;
end;
$$;

-- 4. O SE 091 deixa de nascer com o imóvel. Ele nasce na conclusão do registro do financiado.
-- Linhas antigas ainda vazias de imóveis sem registro são removidas.
delete from public.se091 s
where s.documentation_sent_at is null
  and not exists (
    select 1 from public.journey_steps j
    where j.property_id = s.property_id and j.step_code = 'registro_concluido' and j.completed_at is not null
  );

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

-- 5. Regras das etapas da regularização.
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

    if p_step_code = 'itbi' and prop.itbi_paid_at is null then
      raise exception 'Registre a data de pagamento do ITBI antes de concluir esta etapa.';
    end if;

    if p_step_code = 'escritura' and prop.escritura_signed_at is null then
      raise exception 'Registre a data da escritura antes de concluir esta etapa.';
    end if;

    if p_step_code = 'entrada_registro' and (prop.registry_protocol is null or prop.registry_entered_at is null) then
      raise exception 'Informe o protocolo e a data de entrada no cartório.';
    end if;

    if p_step_code = 'registro_concluido' and exists (
      select 1 from public.registry_requirements where property_id = p_property_id and status <> 'cumprida'
    ) then raise exception 'Resolva as exigências do cartório antes de concluir o registro'; end if;

    if p_step_code = 'registro_concluido' and not exists (
      select 1 from public.attachments where property_id = p_property_id and kind = 'rgi'
    ) then raise exception 'Arquive o RGI (matrícula atualizada) nos arquivos do imóvel antes de concluir o registro.'; end if;

    if p_step_code = 'iptu_atualizado' and not exists (
      select 1 from public.attachments where property_id = p_property_id and kind = 'iptu'
    ) then raise exception 'Arquive o IPTU em nome do comprador nos arquivos do imóvel antes de concluir.'; end if;

    update public.journey_steps set completed_at = now(), completed_by = auth.uid()
    where id = target.id;

    -- Automações: registro marca RGI (e o contrato no financiado) e abre o SE 091; IPTU marca o IPTU.
    if p_step_code = 'registro_concluido' then
      update public.documents set checked_at = coalesce(checked_at, now()), checked_by = coalesce(checked_by, auth.uid())
      where property_id = p_property_id
        and (code = 'rgi_registrado' or (code = 'contrato_caixa_registrado' and prop.purchase_mode = 'Financiado'));
      if prop.purchase_mode = 'Financiado' then
        insert into public.se091(property_id) values (p_property_id) on conflict (property_id) do nothing;
      end if;
    elsif p_step_code = 'iptu_atualizado' then
      update public.documents set checked_at = coalesce(checked_at, now()), checked_by = coalesce(checked_by, auth.uid())
      where property_id = p_property_id and code = 'iptu_atualizado';
    end if;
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
