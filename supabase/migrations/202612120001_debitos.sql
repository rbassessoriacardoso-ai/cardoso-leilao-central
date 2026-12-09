-- Fase 6: Débitos.
-- Todo imóvel negociado já nasce com IPTU e condomínio em triagem. Cada tratativa ganha status,
-- valor total com a parcela do investidor e a da CAIXA, contato de quem cobra e o envio à CAIXA.

alter table public.debts
  add column if not exists status text not null default 'triagem'
    check (status in ('triagem', 'aguardando_documentos', 'pronto_envio', 'enviado_caixa', 'concluido')),
  add column if not exists total_amount numeric(14,2) check (total_amount is null or total_amount >= 0),
  add column if not exists investor_share numeric(14,2) check (investor_share is null or investor_share >= 0),
  add column if not exists caixa_share numeric(14,2) check (caixa_share is null or caixa_share >= 0),
  add column if not exists reference_period text check (reference_period is null or length(reference_period) <= 60),
  add column if not exists contact_name text check (contact_name is null or length(contact_name) <= 120),
  add column if not exists contact_phone text check (contact_phone is null or length(contact_phone) <= 30),
  add column if not exists contact_email text check (contact_email is null or length(contact_email) <= 160),
  add column if not exists sent_at timestamptz,
  add column if not exists concluded_at timestamptz;

-- Tratativas que já estavam concluídas pela regra antiga continuam concluídas.
update public.debts set status = 'concluido', concluded_at = coalesce(concluded_at, updated_at)
where certificate_confirmed
  and (responsibility not in ('CAIXA', 'Compartilhada') or payment_confirmed)
  and status <> 'concluido';

-- O envio à CAIXA libera quando a etapa de compra termina (mesma regra da tela).
create or replace function public.debts_released(p_property_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.properties p
    join public.journey_steps j on j.property_id = p.id
    where p.id = p_property_id
      and j.completed_at is not null
      and j.step_code = case p.purchase_mode
        when 'À vista' then 'lance_pago'
        when 'FGTS' then 'minuta_assinada'
        else 'contrato_assinado' end
  );
$$;
revoke all on function public.debts_released(uuid) from public;
grant execute on function public.debts_released(uuid) to authenticated;

create or replace function public.guard_debt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.responsibility = 'CAIXA' and coalesce(new.investor_share, 0) > 0 then
    raise exception 'Débito só da CAIXA não tem parcela do investidor.';
  end if;
  if new.responsibility = 'Arrematante' and coalesce(new.caixa_share, 0) > 0 then
    raise exception 'Débito só do arrematante não tem parcela da CAIXA.';
  end if;
  if new.responsibility = 'Sem débitos' and coalesce(new.total_amount, 0) > 0 then
    raise exception 'Marcado como sem débitos, o valor total precisa ser zero.';
  end if;
  if new.total_amount is not null and new.investor_share is not null and new.caixa_share is not null
     and abs(new.total_amount - new.investor_share - new.caixa_share) > 0.01 then
    raise exception 'A parcela do investidor e a da CAIXA precisam somar o valor total.';
  end if;

  if new.status is distinct from old.status then
    if new.status <> 'triagem' and new.total_amount is null and new.responsibility <> 'Sem débitos' then
      raise exception 'Informe o valor total do débito antes de sair da triagem.';
    end if;
    if new.status in ('pronto_envio', 'enviado_caixa') and coalesce(new.caixa_share, 0) = 0 then
      raise exception 'Só vai para a CAIXA o débito que tem parcela da CAIXA.';
    end if;
    if new.status = 'enviado_caixa' then
      if old.status <> 'pronto_envio' then raise exception 'Marque o débito como pronto para envio antes de enviar.'; end if;
      if not public.debts_released(new.property_id) then
        raise exception 'O envio à CAIXA libera depois do pagamento do lance (à vista), do contrato assinado (financiado) ou da minuta assinada (FGTS).';
      end if;
      new.sent_at := coalesce(new.sent_at, now());
    end if;
    if new.status = 'concluido' then
      if not new.certificate_confirmed then raise exception 'Confirme a certidão antes de concluir a tratativa.'; end if;
      if coalesce(new.caixa_share, 0) > 0 and (new.sent_at is null or not new.payment_confirmed) then
        raise exception 'Com parcela da CAIXA, a tratativa só conclui depois do envio e do pagamento confirmado.';
      end if;
      new.concluded_at := now();
    else
      new.concluded_at := null;
    end if;
    if new.status in ('triagem', 'aguardando_documentos', 'pronto_envio') then
      new.sent_at := null;
    end if;
  end if;

  if new.payment_confirmed and not old.payment_confirmed and new.sent_at is null and coalesce(new.caixa_share, 0) > 0 then
    raise exception 'Envie o débito à CAIXA antes de confirmar o pagamento dela.';
  end if;

  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists debts_guard on public.debts;
create trigger debts_guard
before update on public.debts
for each row execute function public.guard_debt();
