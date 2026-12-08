-- Fase 3: anexos privados por pessoa e imóvel, com leitura por IA e conferência humana.
-- Os arquivos ficam no bucket privado cardoso-private-documents, na pasta people/<investor_id>/.
-- A leitura por IA roda só na Edge Function document-read (chave da API nunca vai ao navegador).
-- Nada lido pela IA é gravado na ficha sem alguém da equipe conferir e aplicar.

-- Campos novos da ficha, que a IA pode sugerir a partir dos documentos.
alter table public.investors
  add column birth_date date,
  add column rg_number text check (rg_number is null or length(rg_number) <= 30),
  add column address text check (address is null or length(address) <= 200),
  add column cep text check (cep is null or cep ~ '^[0-9]{8}$');

create type public.attachment_kind as enum (
  'documento_foto', 'comprovante_residencia', 'comprovante_renda', 'declaracao_ir',
  'certidao_estado_civil', 'proposta', 'boleto', 'rgi', 'iptu', 'outro'
);

create type public.ai_read_status as enum ('pendente', 'lendo', 'lido', 'erro', 'indisponivel', 'conferido', 'descartado');

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  investor_id uuid not null references public.investors(id) on delete cascade,
  property_id uuid references public.properties(id) on delete cascade,
  kind public.attachment_kind not null,
  file_name text not null check (length(trim(file_name)) between 1 and 200),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  storage_path text not null unique,
  uploaded_by uuid not null default auth.uid() references auth.users(id) on delete set null,
  uploaded_by_name text,
  uploaded_by_client boolean not null default false,
  ai_status public.ai_read_status not null default 'pendente',
  ai_extracted jsonb,
  ai_error text,
  ai_read_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (storage_path like 'people/' || investor_id::text || '/%'),
  check (kind not in ('proposta', 'boleto', 'rgi', 'iptu') or property_id is not null)
);

create index attachments_investor_idx on public.attachments(investor_id, created_at desc);
create index attachments_property_idx on public.attachments(property_id) where property_id is not null;

alter table public.attachments enable row level security;

-- Quem vê cada anexo:
-- Administrador e Crédito: todos. Regularização: todos os de clientes negociados.
-- Débitos: só proposta e boleto. Investidor: os dele.
create or replace function public.can_read_attachment(p_investor_id uuid, p_kind public.attachment_kind)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.current_app_role() in ('administrador', 'credito') then true
    when public.current_app_role() = 'flavia' then exists (
      select 1 from public.investors i where i.id = p_investor_id and i.crm_stage = 'Negociado')
    when public.current_app_role() = 'peterson' then p_kind in ('proposta', 'boleto') and exists (
      select 1 from public.investors i where i.id = p_investor_id and i.crm_stage = 'Negociado')
    when public.current_app_role() = 'investidor' then p_investor_id = public.current_investor_id()
    else false
  end;
$$;

-- Quem envia: Administrador e Crédito qualquer tipo; Regularização os documentos do imóvel;
-- o investidor só os pessoais, na própria ficha.
create or replace function public.can_upload_attachment(p_investor_id uuid, p_kind public.attachment_kind)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.current_app_role() in ('administrador', 'credito') then exists (
      select 1 from public.investors i where i.id = p_investor_id)
    when public.current_app_role() = 'flavia' then p_kind in ('rgi', 'iptu', 'outro') and exists (
      select 1 from public.investors i where i.id = p_investor_id and i.crm_stage = 'Negociado')
    when public.current_app_role() = 'investidor' then p_investor_id = public.current_investor_id()
      and p_kind in ('documento_foto', 'comprovante_residencia', 'comprovante_renda', 'declaracao_ir', 'certidao_estado_civil')
    else false
  end;
$$;

revoke all on function public.can_read_attachment(uuid, public.attachment_kind) from public;
revoke all on function public.can_upload_attachment(uuid, public.attachment_kind) from public;
grant execute on function public.can_read_attachment(uuid, public.attachment_kind), public.can_upload_attachment(uuid, public.attachment_kind) to authenticated;

create policy attachments_select_scope on public.attachments
for select to authenticated
using (public.can_read_attachment(investor_id, kind));

create policy attachments_insert_scope on public.attachments
for insert to authenticated
with check (
  public.can_upload_attachment(investor_id, kind)
  and uploaded_by = auth.uid()
  and ai_status = 'pendente' and ai_extracted is null and reviewed_at is null
  and (property_id is null or exists (select 1 from public.properties p where p.id = property_id and p.investor_id = attachments.investor_id))
);

