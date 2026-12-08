begin;
select plan(14);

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

select * from finish();
rollback;
