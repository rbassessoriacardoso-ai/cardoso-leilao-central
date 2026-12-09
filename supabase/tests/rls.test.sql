begin;
select plan(52);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000001', 'admin@test.invalid', '{}'),
  ('00000000-0000-4000-8000-000000000002', 'credit@test.invalid', '{}'),
  ('00000000-0000-4000-8000-000000000003', 'flavia@test.invalid', '{}'),
  ('00000000-0000-4000-8000-000000000004', 'peterson@test.invalid', '{}'),
  ('00000000-0000-4000-8000-000000000005', 'investor@test.invalid', '{}');

insert into public.investors (id, display_name, external_ref, crm_stage, cpf) values
  ('10000000-0000-4000-8000-000000000001', 'Investidor Teste A', 'TEST-A', 'Negociado', '11122233396'),
  ('10000000-0000-4000-8000-000000000002', 'Investidor Teste B', 'TEST-B', 'Negociado', '22233344405'),
  ('10000000-0000-4000-8000-000000000003', 'Lead Teste C', null, 'Novo', null);

insert into public.profiles (user_id, display_name, access_level, app_role, investor_id) values
  ('00000000-0000-4000-8000-000000000001', 'Admin Teste', 'admin', 'administrador', null),
  ('00000000-0000-4000-8000-000000000002', 'Crédito Teste', 'setor', 'credito', null),
  ('00000000-0000-4000-8000-000000000003', 'Flávia Teste', 'setor', 'flavia', null),
  ('00000000-0000-4000-8000-000000000004', 'Peterson Teste', 'setor', 'peterson', null),
  ('00000000-0000-4000-8000-000000000005', 'Investidor Teste A', 'investidor', 'investidor', '10000000-0000-4000-8000-000000000001');

update public.credit_cases set status = 'Aprovado', approved_limit = 150000, validity = current_date + 90
where investor_id = '10000000-0000-4000-8000-000000000001';

insert into public.properties (id, investor_id, name, purchase_mode, sale_value, created_by) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Imóvel A', 'Financiado', 100000, null),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Imóvel B', 'À vista', 120000, null);

select ok((select relrowsecurity from pg_class where oid = 'public.properties'::regclass), 'RLS ativa em properties');
select ok((select relrowsecurity from pg_class where oid = 'public.login_identifiers'::regclass), 'RLS ativa em login_identifiers');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
select is((select count(*) from public.properties), 1::bigint, 'investidor enxerga apenas o próprio imóvel');
select is((select count(*) from public.billing_steps), 0::bigint, 'investidor não enxerga faturamento interno');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
select is((select count(*) from public.properties), 2::bigint, 'Peterson enxerga imóveis operacionais');
select is((select count(*) from public.debts), 4::bigint, 'Peterson enxerga débitos');
select is((select count(*) from public.credit_cases), 0::bigint, 'Peterson não enxerga dossiês de crédito');
select is((select count(*) from public.investors), 2::bigint, 'Peterson não enxerga leads do CRM');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*) from public.credit_cases), 2::bigint, 'Crédito enxerga dossiês de crédito');
select is((select count(*) from public.debts), 0::bigint, 'Crédito não enxerga débitos');
select is((select count(*) from public.documents), 3::bigint, 'Crédito lê somente os documentos necessários ao SE 091');
select is((select count(*) from public.investors), 3::bigint, 'Crédito enxerga leads para análise antes da compra');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((select count(*) from public.billing_steps), 12::bigint, 'Administrador enxerga faturamento completo');
reset role;

select throws_ok(
  $$insert into public.properties (investor_id, name, purchase_mode, sale_value) values ('10000000-0000-4000-8000-000000000003', 'Imóvel do lead', 'À vista', 90000)$$,
  'P0001', 'Marque o cliente como negociado antes de vincular um imóvel.', 'imóvel não pode ser vinculado a um lead'
);

-- Anexos (fase 3)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
insert into public.attachments (investor_id, property_id, kind, file_name, mime_type, size_bytes, storage_path) values
  ('10000000-0000-4000-8000-000000000001', null, 'documento_foto', 'cnh.pdf', 'application/pdf', 1000, 'people/10000000-0000-4000-8000-000000000001/a.pdf'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'proposta', 'proposta.pdf', 'application/pdf', 1000, 'people/10000000-0000-4000-8000-000000000001/b.pdf'),
  ('10000000-0000-4000-8000-000000000003', null, 'comprovante_renda', 'holerite.pdf', 'application/pdf', 1000, 'people/10000000-0000-4000-8000-000000000003/c.pdf');
