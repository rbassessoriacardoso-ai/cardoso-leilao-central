import {
  BILLING_STEPS,
  FINAL_DOCUMENTS,
  FLOWS,
  INITIAL_DOCUMENTS,
  NEGOTIATED,
  ROLE,
  ROLE_LABEL,
  SECTOR,
  canManageSector,
  creditIsValid,
  debtChangeError,
  debtsReleased,
  flowFor,
  isReadyForBilling,
} from './domain.js';

const STORAGE_KEY = 'cardoso-leilao-v03-demo';
const SESSION_KEY = 'cardoso-leilao-v03-demo-session';

export const DEMO_ACCOUNTS = Object.freeze([
  { cpf: 'DEMO-ADMIN', password: 'Demo@123', role: ROLE.ADMIN, name: 'Administrador Demo' },
  { cpf: 'DEMO-CREDITO', password: 'Demo@123', role: ROLE.CREDIT, name: 'Crédito Demo' },
  { cpf: 'DEMO-FLAVIA', password: 'Demo@123', role: ROLE.FLAVIA, name: 'Flávia Demo' },
  { cpf: 'DEMO-PETERSON', password: 'Demo@123', role: ROLE.PETERSON, name: 'Peterson Demo' },
  { cpf: 'DEMO-INVESTIDOR', password: 'Demo@123', role: ROLE.INVESTOR, name: 'Investidor Alfa', investorId: 'inv-alfa' },
]);

const iso = () => new Date().toISOString();
const id = prefix => `${prefix}-${crypto.randomUUID()}`;

function newCreditCase(investorId, overrides = {}) {
  return {
    investor_id: investorId,
    email: '', phone: '', profession: '', income: '', pis: '',
    married: false, job: 'CLT', spouse_job: 'CLT', ir: false, spouse_ir: false,
    status: 'Aguardando documentos', approved_limit: 0, validity: '', requested_amount: null, approved_at: null, rejection_reason: null, notes: null,
    ...overrides,
  };
}

function lead(leadId, name, overrides = {}) {
  return {
    id: leadId, display_name: name, external_ref: null, active: true, crm_stage: 'Novo', cpf: null, mobile: null, phone: null,
    email: null, interest: null, purpose: null, origin: null, city: null, state: null, notes: null,
    last_contact_at: null, next_contact_at: null, lost_reason: null, converted_at: null, created_at: iso(), ...overrides,
  };
}

