import { createClient } from '@supabase/supabase-js';

function assertConfigured(config) {
  const remote = config.supabaseUrl?.startsWith('https://');
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(config.supabaseUrl ?? '');
  if ((!remote && !local) || config.supabaseUrl.includes('SEU-PROJETO')) {
    throw new Error('Configure supabaseUrl em src/config.js.');
  }
  if (!config.supabasePublishableKey?.startsWith('sb_publishable_')) {
    throw new Error('Configure somente a chave pública sb_publishable_… em src/config.js.');
  }
  if (/service_role|sb_secret_/i.test(config.supabasePublishableKey)) {
    throw new Error('Chave privilegiada recusada no frontend. Use apenas a chave pública.');
  }
}

function friendlyDbError(error) {
  if (error.code === '23505' && /cpf/i.test(error.message)) return 'Já existe um cadastro com este CPF. Procure a pessoa no CRM ou em Investidores.';
  if (error.code === '23505' && /caixa_property_ref/i.test(error.message)) return 'Já existe um imóvel com este código CAIXA.';
  if (error.code === '23514') return 'Algum campo está em formato inválido. Confira CPF (11 dígitos), UF (2 letras), CEP (8 dígitos) e e-mail.';
  return error.message;
}

function unwrap(result, context) {
  if (result.error) throw new Error(`${context}: ${result.error.message}`);
  return result.data ?? [];
}

const BUCKET = 'cardoso-private-documents';