select is((select uploaded_by_name from public.attachments where storage_path like '%/a.pdf'), 'Admin Teste', 'anexo registra quem enviou');
reset role;
insert into storage.objects (bucket_id, name) values
  ('cardoso-private-documents', 'people/10000000-0000-4000-8000-000000000001/a.pdf'),
  ('cardoso-private-documents', 'people/10000000-0000-4000-8000-000000000001/b.pdf'),
  ('cardoso-private-documents', 'people/10000000-0000-4000-8000-000000000003/c.pdf');
grant select, insert on storage.objects to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
select is((select count(*) from public.attachments), 1::bigint, 'Débitos vê só proposta e boleto');
select is((select count(*) from storage.objects where name like 'people/%'), 1::bigint, 'Débitos baixa só o arquivo da proposta');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select is((select count(*) from public.attachments), 2::bigint, 'Regularização não vê documentos de leads');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
select is((select count(*) from public.attachments), 2::bigint, 'investidor vê só os próprios anexos');
select is((select count(*) from storage.objects where name like 'people/%'), 2::bigint, 'investidor baixa só os próprios arquivos');
select lives_ok(
  $$insert into public.attachments (investor_id, kind, file_name, mime_type, size_bytes, storage_path) values ('10000000-0000-4000-8000-000000000001', 'comprovante_residencia', 'luz.jpg', 'image/jpeg', 500, 'people/10000000-0000-4000-8000-000000000001/d.jpg')$$,
  'investidor envia documento pessoal');
select throws_ok(
  $$insert into public.attachments (investor_id, kind, file_name, mime_type, size_bytes, storage_path) values ('10000000-0000-4000-8000-000000000002', 'documento_foto', 'x.pdf', 'application/pdf', 500, 'people/10000000-0000-4000-8000-000000000002/x.pdf')$$,
  '42501', null, 'investidor não envia documento para outra pessoa');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$update public.attachments set ai_extracted = '{"fields":{}}' where storage_path like '%/a.pdf'$$,
  'P0001', 'Só a conferência do anexo pode ser alterada.', 'equipe não altera o resultado da IA');
update public.attachments set ai_status = 'conferido' where storage_path like '%/a.pdf';
select ok((select reviewed_by = '00000000-0000-4000-8000-000000000002' from public.attachments where storage_path like '%/a.pdf'), 'conferência registra quem conferiu');
reset role;

-- Crédito e jornadas (fase 4)
select ok((select approved_at = current_date from public.credit_cases where investor_id = '10000000-0000-4000-8000-000000000001'), 'aprovação grava a data sozinha');
select throws_ok(
  $$insert into public.properties (investor_id, name, purchase_mode, sale_value) values ('10000000-0000-4000-8000-000000000002', 'Financiado sem crédito', 'Financiado', 90000)$$,
  'P0001', 'Financiado exige crédito aprovado e dentro da validade antes da proposta.', 'financiado sem crédito aprovado é recusado');
select throws_ok(
  $$update public.credit_cases set status = 'Aprovado', approved_limit = 100000, validity = null where investor_id = '10000000-0000-4000-8000-000000000002'$$,
  'P0001', 'Informe a validade da aprovação.', 'aprovação exige validade');
select throws_ok(
  $$update public.credit_cases set status = 'Reprovado' where investor_id = '10000000-0000-4000-8000-000000000002'$$,
  'P0001', 'Informe o motivo da reprovação.', 'reprovação exige motivo');
select is((select string_agg(step_code, ',' order by position) from public.journey_steps where property_id = '20000000-0000-4000-8000-000000000001'),
  'proposta_feita,lance_pago,formularios_assinados,envio_documentos,conformidade_caixa,contrato_gerado,contrato_assinado,itbi,entrada_registro,registro_concluido,iptu_atualizado',
  'jornada financiada com formulários CAIXA');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.set_journey_step('20000000-0000-4000-8000-000000000001', 'proposta_feita', true);