function seed() {
  const properties = [
    { id: 'prop-ipes', investor_id: 'inv-alfa', name: 'Condomínio dos Ipês · Casa 42', purchase_mode: 'À vista', sale_value: 125000, commission_rate: 5, active: true, boleto_value: 6250, boleto_issued_at: '2026-12-01', boleto_due_at: '2026-12-04', boleto_paid_at: '2026-12-03', itbi_value: 2500, itbi_issued_at: '2026-12-05', itbi_due_at: '2026-12-08', itbi_paid_at: null },
    { id: 'prop-guanabara', investor_id: 'inv-alfa', name: 'Completo Guanabara · Apto 304', purchase_mode: 'FGTS', sale_value: 150000, commission_rate: 5, active: true, boleto_value: 7500, boleto_issued_at: '2026-12-07', boleto_due_at: '2026-12-10', boleto_paid_at: null, fgts_value: 142500, own_funds_value: 7500 },
    { id: 'prop-imperial', investor_id: 'inv-beta', name: 'Jardim Imperial · Apto 203', purchase_mode: 'Financiado', sale_value: 98000, commission_rate: 5, active: true },
    { id: 'prop-aurora', investor_id: 'inv-beta', name: 'Residencial Aurora · Apto 12', purchase_mode: 'À vista', sale_value: 142000, commission_rate: 5, active: true, boleto_paid_at: '2026-09-02', itbi_paid_at: '2026-09-20', escritura_signed_at: '2026-10-01', registry_protocol: 'PROT-DEMO-77', registry_entered_at: '2026-10-03' },
    { id: 'prop-serra', investor_id: 'inv-alfa', name: 'Vila da Serra · Casa 7', purchase_mode: 'À vista', sale_value: 118000, commission_rate: 5, active: true, boleto_paid_at: '2026-08-10', itbi_paid_at: '2026-08-25', escritura_signed_at: '2026-09-02', registry_protocol: 'PROT-DEMO-52', registry_entered_at: '2026-09-04' },
  ];
  const finished = ['prop-aurora', 'prop-serra'];
  const journeySteps = [];
  for (const property of properties) {
    flowFor(property).forEach((item, position) => journeySteps.push({
      id: id('step'), property_id: property.id, step_code: item.code, label: item.label,
      position, sector: item.sector, completed_at: null,
    }));
  }
  journeySteps.find(item => item.property_id === 'prop-ipes' && item.step_code === 'proposta_feita').completed_at = iso();
  journeySteps.find(item => item.property_id === 'prop-ipes' && item.step_code === 'lance_pago').completed_at = iso();
  journeySteps.find(item => item.property_id === 'prop-guanabara' && item.step_code === 'proposta_feita').completed_at = iso();
  journeySteps.filter(item => finished.includes(item.property_id)).forEach(item => { item.completed_at = iso(); });

  const documents = [];
  for (const property of properties) {
    const definitions = [...INITIAL_DOCUMENTS, ...FINAL_DOCUMENTS, ...(property.purchase_mode === 'Financiado' ? [{ code: 'contrato_caixa_registrado', label: 'Contrato CAIXA registrado', sector: SECTOR.REGULARIZATION }] : [])];
    definitions.forEach(definition => documents.push({
      id: id('doc'), property_id: property.id, code: definition.code, label: definition.label,
      sector: definition.sector, required: true, checked_at: finished.includes(property.id) || (property.id === 'prop-ipes' && INITIAL_DOCUMENTS.some(item => item.code === definition.code)) ? iso() : null,
      storage_path: null,
    }));
  }

  const debts = properties.flatMap(property => [
    { id: id('debt'), property_id: property.id, kind: 'IPTU', responsibility: 'Compartilhada', payment_confirmed: false, certificate_confirmed: false, status: 'triagem', ...(property.id === 'prop-ipes' ? { total_amount: 1840, investor_share: 640, caixa_share: 1200, reference_period: '2024 a 2026', contact_name: 'Prefeitura de Niterói · IPTU', contact_phone: '(21) 2620-0000', status: 'aguardando_documentos' } : {}) },
    { id: id('debt'), property_id: property.id, kind: 'Condomínio', responsibility: 'CAIXA', payment_confirmed: false, certificate_confirmed: false, status: 'triagem', ...(property.id === 'prop-ipes' ? { total_amount: 3200, investor_share: 0, caixa_share: 3200, reference_period: 'jan a nov 2026', contact_name: 'Administradora Exemplo (fictícia)', contact_email: 'cobranca@exemplo.invalid', status: 'pronto_envio' } : {}) },
  ]);

  const billingSteps = properties.flatMap(property => BILLING_STEPS.map(([code, label], position) => ({
    id: id('billing'), property_id: property.id, step_code: code, label, position,
    completed_at: property.id === 'prop-serra' && position <= 3 ? iso() : null,
  })));
  debts.filter(item => finished.includes(item.property_id)).forEach(item => Object.assign(item, { status: 'concluido', total_amount: 0, investor_share: 0, caixa_share: 0, certificate_confirmed: true, concluded_at: iso() }));

  return {
    version: 8,
    investors: [
      lead('inv-alfa', 'Investidor Alfa', { external_ref: 'DEMO-01', crm_stage: NEGOTIATED, cpf: '11144477735', mobile: '(21) 99999-0001', email: 'alfa@exemplo.invalid', interest: 'À vista', purpose: 'Investimento', origin: 'Indicação', converted_at: iso() }),
      lead('inv-beta', 'Investidor Beta', { external_ref: 'DEMO-02', crm_stage: NEGOTIATED, cpf: '22255588846', mobile: '(21) 99999-0002', interest: 'Financiado', purpose: 'Moradia', origin: 'YouTube', converted_at: iso() }),
      lead('lead-carla', 'Carla Fictícia', { mobile: '(21) 98888-0003', interest: 'Financiado', purpose: 'Moradia', origin: 'YouTube' }),
      lead('lead-diego', 'Diego Fictício', { crm_stage: 'Em atendimento', interest: 'À vista', purpose: 'Investimento', origin: 'Instagram', last_contact_at: '2026-12-05' }),
      lead('lead-elisa', 'Elisa Fictícia', { crm_stage: 'Pendente de retorno', interest: 'FGTS', purpose: 'Moradia', origin: 'Indicação', next_contact_at: '2026-12-09' }),
    ],
    properties,
    journeySteps,
    documents,
    registryRequirements: [],
    debts,
    creditCases: [newCreditCase('inv-alfa'), newCreditCase('inv-beta', { status: 'Aprovado', approved_limit: 90000, requested_amount: 95000, approved_at: '2026-12-02', validity: '2027-03-02', profession: 'Professora', income: 6200, email: 'beta@exemplo.invalid', phone: '(21) 99999-0002', pis: '000.00000.00-0' })],
    creditDocuments: [],
    se091: [],
    billingSteps,
    invoiceBatches: [{ id: 'invoice-demo-1', invoice_number: 'NF 2026/118 (fictícia)', property_ids: ['prop-serra'], amount: 5900, created_at: iso() }],
    settings: { extra_documents: [], credit_extra_documents: [] },
    auditLog: [],
    attachments: finished.flatMap(propertyId => ['rgi', 'iptu'].map(kind => ({
      id: id('att'), investor_id: properties.find(item => item.id === propertyId).investor_id, property_id: propertyId, kind,
      file_name: kind === 'rgi' ? 'Matrícula atualizada (fictícia).pdf' : 'IPTU em nome do comprador (fictício).pdf', mime_type: 'application/pdf', size_bytes: 1000,
      storage_path: `people/demo/${propertyId}-${kind}`, uploaded_by_name: 'Flávia Demo', uploaded_by_client: false, ai_status: 'pendente', ai_extracted: null,
      ai_error: null, ai_read_at: null, reviewed_at: null, created_at: iso(),
    }))),
  };
}

