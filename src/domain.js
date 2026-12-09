export const ROLE = Object.freeze({
  ADMIN: 'administrador',
  CREDIT: 'credito',
  FLAVIA: 'flavia',
  PETERSON: 'peterson',
  INVESTOR: 'investidor',
});

export const ROLE_LABEL = Object.freeze({
  [ROLE.ADMIN]: 'Administrador',
  [ROLE.CREDIT]: 'Analista de crédito',
  [ROLE.FLAVIA]: 'Regularização documental',
  [ROLE.PETERSON]: 'Débitos',
  [ROLE.INVESTOR]: 'Investidor',
});

export const ACCESS_LEVEL = Object.freeze({
  [ROLE.ADMIN]: 'admin',
  [ROLE.CREDIT]: 'setor',
  [ROLE.FLAVIA]: 'setor',
  [ROLE.PETERSON]: 'setor',
  [ROLE.INVESTOR]: 'investidor',
});

// Menu lateral agrupado por área. Os valores internos dos perfis (flavia, peterson)
// continuam os mesmos no banco; só os nomes exibidos passam a ser funções.
const group = (section, items) => Object.freeze({ section, items: Object.freeze(items) });

export const MENU_GROUPS = Object.freeze({
  [ROLE.ADMIN]: Object.freeze([
    group(null, ['Início']),
    group('Comercial', ['CRM', 'Investidores']),
    group('Crédito e contratação', ['Aprovação de crédito', 'Contratação', 'SE 091']),
    group('Regularização documental', ['Documentação']),
    group('Débitos', ['Débitos']),
    group('Financeiro', ['Previsão', 'Aptos a faturar', 'Faturamento']),
    group('Gestão', ['Usuários e permissões', 'Histórico', 'Configurações']),
  ]),
  [ROLE.CREDIT]: Object.freeze([
    group(null, ['Início']),
    group('Crédito e contratação', ['Aprovação de crédito', 'Contratação', 'SE 091']),
    group('Gestão', ['Histórico']),
  ]),
  [ROLE.FLAVIA]: Object.freeze([
    group(null, ['Início']),
    group('Regularização documental', ['Imóveis', 'Documentação']),
    group('Gestão', ['Histórico']),
  ]),
  [ROLE.PETERSON]: Object.freeze([
    group(null, ['Início']),
    group('Débitos', ['Débitos']),
    group('Gestão', ['Histórico']),
  ]),
  [ROLE.INVESTOR]: Object.freeze([
    group(null, ['Meus imóveis']),
  ]),
});

export const MENUS = Object.freeze(Object.fromEntries(
  Object.entries(MENU_GROUPS).map(([role, groups]) => [role, Object.freeze(groups.flatMap(item => item.items))]),
));

export const CRM_STAGES = Object.freeze(['Novo', 'Em atendimento', 'Em negociação', 'Pendente de retorno']);
export const NEGOTIATED = 'Negociado';
export const LOST = 'Perdido';
export const LEAD_INTERESTS = Object.freeze(['À vista', 'Financiado', 'FGTS', 'Ambos']);
export const LEAD_PURPOSES = Object.freeze(['Moradia', 'Investimento']);
export const LEAD_ORIGINS = Object.freeze(['YouTube', 'Instagram', 'Indicação', 'Outro']);

export function isNegotiated(investor) {
  return investor?.crm_stage === NEGOTIATED;
}

export function formatCpf(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length === 11 ? `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}` : '';
}

export function maskCpf(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length === 11 ? `•••.${digits.slice(3, 6)}.${digits.slice(6, 9)}-••` : '—';
}

export const SECTOR = Object.freeze({
  GENERAL: 'geral',
  CREDIT: 'credito',
  REGULARIZATION: 'regularizacao',
  DEBTS: 'debitos',
  BILLING: 'faturamento',
});

const step = (code, label, sector) => Object.freeze({ code, label, sector });