select throws_ok(
  $$select public.set_journey_step('20000000-0000-4000-8000-000000000001', 'lance_pago', true)$$,
  'P0001', 'Registre a data de pagamento do boleto antes de concluir esta etapa.', 'boleto pago exige data de pagamento');
reset role;
update public.credit_cases set validity = current_date - 1 where investor_id = '10000000-0000-4000-8000-000000000001';
select throws_ok(
  $$insert into public.properties (investor_id, name, purchase_mode, sale_value) values ('10000000-0000-4000-8000-000000000001', 'Financiado com crédito vencido', 'Financiado', 90000)$$,
  'P0001', 'Financiado exige crédito aprovado e dentro da validade antes da proposta.', 'crédito vencido não serve para nova proposta');

-- Regularização e SE 091 (fase 5)
select is((select count(*) from public.se091 where property_id = '20000000-0000-4000-8000-000000000001'), 0::bigint, 'SE 091 não nasce junto com o imóvel');
update public.properties set boleto_paid_at = current_date where id = '20000000-0000-4000-8000-000000000002';
update public.documents set checked_at = now()
where property_id = '20000000-0000-4000-8000-000000000002' and code in ('proposta_caixa', 'certidao_onus_rgi', 'boleto_lance', 'comprovante_pagamento');
insert into public.registry_requirements (id, property_id, description) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'Certidão de casamento atualizada');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'proposta_feita', true);
select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'lance_pago', true);
select throws_ok(
  $$select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'itbi', true)$$,
  'P0001', 'Registre a data de pagamento do ITBI antes de concluir esta etapa.', 'ITBI exige data de pagamento');
select throws_ok(
  $$select public.set_property_regularization('20000000-0000-4000-8000-000000000002', 2400, current_date, current_date - 1, null, null, null, null, null)$$,
  'P0001', 'O vencimento do ITBI não pode ser antes da emissão da guia.', 'vencimento do ITBI depois da emissão');
select public.set_property_regularization('20000000-0000-4000-8000-000000000002', 2400, current_date - 5, current_date + 5, current_date, current_date, null, null, null);
select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'itbi', true);
select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'escritura', true);
select throws_ok(
  $$select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'entrada_registro', true)$$,
  'P0001', 'Informe o protocolo e a data de entrada no cartório.', 'entrada no registro exige protocolo');
select public.set_property_regularization('20000000-0000-4000-8000-000000000002', 2400, current_date - 5, current_date + 5, current_date, current_date, 'PROT-123', current_date, null);
select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'entrada_registro', true);
select throws_ok(
  $$select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'registro_concluido', true)$$,
  'P0001', 'Resolva as exigências do cartório antes de concluir o registro', 'exigência aberta segura o registro');
update public.registry_requirements set status = 'cumprida' where id = '30000000-0000-4000-8000-000000000001';
select ok((select resolved_at is not null from public.registry_requirements where id = '30000000-0000-4000-8000-000000000001'), 'exigência cumprida grava a data');
select throws_ok(
  $$select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'registro_concluido', true)$$,
  'P0001', 'Arquive o RGI (matrícula atualizada) nos arquivos do imóvel antes de concluir o registro.', 'registro exige RGI arquivado');
reset role;
insert into public.attachments (investor_id, property_id, kind, file_name, mime_type, size_bytes, storage_path, uploaded_by)
values ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'rgi', 'matricula.pdf', 'application/pdf', 1000,
  'people/10000000-0000-4000-8000-000000000002/matricula.pdf', '00000000-0000-4000-8000-000000000003');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'registro_concluido', true);
reset role;
select ok((select checked_at is not null from public.documents where property_id = '20000000-0000-4000-8000-000000000002' and code = 'rgi_registrado'), 'registro marca o RGI como registrado');

-- Débitos (fase 6)
select is((select count(*) from public.debts where property_id = '20000000-0000-4000-8000-000000000001' and status = 'triagem'), 2::bigint, 'imóvel novo entra na triagem de débitos');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
select throws_ok(
  $$update public.debts set status = 'aguardando_documentos' where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'IPTU'$$,
  'P0001', 'Informe o valor total do débito antes de sair da triagem.', 'triagem exige valor total');
select throws_ok(
  $$update public.debts set total_amount = 1000, investor_share = 300, caixa_share = 600 where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'IPTU'$$,
  'P0001', 'A parcela do investidor e a da CAIXA precisam somar o valor total.', 'parcelas precisam fechar o total');