function clone(value) {
  return structuredClone(value);
}

export class DemoStore {
  constructor() {
    this.state = this.#read();
    this.state.attachments ??= [];
    this.files = new Map();
  }

  #read() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return saved?.version === 8 ? saved : seed();
    } catch {
      return seed();
    }
  }

  #write() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
  }

  #profileFor(account) {
    return {
      user_id: `demo-${account.role}`,
      display_name: account.name,
      app_role: account.role,
      access_level: account.role === ROLE.ADMIN ? 'admin' : account.role === ROLE.INVESTOR ? 'investidor' : 'setor',
      investor_id: account.investorId ?? null,
      active: true,
    };
  }

  #audit(tableName, recordId, action, sector = SECTOR.GENERAL, investorId = null, summary = '') {
    const profile = this.getSession();
    this.state.auditLog.unshift({
      id: id('audit'), occurred_at: iso(), table_name: tableName, record_id: recordId, action,
      sector, investor_id: investorId, actor_name: profile?.display_name ?? 'Sistema', summary,
    });
  }

  getSession() {
    const role = sessionStorage.getItem(SESSION_KEY);
    const account = DEMO_ACCOUNTS.find(item => item.role === role);
    return account ? this.#profileFor(account) : null;
  }

  async signIn(cpf, password) {
    const account = DEMO_ACCOUNTS.find(item => item.cpf.toUpperCase() === String(cpf).toUpperCase() && item.password === password);
    if (!account) throw new Error('Identificador ou senha de demonstração inválidos.');
    sessionStorage.setItem(SESSION_KEY, account.role);
    return this.#profileFor(account);
  }

  async setDemoRole(role) {
    const account = DEMO_ACCOUNTS.find(item => item.role === role);
    if (!account) throw new Error('Perfil de demonstração desconhecido.');
    sessionStorage.setItem(SESSION_KEY, role);
    return this.#profileFor(account);
  }

  async signOut() {
    sessionStorage.removeItem(SESSION_KEY);
  }

  async loadState(profile = this.getSession()) {
    const state = clone(this.state);
    state.profiles = DEMO_ACCOUNTS.map(account => this.#profileFor(account));
    if (profile?.app_role === ROLE.INVESTOR) {
      const propertyIds = new Set(state.properties.filter(item => item.investor_id === profile.investor_id).map(item => item.id));
      state.investors = state.investors.filter(item => item.id === profile.investor_id);
      state.properties = state.properties.filter(item => propertyIds.has(item.id));
      for (const key of ['journeySteps', 'documents', 'registryRequirements', 'debts', 'se091', 'billingSteps']) {
        state[key] = state[key].filter(item => propertyIds.has(item.property_id));
      }
      state.creditCases = state.creditCases.filter(item => item.investor_id === profile.investor_id);
      state.creditDocuments = state.creditDocuments.filter(item => item.investor_id === profile.investor_id);
      state.invoiceBatches = [];
      state.auditLog = [];
      state.attachments = state.attachments.filter(item => item.investor_id === profile.investor_id);
    } else if (profile?.app_role === ROLE.CREDIT) {
      state.documents = state.documents.filter(item => ['contrato_caixa_registrado', 'rgi_registrado'].includes(item.code));
      state.registryRequirements = [];
      state.debts = [];
      state.billingSteps = [];
      state.invoiceBatches = [];
    } else if (profile?.app_role === ROLE.FLAVIA) {
      state.investors = state.investors.filter(item => item.crm_stage === NEGOTIATED);
      state.debts = [];
      state.creditCases = [];
      state.creditDocuments = [];
      state.se091 = [];
      state.billingSteps = [];
      state.invoiceBatches = [];
    } else if (profile?.app_role === ROLE.PETERSON) {
      state.investors = state.investors.filter(item => item.crm_stage === NEGOTIATED);
      state.attachments = state.attachments.filter(item => ['proposta', 'boleto'].includes(item.kind));
      state.documents = [];
      state.registryRequirements = [];
      state.creditCases = [];
      state.creditDocuments = [];
      state.se091 = [];
      state.billingSteps = [];
      state.invoiceBatches = [];
    }
    state.attachments ??= [];
    const visible = new Set(state.investors.map(item => item.id));
    state.attachments = state.attachments.filter(item => visible.has(item.investor_id));
    return state;
  }

  async uploadAttachment({ investorId, propertyId = null, kind, file }) {
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) throw new Error('Envie PDF, JPG ou PNG.');
    if (file.size > 10 * 1024 * 1024) throw new Error('O arquivo passa de 10 MB.');
    const profile = this.getSession();
    const attachment = {
      id: id('att'), investor_id: investorId, property_id: propertyId || null, kind,
      file_name: file.name.slice(0, 200), mime_type: file.type, size_bytes: file.size,
      storage_path: `people/${investorId}/${id('file')}`, uploaded_by_name: profile?.display_name ?? 'Sistema',
      uploaded_by_client: profile?.app_role === ROLE.INVESTOR, ai_status: 'pendente', ai_extracted: null,
      ai_error: null, ai_read_at: null, reviewed_at: null, created_at: iso(),
    };
    this.files.set(attachment.id, URL.createObjectURL(file));
    this.state.attachments.unshift(attachment);
    this.#audit('attachments', attachment.id, 'INSERT', SECTOR.CREDIT, investorId, `Documento ${kind.replaceAll('_', ' ')} enviado`);
    this.#write();
    return attachment;
  }

  // Leitura simulada: no modo demonstrativo não há IA; devolve dados fictícios por tipo de documento.
  async readAttachment(attachmentId) {
    const item = this.state.attachments.find(entry => entry.id === attachmentId);
    if (!item || !['pendente', 'erro', 'indisponivel'].includes(item.ai_status)) return { ok: true, status: item?.ai_status };
    await new Promise(resolve => setTimeout(resolve, 900));
    const person = this.state.investors.find(entry => entry.id === item.investor_id);
    const first = (person?.display_name ?? 'Cliente').split(' ')[0];
    const samples = {
      documento_foto: { document_type: 'CNH', fields: { display_name: `${first} Aparecida Teste`, cpf: '52998224725', birth_date: '1985-03-14', rg_number: '12.345.678-9' }, warnings: [] },
      comprovante_residencia: { document_type: 'Comprovante de residência', fields: { display_name: `${first} Aparecida Teste`, address: 'Rua das Flores, 120, Centro', city: 'Niterói', state: 'RJ', cep: '24020000' }, warnings: [] },
      comprovante_renda: { document_type: 'Holerite', fields: { display_name: `${first} Aparecida Teste`, income: '4850.00', profession: 'Analista administrativa' }, warnings: [] },
      declaracao_ir: { document_type: 'Declaração de IR', fields: { display_name: `${first} Aparecida Teste`, cpf: '52998224725', income: '5120.00' }, warnings: ['Recibo de entrega não encontrado no arquivo.'] },
    };
    Object.assign(item, { ai_status: 'lido', ai_read_at: iso(), ai_extracted: samples[item.kind] ?? { document_type: 'Outro', fields: {}, warnings: [] } });
    this.#write();
    return { ok: true, status: 'lido' };
  }

  async attachmentUrl(attachment) {
    const url = this.files.get(attachment.id);
    if (!url) throw new Error('No modo demonstrativo o arquivo só fica disponível até recarregar a página.');
    return url;
  }

  async reviewAttachments(attachmentIds, status) {
    for (const item of this.state.attachments) {
      if (attachmentIds.includes(item.id)) Object.assign(item, { ai_status: status, reviewed_at: iso() });
    }
    this.#write();
  }

  async createAccess() {
    throw new Error('A criação de acessos só existe no modo Supabase real.');
  }

  #assertUniqueCpf(cpf, ignoreId = null) {
    if (cpf && this.state.investors.some(item => item.cpf === cpf && item.id !== ignoreId)) {
      throw new Error('Já existe um cadastro com este CPF. Procure a pessoa no CRM ou em Investidores.');
    }
  }

  async createInvestor(input) {
    this.#assertUniqueCpf(input.cpf);
    const investor = lead(id('investor'), input.display_name.trim(), { ...input, display_name: input.display_name.trim() });
    if (investor.crm_stage === NEGOTIATED) investor.converted_at = iso();
    this.state.investors.push(investor);
    if (investor.crm_stage === NEGOTIATED) this.state.creditCases.push(newCreditCase(investor.id));
    this.#audit('investors', investor.id, 'INSERT', SECTOR.CREDIT, investor.id, `${investor.display_name} · ${investor.crm_stage}`);
    this.#write();
    return investor;
  }

  async updateInvestor(investorId, changes) {
    const investor = this.state.investors.find(item => item.id === investorId);
    if (!investor) throw new Error('Cadastro não encontrado.');
    if ('cpf' in changes) this.#assertUniqueCpf(changes.cpf, investorId);
    if (investor.crm_stage === NEGOTIATED && changes.crm_stage && changes.crm_stage !== NEGOTIATED
      && this.state.properties.some(item => item.investor_id === investorId && item.active)) {
      throw new Error('Este cliente já tem imóvel vinculado e não pode voltar para o CRM.');
    }
    const becameNegotiated = changes.crm_stage === NEGOTIATED && investor.crm_stage !== NEGOTIATED;
    Object.assign(investor, changes);
    if (becameNegotiated) {
      investor.converted_at = investor.converted_at ?? iso();
      if (!this.state.creditCases.some(item => item.investor_id === investorId)) this.state.creditCases.push(newCreditCase(investorId));
    }
    this.#audit('investors', investorId, 'UPDATE', SECTOR.CREDIT, investorId, `${investor.display_name} · ${investor.crm_stage}`);
    this.#write();
  }

  async requestCredit(investorId) {
    if (!this.state.creditCases.some(item => item.investor_id === investorId)) this.state.creditCases.push(newCreditCase(investorId));
    this.#audit('credit_cases', investorId, 'INSERT', SECTOR.CREDIT, investorId, 'Análise de crédito solicitada');
    this.#write();
  }

  async createProperty(input) {
    const buyer = this.state.investors.find(item => item.id === input.investor_id);
    if (buyer?.crm_stage !== NEGOTIATED) throw new Error('Marque o cliente como negociado antes de vincular um imóvel.');
    if (!buyer.cpf) throw new Error('Informe o CPF do cliente antes de vincular um imóvel.');
    if (input.caixa_property_ref && this.state.properties.some(item => item.caixa_property_ref === input.caixa_property_ref)) throw new Error('Já existe um imóvel com este código CAIXA.');
    if (input.purchase_mode === 'Financiado' && !creditIsValid(this.state.creditCases.find(item => item.investor_id === input.investor_id))) {
      throw new Error('Financiado exige crédito aprovado e dentro da validade antes da proposta.');
    }
    const property = {
      ...input, id: id('property'), investor_id: input.investor_id, name: input.name.trim(), purchase_mode: input.purchase_mode,
      sale_value: Number(input.sale_value), commission_rate: Number(input.commission_rate || 5), active: true,
    };
    this.state.properties.push(property);
    flowFor(property).forEach((item, position) => this.state.journeySteps.push({
      id: id('step'), property_id: property.id, step_code: item.code, label: item.label, position, sector: item.sector, completed_at: null,
    }));
    const definitions = [...INITIAL_DOCUMENTS, ...FINAL_DOCUMENTS, ...(property.purchase_mode === 'Financiado' ? [{ code: 'contrato_caixa_registrado', label: 'Contrato CAIXA registrado', sector: SECTOR.REGULARIZATION }] : []), ...(this.state.settings.extra_documents ?? []).map(label => ({ code: `extra:${label}`, label, sector: SECTOR.REGULARIZATION }))];
    definitions.forEach(definition => this.state.documents.push({ id: id('doc'), property_id: property.id, ...definition, required: true, checked_at: null, storage_path: null }));
    ['IPTU', 'Condomínio'].forEach((kind, index) => this.state.debts.push({ id: id('debt'), property_id: property.id, kind, responsibility: index ? 'CAIXA' : 'Compartilhada', payment_confirmed: false, certificate_confirmed: false, status: 'triagem' }));
    BILLING_STEPS.forEach(([code, label], position) => this.state.billingSteps.push({ id: id('billing'), property_id: property.id, step_code: code, label, position, completed_at: null }));
    this.#audit('properties', property.id, 'INSERT', SECTOR.GENERAL, property.investor_id, 'Imóvel fictício cadastrado');
    this.#write();
    return property;
  }

  async toggleJourneyStep(propertyId, stepCode) {
    const item = this.state.journeySteps.find(row => row.property_id === propertyId && row.step_code === stepCode);
    if (!item) throw new Error('Etapa não encontrada.');
    const owner = this.state.properties.find(row => row.id === propertyId);
    if (!item.completed_at) {
      const previous = this.state.journeySteps.find(row => row.property_id === propertyId && row.position === item.position - 1);
      if (previous && !previous.completed_at) throw new Error('Conclua a etapa anterior primeiro');
      if (stepCode === 'proposta_feita' && owner?.purchase_mode === 'Financiado' && !creditIsValid(this.state.creditCases.find(row => row.investor_id === owner.investor_id))) {
        throw new Error('O crédito deste cliente não está aprovado ou venceu. Renove a aprovação antes da proposta.');
      }
      if (stepCode === 'lance_pago' && !owner?.boleto_paid_at) throw new Error('Registre a data de pagamento do boleto antes de concluir esta etapa.');
      if (stepCode === 'itbi' && !owner?.itbi_paid_at) throw new Error('Registre a data de pagamento do ITBI antes de concluir esta etapa.');
      if (stepCode === 'escritura' && !owner?.escritura_signed_at) throw new Error('Registre a data da escritura antes de concluir esta etapa.');
      if (stepCode === 'entrada_registro' && !(owner?.registry_protocol && owner?.registry_entered_at)) throw new Error('Informe o protocolo e a data de entrada no cartório.');
      if (stepCode === 'registro_concluido' && this.state.registryRequirements.some(row => row.property_id === propertyId && row.status !== 'cumprida' && !row.resolved_at)) throw new Error('Resolva as exigências do cartório antes de concluir o registro');
      if (stepCode === 'registro_concluido' && !this.state.attachments.some(row => row.property_id === propertyId && row.kind === 'rgi')) throw new Error('Arquive o RGI (matrícula atualizada) nos arquivos do imóvel antes de concluir o registro.');
      if (stepCode === 'iptu_atualizado' && !this.state.attachments.some(row => row.property_id === propertyId && row.kind === 'iptu')) throw new Error('Arquive o IPTU em nome do comprador nos arquivos do imóvel antes de concluir.');
    }
    item.completed_at = item.completed_at ? null : iso();
    if (!item.completed_at) {
      this.state.journeySteps.filter(row => row.property_id === propertyId && row.position > item.position).forEach(row => { row.completed_at = null; });
      this.state.billingSteps.filter(row => row.property_id === propertyId).forEach(row => { row.completed_at = null; });
      this.state.se091.filter(row => row.property_id === propertyId).forEach(row => { row.documentation_sent_at = null; row.guarantee_release_confirmed_at = null; });
    } else if (stepCode === 'registro_concluido') {
      const codes = owner.purchase_mode === 'Financiado' ? ['rgi_registrado', 'contrato_caixa_registrado'] : ['rgi_registrado'];
      this.state.documents.filter(row => row.property_id === propertyId && codes.includes(row.code)).forEach(row => { row.checked_at ||= iso(); });
      if (owner.purchase_mode === 'Financiado' && !this.state.se091.some(row => row.property_id === propertyId)) {
        this.state.se091.push({ property_id: propertyId, documentation_sent_at: null, guarantee_release_confirmed_at: null, created_at: iso() });
      }
    } else if (stepCode === 'iptu_atualizado') {
      this.state.documents.filter(row => row.property_id === propertyId && row.code === 'iptu_atualizado').forEach(row => { row.checked_at ||= iso(); });
    }
    const property = this.state.properties.find(row => row.id === propertyId);
    this.#audit('journey_steps', item.id, 'UPDATE', item.sector, property?.investor_id, `${item.label}: ${item.completed_at ? 'concluída' : 'reaberta'}`);
    this.#write();
  }

  async setPropertyPayment(propertyId, payment) {
    const property = this.state.properties.find(row => row.id === propertyId);
    if (!property) throw new Error('Imóvel não encontrado');
    if (payment.boleto_due_at && payment.boleto_issued_at && payment.boleto_due_at < payment.boleto_issued_at) throw new Error('O vencimento não pode ser antes da emissão.');
    Object.assign(property, payment);
    this.#audit('properties', propertyId, 'UPDATE', SECTOR.GENERAL, property.investor_id, `${property.name} · boleto atualizado`);
    this.#write();
  }

  async setPropertyRegularization(propertyId, changes) {
    const property = this.state.properties.find(row => row.id === propertyId);
    if (!property) throw new Error('Imóvel não encontrado');
    if (changes.itbi_due_at && changes.itbi_issued_at && changes.itbi_due_at < changes.itbi_issued_at) throw new Error('O vencimento do ITBI não pode ser antes da emissão da guia.');
    Object.assign(property, changes);
    this.#audit('properties', propertyId, 'UPDATE', SECTOR.REGULARIZATION, property.investor_id, `${property.name} · regularização atualizada`);
    this.#write();
  }

  async toggleDocument(propertyId, code) {
    const item = this.state.documents.find(row => row.property_id === propertyId && row.code === code);
    if (!item) throw new Error('Documento não encontrado.');
    item.checked_at = item.checked_at ? null : iso();
    const property = this.state.properties.find(row => row.id === propertyId);
    this.#audit('documents', item.id, 'UPDATE', item.sector, property?.investor_id, `${item.label}: ${item.checked_at ? 'confirmado' : 'reaberto'}`);
    this.#write();
  }

  async addRequirement(propertyId, description, dueAt = null) {
    const property = this.state.properties.find(row => row.id === propertyId);
    const requirement = { id: id('requirement'), property_id: propertyId, description: description.trim(), status: 'aberta', due_at: dueAt || null, notes: null, resolved_at: null, created_at: iso() };
    this.state.registryRequirements.push(requirement);
    this.state.journeySteps.filter(row => row.property_id === propertyId && row.step_code === 'registro_concluido').forEach(row => { row.completed_at = null; });
    this.#audit('registry_requirements', requirement.id, 'INSERT', SECTOR.REGULARIZATION, property?.investor_id, description.trim());
    this.#write();
  }

  async updateRequirement(requirementId, changes) {
    const item = this.state.registryRequirements.find(row => row.id === requirementId);
    if (!item) throw new Error('Exigência não encontrada.');
    Object.assign(item, changes);
    if ('status' in changes) item.resolved_at = changes.status === 'cumprida' ? (item.resolved_at || iso()) : null;
    const property = this.state.properties.find(row => row.id === item.property_id);
    this.#audit('registry_requirements', item.id, 'UPDATE', SECTOR.REGULARIZATION, property?.investor_id, `${item.description}: ${item.status.replace('_', ' ')}`);
    this.#write();
  }

  async toggleRequirement(requirementId) {
    const item = this.state.registryRequirements.find(row => row.id === requirementId);
    if (!item) throw new Error('Exigência não encontrada.');
    item.resolved_at = item.resolved_at ? null : iso();
    item.status = item.resolved_at ? 'cumprida' : 'aberta';
    const property = this.state.properties.find(row => row.id === item.property_id);
    this.#audit('registry_requirements', item.id, 'UPDATE', SECTOR.REGULARIZATION, property?.investor_id, `${item.description}: ${item.resolved_at ? 'resolvida' : 'reaberta'}`);
    this.#write();
  }

  async updateDebt(debtId, changes) {
    const item = this.state.debts.find(row => row.id === debtId);
    if (!item) throw new Error('Débito não encontrado.');
    const next = { ...item, ...changes };
    if ('responsibility' in changes && changes.responsibility !== item.responsibility) {
      next.payment_confirmed = false;
      next.certificate_confirmed = false;
    }
    const owner = this.state.properties.find(row => row.id === item.property_id);
    const error = debtChangeError(item, next, debtsReleased(this.state, owner));
    if (error) throw new Error(error);
    if (next.status !== item.status) {
      if (next.status === 'enviado_caixa') next.sent_at = next.sent_at || iso();
      if (['triagem', 'aguardando_documentos', 'pronto_envio'].includes(next.status)) next.sent_at = null;
      next.concluded_at = next.status === 'concluido' ? iso() : null;
    }
    Object.assign(item, next);
    const property = this.state.properties.find(row => row.id === item.property_id);
    this.#audit('debts', item.id, 'UPDATE', SECTOR.DEBTS, property?.investor_id, `${item.kind} atualizado`);
    this.#write();
  }

  async updateCreditCase(investorId, changes) {
    let item = this.state.creditCases.find(row => row.investor_id === investorId);
    if (!item) {
      item = newCreditCase(investorId);
      this.state.creditCases.push(item);
    }
    const next = { ...item, ...changes };
    if ('status' in changes && changes.status !== item.status) {
      if (next.status === 'Aprovado') {
        if (!(Number(next.approved_limit) > 0)) throw new Error('Informe o valor aprovado antes de aprovar o crédito.');
        if (!next.validity) throw new Error('Informe a validade da aprovação.');
        next.approved_at = next.approved_at || new Date().toISOString().slice(0, 10);
      }
      if (next.status === 'Reprovado' && !String(next.rejection_reason ?? '').trim()) throw new Error('Informe o motivo da reprovação.');
      next.analyst_name = this.getSession()?.display_name;
    }
    if (next.status !== 'Aprovado') next.approved_at = null;
    Object.assign(item, next);
    this.#audit('credit_cases', investorId, 'UPDATE', SECTOR.CREDIT, investorId, 'Dossiê de crédito atualizado');
    this.#write();
  }

  async toggleCreditDocument(investorId, label) {
    let item = this.state.creditDocuments.find(row => row.investor_id === investorId && row.label === label);
    if (!item) {
      item = { id: id('credit-doc'), investor_id: investorId, label, complete: true };
      this.state.creditDocuments.push(item);
    } else item.complete = !item.complete;
    this.#audit('credit_documents', item.id, 'UPDATE', SECTOR.CREDIT, investorId, `${label}: ${item.complete ? 'confirmado' : 'reaberto'}`);
    this.#write();
  }

  async updateSe091(propertyId, field, checked) {
    let item = this.state.se091.find(row => row.property_id === propertyId);
    if (!item) {
      item = { property_id: propertyId, documentation_sent_at: null, guarantee_release_confirmed_at: null };
      this.state.se091.push(item);
    }
    item[field] = checked ? iso() : null;
    if (field === 'documentation_sent_at' && !checked) item.guarantee_release_confirmed_at = null;
    const property = this.state.properties.find(row => row.id === propertyId);
    this.#audit('se091', propertyId, 'UPDATE', SECTOR.CREDIT, property?.investor_id, 'SE 091 atualizado');
    this.#write();
  }

  async toggleBillingStep(propertyId, stepCode) {
    const item = this.state.billingSteps.find(row => row.property_id === propertyId && row.step_code === stepCode);
    if (!item) throw new Error('Etapa de faturamento não encontrada.');
    const property = this.state.properties.find(row => row.id === propertyId);
    if (!item.completed_at) {
      if (stepCode === 'nota_fiscal_emitida') throw new Error('Registre a nota fiscal por um lote');
      if (stepCode === 'comissao_recebida') throw new Error('Registre o recebimento com valor e data');
      if (!isReadyForBilling(this.state, property)) throw new Error('O imóvel só fica apto a faturar com o registro concluído e o RGI e o IPTU arquivados.');
      const previous = this.state.billingSteps.find(row => row.property_id === propertyId && row.position === item.position - 1);
      if (previous && !previous.completed_at) throw new Error('Conclua a etapa anterior do faturamento');
    }
    item.completed_at = item.completed_at ? null : iso();
    if (!item.completed_at) {
      this.state.billingSteps.filter(row => row.property_id === propertyId && row.position > item.position).forEach(row => { row.completed_at = null; });
      Object.assign(property, { commission_received_value: null, commission_received_at: null });
    }
    this.#audit('billing_steps', item.id, 'UPDATE', SECTOR.BILLING, property?.investor_id, `${item.label}: ${item.completed_at ? 'concluída' : 'reaberta'}`);
    this.#write();
  }

  async registerCommissionReceipt(propertyId, value, receivedAt) {
    const property = this.state.properties.find(row => row.id === propertyId);
    if (!(Number(value) > 0)) throw new Error('Informe o valor recebido.');
    if (!receivedAt) throw new Error('Informe a data do recebimento.');
    const sent = this.state.billingSteps.find(row => row.property_id === propertyId && row.step_code === 'nota_fiscal_enviada');
    if (!sent?.completed_at) throw new Error('Envie a nota fiscal antes de registrar o recebimento.');
    Object.assign(property, { commission_received_value: Number(value), commission_received_at: receivedAt });
    const step = this.state.billingSteps.find(row => row.property_id === propertyId && row.step_code === 'comissao_recebida');
    step.completed_at = iso();
    this.#audit('billing_steps', step.id, 'UPDATE', SECTOR.BILLING, property.investor_id, `Comissão recebida · ${property.name}`);
    this.#write();
  }

  async createInvoiceBatch(number, propertyIds) {
    if (this.state.invoiceBatches.some(item => item.invoice_number === number)) throw new Error('Nota fiscal já cadastrada.');
    const amount = propertyIds.reduce((total, propertyId) => {
      const property = this.state.properties.find(item => item.id === propertyId);
      return total + Number(property?.sale_value ?? 0) * Number(property?.commission_rate ?? 0) / 100;
    }, 0);
    const batch = { id: id('invoice'), invoice_number: number, property_ids: [...propertyIds], amount, created_at: iso() };
    this.state.invoiceBatches.push(batch);
    propertyIds.forEach(propertyId => {
      const stepItem = this.state.billingSteps.find(item => item.property_id === propertyId && item.step_code === 'nota_fiscal_emitida');
      if (stepItem) stepItem.completed_at = iso();
    });
    this.#audit('invoice_batches', batch.id, 'INSERT', SECTOR.BILLING, null, `NF ${number}`);
    this.#write();
  }

  async addSettingDocument(kind, label) {
    const key = kind === 'credit' ? 'credit_extra_documents' : 'extra_documents';
    if (!this.state.settings[key].includes(label)) this.state.settings[key].push(label);
    if (kind !== 'credit') {
      for (const property of this.state.properties) {
        if (!this.state.documents.some(item => item.property_id === property.id && item.label === label)) {
          this.state.documents.push({ id: id('doc'), property_id: property.id, code: `extra:${label}`, label, sector: SECTOR.REGULARIZATION, required: true, checked_at: null, storage_path: null });
        }
      }
    }
    this.#audit('app_settings', key, 'UPDATE', SECTOR.GENERAL, null, label);
    this.#write();
  }

  async resetDemo() {
    this.state = seed();
    this.#write();
  }
}