-- A equipe só marca a conferência (conferido/descartado). O resultado da IA é gravado
-- pela Edge Function com a chave de serviço, que não passa por RLS.
create policy attachments_update_review on public.attachments
for update to authenticated
using (public.current_app_role() in ('administrador', 'credito'))
with check (public.current_app_role() in ('administrador', 'credito'));

create policy attachments_delete_admin on public.attachments
for delete to authenticated
using (public.is_admin());

create or replace function public.guard_attachment_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if new.investor_id <> old.investor_id or new.property_id is distinct from old.property_id
       or new.kind <> old.kind or new.storage_path <> old.storage_path or new.file_name <> old.file_name
       or new.mime_type <> old.mime_type or new.size_bytes <> old.size_bytes
       or new.uploaded_by is distinct from old.uploaded_by or new.ai_extracted is distinct from old.ai_extracted
       or new.ai_error is distinct from old.ai_error or new.ai_read_at is distinct from old.ai_read_at then
      raise exception 'Só a conferência do anexo pode ser alterada.';
    end if;
    if new.ai_status is distinct from old.ai_status and new.ai_status not in ('conferido', 'descartado') then
      raise exception 'Status de leitura inválido.';
    end if;
    if new.ai_status in ('conferido', 'descartado') and new.ai_status is distinct from old.ai_status then
      new.reviewed_at := now();
      new.reviewed_by := auth.uid();
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger attachments_guard_update
before update on public.attachments
for each row execute function public.guard_attachment_update();

create or replace function public.fill_attachment_uploader()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select display_name, app_role = 'investidor' into new.uploaded_by_name, new.uploaded_by_client
  from public.profiles where user_id = auth.uid();
  new.uploaded_by_client := coalesce(new.uploaded_by_client, false);
  return new;
end;
$$;

create trigger attachments_fill_uploader
before insert on public.attachments
for each row execute function public.fill_attachment_uploader();

grant select, insert, update, delete on public.attachments to authenticated;

-- Arquivos da pasta people/<investor_id>/: leitura só para quem pode ver o registro do anexo;
-- envio só para quem pode anexar algum tipo de documento àquela pessoa.
create policy cardoso_storage_people_select on storage.objects
for select to authenticated
using (
  bucket_id = 'cardoso-private-documents'
  and (storage.foldername(name))[1] = 'people'
  and exists (select 1 from public.attachments a where a.storage_path = name)
);

create policy cardoso_storage_people_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'cardoso-private-documents'
  and (storage.foldername(name))[1] = 'people'
  and (
    public.current_app_role() in ('administrador', 'credito', 'flavia')
    or public.storage_path_uuid(name, 2) = public.current_investor_id()
  )
  and (public.current_app_role() <> 'flavia' or exists (
    select 1 from public.investors i where i.id = public.storage_path_uuid(name, 2) and i.crm_stage = 'Negociado'))
);

create policy cardoso_storage_people_delete on storage.objects
for delete to authenticated
using (bucket_id = 'cardoso-private-documents' and (storage.foldername(name))[1] = 'people' and public.is_admin());

-- Histórico: anexos entram sem nome de arquivo nem dados lidos; novos campos pessoais ficam fora.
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
  old_payload := old_payload - array['email', 'phone', 'mobile', 'cpf', 'pis', 'notes', 'storage_path', 'metadata', 'rg_number', 'birth_date', 'address', 'cep', 'file_name', 'ai_extracted', 'ai_error'];
  new_payload := new_payload - array['email', 'phone', 'mobile', 'cpf', 'pis', 'notes', 'storage_path', 'metadata', 'rg_number', 'birth_date', 'address', 'cep', 'file_name', 'ai_extracted', 'ai_error'];
  record_key := coalesce(payload ->> 'id', payload ->> 'property_id', payload ->> 'investor_id', payload ->> 'key', 'desconhecido');

  if tg_table_name = 'investors' then
    -- Mantido no setor de crédito para que leads não apareçam no histórico de Regularização.
    target_sector := 'credito'; target_investor := (payload ->> 'id')::uuid;
    summary_text := (payload ->> 'display_name') || ' · ' || (payload ->> 'crm_stage');
  elsif tg_table_name = 'attachments' then
    target_investor := (payload ->> 'investor_id')::uuid; target_property := (payload ->> 'property_id')::uuid;
    target_sector := case when payload ->> 'kind' in ('proposta', 'boleto') then 'geral' when payload ->> 'kind' in ('rgi', 'iptu') then 'regularizacao' else 'credito' end::public.sector_code;
    summary_text := 'Documento ' || replace(payload ->> 'kind', '_', ' ') || ' · ' || (payload ->> 'ai_status');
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

create trigger attachments_audit after insert or update or delete on public.attachments for each row execute function public.audit_row_change();
