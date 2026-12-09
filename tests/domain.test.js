import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BILLING_STEPS,
  addDays,
  billingStage,
  commissionOf,
  debtChangeError,
  currentStep,
  itbiOverdue,
  requirementOverdue,
  boletoOverdue,
  creditExpired,
  creditIsValid,
  FLOWS,
  ROLE,
  SE091_REQUIRED_CODES,
  SECTOR,
  canManageSector,
  creditCaseComplete,
  debtIsComplete,
  isValidCpf,
  processComplete,
  requiredCreditDocuments,
  se091DocumentsReady,
} from '../src/domain.js';

function completeState(mode = 'Financiado') {
  const property = { id: 'p1', investor_id: 'i1', purchase_mode: mode, sale_value: 100000, commission_rate: 5 };
  return {
    property,
    state: {
      properties: [property],
      journeySteps: FLOWS[mode].map((step, position) => ({ property_id: 'p1', step_code: step.code, position, completed_at: '2026-01-01' })),
      documents: [
        { property_id: 'p1', code: 'rgi_registrado', checked_at: '2026-01-01' },
        { property_id: 'p1', code: 'iptu_atualizado', checked_at: '2026-01-01' },
        ...(mode === 'Financiado' ? [{ property_id: 'p1', code: 'contrato_caixa_registrado', checked_at: '2026-01-01' }] : []),
      ],
      registryRequirements: [],
      debts: [
        { property_id: 'p1', responsibility: 'CAIXA', payment_confirmed: true, certificate_confirmed: true },
        { property_id: 'p1', responsibility: 'Arrematante', payment_confirmed: false, certificate_confirmed: true },
      ],
      se091: mode === 'Financiado' ? [{ property_id: 'p1', documentation_sent_at: '2026-01-01', guarantee_release_confirmed_at: '2026-01-02' }] : [],
      billingSteps: BILLING_STEPS.map(([step_code], position) => ({ property_id: 'p1', step_code, position, completed_at: '2026-01-01' })),
      creditDocuments: [],
      settings: { credit_extra_documents: [] },
    },
  };
}

test('mantém as três jornadas aprovadas', () => {
  assert.deepEqual(Object.keys(FLOWS), ['À vista', 'FGTS', 'Financiado']);
  assert.equal(FLOWS['À vista'].at(-1).code, 'iptu_atualizado');
  assert.equal(FLOWS['À vista'].at(-2).code, 'registro_concluido');
  assert.equal(FLOWS.FGTS.some(step => step.code === 'minuta_assinada'), true);
  assert.equal(FLOWS.Financiado.some(step => step.code === 'contrato_assinado'), true);
});

test('SE 091 exige exatamente contrato registrado e RGI registrado', () => {
  assert.deepEqual(SE091_REQUIRED_CODES, ['contrato_caixa_registrado', 'rgi_registrado']);
  const { state, property } = completeState();
  assert.equal(se091DocumentsReady(state, property), true);
  state.documents = state.documents.filter(document => document.code !== 'rgi_registrado');
  assert.equal(se091DocumentsReady(state, property), false);
});

test('processo financiado só finaliza com SE 091, débitos e faturamento completos', () => {
  const { state, property } = completeState();
  assert.equal(processComplete(state, property), true);
  state.se091[0].guarantee_release_confirmed_at = null;
  assert.equal(processComplete(state, property), false);
});

test('débito CAIXA exige pagamento e certidão', () => {
  assert.equal(debtIsComplete({ responsibility: 'CAIXA', payment_confirmed: false, certificate_confirmed: true }), false);
  assert.equal(debtIsComplete({ responsibility: 'CAIXA', payment_confirmed: true, certificate_confirmed: true }), true);
  assert.equal(debtIsComplete({ responsibility: 'Arrematante', payment_confirmed: false, certificate_confirmed: true }), true);
});

test('perfis setoriais não atravessam setores', () => {
  assert.equal(canManageSector(ROLE.CREDIT, SECTOR.CREDIT), true);
  assert.equal(canManageSector(ROLE.CREDIT, SECTOR.DEBTS), false);
  assert.equal(canManageSector(ROLE.FLAVIA, SECTOR.REGULARIZATION), true);
  assert.equal(canManageSector(ROLE.PETERSON, SECTOR.DEBTS), true);
  assert.equal(canManageSector(ROLE.INVESTOR, SECTOR.GENERAL), false);
});