// Mesmo modelo da função public.journey_template no banco.
export const FLOWS = Object.freeze({
  'À vista': Object.freeze([
    step('proposta_feita', 'Proposta feita', SECTOR.GENERAL),
    step('lance_pago', 'Boleto pago', SECTOR.GENERAL),
    step('itbi', 'ITBI pago', SECTOR.REGULARIZATION),
    step('escritura', 'Escritura assinada', SECTOR.REGULARIZATION),
    step('entrada_registro', 'Entrada no registro', SECTOR.REGULARIZATION),
    step('registro_concluido', 'Registro concluído e RGI arquivado', SECTOR.REGULARIZATION),
    step('iptu_atualizado', 'IPTU atualizado e arquivado', SECTOR.REGULARIZATION),
  ]),
  FGTS: Object.freeze([
    step('proposta_feita', 'Proposta feita', SECTOR.GENERAL),
    step('lance_pago', 'Boleto de 5% ou recursos próprios pago', SECTOR.GENERAL),
    step('fgts_controle', 'Controle do FGTS', SECTOR.CREDIT),
    step('minuta_gerada', 'Minuta CAIXA gerada', SECTOR.CREDIT),
    step('minuta_assinada', 'Minuta CAIXA assinada', SECTOR.CREDIT),
    step('itbi', 'ITBI pago', SECTOR.REGULARIZATION),
    step('escritura', 'Escritura assinada', SECTOR.REGULARIZATION),
    step('entrada_registro', 'Entrada no registro', SECTOR.REGULARIZATION),
    step('registro_concluido', 'Registro concluído e RGI arquivado', SECTOR.REGULARIZATION),
    step('iptu_atualizado', 'IPTU atualizado e arquivado', SECTOR.REGULARIZATION),
  ]),
  Financiado: Object.freeze([
    step('proposta_feita', 'Proposta feita', SECTOR.GENERAL),
    step('lance_pago', 'Boleto inicial (5%) pago', SECTOR.GENERAL),
    step('formularios_assinados', 'Formulários CAIXA gerados e assinados', SECTOR.CREDIT),
    step('envio_documentos', 'Envio de documentos', SECTOR.CREDIT),
    step('conformidade_caixa', 'Conformidade CAIXA', SECTOR.CREDIT),
    step('contrato_gerado', 'Contrato gerado', SECTOR.CREDIT),
    step('contrato_assinado', 'Contrato assinado', SECTOR.CREDIT),
    step('itbi', 'ITBI pago', SECTOR.REGULARIZATION),
    step('entrada_registro', 'Entrada do contrato no registro', SECTOR.REGULARIZATION),
    step('registro_concluido', 'Registro concluído e RGI arquivado', SECTOR.REGULARIZATION),
    step('iptu_atualizado', 'IPTU atualizado e arquivado', SECTOR.REGULARIZATION),
  ]),
});

// Status de crédito da especificação, na ordem do atendimento.
export const CREDIT_STATUSES = Object.freeze(['Solicitado', 'Aguardando documentos', 'Documentos recebidos', 'Em análise', 'Com pendências', 'Aprovado', 'Reprovado']);
export const CREDIT_OPEN_STATUSES = Object.freeze(CREDIT_STATUSES.filter(status => !['Aprovado', 'Reprovado'].includes(status)));
// Sugestão de validade ao aprovar, até o Ronaldo confirmar o prazo real.
export const CREDIT_DEFAULT_VALIDITY_DAYS = 90;
export const INITIAL_BOLETO_RATE = 0.05;

const todayInSaoPaulo = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

export function creditIsValid(credit, now = new Date()) {
  return credit?.status === 'Aprovado' && (!credit.validity || String(credit.validity).slice(0, 10) >= todayInSaoPaulo(now));
}

export function creditExpired(credit, now = new Date()) {
  return credit?.status === 'Aprovado' && Boolean(credit.validity) && String(credit.validity).slice(0, 10) < todayInSaoPaulo(now);
}