export class SupabaseStore {
  constructor(config) {
    assertConfigured(config);
    this.config = config;
    this.client = createClient(config.supabaseUrl, config.supabasePublishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
  }

  async getSession() {
    const { data: { session } } = await this.client.auth.getSession();
    if (!session) return null;
    const { data, error } = await this.client.from('profiles').select('*').eq('user_id', session.user.id).single();
    if (error) {
      await this.client.auth.signOut();
      throw new Error('Perfil não encontrado ou desativado.');
    }
    return data;
  }

  async signIn(cpf, password) {
    const response = await fetch(`${this.config.supabaseUrl}/functions/v1/${this.config.cpfLoginFunction}`, {
      method: 'POST',
      headers: {
        apikey: this.config.supabasePublishableKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ cpf, password }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Não foi possível autenticar.');
    const { error } = await this.client.auth.setSession({ access_token: body.access_token, refresh_token: body.refresh_token });
    if (error) throw new Error('A sessão recebida não pôde ser validada.');
    return this.getSession();
  }

  async signOut() {
    await this.client.auth.signOut();
  }

  async loadState() {
    const results = await Promise.all([
      this.client.from('profiles').select('user_id,display_name,access_level,app_role,investor_id,cpf_last4,active').order('display_name'),
      this.client.from('investors').select('*').eq('active', true).order('display_name'),
      this.client.from('properties').select('*').eq('active', true).order('created_at'),
      this.client.from('journey_steps').select('*').order('position'),
      this.client.from('documents').select('*').order('created_at'),
      this.client.from('registry_requirements').select('*').order('created_at'),
      this.client.from('debts').select('*').order('kind'),
      this.client.from('credit_cases').select('*'),
      this.client.from('credit_documents').select('*').order('label'),
      this.client.from('se091').select('*'),
      this.client.from('billing_steps').select('*').order('position'),
      this.client.from('invoice_batches').select('*, invoice_batch_items(property_id)').order('created_at', { ascending: false }),
      this.client.from('app_settings').select('*'),
      this.client.from('audit_log').select('id,occurred_at,table_name,record_id,action,sector,investor_id,summary,actor_name').order('occurred_at', { ascending: false }).limit(200),
      this.client.from('attachments').select('*').order('created_at', { ascending: false }),
    ]);
    const [profiles, investors, properties, journeySteps, documents, registryRequirements, debts, creditCases, creditDocuments, se091, billingSteps, invoiceRows, settingRows, auditLog, attachments] = results.map((result, index) => unwrap(result, `Leitura ${index + 1}`));
    const settings = Object.fromEntries(settingRows.map(item => [item.key, item.value]));
    const invoiceBatches = invoiceRows.map(item => ({ ...item, property_ids: (item.invoice_batch_items ?? []).map(link => link.property_id) }));
    return { profiles, investors, properties, journeySteps, documents, registryRequirements, debts, creditCases, creditDocuments, se091, billingSteps, invoiceBatches, settings, auditLog, attachments };
  }

  async createAccess(input) {
    const { data: { session } } = await this.client.auth.getSession();
    if (!session) throw new Error('Sessão expirada. Entre novamente.');
    const response = await fetch(`${this.config.supabaseUrl}/functions/v1/admin-create-user`, {
      method: 'POST',
      headers: {
        apikey: this.config.supabasePublishableKey,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Não foi possível criar o acesso.');
    return body;
  }

  async manageAccess(input) {
    const { data: { session } } = await this.client.auth.getSession();
    if (!session) throw new Error('Sessão expirada. Entre novamente.');
    const response = await fetch(`${this.config.supabaseUrl}/functions/v1/admin-manage-user`, {
      method: 'POST',
      headers: {
        apikey: this.config.supabasePublishableKey,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Não foi possível concluir a operação.');
    return body;
  }

  async callFunction(name, input, fallbackMessage) {
    const { data: { session } } = await this.client.auth.getSession();
    if (!session) throw new Error('Sessão expirada. Entre novamente.');
    const response = await fetch(`${this.config.supabaseUrl}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        apikey: this.config.supabasePublishableKey,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || fallbackMessage);
    return body;
  }

  // Envia o arquivo para a pasta privada da pessoa e registra o anexo. A leitura por IA
  // é pedida em seguida (readAttachment) e não bloqueia o envio.
  async uploadAttachment({ investorId, propertyId = null, kind, file }) {
    const ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : 'jpg';
    const path = `people/${investorId}/${crypto.randomUUID()}.${ext}`;
    const upload = await this.client.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (upload.error) throw new Error('Não foi possível enviar o arquivo. Confira o tipo (PDF, JPG ou PNG) e o tamanho (até 10 MB).');
    const { data, error } = await this.client.from('attachments').insert({
      investor_id: investorId, property_id: propertyId || null, kind,
      file_name: file.name.slice(0, 200), mime_type: file.type, size_bytes: file.size, storage_path: path,
    }).select().single();
    if (error) throw new Error(friendlyDbError(error));
    return data;
  }

  async readAttachment(attachmentId) {
    return this.callFunction('document-read', { attachment_id: attachmentId }, 'Não foi possível ler o documento agora.');
  }

  async attachmentUrl(attachment) {
    const { data, error } = await this.client.storage.from(BUCKET).createSignedUrl(attachment.storage_path, 120);
    if (error) throw new Error('Arquivo indisponível para o seu acesso.');
    return data.signedUrl;
  }

  async reviewAttachments(attachmentIds, status) {
    if (!attachmentIds.length) return;
    const { error } = await this.client.from('attachments').update({ ai_status: status }).in('id', attachmentIds);
    if (error) throw new Error(friendlyDbError(error));
  }

  async createInvestor(input) {
    const { data, error } = await this.client.from('investors').insert(input).select().single();
    if (error) throw new Error(friendlyDbError(error));
    return data;
  }

  async updateInvestor(investorId, changes) {
    const { error } = await this.client.from('investors').update(changes).eq('id', investorId);
    if (error) throw new Error(friendlyDbError(error));
  }

  async requestCredit(investorId) {
    const { error } = await this.client.from('credit_cases').upsert({ investor_id: investorId }, { onConflict: 'investor_id', ignoreDuplicates: true });
    if (error) throw new Error(friendlyDbError(error));
  }

  async createProperty(input) {
    const { data, error } = await this.client.from('properties').insert(input).select().single();
    if (error) throw new Error(friendlyDbError(error));
    return data;
  }

  async toggleJourneyStep(propertyId, stepCode, currentlyComplete) {
    const { error } = await this.client.rpc('set_journey_step', { p_property_id: propertyId, p_step_code: stepCode, p_complete: !currentlyComplete });
    if (error) throw new Error(error.message);
  }

  async setPropertyPayment(propertyId, payment) {
    const { error } = await this.client.rpc('set_property_payment', {
      p_property_id: propertyId, p_boleto_value: payment.boleto_value, p_issued: payment.boleto_issued_at,
      p_due: payment.boleto_due_at, p_paid: payment.boleto_paid_at, p_fgts_value: payment.fgts_value ?? null, p_own_funds: payment.own_funds_value ?? null,
    });
    if (error) throw new Error(error.message);
  }

  async toggleDocument(propertyId, code, currentlyChecked) {
    const { error } = await this.client.from('documents')
      .update({ checked_at: currentlyChecked ? null : new Date().toISOString(), checked_by: currentlyChecked ? null : (await this.client.auth.getUser()).data.user?.id })
      .eq('property_id', propertyId).eq('code', code);
    if (error) throw new Error(error.message);
  }

  async addRequirement(propertyId, description, dueAt = null) {
    const { error } = await this.client.from('registry_requirements').insert({ property_id: propertyId, description, due_at: dueAt || null });
    if (error) throw new Error(error.message);
  }

  async updateRequirement(requirementId, changes) {
    const { error } = await this.client.from('registry_requirements').update(changes).eq('id', requirementId);
    if (error) throw new Error(error.message);
  }

  async setPropertyRegularization(propertyId, changes) {
    const { error } = await this.client.rpc('set_property_regularization', {
      p_property_id: propertyId,
      p_itbi_value: changes.itbi_value, p_itbi_issued: changes.itbi_issued_at, p_itbi_due: changes.itbi_due_at, p_itbi_paid: changes.itbi_paid_at,
      p_escritura_at: changes.escritura_signed_at, p_protocol: changes.registry_protocol, p_entered_at: changes.registry_entered_at,
      p_iptu_registration: changes.iptu_registration,
    });
    if (error) throw new Error(error.message);
  }

  async toggleRequirement(requirementId, currentlyResolved) {
    const userId = (await this.client.auth.getUser()).data.user?.id;
    const { error } = await this.client.from('registry_requirements').update({
      resolved_at: currentlyResolved ? null : new Date().toISOString(),
      resolved_by: currentlyResolved ? null : userId,
    }).eq('id', requirementId);
    if (error) throw new Error(error.message);
  }

  async updateDebt(debtId, changes) {
    const { error } = await this.client.from('debts').update(changes).eq('id', debtId);
    if (error) throw new Error(error.message);
  }

  async updateCreditCase(investorId, changes) {
    const { error } = await this.client.from('credit_cases').upsert({ investor_id: investorId, ...changes }, { onConflict: 'investor_id' });
    if (error) throw new Error(error.message);
  }

  async toggleCreditDocument(investorId, label, currentlyComplete) {
    const { error } = await this.client.from('credit_documents').upsert({ investor_id: investorId, label, complete: !currentlyComplete }, { onConflict: 'investor_id,label' });
    if (error) throw new Error(error.message);
  }

  async updateSe091(propertyId, field, checked) {
    const payload = { property_id: propertyId, [field]: checked ? new Date().toISOString() : null };
    if (field === 'documentation_sent_at' && !checked) payload.guarantee_release_confirmed_at = null;
    const { error } = await this.client.from('se091').upsert(payload, { onConflict: 'property_id' });
    if (error) throw new Error(error.message);
  }

  async registerCommissionReceipt(propertyId, value, receivedAt) {
    const { error } = await this.client.rpc('register_commission_receipt', { p_property_id: propertyId, p_value: value, p_received_at: receivedAt });
    if (error) throw new Error(error.message);
  }

  async toggleBillingStep(propertyId, stepCode, currentlyComplete) {
    const { error } = await this.client.rpc('set_billing_step', { p_property_id: propertyId, p_step_code: stepCode, p_complete: !currentlyComplete });
    if (error) throw new Error(error.message);
  }

  async createInvoiceBatch(number, propertyIds) {
    const { error } = await this.client.rpc('create_invoice_batch', { p_invoice_number: number, p_property_ids: propertyIds });
    if (error) throw new Error(error.message);
  }

  async addSettingDocument(kind, label) {
    const key = kind === 'credit' ? 'credit_extra_documents' : 'extra_documents';
    const { data: row, error: readError } = await this.client.from('app_settings').select('value').eq('key', key).maybeSingle();
    if (readError) throw new Error(readError.message);
    const values = Array.isArray(row?.value) ? row.value : [];
    if (!values.includes(label)) values.push(label);
    const { error } = await this.client.from('app_settings').upsert({ key, value: values }, { onConflict: 'key' });
    if (error) throw new Error(error.message);
  }
}