test('checklist de crédito muda conforme perfil profissional e cônjuge', () => {
  const base = { job: 'CLT', ir: false, married: false, spouse_job: 'CLT', spouse_ir: false };
  const labels = requiredCreditDocuments(base);
  assert.equal(labels.includes('4 contracheques'), true);
  assert.equal(labels.includes('12 meses de extratos bancários'), false);
  assert.equal(requiredCreditDocuments({ ...base, married: true }).some(label => label.startsWith('Cônjuge · ')), true);
});

test('dossiê só fica completo com campos e documentos exigidos', () => {
  const credit = { investor_id: 'i1', email: 'demo@example.invalid', phone: '0000', profession: 'Teste', income: 1, pis: 'DEMO', job: 'Outro', ir: false, married: false, spouse_job: 'Outro', spouse_ir: false };
  const required = requiredCreditDocuments(credit);
  const state = { creditDocuments: required.map(label => ({ investor_id: 'i1', label, complete: true })), settings: { credit_extra_documents: [] } };
  assert.equal(creditCaseComplete(state, credit), true);
  state.creditDocuments.pop();
  assert.equal(creditCaseComplete(state, credit), false);
});

test('valida CPF sem aceitar sequências repetidas', () => {
  assert.equal(isValidCpf('529.982.247-25'), true);
  assert.equal(isValidCpf('111.111.111-11'), false);
  assert.equal(isValidCpf('123'), false);
});

test('CRM: CPF formatado e mascarado, e menu do administrador sem cadastro solto de imóveis', async () => {
  const { formatCpf, maskCpf, MENUS, ROLE, isNegotiated } = await import('../src/domain.js');
  assert.equal(formatCpf('11144477735'), '111.444.777-35');
  assert.equal(maskCpf('11144477735'), '•••.444.777-••');
  assert.equal(maskCpf(null), '—');
  assert.ok(MENUS[ROLE.ADMIN].includes('CRM'));
  assert.ok(!MENUS[ROLE.ADMIN].includes('Imóveis'));
  assert.equal(isNegotiated({ crm_stage: 'Negociado' }), true);
  assert.equal(isNegotiated({ crm_stage: 'Novo' }), false);
});

test('leitura por IA: junta sugestões, omite o que já está na ficha e avisa nomes diferentes', async () => {
  const { pendingSuggestions } = await import('../src/domain.js');
  const attachments = [
    { id: 'a', kind: 'documento_foto', ai_status: 'lido', created_at: '2026-12-08T10:00:00Z', ai_extracted: { document_type: 'CNH', fields: { display_name: 'Maria Teste', cpf: '52998224725', birth_date: '1985-03-14' }, warnings: [] } },
    { id: 'b', kind: 'comprovante_renda', ai_status: 'lido', created_at: '2026-12-08T11:00:00Z', ai_extracted: { document_type: 'Holerite', fields: { display_name: 'Maria S. Teste', income: '4850.00' }, warnings: ['documento cortado'] } },
    { id: 'c', kind: 'declaracao_ir', ai_status: 'conferido', created_at: '2026-12-08T12:00:00Z', ai_extracted: { fields: { cpf: '11144477735' } } },
  ];
  const result = pendingSuggestions(attachments, { display_name: 'Maria Teste', cpf: '52998224725' }, { income: null });
  assert.deepEqual(result.attachmentIds.sort(), ['a', 'b']);
  assert.ok(!result.rows.some(row => row.key === 'cpf'), 'CPF igual ao da ficha não aparece');
  assert.equal(result.rows.find(row => row.key === 'income').target, 'credit');
  assert.equal(result.rows.find(row => row.key === 'display_name').value, 'Maria S. Teste', 'vale o documento mais recente');
  assert.ok(result.warnings.some(text => text.includes('nome não é o mesmo')));
  assert.ok(result.warnings.some(text => text.includes('documento cortado')));
});