export function addDays(dateText, days) {
  const date = new Date(`${dateText}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function boletoOverdue(property, now = new Date()) {
  return Boolean(property?.boleto_due_at && !property.boleto_paid_at && String(property.boleto_due_at) < todayInSaoPaulo(now));
}

export { todayInSaoPaulo };

export function itbiOverdue(property, now = new Date()) {
  return Boolean(property?.itbi_due_at && !property.itbi_paid_at && String(property.itbi_due_at) < todayInSaoPaulo(now));
}

export const REQUIREMENT_STATUSES = Object.freeze([['aberta', 'Aberta'], ['em_cumprimento', 'Em cumprimento'], ['cumprida', 'Cumprida']]);

export function requirementOverdue(requirement, now = new Date()) {
  return Boolean(requirement?.due_at && requirement.status !== 'cumprida' && !requirement.resolved_at && String(requirement.due_at) < todayInSaoPaulo(now));
}

export const REGULARIZATION_STEPS = Object.freeze(['itbi', 'escritura', 'entrada_registro', 'registro_concluido', 'iptu_atualizado']);

// Primeira etapa ainda aberta da jornada; null quando tudo foi concluído.
export function currentStep(state, property) {
  const completed = completedStepCodes(state, property.id);
  return flowFor(property).find(item => !completed.has(item.code)) ?? null;
}

export const INITIAL_DOCUMENTS = Object.freeze([
  { code: 'proposta_caixa', label: 'Proposta CAIXA', sector: SECTOR.GENERAL },
  { code: 'certidao_onus_rgi', label: 'Certidão de ônus reais (RGI)', sector: SECTOR.REGULARIZATION },
  { code: 'boleto_lance', label: 'Boleto do lance', sector: SECTOR.GENERAL },
  { code: 'comprovante_pagamento', label: 'Comprovante de pagamento', sector: SECTOR.GENERAL },
]);

export const FINAL_DOCUMENTS = Object.freeze([
  { code: 'rgi_registrado', label: 'RGI registrado em nome do comprador', sector: SECTOR.REGULARIZATION },
  { code: 'iptu_atualizado', label: 'IPTU atualizado em nome do comprador', sector: SECTOR.REGULARIZATION },
]);

export const FINANCED_DOCUMENTS = Object.freeze([
  { code: 'contrato_caixa_registrado', label: 'Contrato CAIXA registrado', sector: SECTOR.REGULARIZATION },
]);

export const SE091_REQUIRED_CODES = Object.freeze(['contrato_caixa_registrado', 'rgi_registrado']);

export const PROPOSAL_DOCUMENTS = Object.freeze([
  'CNH ou RG e CPF',
  'Comprovante de residência',
  'Certidão de estado civil',
]);

export const CREDIT_DOCUMENTS = Object.freeze([
  { label: 'RG e CPF ou CNH', when: () => true },
  { label: 'Certidão de nascimento ou casamento', when: () => true },
  { label: 'Comprovante de residência', when: () => true },
  { label: '4 contracheques', when: c => c.job === 'CLT' },
  { label: 'Carteira de trabalho completa (ou digital)', when: c => c.job === 'CLT' },
  { label: '12 meses de extratos bancários', when: c => c.job === 'Autônomo' },
  { label: 'Imposto de renda e recibo', when: c => Boolean(c.ir) },
  { label: '6 meses de extrato FGTS', when: () => true },
]);

export const CREDIT_FIELDS = Object.freeze([
  ['email', 'E-mail'],
  ['phone', 'Telefone'],
  ['profession', 'Profissão'],
  ['income', 'Renda'],
  ['pis', 'Número do PIS'],
]);

export const BILLING_STEPS = Object.freeze([
  ['conferencia_gerencial', 'Conferência gerencial'],
  ['documentacao_enviada_caixa', 'Documentação enviada à CAIXA (manual)'],
  ['ateste_autorizado', 'Ateste autorizado'],
  ['nota_fiscal_emitida', 'Nota fiscal emitida'],
  ['nota_fiscal_enviada', 'Nota fiscal enviada'],
  ['comissao_recebida', 'Comissão recebida'],
]);

export const DEBT_RESPONSIBILITIES = Object.freeze(['CAIXA', 'Arrematante', 'Compartilhada', 'Sem débitos']);

export function normalizeCpf(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function isValidCpf(value) {
  const cpf = normalizeCpf(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const digit = length => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(cpf[i]) * (length + 1 - i);
    const result = (sum * 10) % 11;
    return result === 10 ? 0 : result;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

export function money(value) {
  return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function flowFor(property) {
  return FLOWS[property.purchase_mode] ?? FLOWS['À vista'];
}

export function completedStepCodes(state, propertyId) {
  return new Set(state.journeySteps.filter(item => item.property_id === propertyId && item.completed_at).map(item => item.step_code));
}

export function documentsFor(state, propertyId) {
  return state.documents.filter(item => item.property_id === propertyId);
}

export function isDocumentChecked(state, propertyId, code) {
  return documentsFor(state, propertyId).some(item => item.code === code && item.checked_at);
}

export function progressFor(state, property) {
  const flow = flowFor(property);
  const completed = completedStepCodes(state, property.id);
  return Math.round(flow.filter(item => completed.has(item.code)).length / flow.length * 100);
}

export function isRegistered(state, property) {
  const openRequirement = state.registryRequirements.some(item => item.property_id === property.id && !item.resolved_at);
  return completedStepCodes(state, property.id).has('registro_concluido') && !openRequirement;
}

export function se091DocumentsReady(state, property) {
  return isRegistered(state, property) && SE091_REQUIRED_CODES.every(code => isDocumentChecked(state, property.id, code));
}

export function isSe091Complete(state, property) {
  const record = state.se091.find(item => item.property_id === property.id);
  return property.purchase_mode !== 'Financiado' || Boolean(record?.documentation_sent_at && record?.guarantee_release_confirmed_at && se091DocumentsReady(state, property));
}

export const DEBT_STATUSES = Object.freeze([
  ['triagem', 'Triagem'],
  ['aguardando_documentos', 'Aguardando documentos'],
  ['pronto_envio', 'Pronto para envio'],
  ['enviado_caixa', 'Enviado à CAIXA'],
  ['concluido', 'Concluído'],
]);

export function debtIsComplete(debt) {
  if (debt.status) return debt.status === 'concluido';
  const needsPayment = ['CAIXA', 'Compartilhada'].includes(debt.responsibility);
  return Boolean(debt.certificate_confirmed && (!needsPayment || debt.payment_confirmed));
}

// Mesmas regras do gatilho guard_debt no banco. Devolve a mensagem de erro ou null.
export function debtChangeError(previous, next, released) {
  const n = value => (value === null || value === undefined || value === '' ? null : Number(value));
  if (next.responsibility === 'CAIXA' && (n(next.investor_share) ?? 0) > 0) return 'Débito só da CAIXA não tem parcela do investidor.';
  if (next.responsibility === 'Arrematante' && (n(next.caixa_share) ?? 0) > 0) return 'Débito só do arrematante não tem parcela da CAIXA.';
  if (next.responsibility === 'Sem débitos' && (n(next.total_amount) ?? 0) > 0) return 'Marcado como sem débitos, o valor total precisa ser zero.';
  if (n(next.total_amount) !== null && n(next.investor_share) !== null && n(next.caixa_share) !== null
    && Math.abs(n(next.total_amount) - n(next.investor_share) - n(next.caixa_share)) > 0.01) return 'A parcela do investidor e a da CAIXA precisam somar o valor total.';
  if (next.status !== previous.status) {
    if (next.status !== 'triagem' && n(next.total_amount) === null && next.responsibility !== 'Sem débitos') return 'Informe o valor total do débito antes de sair da triagem.';
    if (['pronto_envio', 'enviado_caixa'].includes(next.status) && !(n(next.caixa_share) > 0)) return 'Só vai para a CAIXA o débito que tem parcela da CAIXA.';
    if (next.status === 'enviado_caixa') {
      if (previous.status !== 'pronto_envio') return 'Marque o débito como pronto para envio antes de enviar.';
      if (!released) return 'O envio à CAIXA libera depois do pagamento do lance (à vista), do contrato assinado (financiado) ou da minuta assinada (FGTS).';
    }
    if (next.status === 'concluido') {
      if (!next.certificate_confirmed) return 'Confirme a certidão antes de concluir a tratativa.';
      if (n(next.caixa_share) > 0 && (!next.sent_at || !next.payment_confirmed)) return 'Com parcela da CAIXA, a tratativa só conclui depois do envio e do pagamento confirmado.';
    }
  }
  if (next.payment_confirmed && !previous.payment_confirmed && !next.sent_at && n(next.caixa_share) > 0) return 'Envie o débito à CAIXA antes de confirmar o pagamento dela.';
  return null;
}

export function debtsReleased(state, property) {
  const completed = completedStepCodes(state, property.id);
  return property.purchase_mode === 'À vista' ? completed.has('lance_pago') : completed.has(property.purchase_mode === 'FGTS' ? 'minuta_assinada' : 'contrato_assinado');
}

export function isReadyForBilling(state, property) {
  const requiredDocsReady = state.documents
    .filter(document => document.property_id === property.id && document.required)
    .every(document => Boolean(document.checked_at));
  const noRequirements = !state.registryRequirements.some(item => item.property_id === property.id && !item.resolved_at);
  return isRegistered(state, property) && completedStepCodes(state, property.id).has('iptu_atualizado') && requiredDocsReady && noRequirements;
}

export function commissionOf(property) {
  return Math.round(Number(property.sale_value || 0) * Number(property.commission_rate || 0)) / 100;
}

// Situação financeira do imóvel: em andamento, apto a faturar, faturado (NF emitida) ou recebido.
export function billingStage(state, property) {
  const codes = new Set(state.billingSteps.filter(item => item.property_id === property.id && item.completed_at).map(item => item.step_code));
  if (codes.has('comissao_recebida')) return 'recebido';
  if (codes.has('nota_fiscal_emitida')) return 'faturado';
  return isReadyForBilling(state, property) ? 'apto' : 'andamento';
}

export function billingComplete(state, property) {
  const codes = new Set(state.billingSteps.filter(item => item.property_id === property.id && item.completed_at).map(item => item.step_code));
  return BILLING_STEPS.every(([code]) => codes.has(code));
}

export function processComplete(state, property) {
  const debts = state.debts.filter(item => item.property_id === property.id);
  return isReadyForBilling(state, property)
    && debts.length === 2
    && debts.every(debtIsComplete)
    && isSe091Complete(state, property)
    && billingComplete(state, property);
}

export function canManageSector(role, sector) {
  if (role === ROLE.ADMIN) return true;
  if (sector === SECTOR.CREDIT) return role === ROLE.CREDIT;
  if (sector === SECTOR.REGULARIZATION || sector === SECTOR.GENERAL) return role === ROLE.FLAVIA;
  if (sector === SECTOR.DEBTS) return role === ROLE.PETERSON;
  return false;
}

export function nextStepAvailable(state, property, index) {
  if (index === 0) return true;
  const completed = completedStepCodes(state, property.id);
  return completed.has(flowFor(property)[index - 1].code);
}

export function requiredCreditDocuments(creditCase, extra = []) {
  const own = CREDIT_DOCUMENTS.filter(item => item.when(creditCase)).map(item => item.label);
  const spouseProfile = { job: creditCase.spouse_job, ir: creditCase.spouse_ir };
  const spouse = creditCase.married
    ? CREDIT_DOCUMENTS.filter(item => item.when(spouseProfile)).map(item => `Cônjuge · ${item.label}`)
    : [];
  return [...own, ...spouse, ...extra];
}

export function creditCaseComplete(state, creditCase) {
  const completed = new Set(state.creditDocuments.filter(item => item.investor_id === creditCase.investor_id && item.complete).map(item => item.label));
  const fieldsReady = CREDIT_FIELDS.every(([key]) => String(creditCase[key] ?? '').trim());
  return fieldsReady && requiredCreditDocuments(creditCase, state.settings.credit_extra_documents ?? []).every(label => completed.has(label));
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

// Anexos (fase 3). Os valores internos são os do enum public.attachment_kind.
export const ATTACHMENT_KINDS = Object.freeze({
  documento_foto: { label: 'Documento com foto (RG ou CNH)', hint: 'Frente e verso, legível', personal: true },
  comprovante_residencia: { label: 'Comprovante de residência', hint: 'Conta de luz, água ou telefone recente', personal: true },
  comprovante_renda: { label: 'Comprovante de renda', hint: 'Holerite ou extrato dos últimos 3 meses', personal: true },
  declaracao_ir: { label: 'Declaração de IR', hint: 'Último ano, com recibo de entrega', personal: true },
  certidao_estado_civil: { label: 'Certidão de estado civil', hint: 'Nascimento ou casamento', personal: true },
  proposta: { label: 'Proposta CAIXA', hint: 'Do imóvel', personal: false },
  boleto: { label: 'Boleto', hint: 'Do imóvel', personal: false },
  rgi: { label: 'Matrícula (RGI)', hint: 'Do imóvel', personal: false },
  iptu: { label: 'IPTU', hint: 'Do imóvel', personal: false },
  outro: { label: 'Outro documento', hint: '', personal: true },
});

// O que o cliente envia pelo portal.
export const CLIENT_REQUIRED_KINDS = Object.freeze(['documento_foto', 'comprovante_residencia', 'comprovante_renda', 'declaracao_ir']);

// Campos que a leitura por IA pode sugerir, onde cada um é gravado e como aparece.
export const AI_FIELDS = Object.freeze([
  { key: 'display_name', label: 'Nome completo', target: 'investor' },
  { key: 'cpf', label: 'CPF', target: 'investor' },
  { key: 'birth_date', label: 'Data de nascimento', target: 'investor' },
  { key: 'rg_number', label: 'RG', target: 'investor' },
  { key: 'address', label: 'Endereço', target: 'investor' },
  { key: 'city', label: 'Cidade', target: 'investor' },
  { key: 'state', label: 'UF', target: 'investor' },
  { key: 'cep', label: 'CEP', target: 'investor' },
  { key: 'email', label: 'E-mail', target: 'investor' },
  { key: 'mobile', label: 'Celular', target: 'investor' },
  { key: 'profession', label: 'Profissão', target: 'credit' },
  { key: 'income', label: 'Renda mensal', target: 'credit' },
]);

const comparable = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();

// Junta as leituras ainda não conferidas de uma pessoa: para cada campo, o valor mais recente
// e de qual documento veio. Campos iguais ao que já está na ficha são omitidos.
export function pendingSuggestions(attachments, investor, credit) {
  const read = attachments.filter(item => item.ai_status === 'lido' && item.ai_extracted).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const rows = [];
  for (const field of AI_FIELDS) {
    const source = read.find(item => item.ai_extracted.fields?.[field.key]);
    if (!source) continue;
    const value = source.ai_extracted.fields[field.key];
    const current = field.target === 'credit' ? credit?.[field.key] : investor?.[field.key];
    if (current != null && current !== '' && comparable(current) === comparable(field.key === 'income' ? Number(value) : value)) continue;
    if (field.key === 'income' && current != null && Number(current) === Number(value)) continue;
    rows.push({ ...field, value, current: current ?? null, source_id: source.id, source_kind: source.kind, source_type: source.ai_extracted.document_type });
  }
  const names = [...new Set(read.map(item => item.ai_extracted.fields?.display_name).filter(Boolean).map(comparable))];
  const warnings = read.flatMap(item => (item.ai_extracted.warnings ?? []).map(text => `${ATTACHMENT_KINDS[item.kind]?.label ?? 'Documento'}: ${text}`));
  if (names.length > 1) warnings.unshift('O nome não é o mesmo em todos os documentos. Confira antes de aplicar.');
  if (investor?.display_name && names.length === 1 && names[0] !== comparable(investor.display_name)) {
    warnings.unshift('O nome lido nos documentos é diferente do nome da ficha.');
  }
  return { rows, warnings, attachmentIds: read.map(item => item.id) };
}