select throws_ok(
  $$update public.debts set responsibility = 'CAIXA', total_amount = 500, investor_share = 100, caixa_share = 400 where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'Condomínio'$$,
  'P0001', 'Débito só da CAIXA não tem parcela do investidor.', 'débito da CAIXA sem parcela do investidor');
update public.debts set total_amount = 1000, investor_share = 400, caixa_share = 600, status = 'aguardando_documentos', contact_name = 'Prefeitura (teste)'
where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'IPTU';
update public.debts set status = 'pronto_envio' where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'IPTU';
update public.debts set status = 'enviado_caixa' where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'IPTU';
select ok((select sent_at is not null from public.debts where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'IPTU'), 'envio à CAIXA grava a data');
select throws_ok(
  $$update public.debts set status = 'concluido' where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'IPTU'$$,
  'P0001', 'Confirme a certidão antes de concluir a tratativa.', 'conclusão exige certidão');
update public.debts set payment_confirmed = true, certificate_confirmed = true, status = 'concluido'
where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'IPTU';
select ok((select concluded_at is not null from public.debts where property_id = '20000000-0000-4000-8000-000000000002' and kind = 'IPTU'), 'tratativa concluída grava a data');
update public.debts set total_amount = 800, investor_share = 0, caixa_share = 800, status = 'pronto_envio'
where property_id = '20000000-0000-4000-8000-000000000001' and kind = 'Condomínio';
select throws_ok(
  $$update public.debts set status = 'enviado_caixa' where property_id = '20000000-0000-4000-8000-000000000001' and kind = 'Condomínio'$$,
  'P0001', 'O envio à CAIXA libera depois do pagamento do lance (à vista), do contrato assinado (financiado) ou da minuta assinada (FGTS).', 'envio só depois da etapa de compra');
reset role;

-- Financeiro (fase 7)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$select public.set_billing_step('20000000-0000-4000-8000-000000000002', 'conferencia_gerencial', true)$$,
  'P0001', 'O imóvel só fica apto a faturar com o registro concluído e o RGI e o IPTU arquivados.', 'apto a faturar só com IPTU arquivado');
reset role;
insert into public.attachments (investor_id, property_id, kind, file_name, mime_type, size_bytes, storage_path, uploaded_by)
values ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'iptu', 'iptu.pdf', 'application/pdf', 1000,
  'people/10000000-0000-4000-8000-000000000002/iptu.pdf', '00000000-0000-4000-8000-000000000003');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select public.set_journey_step('20000000-0000-4000-8000-000000000002', 'iptu_atualizado', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.set_billing_step('20000000-0000-4000-8000-000000000002', 'conferencia_gerencial', true);
select public.set_billing_step('20000000-0000-4000-8000-000000000002', 'documentacao_enviada_caixa', true);
select public.set_billing_step('20000000-0000-4000-8000-000000000002', 'ateste_autorizado', true);
select throws_ok(
  $$select public.set_billing_step('20000000-0000-4000-8000-000000000002', 'comissao_recebida', true)$$,
  'P0001', 'Registre o recebimento com valor e data', 'recebimento não é marcado sem valor');
select public.create_invoice_batch('NF-TESTE-1', array['20000000-0000-4000-8000-000000000002']::uuid[]);
select throws_ok(
  $$select public.register_commission_receipt('20000000-0000-4000-8000-000000000002', 6000, current_date)$$,
  'P0001', 'Envie a nota fiscal antes de registrar o recebimento.', 'recebimento só depois da NF enviada');
select public.set_billing_step('20000000-0000-4000-8000-000000000002', 'nota_fiscal_enviada', true);
select public.register_commission_receipt('20000000-0000-4000-8000-000000000002', 6000, current_date);
select ok((select completed_at is not null from public.billing_steps where property_id = '20000000-0000-4000-8000-000000000002' and step_code = 'comissao_recebida'), 'recebimento conclui o faturamento');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$select public.register_commission_receipt('20000000-0000-4000-8000-000000000002', 6000, current_date)$$,
  'P0001', 'Apenas o administrador pode registrar recebimentos', 'só o administrador registra recebimento');
reset role;

select * from finish();
rollback;
