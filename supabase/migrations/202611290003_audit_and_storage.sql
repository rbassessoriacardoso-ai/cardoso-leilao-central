-- Histórico imutável e bucket privado preparado para uma fase posterior de anexação.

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
  -- Não duplicar identificadores pessoais e caminhos de arquivos no histórico.
  old_payload := old_payload - array['email', 'phone', 'pis', 'storage_path', 'metadata'];
  new_payload := new_payload - array['email', 'phone', 'pis', 'storage_path', 'metadata'];
  record_key := coalesce(payload ->> 'id', payload ->> 'property_id', payload ->> 'investor_id', payload ->> 'key', 'desconhecido');

  if tg_table_name = 'investors' then
    target_sector := 'credito'; target_investor := (payload ->> 'id')::uuid; summary_text := payload ->> 'display_name';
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

do $$
declare
  target text;
begin
  foreach target in array array[
    'investors', 'properties', 'journey_steps', 'documents', 'registry_requirements',
    'debts', 'credit_cases', 'credit_documents', 'se091', 'billing_steps',
    'invoice_batches', 'invoice_batch_items', 'app_settings'
  ] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', target, target);
  end loop;
end;
$$;

revoke insert, update, delete on public.audit_log from authenticated, anon;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'cardoso-private-documents',
  'cardoso-private-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.storage_path_uuid(path text, segment_index integer)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  segment text;
begin
  segment := (storage.foldername(path))[segment_index];
  if segment is null or segment !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then return null; end if;
  return segment::uuid;
exception when others then
  return null;
end;
$$;

create policy cardoso_storage_select on storage.objects
for select to authenticated
using (
  bucket_id = 'cardoso-private-documents'
  and (
    public.is_admin()
    or ((storage.foldername(name))[1] = 'properties' and (public.current_app_role() = 'flavia' or public.owns_property(public.storage_path_uuid(name, 2))))
    or ((storage.foldername(name))[1] = 'credit' and (public.current_app_role() = 'credito' or public.storage_path_uuid(name, 2) = public.current_investor_id()))
  )
);

create policy cardoso_storage_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'cardoso-private-documents'
  and (
    public.is_admin()
    or ((storage.foldername(name))[1] = 'properties' and public.current_app_role() = 'flavia')
    or ((storage.foldername(name))[1] = 'credit' and public.current_app_role() = 'credito')
  )
);

create policy cardoso_storage_update on storage.objects
for update to authenticated
using (
  bucket_id = 'cardoso-private-documents'
  and (
    public.is_admin()
    or ((storage.foldername(name))[1] = 'properties' and public.current_app_role() = 'flavia')
    or ((storage.foldername(name))[1] = 'credit' and public.current_app_role() = 'credito')
  )
)
with check (
  bucket_id = 'cardoso-private-documents'
  and (
    public.is_admin()
    or ((storage.foldername(name))[1] = 'properties' and public.current_app_role() = 'flavia')
    or ((storage.foldername(name))[1] = 'credit' and public.current_app_role() = 'credito')
  )
);
