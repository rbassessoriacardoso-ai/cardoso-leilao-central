import {
  BILLING_STEPS,
  FINAL_DOCUMENTS,
  FLOWS,
  INITIAL_DOCUMENTS,
  ROLE,
  ROLE_LABEL,
  SECTOR,
  canManageSector,
  flowFor,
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
    status: 'Coleta', approved_limit: 0, validity: '',
    ...overrides,
  };
}

function seed() {
  const properties = [
    { id: 'prop-ipes', investor_id: 'inv-alfa', name: 'Condomínio dos Ipês · Casa 42', purchase_mode: 'À vista', sale_value: 125000, commission_rate: 5, active: true },
    { id: 'prop-guanabara', investor_id: 'inv-alfa', name: 'Completo Guanabara · Apto 304', purchase_mode: 'FGTS', sale_value: 150000, commission_rate: 5, active: true },
    { id: 'prop-imperial', investor_id: 'inv-beta', name: 'Jardim Imperial · Apto 203', purchase_mode: 'Financiado', sale_value: 98000, commission_rate: 5, active: true },
  ];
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

  const documents = [];
  for (const property of properties) {
    const definitions = [...INITIAL_DOCUMENTS, ...FINAL_DOCUMENTS, ...(property.purchase_mode === 'Financiado' ? [{ code: 'contrato_caixa_registrado', label: 'Contrato CAIXA registrado', sector: SECTOR.REGULARIZATION }] : [])];
    definitions.forEach(definition => documents.push({
      id: id('doc'), property_id: property.id, code: definition.code, label: definition.label,
      sector: definition.sector, required: true, checked_at: property.id === 'prop-ipes' && INITIAL_DOCUMENTS.some(item => item.code === definition.code) ? iso() : null,
      storage_path: null,
    }));
  }

  const debts = properties.flatMap(property => [
    { id: id('debt'), property_id: property.id, kind: 'IPTU', responsibility: 'Compartilhada', payment_confirmed: false, certificate_confirmed: false },
    { id: id('debt'), property_id: property.id, kind: 'Condomínio', responsibility: 'CAIXA', payment_confirmed: false, certificate_confirmed: false },
  ]);

  const billingSteps = properties.flatMap(property => BILLING_STEPS.map(([code, label], position) => ({
    id: id('billing'), property_id: property.id, step_code: code, label, position, completed_at: null,
  })));

  return {
    version: 3,
    investors: [
      { id: 'inv-alfa', display_name: 'Investidor Alfa', external_ref: 'DEMO-01', active: true },
      { id: 'inv-beta', display_name: 'Investidor Beta', external_ref: 'DEMO-02', active: true },
    ],
    properties,
    journeySteps,
    documents,
    registryRequirements: [],
    debts,
    creditCases: [newCreditCase('inv-alfa'), newCreditCase('inv-beta')],
    creditDocuments: [],
    se091: [{ property_id: 'prop-imperial', documentation_sent_at: null, guarantee_release_confirmed_at: null }],
    billingSteps,
    invoiceBatches: [],
    settings: { extra_documents: [], credit_extra_documents: [] },
    auditLog: [],
  };
}

function clone(value) {
  return structuredClone(value);
}

export class DemoStore {
  constructor() {
    this.state = this.#read();
  }