test('crédito vale até a data de validade, no fuso de São Paulo', () => {
  const now = new Date('2026-12-09T15:00:00Z');
  assert.equal(creditIsValid({ status: 'Aprovado', validity: '2026-12-09' }, now), true);
  assert.equal(creditIsValid({ status: 'Aprovado', validity: '2026-12-08' }, now), false);
  assert.equal(creditExpired({ status: 'Aprovado', validity: '2026-12-08' }, now), true);
  assert.equal(creditIsValid({ status: 'Em análise', validity: '2027-01-01' }, now), false);
  assert.equal(addDays('2026-12-09', 90), '2027-03-09');
});

test('boleto vencido só quando passou do vencimento sem pagamento', () => {
  const now = new Date('2026-12-09T15:00:00Z');
  assert.equal(boletoOverdue({ boleto_due_at: '2026-12-08' }, now), true);
  assert.equal(boletoOverdue({ boleto_due_at: '2026-12-08', boleto_paid_at: '2026-12-07' }, now), false);
  assert.equal(boletoOverdue({ boleto_due_at: '2026-12-09' }, now), false);
});

test('as três jornadas seguem a ordem combinada', () => {
  assert.deepEqual(FLOWS.Financiado.map(step => step.code).slice(0, 4), ['proposta_feita', 'lance_pago', 'formularios_assinados', 'envio_documentos']);
  assert.ok(FLOWS.FGTS.some(step => step.code === 'fgts_controle'));
  assert.ok(FLOWS['À vista'].every(step => step.code !== 'contrato_gerado'));
});

test('ITBI vencido e etapa atual da regularização', () => {
  const now = new Date('2026-12-09T15:00:00Z');
  assert.equal(itbiOverdue({ itbi_due_at: '2026-12-08' }, now), true);
  assert.equal(itbiOverdue({ itbi_due_at: '2026-12-08', itbi_paid_at: '2026-12-08' }, now), false);
  assert.equal(requirementOverdue({ due_at: '2026-12-01', status: 'em_cumprimento' }, now), true);
  assert.equal(requirementOverdue({ due_at: '2026-12-01', status: 'cumprida' }, now), false);
  const property = { id: 'p1', purchase_mode: 'À vista' };
  const state = { journeySteps: ['proposta_feita', 'lance_pago'].map(code => ({ property_id: 'p1', step_code: code, completed_at: 'x' })) };
  assert.equal(currentStep(state, property).code, 'itbi');
});

test('regras da tratativa de débitos', () => {
  const base = { status: 'triagem', responsibility: 'Compartilhada', certificate_confirmed: false, payment_confirmed: false };
  assert.match(debtChangeError(base, { ...base, status: 'aguardando_documentos' }, true), /valor total/);
  assert.match(debtChangeError(base, { ...base, total_amount: 100, investor_share: 30, caixa_share: 60 }, true), /somar/);
  const ready = { ...base, status: 'pronto_envio', total_amount: 100, investor_share: 40, caixa_share: 60 };
  assert.match(debtChangeError(ready, { ...ready, status: 'enviado_caixa' }, false), /libera/);
  assert.equal(debtChangeError(ready, { ...ready, status: 'enviado_caixa' }, true), null);
  assert.match(debtChangeError(ready, { ...ready, payment_confirmed: true }, true), /Envie/);
  assert.equal(debtIsComplete({ status: 'concluido' }), true);
  assert.equal(debtIsComplete({ status: 'enviado_caixa', certificate_confirmed: true, payment_confirmed: true }), false);
});

test('financeiro: apto só com o IPTU arquivado e estágios do faturamento', () => {
  const { state, property } = completeState('À vista');
  assert.equal(billingStage(state, property), 'recebido');
  assert.equal(commissionOf(property), 5000);
  state.billingSteps.forEach(item => { item.completed_at = null; });
  assert.equal(billingStage(state, property), 'apto');
  state.journeySteps.find(item => item.step_code === 'iptu_atualizado').completed_at = null;
  assert.equal(billingStage(state, property), 'andamento');
  state.journeySteps.find(item => item.step_code === 'iptu_atualizado').completed_at = '2026-01-01';
  state.billingSteps.find(item => item.step_code === 'nota_fiscal_emitida').completed_at = '2026-01-02';
  assert.equal(billingStage(state, property), 'faturado');
});