  #read() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return saved?.version === 3 ? saved : seed();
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
    } else if (profile?.app_role === ROLE.CREDIT) {
      state.documents = state.documents.filter(item => ['contrato_caixa_registrado', 'rgi_registrado'].includes(item.code));
      state.registryRequirements = [];
      state.debts = [];
      state.billingSteps = [];
      state.invoiceBatches = [];
    } else if (profile?.app_role === ROLE.FLAVIA) {
      state.debts = [];
      state.creditCases = [];
      state.creditDocuments = [];
      state.se091 = [];
      state.billingSteps = [];
      state.invoiceBatches = [];
    } else if (profile?.app_role === ROLE.PETERSON) {
      state.documents = [];
      state.registryRequirements = [];
      state.creditCases = [];
      state.creditDocuments = [];
      state.se091 = [];
      state.billingSteps = [];
      state.invoiceBatches = [];
    }
    return state;
  }

  async createAccess() {
    throw new Error('A criação de acessos só existe no modo Supabase real.');
  }

  async createInvestor(input) {
    const investor = { id: id('investor'), display_name: input.display_name.trim(), external_ref: input.external_ref.trim(), active: true };
    this.state.investors.push(investor);
    this.state.creditCases.push(newCreditCase(investor.id));
    this.#audit('investors', investor.id, 'INSERT', SECTOR.CREDIT, investor.id, 'Investidor fictício cadastrado');
    this.#write();
    return investor;
  }

  async createProperty(input) {
    const property = {
      id: id('property'), investor_id: input.investor_id, name: input.name.trim(), purchase_mode: input.purchase_mode,
      sale_value: Number(input.sale_value), commission_rate: Number(input.commission_rate || 5), active: true,
    };
    this.state.properties.push(property);
    flowFor(property).forEach((item, position) => this.state.journeySteps.push({
      id: id('step'), property_id: property.id, step_code: item.code, label: item.label, position, sector: item.sector, completed_at: null,
    }));
    const definitions = [...INITIAL_DOCUMENTS, ...FINAL_DOCUMENTS, ...(property.purchase_mode === 'Financiado' ? [{ code: 'contrato_caixa_registrado', label: 'Contrato CAIXA registrado', sector: SECTOR.REGULARIZATION }] : []), ...(this.state.settings.extra_documents ?? []).map(label => ({ code: `extra:${label}`, label, sector: SECTOR.REGULARIZATION }))];
    definitions.forEach(definition => this.state.documents.push({ id: id('doc'), property_id: property.id, ...definition, required: true, checked_at: null, storage_path: null }));
    ['IPTU', 'Condomínio'].forEach((kind, index) => this.state.debts.push({ id: id('debt'), property_id: property.id, kind, responsibility: index ? 'CAIXA' : 'Compartilhada', payment_confirmed: false, certificate_confirmed: false }));
    BILLING_STEPS.forEach(([code, label], position) => this.state.billingSteps.push({ id: id('billing'), property_id: property.id, step_code: code, label, position, completed_at: null }));
    if (property.purchase_mode === 'Financiado') this.state.se091.push({ property_id: property.id, documentation_sent_at: null, guarantee_release_confirmed_at: null });
    this.#audit('properties', property.id, 'INSERT', SECTOR.GENERAL, property.investor_id, 'Imóvel fictício cadastrado');
    this.#write();
    return property;
  }

  async toggleJourneyStep(propertyId, stepCode) {
    const item = this.state.journeySteps.find(row => row.property_id === propertyId && row.step_code === stepCode);
    if (!item) throw new Error('Etapa não encontrada.');
    item.completed_at = item.completed_at ? null : iso();
    if (!item.completed_at) {
      this.state.journeySteps.filter(row => row.property_id === propertyId && row.position > item.position).forEach(row => { row.completed_at = null; });
      this.state.billingSteps.filter(row => row.property_id === propertyId).forEach(row => { row.completed_at = null; });
    }
    const property = this.state.properties.find(row => row.id === propertyId);
    this.#audit('journey_steps', item.id, 'UPDATE', item.sector, property?.investor_id, `${item.label}: ${item.completed_at ? 'concluída' : 'reaberta'}`);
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

  async addRequirement(propertyId, description) {
    const property = this.state.properties.find(row => row.id === propertyId);
    const requirement = { id: id('requirement'), property_id: propertyId, description: description.trim(), resolved_at: null };
    this.state.registryRequirements.push(requirement);
    this.state.journeySteps.filter(row => row.property_id === propertyId && row.step_code === 'registro_concluido').forEach(row => { row.completed_at = null; });
    this.#audit('registry_requirements', requirement.id, 'INSERT', SECTOR.REGULARIZATION, property?.investor_id, description.trim());
    this.#write();
  }

  async toggleRequirement(requirementId) {
    const item = this.state.registryRequirements.find(row => row.id === requirementId);
    if (!item) throw new Error('Exigência não encontrada.');
    item.resolved_at = item.resolved_at ? null : iso();
    const property = this.state.properties.find(row => row.id === item.property_id);
    this.#audit('registry_requirements', item.id, 'UPDATE', SECTOR.REGULARIZATION, property?.investor_id, `${item.description}: ${item.resolved_at ? 'resolvida' : 'reaberta'}`);
    this.#write();
  }

  async updateDebt(debtId, changes) {
    const item = this.state.debts.find(row => row.id === debtId);
    if (!item) throw new Error('Débito não encontrado.');
    Object.assign(item, changes);
    if ('responsibility' in changes) {
      item.payment_confirmed = false;
      item.certificate_confirmed = false;
    }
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
    Object.assign(item, changes);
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
    item.completed_at = item.completed_at ? null : iso();
    if (!item.completed_at) this.state.billingSteps.filter(row => row.property_id === propertyId && row.position > item.position).forEach(row => { row.completed_at = null; });
    const property = this.state.properties.find(row => row.id === propertyId);
    this.#audit('billing_steps', item.id, 'UPDATE', SECTOR.BILLING, property?.investor_id, `${item.label}: ${item.completed_at ? 'concluída' : 'reaberta'}`);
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
