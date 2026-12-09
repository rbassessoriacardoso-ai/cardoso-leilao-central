import { APP_CONFIG } from './config.js';
import { DemoStore, DEMO_ACCOUNTS } from './demo-store.js';
import {
  AI_FIELDS,
  ATTACHMENT_KINDS,
  BILLING_STEPS,
  CLIENT_REQUIRED_KINDS,
  CREDIT_FIELDS,
  pendingSuggestions,
  CRM_STAGES,
  LEAD_INTERESTS,
  LEAD_ORIGINS,
  LEAD_PURPOSES,
  LOST,
  NEGOTIATED,
  formatCpf,
  isNegotiated,
  isValidCpf,
  maskCpf,
  normalizeCpf,
  DEBT_RESPONSIBILITIES,
  FINAL_DOCUMENTS,
  FLOWS,
  INITIAL_DOCUMENTS,
  MENUS,
  MENU_GROUPS,
  ROLE,
  ROLE_LABEL,
  SE091_REQUIRED_CODES,
  SECTOR,
  billingComplete,
  canManageSector,
  completedStepCodes,
  creditCaseComplete,
  debtIsComplete,
  debtsReleased,
  escapeHtml,
  flowFor,
  isDocumentChecked,
  isReadyForBilling,
  isRegistered,
  isSe091Complete,
  money,
  nextStepAvailable,
  processComplete,
  progressFor,
  requiredCreditDocuments,
  se091DocumentsReady,
  CREDIT_STATUSES,
  CREDIT_OPEN_STATUSES,
  CREDIT_DEFAULT_VALIDITY_DAYS,
  INITIAL_BOLETO_RATE,
  addDays,
  boletoOverdue,
  creditExpired,
  creditIsValid,
  todayInSaoPaulo,
  REGULARIZATION_STEPS,
  REQUIREMENT_STATUSES,
  currentStep,
  itbiOverdue,
  requirementOverdue,
  DEBT_STATUSES,
  billingStage,
  commissionOf,
} from './domain.js';

const SECTOR_NAMES = { geral: 'Administrador', credito: 'Crédito e contratação', regularizacao: 'Regularização documental', debitos: 'Débitos' };

const CREDIT_COLLECTING = ['Solicitado', 'Aguardando documentos', 'Com pendências'];

function creditBadge(credit) {
  if (!credit) return '<span class="tag tag-wait">Sem análise</span>';
  if (creditExpired(credit)) return `<span class="tag tag-bad">Aprovação vencida em ${formatDate(credit.validity)}</span>`;
  if (credit.status === 'Aprovado') return `<span class="tag tag-ok">Aprovado${Number(credit.approved_limit) ? ` · ${money(credit.approved_limit)}` : ''}${credit.validity ? ` · válido até ${formatDate(credit.validity)}` : ''}</span>`;
  return `<span class="tag ${credit.status === 'Reprovado' ? 'tag-bad' : 'tag-wait'}">${escapeHtml(credit.status)}</span>`;
}

const $ = id => document.getElementById(id);

let store;
let profile;
let state;
let page = 'Início';
let selectedPropertyId = null;
let selectedInvestorId = null;
let crmOrigin = 'Todos';
let busy = false;

function setHidden(element, hidden) {
  element.classList.toggle('hidden', hidden);
}

function toast(message, isError = false) {
  const element = $('toast');
  element.textContent = message;
  element.style.background = isError ? '#a12424' : '#093745';
  setHidden(element, false);
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => setHidden(element, true), 3600);
}

async function run(task, successMessage) {
  if (busy) return;
  busy = true;
  try {
    await task();
    state = await store.loadState(profile);
    normalizeSelections();
    render();
    if (successMessage) toast(successMessage);
  } catch (error) {
    console.error(error);
    toast(error.message || 'Não foi possível concluir a operação.', true);
  } finally {
    busy = false;
  }
}

function normalizeSelections() {
  if (!state?.properties.some(item => item.id === selectedPropertyId)) selectedPropertyId = state?.properties[0]?.id ?? null;
  if (!state?.investors.some(item => item.id === selectedInvestorId)) selectedInvestorId = state?.investors[0]?.id ?? null;
}

function modeIsDemo() {
  return APP_CONFIG.mode === 'demo';
}

async function createStore() {
  if (modeIsDemo()) return new DemoStore();
  if (APP_CONFIG.mode !== 'supabase') throw new Error('Modo inválido em src/config.js.');
  const { SupabaseStore } = await import('./supabase-store.js');
  return new SupabaseStore(APP_CONFIG);
}

async function bootstrap() {
  const badge = $('mode-badge');
  const warning = $('environment-warning');
  if (modeIsDemo()) {
    badge.textContent = 'Demonstração local';
    badge.className = 'pill warning';
    warning.textContent = 'AMBIENTE LOCAL COM DADOS FICTÍCIOS — não cadastre CPFs, documentos ou informações reais.';
    $('login-help').textContent = 'Use uma conta fictícia abaixo. Este modo não testa a segurança nem a sincronização do Supabase.';
    setHidden(warning, false);
    setHidden($('demo-access'), false);
    $('demo-accounts').innerHTML = DEMO_ACCOUNTS.map(account => `
      <div class="demo-account">
        <div><b>${escapeHtml(ROLE_LABEL[account.role])}</b><br><small>${escapeHtml(account.cpf)} · senha Demo@123</small></div>
        <button type="button" class="alt" data-action="fill-demo-login" data-cpf="${escapeHtml(account.cpf)}">Usar</button>
      </div>`).join('');
  } else {
    badge.textContent = 'Supabase real';
    badge.className = 'pill ok';
    $('login-help').textContent = 'Entre com o CPF e a senha cadastrados pelo administrador. O CPF é transformado no servidor antes da autenticação.';
    setHidden(warning, true);
  }

  try {
    store = await createStore();
    profile = await store.getSession();
    if (profile) await enterApplication();
    else showLogin();
  } catch (error) {
    $('login-error').textContent = error.message;
    showLogin();
  }
}

function showLogin() {
  document.body.classList.remove('in-app');
  setHidden($('login-view'), false);
  setHidden($('app-shell'), true);
  setHidden($('logout-button'), true);
}

async function enterApplication() {
  state = await store.loadState(profile);
  page = MENUS[profile.app_role]?.[0] ?? 'Início';
  normalizeSelections();
  document.body.classList.add('in-app');
  setHidden($('login-view'), true);
  setHidden($('app-shell'), false);
  setHidden($('logout-button'), false);
  render();
}

function render() {
  renderNavigation();
  let html = page === 'Início' ? '' : `<div class="row between page-head"><div><h1>${escapeHtml(page)}</h1><p class="muted">${escapeHtml(ROLE_LABEL[profile.app_role])} · ${escapeHtml(profile.display_name)}</p></div><span class="pill info">Exclusivo CAIXA</span></div>`;

  if (page === 'Início') html += renderHome();
  else if (page === 'Usuários e permissões') html += renderAccesses();
  else if (page === 'CRM') html += renderCrm();
  else if (page === 'Investidores') html += renderInvestors();
  else if (page === 'Ficha do investidor') html += renderInvestorFile();
  else if (['Imóveis', 'Documentação', 'Débitos', 'Meus imóveis'].includes(page)) html += renderPropertyWorkspace();
  else if (page === 'Aprovação de crédito') html += renderCredit();
  else if (page === 'Contratação') html += renderContracting();
  else if (page === 'SE 091') html += renderSe091();
  else if (page === 'Faturamento') html += renderBilling();
  else if (page === 'Previsão') html += renderForecast();
  else if (page === 'Aptos a faturar') html += renderReadyToBill();
  else if (page === 'Histórico') html += renderAudit();
  else if (page === 'Configurações') html += renderSettings();
  else html += '<div class="card empty">Área indisponível para este perfil.</div>';

  $('app').innerHTML = html;
}

const MENU_ICONS = Object.freeze({
  'Início': '<path d="M3 11l9-7 9 7v9H3z"/>',
  'CRM': '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
  'Investidores': '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6M16 11a3 3 0 1 0 0-6M21 20c0-3-1.5-5-4-5.6"/>',
  'Imóveis': '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>',
  'Meus imóveis': '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>',
  'Aprovação de crédito': '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/>',
  'Contratação': '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/>',
  'SE 091': '<path d="M5 12l4 4 10-10"/>',
  'Documentação': '<path d="M4 6h16M4 12h16M4 18h10"/>',
  'Débitos': '<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16h.01"/>',
  'Faturamento': '<path d="M4 18l5-6 4 3 7-9"/>',
  'Previsão': '<path d="M4 19h16"/><path d="M7 15v-3M12 15V8M17 15v-6"/>',
  'Aptos a faturar': '<path d="M5 12l4 4 10-10"/>',
  'Usuários e permissões': '<circle cx="12" cy="8" r="3"/><path d="M5 20c1-4 4-5 7-5s6 1 7 5"/>',
  'Histórico': '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  'Configurações': '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
});

function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
}

function menuActive(item) {
  if (item === page) return true;
  if (page !== 'Ficha do investidor') return false;
  const investor = state.investors.find(entry => entry.id === selectedInvestorId);
  return item === (isNegotiated(investor) ? 'Investidores' : 'CRM');
}

function renderNavigation() {
  const roles = $('role-switcher');
  if (modeIsDemo()) {
    roles.innerHTML = Object.values(ROLE).map(role => `<button type="button" class="${role === profile.app_role ? 'active' : 'alt'}" data-action="switch-role" data-role="${role}">${escapeHtml(ROLE_LABEL[role])}</button>`).join('');
  } else {
    roles.innerHTML = `<span class="crumb">Área de trabalho <span aria-hidden="true">›</span> <b>${escapeHtml(page)}</b></span>`;
  }
  const badge = $('mode-badge');
  $('app-mode-badge').textContent = badge.textContent;
  $('app-mode-badge').className = badge.className;
  $('main-menu').innerHTML = (MENU_GROUPS[profile.app_role] ?? []).map(groupItem => `
    ${groupItem.section ? `<p class="menu-section">${escapeHtml(groupItem.section)}</p>` : ''}
    ${groupItem.items.map(item => `<button type="button" class="menu-item ${menuActive(item) ? 'active' : ''}" data-action="go" data-page="${escapeHtml(item)}" ${menuActive(item) ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${MENU_ICONS[item] ?? ''}</svg><span>${escapeHtml(item)}</span></button>`).join('')}`).join('');
  $('sidebar-user').innerHTML = `<span class="avatar">${escapeHtml(initials(profile.display_name))}</span><div><b>${escapeHtml(profile.display_name)}</b><small>${escapeHtml(ROLE_LABEL[profile.app_role])}</small></div>`;
}

function metric(label, value) {
  return `<div class="card"><small>${escapeHtml(label)}</small><div class="metric">${escapeHtml(value)}</div></div>`;
}

function investorName(investorId) {
  return state.investors.find(item => item.id === investorId)?.display_name ?? 'Investidor';
}

function propertyCard(property) {
  const progress = progressFor(state, property);
  const flow = flowFor(property);
  const completed = completedStepCodes(state, property.id);
  const next = flow.find(item => !completed.has(item.code))?.label ?? 'Registro concluído';
  return `<article class="card">
    <div class="row between"><span class="pill">${escapeHtml(property.purchase_mode)}</span>${processComplete(state, property) ? '<span class="pill ok">Finalizado</span>' : ''}</div>
    <h3>${escapeHtml(property.name)}</h3>
    <p>${money(property.sale_value)} · ${escapeHtml(investorName(property.investor_id))}</p>
    <div class="bar"><i style="width:${progress}%"></i></div>
    <p>${progress}% · ${escapeHtml(next)}</p>
    <button type="button" data-action="select-property" data-property-id="${property.id}">Ver processo</button>
  </article>`;
}

const PHASES = Object.freeze([
  { key: 'arremate', label: 'Arremate', sector: SECTOR.GENERAL },
  { key: 'credito', label: 'Crédito CAIXA', sector: SECTOR.CREDIT },
  { key: 'regularizacao', label: 'Regularização', sector: SECTOR.REGULARIZATION },
  { key: 'concluido', label: 'Registro concluído', sector: null },
]);

function phaseOf(property) {
  const flow = flowFor(property);
  const completed = completedStepCodes(state, property.id);
  const index = flow.findIndex(item => !completed.has(item.code));
  if (index === -1) return { phase: 'concluido', index: flow.length, step: null, flow, completed };
  const phase = PHASES.find(item => item.sector === flow[index].sector)?.key ?? 'regularizacao';
  return { phase, index, step: flow[index], flow, completed };
}

function stepBlocked(property, index) {
  const flow = flowFor(property);
  const item = flow[index];
  if (!item) return true;
  const initialReady = INITIAL_DOCUMENTS.every(document => isDocumentChecked(state, property.id, document.code));
  const openRequirement = state.registryRequirements.some(entry => entry.property_id === property.id && !entry.resolved_at);
  return profile.app_role === ROLE.INVESTOR || !canManageSector(profile.app_role, item.sector) || !nextStepAvailable(state, property, index) || (index === 1 && !initialReady) || (item.code === 'registro_concluido' && openRequirement);
}

function stepBlockReason(property, index) {
  const item = flowFor(property)[index];
  if (!item || completedStepCodes(state, property.id).has(item.code) || !nextStepAvailable(state, property, index)) return '';
  if (item.code === 'proposta_feita' && property.purchase_mode === 'Financiado' && !creditIsValid(creditOf(property.investor_id))) return 'Precisa de crédito aprovado e dentro da validade.';
  if (index === 1 && !INITIAL_DOCUMENTS.every(document => isDocumentChecked(state, property.id, document.code))) return 'Confirme os documentos iniciais no checklist.';
  if (item.code === 'lance_pago' && !property.boleto_paid_at) return 'Registre a data de pagamento do boleto.';
  if (item.code === 'itbi' && !property.itbi_paid_at) return 'Registre a data de pagamento do ITBI.';
  if (item.code === 'escritura' && !property.escritura_signed_at) return 'Registre a data da escritura.';
  if (item.code === 'entrada_registro' && !(property.registry_protocol && property.registry_entered_at)) return 'Informe o protocolo e a data de entrada no cartório.';
  if (item.code === 'registro_concluido' && state.registryRequirements.some(entry => entry.property_id === property.id && !entry.resolved_at)) return 'Há exigências do cartório em aberto.';
  if (item.code === 'registro_concluido' && !state.attachments.some(entry => entry.property_id === property.id && entry.kind === 'rgi')) return 'Arquive o RGI atualizado nos arquivos do imóvel.';
  if (item.code === 'iptu_atualizado' && !state.attachments.some(entry => entry.property_id === property.id && entry.kind === 'iptu')) return 'Arquive o IPTU em nome do comprador nos arquivos do imóvel.';
  return '';
}

function kanbanCard(property) {
  const info = phaseOf(property);
  const progress = progressFor(state, property);
  const dots = info.flow.map(item => `<i class="${info.completed.has(item.code) ? 'done' : item === info.step ? 'now' : ''}" title="${escapeHtml(item.label)}"></i>`).join('');
  const advance = info.step && !stepBlocked(property, info.index)
    ? `<button type="button" class="kanban-advance" data-action="toggle-step" data-property-id="${property.id}" data-step-code="${info.step.code}" data-complete="false">Concluir ${escapeHtml(info.step.label)}</button>`
    : '';
  return `<article class="kanban-card">
    <div class="row between"><span class="pill">${escapeHtml(property.purchase_mode)}</span><small>${progress}%</small></div>
    <h4>${escapeHtml(property.name)}</h4>
    <p class="kanban-meta">${escapeHtml(investorName(property.investor_id))} · ${money(property.sale_value)}</p>
    <div class="kanban-dots">${dots}</div>
    <p class="kanban-next">${info.step ? `Próxima etapa: <b>${escapeHtml(info.step.label)}</b>` : '<b>Processo finalizado</b>'}</p>
    <div class="kanban-actions">${advance}<button type="button" class="alt" data-action="select-property" data-property-id="${property.id}">Abrir</button></div>
  </article>`;
}

function renderKanban() {
  if (!state.properties.length) return '<div class="card empty">Nenhum imóvel visível para este perfil.</div>';
  const columns = PHASES.map(phase => {
    const items = state.properties.filter(property => phaseOf(property).phase === phase.key);
    return `<section class="kanban-column kanban-${phase.key}"><header><span>${escapeHtml(phase.label)}</span><b>${items.length}</b></header>${items.map(kanbanCard).join('') || '<p class="kanban-empty">Nenhum imóvel nesta fase.</p>'}</section>`;
  }).join('');
  return `<h2 class="section-title">Quadro de imóveis</h2><div class="kanban">${columns}</div>`;
}

function renderInvestorTimeline(property) {
  const info = phaseOf(property);
  const phases = PHASES.filter(phase => phase.key === 'concluido' || info.flow.some(item => item.sector === phase.sector));
  const currentIndex = phases.findIndex(phase => phase.key === info.phase);
  const steps = phases.map((phase, index) => {
    const status = index < currentIndex || info.phase === 'concluido' ? 'done' : index === currentIndex ? 'now' : '';
    return `<li class="${status}"><span class="timeline-dot">${status === 'done' ? '✓' : index + 1}</span><span class="timeline-label">${escapeHtml(phase.label)}</span></li>`;
  }).join('');
  const phaseSteps = info.phase === 'concluido' ? [] : info.flow.filter(item => item.sector === info.step.sector);
  const chips = phaseSteps.map(item => `<span class="chip ${info.completed.has(item.code) ? 'done' : item === info.step ? 'now' : ''}">${info.completed.has(item.code) ? '✓ ' : ''}${escapeHtml(item.label)}</span>`).join('');
  const doneCount = info.flow.filter(item => info.completed.has(item.code)).length;
  return `<section class="card timeline-card">
    <div class="row between"><div><span class="eyebrow">${escapeHtml(property.purchase_mode)} · ${money(property.sale_value)}</span><h2>${escapeHtml(property.name)}</h2></div><span class="pill ${info.phase === 'concluido' ? 'ok' : 'warning'}">${info.phase === 'concluido' ? 'Imóvel registrado' : 'Em andamento'}</span></div>
    <ol class="timeline">${steps}</ol>
    <div class="timeline-now">${info.step ? `<small>Agora estamos em</small><b>${escapeHtml(info.step.label)}</b>` : '<small>Parabéns!</small><b>Registro concluído</b>'}<span>${doneCount} de ${info.flow.length} etapas concluídas</span><div class="bar"><i style="width:${progressFor(state, property)}%"></i></div>${chips ? `<div class="chips">${chips}</div>` : ''}</div>
  </section>`;
}

function investorPropertyTabs() {
  if (state.properties.length < 2) return '';
  return `<div class="property-tabs">${state.properties.map(property => `<button type="button" class="${property.id === selectedPropertyId ? 'active' : 'alt'}" data-action="select-property" data-property-id="${property.id}">${escapeHtml(property.name)}</button>`).join('')}</div>`;
}

const TIME_ZONE = 'America/Sao_Paulo';

function greeting(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: TIME_ZONE }).format(now));
  const salute = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const date = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TIME_ZONE }).format(now);
  return { salute, date };
}

function kpi(label, value, note = '', highlight = false) {
  return `<div class="kpi ${highlight ? 'highlight' : ''}"><span class="kpi-label">${escapeHtml(label)}</span><span class="kpi-value">${escapeHtml(value)}</span>${note ? `<span class="kpi-note">${escapeHtml(note)}</span>` : ''}</div>`;
}

function propertyDebtsComplete(property) {
  const debts = state.debts.filter(item => item.property_id === property.id);
  return debts.length > 0 && debts.every(debtIsComplete);
}

function se091Pending(property) {
  return property.purchase_mode === 'Financiado' && isRegistered(state, property) && !isSe091Complete(state, property);
}

function billingPending(property) {
  return isReadyForBilling(state, property) && !billingComplete(state, property);
}

// Demandas que dependem da função de quem está logado, na ordem em que aparecem.
function myDemands() {
  const role = profile.app_role;
  const items = [];
  for (const property of state.properties) {
    const info = phaseOf(property);
    if (info.step && canManageSector(role, info.step.sector) && !stepBlocked(property, info.index)) {
      items.push({ tone: info.step.sector, title: `${info.step.label} · ${property.name}`, detail: `${property.purchase_mode} · ${investorName(property.investor_id)}`, action: 'select-property', id: property.id });
    }
  }
  if ([ROLE.ADMIN, ROLE.CREDIT].includes(role)) {
    for (const credit of state.creditCases.filter(item => CREDIT_OPEN_STATUSES.includes(item.status))) {
      items.push({ tone: 'credito', title: `${CREDIT_COLLECTING.includes(credit.status) ? 'Coletar dados de crédito' : 'Analisar crédito'} · ${investorName(credit.investor_id)}`, detail: `Status: ${credit.status}`, action: 'select-investor', id: credit.investor_id });
    }
    for (const property of state.properties.filter(se091Pending)) {
      items.push({ tone: 'credito', title: `Enviar SE 091 · ${property.name}`, detail: 'Registro concluído, falta a baixa da garantia', page: 'SE 091' });
    }
  }
  if ([ROLE.ADMIN, ROLE.PETERSON].includes(role)) {
    for (const debt of state.debts.filter(item => ['triagem', 'pronto_envio'].includes(item.status ?? 'triagem'))) {
      const property = state.properties.find(item => item.id === debt.property_id);
      if (!property || (debt.status === 'pronto_envio' && !debtsReleased(state, property))) continue;
      items.push({ tone: 'debitos', title: `${debt.status === 'pronto_envio' ? 'Enviar à CAIXA' : 'Fazer a triagem'} · ${debt.kind} · ${property.name}`, detail: debt.status === 'pronto_envio' ? `Parcela da CAIXA ${money(debt.caixa_share)}` : 'Levantar valor, responsabilidade e contato', action: 'select-property', id: property.id });
    }
  }
  if (role === ROLE.ADMIN) {
    for (const property of state.properties.filter(billingPending)) {
      items.push({ tone: 'faturamento', title: `Faturar · ${property.name}`, detail: `Comissão prevista ${money(Number(property.sale_value) * Number(property.commission_rate) / 100)}`, page: 'Aptos a faturar' });
    }
  }
  return items;
}

function demandRow(item) {
  const attrs = item.page ? `data-action="go" data-page="${escapeHtml(item.page)}"` : item.action === 'select-investor' ? `data-action="select-investor" data-investor-id="${escapeHtml(item.id)}"` : `data-action="select-property" data-property-id="${escapeHtml(item.id)}"`;
  return `<button type="button" class="demand" ${attrs}><i class="demand-dot tone-${escapeHtml(item.tone)}"></i><span><b>${escapeHtml(item.title)}</b><small>${escapeHtml(item.detail)}</small></span><span class="demand-go" aria-hidden="true">›</span></button>`;
}

function homeMetrics() {
  const role = profile.app_role;
  const properties = state.properties;
  const registered = properties.filter(item => isRegistered(state, item));
  const approved = state.creditCases.filter(item => item.status === 'Aprovado').length;
  const refused = state.creditCases.filter(item => item.status === 'Reprovado').length;
  const commission = property => Number(property.sale_value) * Number(property.commission_rate) / 100;
  if (role === ROLE.CREDIT) {
    return kpi('Em coleta', state.creditCases.filter(item => CREDIT_COLLECTING.includes(item.status)).length, 'clientes juntando documentos', true)
      + kpi('Em análise', state.creditCases.filter(item => item.status === 'Em análise').length)
      + kpi('Créditos aprovados', approved, `${refused} reprovados`)
      + kpi('SE 091 pendentes', properties.filter(se091Pending).length, 'financiados já registrados');
  }
  if (role === ROLE.FLAVIA) {
    const at = code => properties.filter(item => currentStep(state, item)?.code === code).length;
    return kpi('ITBI pendente', at('itbi'), (n => `${n} ${n === 1 ? 'guia vencida' : 'guias vencidas'}`)(properties.filter(item => itbiOverdue(item)).length), true)
      + kpi('Escrituras pendentes', at('escritura'))
      + kpi('Em registro', at('entrada_registro') + at('registro_concluido'), `${state.registryRequirements.filter(item => !item.resolved_at).length} exigências abertas`)
      + kpi('IPTU a atualizar', at('iptu_atualizado'), `${registered.length} registros concluídos`);
  }
  if (role === ROLE.PETERSON) {
    const by = status => state.debts.filter(item => (item.status ?? 'triagem') === status);
    const caixaTotal = list => money(list.reduce((sum, item) => sum + Number(item.caixa_share || 0), 0));
    return kpi('Aguardando triagem', by('triagem').length, 'IPTU e condomínio', true)
      + kpi('Aguardando documentos', by('aguardando_documentos').length)
      + kpi('Prontos para envio', by('pronto_envio').length, `${caixaTotal(by('pronto_envio'))} da CAIXA`)
      + kpi('Enviados à CAIXA', by('enviado_caixa').length, `${by('concluido').length} concluídos`);
  }
  const forecast = registered.filter(item => !billingComplete(state, item)).reduce((sum, item) => sum + commission(item), 0);
  return kpi('Imóveis negociados', properties.length, `${properties.filter(item => !processComplete(state, item)).length} em andamento`, true)
    + kpi('Registros concluídos', registered.length, `${properties.filter(propertyDebtsComplete).length} com débitos concluídos`)
    + kpi('Créditos aprovados', approved, `${refused} reprovados`)
    + kpi('Comissão prevista', money(forecast), `sobre ${registered.filter(item => !billingComplete(state, item)).length} imóveis registrados`)
    + kpi('Leads no CRM', state.investors.filter(item => !isNegotiated(item) && item.crm_stage !== LOST).length, `${state.investors.filter(item => item.crm_stage === 'Pendente de retorno').length} pendentes de retorno`)
    + kpi('SE 091 pendentes', properties.filter(se091Pending).length)
    + kpi('Aptos a faturar', properties.filter(billingPending).length)
    + kpi('Recebido no mês', money(properties.filter(item => String(item.commission_received_at ?? '').slice(0, 7) === todayInSaoPaulo().slice(0, 7)).reduce((sum, item) => sum + Number(item.commission_received_value || 0), 0)), `${state.registryRequirements.filter(item => !item.resolved_at).length} exigências de cartório abertas`);
}

function teamNow() {
  const count = sector => state.properties.filter(item => phaseOf(item).step?.sector === sector).length;
  const rows = [
    { tag: 'CR', title: `Crédito · ${count(SECTOR.CREDIT)} imóveis na etapa`, detail: `${state.creditCases.filter(item => CREDIT_OPEN_STATUSES.includes(item.status)).length} análises em aberto · ${state.properties.filter(se091Pending).length} SE 091 pendentes` },
    { tag: 'RD', title: `Regularização · ${count(SECTOR.REGULARIZATION) + count(SECTOR.GENERAL)} em andamento`, detail: `${state.registryRequirements.filter(item => !item.resolved_at).length} exigências de cartório abertas` },
    { tag: 'DE', title: `Débitos · ${state.properties.filter(item => debtsReleased(state, item) && !propertyDebtsComplete(item)).length} na fila`, detail: `${state.properties.filter(propertyDebtsComplete).length} imóveis com débitos concluídos` },
    { tag: 'FI', title: `Financeiro · ${state.properties.filter(billingPending).length} aptos a faturar`, detail: `${state.properties.filter(item => billingComplete(state, item)).length} já faturados` },
  ];
  return rows.map(row => `<div class="team-row"><span class="avatar small">${row.tag}</span><span><b>${escapeHtml(row.title)}</b><small>${escapeHtml(row.detail)}</small></span></div>`).join('');
}

const QUICK_ACTIONS = Object.freeze({
  [ROLE.ADMIN]: [['＋ Novo lead', 'CRM'], ['Investidores', 'Investidores'], ['Aptos a faturar', 'Aptos a faturar']],
  [ROLE.CREDIT]: [['Aprovação de crédito', 'Aprovação de crédito'], ['Contratação', 'Contratação'], ['SE 091', 'SE 091']],
  [ROLE.FLAVIA]: [['Documentação', 'Documentação'], ['Imóveis', 'Imóveis']],
  [ROLE.PETERSON]: [['Débitos', 'Débitos']],
});

function renderHome() {
  const { salute, date } = greeting();
  const firstName = String(profile.display_name || '').trim().split(/\s+/)[0] || 'tudo bem';
  const demands = myDemands();
  const headline = demands.length
    ? `<em>${demands.length} ${demands.length === 1 ? 'demanda' : 'demandas'}</em> esperando por você.`
    : '<em>Tudo em dia</em> por aqui.';
  const quick = (QUICK_ACTIONS[profile.app_role] ?? []).map(([label, target]) => `<button type="button" class="hero-action" data-action="go" data-page="${escapeHtml(target)}">${escapeHtml(label)}</button>`).join('');
  const isAdmin = profile.app_role === ROLE.ADMIN;
  const demandList = demands.slice(0, 8).map(demandRow).join('') || '<p class="muted demand-empty">Nenhuma demanda para a sua função agora.</p>';
  return `<section class="hero">
      <div><span class="hero-kicker">${escapeHtml(salute)} · ${escapeHtml(date)}</span><h1>Olá, ${escapeHtml(firstName)}!<br>${headline}</h1></div>
      <div class="hero-actions">${quick}</div>
    </section>
    <div class="kpis">${homeMetrics()}</div>
    <section class="panel">
      <header><h2>Minhas <em>demandas</em></h2><small>${demands.length} ${demands.length === 1 ? 'item' : 'itens'} para ${escapeHtml(ROLE_LABEL[profile.app_role])}</small></header>
      <div class="${isAdmin ? 'panel-cols' : ''}">
        <div class="panel-col"><p class="panel-label">Para você${demands.length > 8 ? ` · mostrando 8 de ${demands.length}` : ''}</p>${demandList}</div>
        ${isAdmin ? `<div class="panel-col"><p class="panel-label">Equipe agora</p>${teamNow()}</div>` : ''}
      </div>
    </section>
    ${renderKanban()}`;
}

const canEditPeople = () => [ROLE.ADMIN, ROLE.CREDIT].includes(profile.app_role);
const optionList = (values, current, empty = 'Selecione') => `<option value="">${escapeHtml(empty)}</option>${values.map(value => `<option ${value === current ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}`;
const formatDate = value => value ? new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '';
const creditOf = investorId => state.creditCases.find(item => item.investor_id === investorId);

function leadTags(person) {
  const tags = [];
  if (person.interest) tags.push(`<span class="tag tag-mode">${escapeHtml(person.interest)}</span>`);
  if (person.purpose) tags.push(`<span class="tag tag-purpose">${escapeHtml(person.purpose)}</span>`);
  const credit = creditOf(person.id);
  if (credit) tags.push(`<span class="tag ${credit.status === 'Aprovado' ? 'tag-ok' : credit.status === 'Reprovado' ? 'tag-bad' : 'tag-wait'}">Crédito: ${escapeHtml(credit.status)}</span>`);
  return tags.join('');
}

function leadCard(person) {
  const contact = person.next_contact_at ? `Retornar ${formatDate(person.next_contact_at)}` : person.last_contact_at ? `Último contato ${formatDate(person.last_contact_at)}` : `Entrou ${formatDate(person.created_at)}`;
  const late = person.next_contact_at && person.next_contact_at < new Date().toISOString().slice(0, 10);
  const edit = canEditPeople();
  return `<article class="kanban-card lead-card">
    <h4>${escapeHtml(person.display_name)}</h4>
    <p class="kanban-meta">${escapeHtml(person.origin || 'Origem não informada')} · ${escapeHtml(contact)}${late ? ' · <b class="late">atrasado</b>' : ''}</p>
    <div class="tags">${leadTags(person)}</div>
    ${edit ? `<label class="sr-only" for="stage-${person.id}">Etapa</label><select id="stage-${person.id}" class="lead-stage" data-action="lead-stage" data-investor-id="${person.id}">${[...CRM_STAGES, LOST].map(stage => `<option ${stage === person.crm_stage ? 'selected' : ''}>${escapeHtml(stage)}</option>`).join('')}</select>` : ''}
    <div class="kanban-actions">
      <button type="button" class="alt" data-action="open-investor" data-investor-id="${person.id}">Abrir ficha</button>
      ${edit && !creditOf(person.id) ? `<button type="button" class="alt" data-action="request-credit" data-investor-id="${person.id}">Pedir crédito</button>` : ''}
      ${profile.app_role === ROLE.ADMIN ? `<button type="button" class="kanban-advance" data-action="convert-lead" data-investor-id="${person.id}">Negociado ✓</button>` : ''}
    </div>
  </article>`;
}

function leadForm() {
  return `<details class="card lead-form" ${state.investors.some(item => !isNegotiated(item)) ? '' : 'open'}><summary><b>＋ Novo lead</b> <small class="muted">nome, contato, interesse e finalidade</small></summary>
    <form data-form="add-lead">
      <div class="field-grid">
        <div><label>Nome</label><input name="display_name" required minlength="2" maxlength="160"></div>
        <div><label>CPF</label><input name="cpf" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00"></div>
        <div><label>Celular</label><input name="mobile" inputmode="tel" maxlength="30"></div>
        <div><label>Telefone</label><input name="phone" inputmode="tel" maxlength="30"></div>
        <div><label>E-mail</label><input name="email" type="email" maxlength="160"></div>
        <div><label>Interesse</label><select name="interest">${optionList(LEAD_INTERESTS)}</select></div>
        <div><label>Finalidade</label><select name="purpose">${optionList(LEAD_PURPOSES)}</select></div>
        <div><label>Origem</label><select name="origin">${optionList(LEAD_ORIGINS)}</select></div>
      </div>
      <div class="actions"><button type="submit">Cadastrar lead</button></div>
    </form></details>`;
}

const originMatches = person => crmOrigin === 'Todos'
  || (crmOrigin === 'Outros' ? !['YouTube', 'Instagram', 'Indicação'].includes(person.origin) : person.origin === crmOrigin);

function renderCrm() {
  const allLeads = state.investors.filter(item => !isNegotiated(item));
  const leads = allLeads.filter(originMatches);
  const filters = ['Todos', 'YouTube', 'Instagram', 'Indicação', 'Outros'].map(origin => {
    const count = origin === 'Todos' ? allLeads.length : allLeads.filter(person => (origin === 'Outros' ? !['YouTube', 'Instagram', 'Indicação'].includes(person.origin) : person.origin === origin)).length;
    return `<button type="button" class="filter-chip ${origin === crmOrigin ? 'active' : ''}" data-action="crm-origin" data-origin="${escapeHtml(origin)}" aria-pressed="${origin === crmOrigin}">${escapeHtml(origin)} <b>${count}</b></button>`;
  }).join('');
  const columns = CRM_STAGES.map(stage => {
    const items = leads.filter(item => item.crm_stage === stage);
    return `<section class="kanban-column crm-column"><header><span>${escapeHtml(stage)}</span><b>${items.length}</b></header>${items.map(leadCard).join('') || '<p class="kanban-empty">Ninguém nesta etapa.</p>'}</section>`;
  }).join('');
  const negotiated = state.investors.filter(isNegotiated).length;
  const lost = leads.filter(item => item.crm_stage === LOST).length;
  return `<p class="muted page-intro">Todo contato entra aqui. Quando o status muda de <b>Lead</b> para <b>Investidor</b> (ou você clica em Negociado), a pessoa sai do funil e vai para Investidores com os mesmos dados, sem recadastro.</p>
    ${canEditPeople() ? leadForm() : ''}
    <div class="filter-bar" role="group" aria-label="Filtrar por origem"><span>Origem</span>${filters}</div>
    <div class="kanban crm-kanban">${columns}
      <section class="kanban-column crm-column crm-done"><header><span>Finalizados · investidores</span><b>${negotiated}</b></header><p class="kanban-empty">Clientes convertidos ficam em <button type="button" class="link" data-action="go" data-page="Investidores">Investidores</button>.</p>${lost ? `<p class="kanban-empty">${lost} ${lost === 1 ? 'contato perdido' : 'contatos perdidos'} (fora do funil).</p>` : ''}</section>
    </div>`;
}

function propertyLanes(property) {
  const info = phaseOf(property);
  const completed = info.completed;
  const financed = property.purchase_mode === 'Financiado';
  const creditSteps = info.flow.filter(item => item.sector === SECTOR.CREDIT);
  const credit = !creditSteps.length ? 'Não se aplica' : creditSteps.every(item => completed.has(item.code)) ? 'Concluído' : info.step?.sector === SECTOR.CREDIT ? info.step.label : 'Aguardando';
  const regularization = isRegistered(state, property) ? 'Registro concluído' : [SECTOR.REGULARIZATION, SECTOR.GENERAL].includes(info.step?.sector) ? info.step.label : 'Aguardando';
  const debts = state.debts.filter(item => item.property_id === property.id);
  const debt = !debts.length ? '—' : debts.every(debtIsComplete) ? 'Concluído' : debtsReleased(state, property) ? 'Em tratamento' : 'Aguardando liberação';
  const se091 = !financed ? 'Não se aplica' : isSe091Complete(state, property) ? 'Concluído' : isRegistered(state, property) ? 'Pendente' : 'Após o registro';
  const lanes = [['Crédito', credit], ['Regularização', regularization], ['Débitos', debt], ['SE 091', se091]];
  if (profile.app_role === ROLE.ADMIN) lanes.push(['Financeiro', billingComplete(state, property) ? 'Faturado' : isReadyForBilling(state, property) ? 'Apto a faturar' : 'Aguardando registro']);
  return `<div class="lanes">${lanes.map(([label, value]) => `<div class="lane"><b>${escapeHtml(label)}</b>${escapeHtml(value)}</div>`).join('')}</div>`;
}

function renderInvestors() {
  const people = state.investors.filter(isNegotiated);
  const rows = people.map(person => {
    const owned = state.properties.filter(item => item.investor_id === person.id);
    const modes = [...new Set(owned.map(item => item.purchase_mode))].join(', ') || person.interest || '—';
    const search = [person.display_name, person.cpf, normalizeCpf(person.mobile), normalizeCpf(person.phone), person.email, person.external_ref].filter(Boolean).join(' ').toLowerCase();
    return `<tr data-search="${escapeHtml(search)}"><td><b>${escapeHtml(person.display_name)}</b><br><small>${escapeHtml(person.external_ref || '')}</small></td><td>${escapeHtml(maskCpf(person.cpf))}</td><td>${escapeHtml(modes)}</td><td>${owned.length}</td><td>${owned.map(item => `<span class="pill">${escapeHtml(phaseOf(item).step?.label ?? 'Registrado')}</span>`).join(' ') || '<small class="muted">sem imóvel</small>'}</td><td><button type="button" class="alt" data-action="open-investor" data-investor-id="${person.id}">Abrir ficha</button></td></tr>`;
  }).join('');
  return `<p class="muted page-intro">Clientes que já fecharam negócio. O imóvel é cadastrado dentro da ficha de cada um.</p>
    <div class="card"><label for="investor-search">Buscar</label><input id="investor-search" data-action="investor-search" placeholder="Nome, CPF, telefone, e-mail ou código" autocomplete="off"></div>
    <div class="card scroll"><table><thead><tr><th>Cliente</th><th>CPF</th><th>Modalidade</th><th>Imóveis</th><th>Etapa atual</th><th></th></tr></thead><tbody id="investor-rows">${rows || '<tr><td colspan="6">Nenhum cliente negociado ainda. Converta um lead no CRM.</td></tr>'}</tbody></table></div>`;
}

function personForm(person) {
  const edit = canEditPeople();
  const dis = edit ? '' : 'disabled';
  const field = (label, name, extra = '') => `<div><label>${label}</label><input name="${name}" value="${escapeHtml(person[name] ?? '')}" ${extra} ${dis}></div>`;
  const negotiated = isNegotiated(person);
  const canConvert = profile.app_role === ROLE.ADMIN;
  const status = `<div class="status-switch">
      <label for="person-status-${person.id}">Status</label>
      <select id="person-status-${person.id}" data-action="person-status" data-investor-id="${person.id}" ${canConvert ? '' : 'disabled'}>
        <option value="lead" ${negotiated ? '' : 'selected'}>Lead (no CRM)</option>
        <option value="investidor" ${negotiated ? 'selected' : ''}>Investidor (negociado)</option>
      </select>
      <small class="muted">${negotiated ? 'Está em Investidores e saiu do funil do CRM.' : 'Ao mudar para Investidor, sai do funil do CRM e entra automaticamente em Investidores.'}</small>
    </div>`;
  return `<form class="card" data-form="investor-data" data-investor-id="${person.id}">
    <h3>Dados pessoais</h3>
    ${status}
    <div class="field-grid">
      ${field('Nome', 'display_name', 'required minlength="2" maxlength="160"')}
      <div><label>CPF</label><input name="cpf" value="${escapeHtml(formatCpf(person.cpf))}" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" ${dis}></div>
      ${field('Celular', 'mobile', 'inputmode="tel" maxlength="30"')}
      ${field('Telefone', 'phone', 'inputmode="tel" maxlength="30"')}
      ${field('E-mail', 'email', 'type="email" maxlength="160"')}
      <div><label>Interesse</label><select name="interest" ${dis}>${optionList(LEAD_INTERESTS, person.interest)}</select></div>
      <div><label>Finalidade</label><select name="purpose" ${dis}>${optionList(LEAD_PURPOSES, person.purpose)}</select></div>
      <div><label>Origem</label><select name="origin" ${dis}>${optionList(LEAD_ORIGINS, person.origin)}</select></div>
      <div><label>Data de nascimento</label><input type="date" name="birth_date" value="${escapeHtml(person.birth_date ?? '')}" ${dis}></div>
      ${field('RG', 'rg_number', 'maxlength="30"')}
      ${field('Endereço', 'address', 'maxlength="200" placeholder="Rua, número, complemento, bairro"')}
      ${field('Cidade', 'city', 'maxlength="80"')}
      ${field('UF', 'state', 'maxlength="2" placeholder="RJ"')}
      <div><label>CEP</label><input name="cep" value="${escapeHtml(String(person.cep ?? '').replace(/^(\d{5})(\d{3})$/, '$1-$2'))}" inputmode="numeric" maxlength="9" ${dis}></div>
      <div><label>Último contato</label><input type="date" name="last_contact_at" value="${escapeHtml(person.last_contact_at ?? '')}" ${dis}></div>
      <div><label>Próximo contato</label><input type="date" name="next_contact_at" value="${escapeHtml(person.next_contact_at ?? '')}" ${dis}></div>
      ${field('Código interno', 'external_ref', 'maxlength="40"')}
    </div>
    <label>Observações</label><textarea name="notes" maxlength="2000" ${dis}>${escapeHtml(person.notes ?? '')}</textarea>
    ${edit ? '<div class="actions"><button type="submit">Salvar dados</button></div>' : ''}
  </form>`;
}

function propertyForm(person) {
  if (profile.app_role !== ROLE.ADMIN) return '';
  if (!person.cpf) return '<div class="card empty">Informe o CPF do cliente em Dados pessoais para vincular um imóvel.</div>';
  const financedAllowed = creditIsValid(creditOf(person.id));
  return `<details class="card" ${state.properties.some(item => item.investor_id === person.id) ? '' : 'open'}><summary><b>＋ Vincular imóvel (proposta)</b> <small class="muted">depois anexe proposta e boleto em Documentos do cliente</small></summary>
    <form data-form="add-property"><input type="hidden" name="investor_id" value="${person.id}">
      <div class="field-grid">
        <div><label>Identificação</label><input name="name" required minlength="3" maxlength="200" placeholder="Ex.: Apto 304 · Ed. Guanabara"></div>
        <div><label>Código CAIXA</label><input name="caixa_property_ref" maxlength="40"></div>
        <div><label>Modalidade efetiva</label><select name="purchase_mode">${Object.keys(FLOWS).map(mode => `<option ${mode === 'Financiado' && !financedAllowed ? 'disabled' : ''}>${escapeHtml(mode)}${mode === 'Financiado' && !financedAllowed ? ' (precisa de crédito aprovado)' : ''}</option>`).join('')}</select>${financedAllowed ? '' : '<small class="muted">Financiado só libera com crédito aprovado e dentro da validade.</small>'}</div>
        <div><label>Valor da aquisição</label><input name="sale_value" type="number" min="1" step="0.01" required></div>
        <div><label>Comissão (%)</label><input name="commission_rate" type="number" min="0" max="100" step="0.01" value="5" required></div>
        <div><label>Tipo</label><input name="property_type" maxlength="40" placeholder="Apartamento, casa…"></div>
        <div><label>Endereço</label><input name="address" maxlength="200"></div>
        <div><label>Cidade</label><input name="city" maxlength="80"></div>
        <div><label>UF</label><input name="state" maxlength="2" placeholder="RJ"></div>
        <div><label>CEP</label><input name="cep" inputmode="numeric" maxlength="9"></div>
        <div><label>Matrícula</label><input name="registry_number" maxlength="40"></div>
        <div><label>Cartório</label><input name="registry_office" maxlength="120"></div>
        <div><label>Data da proposta</label><input name="proposal_date" type="date"></div>
        <div><label>Data do arremate</label><input name="auction_date" type="date"></div>
      </div>
      <div class="actions"><button type="submit">Vincular imóvel</button></div>
    </form></details>`;
}

function renderInvestorFile() {
  const person = state.investors.find(item => item.id === selectedInvestorId);
  if (!person) return '<div class="card empty">Cadastro não encontrado.</div>';
  const negotiated = isNegotiated(person);
  const credit = creditOf(person.id);
  const owned = state.properties.filter(item => item.investor_id === person.id);
  const canCredit = canEditPeople();
  const creditBox = `<section class="card"><h3>Crédito</h3>${credit
    ? `<p>${creditBadge(credit)}</p>${credit.status === 'Reprovado' && credit.rejection_reason ? `<p class="muted">Motivo: ${escapeHtml(credit.rejection_reason)}</p>` : ''}${creditExpired(credit) ? '<p class="warn">Renove a análise antes de vincular um novo imóvel financiado.</p>' : ''}${canCredit ? `<button type="button" class="alt" data-action="select-investor" data-investor-id="${person.id}">Abrir análise de crédito</button>` : ''}`
    : `<p class="muted">Nenhuma análise aberta.</p>${canCredit ? `<button type="button" class="alt" data-action="request-credit" data-investor-id="${person.id}">Pedir análise de crédito</button>` : ''}`}</section>`;
  const properties = owned.map(property => `<article class="card property-row">
      <div class="row between"><div><span class="pill">${escapeHtml(property.purchase_mode)}</span><h3>${escapeHtml(property.name)}</h3><small>${[property.caixa_property_ref && `Código CAIXA ${property.caixa_property_ref}`, [property.city, property.state].filter(Boolean).join('/'), money(property.sale_value)].filter(Boolean).map(escapeHtml).join(' · ')}</small></div><button type="button" class="alt" data-action="select-property" data-property-id="${property.id}">Abrir processo</button></div>
      ${propertyLanes(property)}
      <div class="bar"><i style="width:${progressFor(state, property)}%"></i></div>
    </article>`).join('');
  const history = state.auditLog.filter(item => item.investor_id === person.id).slice(0, 8)
    .map(item => `<li><small>${new Date(item.occurred_at).toLocaleString('pt-BR')} · ${escapeHtml(item.actor_name || 'Sistema')}</small><br>${escapeHtml(item.summary || item.table_name)}</li>`).join('');
  return `<div class="row between file-head">
      <div><span class="tag ${negotiated ? 'tag-ok' : 'tag-wait'}">${negotiated ? 'Cliente negociado' : `Lead · ${escapeHtml(person.crm_stage)}`}</span>
      <h2 class="file-name">${escapeHtml(person.display_name)}</h2>
      <small class="muted">${[person.origin && `Veio de ${person.origin}`, person.created_at && `cadastro em ${formatDate(person.created_at)}`, person.converted_at && `negociado em ${formatDate(person.converted_at)}`].filter(Boolean).map(escapeHtml).join(' · ')}</small></div>
      ${!negotiated && profile.app_role === ROLE.ADMIN ? `<button type="button" class="kanban-advance" data-action="convert-lead" data-investor-id="${person.id}">Mudar para Investidor</button>` : ''}
    </div>
    <div class="file-grid">
      <div>${personForm(person)}</div>
      <div>${aiReviewPanel(person)}${creditBox}${attachmentsPanel(person)}
        ${negotiated ? `<h3 class="section-title">Imóveis (${owned.length})</h3>${propertyForm(person)}${properties || '<div class="card empty">Nenhum imóvel vinculado ainda.</div>'}` : '<div class="card empty">O imóvel é vinculado depois que o lead for marcado como negociado.</div>'}
        <section class="card"><h3>Histórico</h3>${history ? `<ul class="history">${history}</ul>` : '<p class="muted">Sem registros visíveis.</p>'}</section>
      </div>
    </div>`;
}

// ---------- Anexos e leitura por IA (fase 3) ----------
const attachmentsOf = investorId => (state.attachments ?? []).filter(item => item.investor_id === investorId);
const fileBadge = item => item.mime_type === 'application/pdf' ? 'PDF' : item.mime_type === 'image/png' ? 'PNG' : 'JPG';
const formatDateTime = value => value ? new Date(value).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE }).replace(',', ' às') : '';
const AI_STATUS_TAG = Object.freeze({
  pendente: ['tag-wait', 'Aguardando leitura'],
  lendo: ['tag-wait', 'Lendo…'],
  lido: ['tag-info', 'Lido pela IA · conferir'],
  conferido: ['tag-ok', 'Conferido'],
  descartado: ['tag-muted', 'Leitura descartada'],
  erro: ['tag-bad', 'Não foi possível ler'],
  indisponivel: ['tag-muted', 'Leitura automática desligada'],
});

function uploadInput({ investorId, kind = '', kindSelect = '', propertySelect = '', propertyId = '', label, compact = false }) {
  const attrs = `data-action="upload-file" data-investor-id="${investorId}" data-kind="${kind}" data-kind-select="${kindSelect}" data-property-select="${propertySelect}" data-property-id="${propertyId}"`;
  if (compact) return `<label class="file-button${label === 'Trocar' ? ' alt' : ''}">${escapeHtml(label)}<input type="file" accept="application/pdf,image/jpeg,image/png" ${attrs}></label>`;
  return `<label class="dropzone" data-dropzone><input type="file" multiple accept="application/pdf,image/jpeg,image/png" ${attrs}>
      <b>Arraste os arquivos aqui ou clique para escolher</b><small>PDF, JPG ou PNG · até 10 MB cada</small></label>`;
}

function attachmentRow(item) {
  const [tagClass, tagText] = ATTACHMENT_KINDS[item.kind]?.personal ? (AI_STATUS_TAG[item.ai_status] ?? ['tag-muted', item.ai_status]) : ['tag-muted', 'Guardado'];
  const property = item.property_id ? state.properties.find(entry => entry.id === item.property_id) : null;
  const who = item.uploaded_by_client ? 'Enviado pelo cliente' : `Enviado por ${item.uploaded_by_name || 'equipe'}`;
  const retry = ['erro', 'pendente', 'indisponivel'].includes(item.ai_status) && canEditPeople() && ATTACHMENT_KINDS[item.kind]?.personal
    ? `<button type="button" class="alt small" data-action="read-attachment" data-attachment-id="${item.id}">Ler de novo</button>` : '';
  return `<div class="file-row">
      <span class="file-icon">${fileBadge(item)}</span>
      <div class="file-info"><b>${escapeHtml(ATTACHMENT_KINDS[item.kind]?.label ?? item.kind)}</b><small>${escapeHtml(item.file_name)}${property ? ` · ${escapeHtml(property.name)}` : ''}</small><small class="muted">${escapeHtml(who)} · ${escapeHtml(formatDateTime(item.created_at))}</small></div>
      <span class="tag ${tagClass}">${escapeHtml(tagText)}</span>${retry}
      <button type="button" class="alt small" data-action="open-attachment" data-attachment-id="${item.id}">Ver</button>
    </div>`;
}

function attachmentsPanel(person) {
  const items = attachmentsOf(person.id);
  const canUpload = canEditPeople();
  const owned = state.properties.filter(item => item.investor_id === person.id);
  const kinds = Object.entries(ATTACHMENT_KINDS).filter(([, info]) => info.personal || owned.length);
  const uploader = canUpload ? `<div class="upload-controls">
      <div><label for="att-kind-${person.id}">Tipo de documento</label><select id="att-kind-${person.id}">${kinds.map(([value, info]) => `<option value="${value}">${escapeHtml(info.label)}</option>`).join('')}</select></div>
      ${owned.length ? `<div><label for="att-prop-${person.id}">Imóvel (proposta, boleto, RGI, IPTU)</label><select id="att-prop-${person.id}"><option value="">Nenhum (documento pessoal)</option>${owned.map(item => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join('')}</select></div>` : ''}
    </div>${uploadInput({ investorId: person.id, kindSelect: `att-kind-${person.id}`, propertySelect: owned.length ? `att-prop-${person.id}` : '' })}` : '';
  return `<section class="card"><div class="row between"><h3>Documentos do cliente</h3><span class="pill info">✦ Leitura por IA</span></div>
      <p class="muted">Arquivos enviados pelo cliente ou pela equipe, guardados com acesso restrito. A IA lê os documentos pessoais e sugere os dados; nada entra na ficha sem conferência.</p>
      ${uploader}
      ${items.length ? `<div class="file-list">${items.map(attachmentRow).join('')}</div>` : '<p class="muted">Nenhum documento anexado ainda.</p>'}
    </section>`;
}

function suggestionValue(row) {
  if (row.key === 'cpf') return formatCpf(row.value);
  if (row.key === 'birth_date') return formatDate(row.value);
  if (row.key === 'cep') return String(row.value).replace(/^(\d{5})(\d{3})$/, '$1-$2');
  if (row.key === 'income') return money(Number(row.value));
  return row.value;
}

function currentValue(row) {
  if (row.current == null || row.current === '') return '—';
  return suggestionValue({ ...row, value: row.current });
}

function aiReviewPanel(person) {
  if (!canEditPeople()) return '';
  const credit = creditOf(person.id);
  const { rows, warnings, attachmentIds } = pendingSuggestions(attachmentsOf(person.id), person, credit);
  if (!attachmentIds.length) return '';
  const body = rows.length ? `<table class="ai-table"><thead><tr><th></th><th>Campo</th><th>Na ficha hoje</th><th>Lido pela IA</th><th>Fonte</th></tr></thead><tbody>${rows.map(row => {
      const blocked = row.target === 'credit' && !credit;
      const checked = !blocked && (row.current == null || row.current === '');
      return `<tr><td><input type="checkbox" name="apply" value="${row.key}" ${checked ? 'checked' : ''} ${blocked ? 'disabled' : ''} aria-label="Aplicar ${escapeHtml(row.label)}"></td>
        <td>${escapeHtml(row.label)}${blocked ? '<br><small class="muted">abra a análise de crédito para gravar</small>' : ''}</td>
        <td class="muted">${escapeHtml(currentValue(row))}</td>
        <td><input class="ai-value" name="value_${row.key}" value="${escapeHtml(row.key === 'cpf' ? formatCpf(row.value) : row.key === 'cep' ? suggestionValue(row) : row.value)}" ${row.key === 'birth_date' ? 'type="date"' : ''}></td>
        <td class="muted">${escapeHtml(row.source_type || ATTACHMENT_KINDS[row.source_kind]?.label || '')}</td></tr>`;
    }).join('')}</tbody></table>` : '<p class="muted">Os dados lidos já batem com a ficha. Nada a aplicar.</p>';
  return `<form class="card ai-review" data-form="apply-ai" data-investor-id="${person.id}" data-attachment-ids="${attachmentIds.join(',')}">
      <div class="row between"><h3>Dados lidos pela IA</h3><span class="tag tag-wait">Aguardando conferência</span></div>
      <p class="muted">Nada é gravado na ficha antes de alguém da equipe conferir. Desmarque o que estiver errado ou corrija o valor.</p>
      ${warnings.length ? `<ul class="ai-warnings">${warnings.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>` : ''}
      ${body}
      <div class="actions">${rows.length ? '<button type="submit">Aplicar dados marcados na ficha</button>' : ''}<button type="button" class="alt" data-action="discard-ai" data-attachment-ids="${attachmentIds.join(',')}">${rows.length ? 'Descartar' : 'Marcar como conferido'}</button></div>
    </form>`;
}

function clientDocumentsCard() {
  const investorId = profile.investor_id;
  if (!investorId) return '';
  const mine = attachmentsOf(investorId);
  const sent = CLIENT_REQUIRED_KINDS.filter(kind => mine.some(item => item.kind === kind)).length;
  const rows = CLIENT_REQUIRED_KINDS.map(kind => {
    const latest = mine.find(item => item.kind === kind);
    const info = ATTACHMENT_KINDS[kind];
    return `<div class="client-doc"><div><b>${escapeHtml(info.label)}</b><small>${escapeHtml(latest ? latest.file_name : info.hint)}</small></div>
      <span class="tag ${latest ? 'tag-ok' : 'tag-wait'}">${latest ? 'Recebido' : 'Pendente'}</span>
      ${uploadInput({ investorId, kind, label: latest ? 'Trocar' : 'Enviar', compact: true })}</div>`;
  }).join('');
  return `<section class="card client-docs"><div class="row between"><h3>Enviar documentos</h3><span class="tag tag-muted">${sent} de ${CLIENT_REQUIRED_KINDS.length} enviados</span></div>
      <p class="muted">Envie uma foto ou PDF de cada documento. A equipe da Cardoso confere tudo e avisa se faltar algo.</p>
      ${rows}
      <p class="muted small-print">🔒 Seus documentos ficam guardados com acesso restrito e são usados só no seu processo de compra.</p>
    </section>`;
}

function propertyAttachments(property, kinds, title) {
  const items = (state.attachments ?? []).filter(item => item.property_id === property.id && kinds.includes(item.kind));
  const canFile = [ROLE.ADMIN, ROLE.FLAVIA].includes(profile.app_role) && kinds.includes('rgi');
  const buttons = canFile ? `<div class="row">${uploadInput({ investorId: property.investor_id, kind: 'rgi', propertyId: property.id, label: 'Arquivar RGI', compact: true })}${uploadInput({ investorId: property.investor_id, kind: 'iptu', propertyId: property.id, label: 'Arquivar IPTU', compact: true })}</div>` : '';
  return `<section class="card"><div class="row between"><h3>${escapeHtml(title)}</h3>${buttons}</div>${items.length ? `<div class="file-list">${items.map(attachmentRow).join('')}</div>` : `<p class="muted">Nenhum arquivo anexado a este imóvel ainda.${canFile ? '' : ' O Administrador anexa na ficha do cliente.'}</p>`}</section>`;
}

async function uploadFiles(input, files) {
  const investorId = input.dataset.investorId;
  const kind = input.dataset.kind || $(input.dataset.kindSelect)?.value;
  const propertyId = input.dataset.propertyId || (input.dataset.propertySelect ? $(input.dataset.propertySelect)?.value || null : null);
  if (!kind || !files.length) return;
  if (['proposta', 'boleto', 'rgi', 'iptu'].includes(kind) && !propertyId) {
    toast('Escolha o imóvel para proposta, boleto, RGI ou IPTU.', true);
    return;
  }
  const uploaded = [];
  await run(async () => {
    for (const file of files) {
      if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) throw new Error(`${file.name}: envie PDF, JPG ou PNG.`);
      if (file.size > 10 * 1024 * 1024) throw new Error(`${file.name}: o arquivo passa de 10 MB.`);
      uploaded.push(await store.uploadAttachment({ investorId, propertyId, kind, file }));
    }
  }, files.length > 1 ? `${files.length} arquivos enviados.` : 'Arquivo enviado.');
  const toRead = uploaded.filter(item => ATTACHMENT_KINDS[item.kind]?.personal);
  if (!toRead.length) return;
  for (const item of toRead) {
    const local = state.attachments.find(entry => entry.id === item.id);
    if (local) local.ai_status = 'lendo';
  }
  render();
  const results = await Promise.all(toRead.map(item => store.readAttachment(item.id).catch(() => ({ status: 'erro' }))));
  state = await store.loadState(profile);
  normalizeSelections();
  render();
  if (profile.app_role !== ROLE.INVESTOR) {
    if (results.some(item => item.status === 'lido')) toast('A IA leu o documento. Confira os dados sugeridos na ficha.');
    else if (results.some(item => item.status === 'indisponivel')) toast('Arquivo guardado. A leitura automática ainda não está ligada neste ambiente.');
    else if (results.some(item => item.status === 'erro')) toast('Arquivo guardado, mas a IA não conseguiu ler. Preencha à mão ou tente de novo.', true);
  }
}

function applyPayload(form) {
  const data = new FormData(form);
  const chosen = new Set(data.getAll('apply'));
  const investor = {};
  const credit = {};
  for (const field of AI_FIELDS) {
    if (!chosen.has(field.key)) continue;
    let value = String(data.get(`value_${field.key}`) ?? '').trim();
    if (!value) continue;
    if (field.key === 'cpf') {
      value = normalizeCpf(value);
      if (!isValidCpf(value)) throw new Error('O CPF lido não é válido. Corrija o valor ou desmarque.');
    }
    if (field.key === 'cep') {
      value = normalizeCpf(value);
      if (value.length !== 8) throw new Error('CEP precisa ter 8 dígitos.');
    }
    if (field.key === 'state') value = value.toUpperCase().slice(0, 2);
    if (field.key === 'income') {
      const number = value.includes(',') ? Number(value.replace(/\./g, '').replace(',', '.')) : Number(value);
      if (!Number.isFinite(number) || number <= 0) throw new Error('Renda inválida. Use só números, por exemplo 4850,00.');
      value = number;
    }
    (field.target === 'credit' ? credit : investor)[field.key] = value;
  }
  return { investor, credit };
}

function renderAccesses() {
  const profiles = state.profiles ?? [];
  const form = modeIsDemo() ? `<div class="card"><p class="warn">No modo demonstrativo, os cinco acessos são fixos e não representam autenticação real.</p></div>` : `<form class="card" data-form="create-access">
    <h3>Novo acesso</h3>
    <p class="muted">O CPF é enviado por TLS à função do servidor, convertido por HMAC e nunca gravado em texto puro. A senha precisa ter entre 12 e 72 caracteres.</p>
    <div class="field-grid">
      <div><label>Nome</label><input name="display_name" required></div>
      <div><label>CPF</label><input name="cpf" inputmode="numeric" autocomplete="off" required></div>
      <div><label>Senha inicial</label><input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="72" required></div>
      <div><label>Perfil</label><select name="app_role" data-action="access-role">${Object.values(ROLE).map(role => `<option value="${role}">${escapeHtml(ROLE_LABEL[role])}</option>`).join('')}</select></div>
      <div id="access-investor-field" class="hidden"><label>Investidor vinculado</label><select name="investor_id"><option value="">Selecione</option>${state.investors.filter(isNegotiated).map(investor => `<option value="${investor.id}">${escapeHtml(investor.display_name)}</option>`).join('')}</select></div>
    </div><div class="actions"><button type="submit">Criar acesso</button></div>
  </form>`;
  const manage = item => {
    if (modeIsDemo()) return '';
    if (item.user_id === profile.user_id) return '<td><small class="muted">Seu acesso</small></td>';
    return `<td><form class="row" data-form="reset-password"><input type="hidden" name="user_id" value="${escapeHtml(item.user_id)}"><input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="72" required placeholder="Nova senha" aria-label="Nova senha para ${escapeHtml(item.display_name)}"><button type="submit" class="alt">Redefinir senha</button></form><button type="button" class="${item.active ? 'danger' : 'alt'}" data-action="toggle-access" data-user-id="${escapeHtml(item.user_id)}" data-active="${item.active}">${item.active ? 'Desativar' : 'Reativar'}</button></td>`;
  };
  const rows = profiles.map(item => `<tr><td>${escapeHtml(item.display_name)}</td><td>${escapeHtml(ROLE_LABEL[item.app_role] ?? item.app_role)}</td><td>${escapeHtml(item.access_level)}</td><td>${item.cpf_last4 ? `•••.${escapeHtml(item.cpf_last4)}` : 'Demonstração'}</td><td><span class="pill ${item.active ? 'ok' : 'warning'}">${item.active ? 'Ativo' : 'Inativo'}</span></td>${manage(item)}</tr>`).join('');
  const manageHeader = modeIsDemo() ? '' : '<th>Ações</th>';
  const columns = modeIsDemo() ? 5 : 6;
  const help = modeIsDemo() ? '' : '<p class="muted">Para redefinir a senha, digite a nova senha (12 a 72 caracteres) e repasse ao usuário pessoalmente ou por telefone. Desativar bloqueia o login imediatamente e remove o acesso aos dados. Todas as ações ficam no histórico.</p>';
  return `${form}<div class="card scroll">${help}<table><thead><tr><th>Nome</th><th>Perfil</th><th>Nível</th><th>CPF</th><th>Status</th>${manageHeader}</tr></thead><tbody>${rows || `<tr><td colspan="${columns}">Nenhum acesso visível.</td></tr>`}</tbody></table></div>`;
}

function propertySelector() {
  return `<div class="card"><label for="property-selector">Selecionar imóvel</label><select id="property-selector" data-action="property-selector">${state.properties.map(property => `<option value="${property.id}" ${property.id === selectedPropertyId ? 'selected' : ''}>${escapeHtml(property.name)}</option>`).join('')}</select></div>`;
}

function renderPropertyWorkspace() {
  const property = state.properties.find(item => item.id === selectedPropertyId) ?? state.properties[0];
  if (!property && profile.app_role === ROLE.INVESTOR) return `${clientDocumentsCard()}<div class="card empty">Seu imóvel aparece aqui assim que a proposta for registrada.</div>`;
  if (!property) {
    return profile.app_role === ROLE.ADMIN
      ? '<div class="card empty">Nenhum imóvel cadastrado. O imóvel é vinculado na ficha do cliente, em Investidores.</div>'
      : '<div class="card empty">Nenhum imóvel disponível.</div>';
  }
  if (profile.app_role === ROLE.INVESTOR) {
    return `${investorPropertyTabs()}${renderInvestorTimeline(property)}${clientDocumentsCard()}${renderDocuments(property)}${renderRequirements(property)}${renderDebts(property)}`;
  }
  let details = `${['Documentação', 'Imóveis'].includes(page) ? renderRegularizationQueue() : ''}${propertySelector()}${renderPropertySummary(property)}`;
  if (['Documentação', 'Imóveis'].includes(page)) details += renderRegularization(property);
  else if (page !== 'Débitos') details += renderPayment(property);
  if (page !== 'Débitos') details += renderJourney(property) + renderDocuments(property) + renderRequirements(property);
  if (page !== 'Documentação' && page !== 'Imóveis') details += propertyAttachments(property, ['proposta', 'boleto'], 'Proposta e boleto') + renderDebts(property);
  if (page === 'Débitos') details = renderDebtBoard() + details;
  else details += propertyAttachments(property, ['proposta', 'boleto', 'rgi', 'iptu'], 'Arquivos do imóvel');
  return details;
}

function renderPayment(property) {
  const editable = [ROLE.ADMIN, ROLE.CREDIT, ROLE.FLAVIA].includes(profile.app_role);
  const dis = editable ? '' : 'disabled';
  const financed = property.purchase_mode === 'Financiado';
  const fgts = property.purchase_mode === 'FGTS';
  const suggested = Math.round(Number(property.sale_value || 0) * INITIAL_BOLETO_RATE * 100) / 100;
  const paid = Boolean(property.boleto_paid_at);
  const overdue = boletoOverdue(property);
  const title = financed ? 'Boleto inicial (5%)' : fgts ? 'Boleto inicial e recursos' : 'Boleto';
  const status = paid ? `<span class="pill ok">Pago em ${formatDate(property.boleto_paid_at)}</span>` : overdue ? '<span class="pill danger">Vencido</span>' : property.boleto_due_at ? `<span class="pill warning">Vence em ${formatDate(property.boleto_due_at)}</span>` : '<span class="pill warning">Não emitido</span>';
  const input = (name, label, type, extra = '') => `<div><label>${label}</label><input name="${name}" type="${type}" ${type === 'number' ? 'min="0" step="0.01"' : ''} value="${escapeHtml(property[name] ?? '')}" ${extra} ${dis}></div>`;
  return `<section class="card"><div class="row between"><h3>${title}</h3>${status}</div>
    <form data-form="property-payment" data-property-id="${property.id}"><div class="field-grid">
      ${input('boleto_value', `Valor do boleto${financed || fgts ? ` <small class="muted">(5% = ${money(suggested)})</small>` : ''}`, 'number', `placeholder="${suggested}"`)}
      ${input('boleto_issued_at', 'Emitido em', 'date')}
      ${input('boleto_due_at', 'Vencimento', 'date')}
      ${input('boleto_paid_at', 'Pago em', 'date')}
      ${fgts ? `${input('fgts_value', 'Valor do FGTS', 'number')}${input('own_funds_value', 'Recursos próprios', 'number')}` : ''}
    </div>${fgts ? `<p class="muted">FGTS + recursos próprios: ${money(Number(property.fgts_value || 0) + Number(property.own_funds_value || 0))} de ${money(property.sale_value)}. O boleto de 5% sai dos recursos próprios.</p>` : ''}
    ${overdue ? '<p class="warn">O boleto passou do vencimento sem pagamento registrado.</p>' : ''}
    <p class="muted">A etapa "${escapeHtml(flowFor(property).find(step => step.code === 'lance_pago')?.label ?? 'Boleto pago')}" só pode ser concluída depois que a data de pagamento for registrada aqui.</p>
    ${editable ? '<div class="actions"><button type="submit">Salvar pagamento</button></div>' : ''}</form></section>`;
}

function renderPropertySummary(property) {
  const progress = progressFor(state, property);
  return `<div class="card"><div class="row between"><div><h2>${escapeHtml(property.name)}</h2><p>${escapeHtml(property.purchase_mode)} · ${money(property.sale_value)} · ${escapeHtml(investorName(property.investor_id))}</p></div><span class="pill ${processComplete(state, property) ? 'ok' : 'warning'}">${processComplete(state, property) ? 'Processo finalizado' : 'Em andamento'}</span></div><div class="bar"><i style="width:${progress}%"></i></div><p>${progress}% da jornada de registro</p></div>`;
}

function renderJourney(property) {
  const completed = completedStepCodes(state, property.id);
  const rows = flowFor(property).map((item, index) => {
    const done = completed.has(item.code);
    const blocked = stepBlocked(property, index) || Boolean(stepBlockReason(property, index));
    const reason = stepBlockReason(property, index);
    return `<div class="journey-step ${done ? 'complete' : ''}"><span class="journey-number">${index + 1}</span><div><b>${escapeHtml(item.label)}</b><br><small>${escapeHtml(SECTOR_NAMES[item.sector] ?? item.sector)}</small>${reason ? `<br><small class="warn">${escapeHtml(reason)}</small>` : ''}</div><button type="button" class="${done ? 'alt' : ''}" data-action="toggle-step" data-property-id="${property.id}" data-step-code="${item.code}" data-complete="${done}" ${blocked ? 'disabled' : ''}>${done ? 'Reabrir' : 'Concluir'}</button></div>`;
  }).join('');
  return `<section class="card"><h3>Jornada de aquisição</h3><div class="journey">${rows}</div><p class="muted">A sequência, as dependências e os setores responsáveis são validados também no banco real.</p></section>`;
}

function renderDocuments(property) {
  const docs = state.documents.filter(item => item.property_id === property.id);
  return `<section class="card"><h3>Checklist documental</h3>${docs.map(document => {
    const checked = Boolean(document.checked_at);
    const allowed = canManageSector(profile.app_role, document.sector);
    return `<div class="document-row"><label class="checkbox"><input type="checkbox" data-action="toggle-document" data-property-id="${property.id}" data-code="${document.code}" data-checked="${checked}" ${checked ? 'checked' : ''} ${allowed ? '' : 'disabled'}><span>${escapeHtml(document.label)}<br><small>${escapeHtml(document.sector)}${document.storage_path ? ' · arquivo privado associado' : ' · confirmação documental'}</small></span></label></div>`;
  }).join('') || '<p class="empty">Nenhum documento configurado.</p>'}<p class="muted">O cadastro persistente registra estado e histórico. O upload privado está preparado no banco, mas a interface de anexação deve passar por uma etapa posterior de antivírus, política de retenção e validação LGPD.</p></section>`;
}

function renderRequirements(property) {
  const requirements = state.registryRequirements.filter(item => item.property_id === property.id);
  const allowed = [ROLE.ADMIN, ROLE.FLAVIA].includes(profile.app_role);
  const dis = allowed ? '' : 'disabled';
  const rows = requirements.map(item => {
    const status = item.status ?? (item.resolved_at ? 'cumprida' : 'aberta');
    const overdue = requirementOverdue({ ...item, status });
    const pill = status === 'cumprida' ? `<span class="pill ok">Cumprida${item.resolved_at ? ` em ${formatDate(item.resolved_at)}` : ''}</span>` : overdue ? '<span class="pill danger">Prazo vencido</span>' : `<span class="pill warning">${status === 'em_cumprimento' ? 'Em cumprimento' : 'Aberta'}</span>`;
    if (profile.app_role === ROLE.INVESTOR) return `<div class="requirement-row"><span>${escapeHtml(item.description)}</span>${pill}</div>`;
    return `<div class="requirement-row"><div><b>${escapeHtml(item.description)}</b><br><small class="muted">${item.created_at ? `aberta em ${formatDate(item.created_at)}` : ''}${item.due_at ? ` · prazo ${formatDate(item.due_at)}` : ''}</small></div>
      <div class="row">${pill}<select data-action="requirement-status" data-requirement-id="${item.id}" aria-label="Status da exigência" ${dis}>${REQUIREMENT_STATUSES.map(([value, label]) => `<option value="${value}" ${value === status ? 'selected' : ''}>${label}</option>`).join('')}</select><input type="date" data-action="requirement-due" data-requirement-id="${item.id}" value="${escapeHtml(item.due_at ?? '')}" aria-label="Prazo" ${dis}></div></div>`;
  }).join('');
  return `<section class="card"><h3>Exigências do cartório</h3>${rows || '<p class="muted">Nenhuma exigência registrada.</p>'}${allowed ? `<form class="row" data-form="add-requirement"><input type="hidden" name="property_id" value="${property.id}"><input name="description" required minlength="3" placeholder="Descrição da exigência"><input name="due_at" type="date" aria-label="Prazo para cumprir"><button type="submit">Adicionar</button></form><p class="muted">Enquanto houver exigência não cumprida, o registro não pode ser concluído.</p>` : ''}</section>`;
}

function renderRegularization(property) {
  const editable = [ROLE.ADMIN, ROLE.FLAVIA].includes(profile.app_role);
  const dis = editable ? '' : 'disabled';
  const deed = property.purchase_mode !== 'Financiado';
  const input = (name, label, type = 'date', extra = '') => `<div><label>${label}</label><input name="${name}" type="${type}" ${type === 'number' ? 'min="0" step="0.01"' : ''} value="${escapeHtml(property[name] ?? '')}" ${extra} ${dis}></div>`;
  const itbiStatus = property.itbi_paid_at ? `<span class="pill ok">Pago em ${formatDate(property.itbi_paid_at)}</span>` : itbiOverdue(property) ? '<span class="pill danger">Guia vencida</span>' : property.itbi_due_at ? `<span class="pill warning">Vence em ${formatDate(property.itbi_due_at)}</span>` : '<span class="pill warning">Guia não emitida</span>';
  const files = kind => state.attachments.filter(item => item.property_id === property.id && item.kind === kind);
  const filed = (kind, label) => files(kind).length ? `<span class="pill ok">${label} arquivado</span>` : `<span class="pill warning">${label} não arquivado</span>`;
  return `<section class="card"><div class="row between"><h3>Regularização documental</h3><div class="row">${filed('rgi', 'RGI')}${filed('iptu', 'IPTU')}</div></div>
    <form data-form="property-regularization" data-property-id="${property.id}">
      <div class="row between"><h4>ITBI</h4>${itbiStatus}</div>
      <div class="field-grid">${input('itbi_value', 'Valor da guia', 'number')}${input('itbi_issued_at', 'Guia emitida em')}${input('itbi_due_at', 'Vencimento')}${input('itbi_paid_at', 'Pago em')}</div>
      ${itbiOverdue(property) ? '<p class="warn">A guia do ITBI passou do vencimento sem pagamento registrado.</p>' : ''}
      <h4>${deed ? 'Escritura e registro' : 'Registro do contrato CAIXA'}</h4>
      <div class="field-grid">${deed ? input('escritura_signed_at', 'Escritura assinada em') : ''}${input('registry_protocol', 'Protocolo no cartório', 'text', 'maxlength="60"')}${input('registry_entered_at', 'Entrada no cartório em')}${input('iptu_registration', 'Inscrição do IPTU', 'text', 'maxlength="60"')}</div>
      <p class="muted">Para concluir o registro, arquive a matrícula atualizada como "RGI" em Arquivos do imóvel. Para fechar a jornada, arquive o carnê ou a certidão do IPTU em nome do comprador como "IPTU". ${property.purchase_mode === 'Financiado' ? 'Ao concluir o registro, o SE 091 abre sozinho para o Crédito.' : ''}</p>
      ${editable ? '<div class="actions"><button type="submit">Salvar regularização</button></div>' : ''}
    </form></section>`;
}

function renderRegularizationQueue() {
  const labels = { itbi: 'ITBI', escritura: 'Escritura', entrada_registro: 'Entrada no registro', registro_concluido: 'Em registro', iptu_atualizado: 'IPTU' };
  const columns = REGULARIZATION_STEPS.map(code => {
    const items = state.properties.filter(property => currentStep(state, property)?.code === code);
    const cards = items.map(property => {
      const open = state.registryRequirements.filter(item => item.property_id === property.id && !item.resolved_at).length;
      const flag = code === 'itbi' && itbiOverdue(property) ? '<small class="warn">guia vencida</small>' : open ? `<small class="warn">${open} exigência${open > 1 ? 's' : ''}</small>` : `<small class="muted">${escapeHtml(property.purchase_mode)}</small>`;
      return `<button type="button" class="queue-item ${property.id === selectedPropertyId ? 'active' : ''}" data-action="select-property" data-property-id="${property.id}"><b>${escapeHtml(property.name)}</b><br>${flag}</button>`;
    }).join('');
    return `<div class="queue-col"><h4>${labels[code]} <span class="count">${items.length}</span></h4>${cards || '<p class="muted">Nada aqui.</p>'}</div>`;
  }).join('');
  return `<section class="card"><h3>Fila da regularização</h3><div class="queue">${columns}</div></section>`;
}

const DEBT_LABEL = Object.fromEntries(DEBT_STATUSES);

function debtPill(debt) {
  const status = debt.status ?? (debtIsComplete(debt) ? 'concluido' : 'triagem');
  const tone = status === 'concluido' ? 'ok' : status === 'enviado_caixa' ? 'info' : 'warning';
  return `<span class="pill ${tone}">${escapeHtml(DEBT_LABEL[status] ?? status)}</span>`;
}

function renderDebtBoard() {
  const columns = DEBT_STATUSES.map(([status, label]) => {
    const items = state.debts.filter(debt => (debt.status ?? 'triagem') === status);
    const cards = items.map(debt => {
      const property = state.properties.find(item => item.id === debt.property_id);
      if (!property) return '';
      const detail = debt.caixa_share > 0 ? `CAIXA ${money(debt.caixa_share)}` : debt.total_amount != null ? money(debt.total_amount) : 'valor a levantar';
      return `<button type="button" class="queue-item ${property.id === selectedPropertyId ? 'active' : ''}" data-action="select-property" data-property-id="${property.id}"><b>${escapeHtml(property.name)}</b><br><small class="muted">${escapeHtml(debt.kind)} · ${escapeHtml(detail)}</small></button>`;
    }).join('');
    return `<div class="queue-col"><h4>${escapeHtml(label)} <span class="count">${items.length}</span></h4>${cards || '<p class="muted">Nada aqui.</p>'}</div>`;
  }).join('');
  return `<section class="card"><h3>Painel de débitos</h3><div class="queue">${columns}</div><p class="muted">Todo imóvel negociado entra aqui sozinho, com IPTU e condomínio em triagem.</p></section>`;
}

function renderDebts(property) {
  const released = debtsReleased(state, property);
  const debts = state.debts.filter(item => item.property_id === property.id);
  const allowed = [ROLE.ADMIN, ROLE.PETERSON].includes(profile.app_role);
  const dis = allowed ? '' : 'disabled';
  const sendHint = { 'À vista': 'o pagamento do lance', Financiado: 'o contrato assinado', FGTS: 'a minuta CAIXA assinada' }[property.purchase_mode];
  return `<section class="card"><div class="row between"><h3>Débitos do imóvel</h3><span class="pill ${released ? 'ok' : 'warning'}">${released ? 'Envio à CAIXA liberado' : `Envio à CAIXA libera após ${sendHint}`}</span></div>${debts.map(debt => {
    if (profile.app_role === ROLE.INVESTOR) return `<div class="debt-row row between"><b>${escapeHtml(debt.kind)}</b>${debtPill(debt)}</div>`;
    const status = debt.status ?? 'triagem';
    const hasCaixa = Number(debt.caixa_share) > 0;
    const field = (name, label, type = 'number', extra = '') => `<div><label>${label}</label><input name="${name}" type="${type}" ${type === 'number' ? 'min="0" step="0.01"' : ''} value="${escapeHtml(debt[name] ?? '')}" ${extra} ${dis}></div>`;
    const options = DEBT_STATUSES.map(([value, label]) => `<option value="${value}" ${value === status ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
    return `<form class="card subtle debt-card" data-form="debt" data-debt-id="${debt.id}">
      <div class="row between"><h4>${escapeHtml(debt.kind)}</h4><div class="row">${debtPill(debt)}<select data-action="debt-status" data-debt-id="${debt.id}" aria-label="Status da tratativa de ${escapeHtml(debt.kind)}" ${dis}>${options}</select></div></div>
      <div class="field-grid">
        <div><label>Responsabilidade</label><select name="responsibility" ${dis}>${DEBT_RESPONSIBILITIES.map(value => `<option ${value === debt.responsibility ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}</select></div>
        ${field('total_amount', 'Valor total')}${field('investor_share', 'Parcela do investidor')}${field('caixa_share', 'Parcela da CAIXA')}
        ${field('reference_period', 'Período', 'text', 'maxlength="60" placeholder="Ex.: 2024 a 2026"')}
        ${field('contact_name', debt.kind === 'IPTU' ? 'Prefeitura / setor' : 'Administradora ou síndico', 'text', 'maxlength="120"')}
        ${field('contact_phone', 'Telefone', 'tel', 'maxlength="30"')}${field('contact_email', 'E-mail', 'email', 'maxlength="160"')}
      </div>
      <label class="checkbox"><input type="checkbox" name="certificate_confirmed" ${debt.certificate_confirmed ? 'checked' : ''} ${dis}> ${['CAIXA', 'Sem débitos'].includes(debt.responsibility) ? 'Certidão negativa confirmada' : 'Certidão atualizada com saldo do arrematante'}</label>
      ${hasCaixa ? `<label class="checkbox"><input type="checkbox" name="payment_confirmed" ${debt.payment_confirmed ? 'checked' : ''} ${dis || (debt.sent_at ? '' : 'disabled')}> Pagamento da CAIXA confirmado${debt.sent_at ? '' : ' (libera depois do envio)'}</label>` : ''}
      <p class="muted">${debt.sent_at ? `Enviado à CAIXA em ${formatDate(debt.sent_at)}. ` : ''}${debt.concluded_at ? `Concluído em ${formatDate(debt.concluded_at)}.` : hasCaixa ? 'Com parcela da CAIXA, conclui depois do envio, do pagamento e da certidão.' : 'Sem parcela da CAIXA, conclui com a certidão.'}</p>
      ${allowed ? '<div class="actions"><button type="submit">Salvar débito</button></div>' : ''}
    </form>`;
  }).join('')}</section>`;
}

function currentCreditCase() {
  const investorId = selectedInvestorId ?? state.investors[0]?.id;
  return state.creditCases.find(item => item.investor_id === investorId) ?? {
    investor_id: investorId, email: '', phone: '', profession: '', income: '', pis: '', married: false,
    job: 'CLT', spouse_job: 'CLT', ir: false, spouse_ir: false, status: 'Aguardando documentos', approved_limit: 0, validity: '', requested_amount: null, rejection_reason: '', notes: '',
  };
}

function renderCredit() {
  if (!state.investors.length) return '<div class="card empty">Cadastre um investidor antes de abrir o dossiê de crédito.</div>';
  const credit = currentCreditCase();
  const editable = [ROLE.ADMIN, ROLE.CREDIT].includes(profile.app_role);
  const completed = new Set(state.creditDocuments.filter(item => item.investor_id === credit.investor_id && item.complete).map(item => item.label));
  const required = requiredCreditDocuments(credit, state.settings.credit_extra_documents ?? []);
  const selector = `<div class="card"><label>Cliente</label><select data-action="credit-investor-selector">${state.investors.map(investor => `<option value="${investor.id}" ${investor.id === credit.investor_id ? 'selected' : ''}>${escapeHtml(investor.display_name)}${isNegotiated(investor) ? '' : ` (lead · ${escapeHtml(investor.crm_stage)})`}</option>`).join('')}</select></div>`;
  const fields = CREDIT_FIELDS.map(([key, label]) => `<div><label>${escapeHtml(label)}</label><input data-action="credit-field" data-key="${key}" value="${escapeHtml(credit[key] ?? '')}" ${editable ? '' : 'disabled'}></div>`).join('');
  const documents = required.map(label => `<label class="checkbox"><input type="checkbox" data-action="credit-document" data-investor-id="${credit.investor_id}" data-label="${escapeHtml(label)}" data-complete="${completed.has(label)}" ${completed.has(label) ? 'checked' : ''} ${editable ? '' : 'disabled'}> ${escapeHtml(label)}</label>`).join('');
  return `${selector}<section class="card"><h3>Dados para aprovação</h3><div class="field-grid">${fields}<div><label>Perfil profissional</label><select data-action="credit-field" data-key="job" ${editable ? '' : 'disabled'}>${['CLT', 'Autônomo', 'Outro'].map(value => `<option ${value === credit.job ? 'selected' : ''}>${value}</option>`).join('')}</select></div><div><label>Casado</label><select data-action="credit-boolean" data-key="married" ${editable ? '' : 'disabled'}><option value="false" ${!credit.married ? 'selected' : ''}>Não</option><option value="true" ${credit.married ? 'selected' : ''}>Sim</option></select></div><div><label>Declarou IR</label><select data-action="credit-boolean" data-key="ir" ${editable ? '' : 'disabled'}><option value="false" ${!credit.ir ? 'selected' : ''}>Não</option><option value="true" ${credit.ir ? 'selected' : ''}>Sim</option></select></div>${credit.married ? `<div><label>Perfil do cônjuge</label><select data-action="credit-field" data-key="spouse_job" ${editable ? '' : 'disabled'}>${['CLT', 'Autônomo', 'Outro'].map(value => `<option ${value === credit.spouse_job ? 'selected' : ''}>${value}</option>`).join('')}</select></div><div><label>Cônjuge declarou IR</label><select data-action="credit-boolean" data-key="spouse_ir" ${editable ? '' : 'disabled'}><option value="false" ${!credit.spouse_ir ? 'selected' : ''}>Não</option><option value="true" ${credit.spouse_ir ? 'selected' : ''}>Sim</option></select></div>` : ''}</div></section><section class="card"><h3>Checklist de aprovação</h3>${documents}<p>${required.filter(label => completed.has(label)).length}/${required.length} documentos confirmados</p></section><section class="card"><div class="row between"><h3>Decisão de crédito</h3>${creditBadge(credit.id || credit.status !== 'Aguardando documentos' ? credit : null)}</div><div class="field-grid"><div><label>Status</label><select data-action="credit-status" ${editable ? '' : 'disabled'}>${CREDIT_STATUSES.map(value => `<option ${value === credit.status ? 'selected' : ''}>${value}</option>`).join('')}</select></div><div><label>Valor solicitado</label><input type="number" min="0" step="0.01" data-action="credit-field" data-key="requested_amount" value="${credit.requested_amount ?? ''}" ${editable ? '' : 'disabled'}></div><div><label>Valor aprovado</label><input type="number" min="0" step="0.01" data-action="credit-field" data-key="approved_limit" value="${Number(credit.approved_limit || 0)}" ${editable ? '' : 'disabled'}></div><div><label>Validade da aprovação</label><input type="date" data-action="credit-field" data-key="validity" value="${escapeHtml(String(credit.validity || '').slice(0, 10))}" ${editable ? '' : 'disabled'}><small class="muted">Se ficar vazia, ao aprovar sugerimos ${CREDIT_DEFAULT_VALIDITY_DAYS} dias.</small></div><div><label>Motivo da reprovação</label><input data-action="credit-field" data-key="rejection_reason" maxlength="500" placeholder="Obrigatório para reprovar" value="${escapeHtml(credit.rejection_reason ?? '')}" ${editable ? '' : 'disabled'}></div></div><label>Observações da análise</label><textarea data-action="credit-field" data-key="notes" maxlength="2000" ${editable ? '' : 'disabled'}>${escapeHtml(credit.notes ?? '')}</textarea>${credit.approved_at ? `<p class="muted">Aprovado em ${formatDate(credit.approved_at)}${credit.analyst_name ? ` por ${escapeHtml(credit.analyst_name)}` : ''}.</p>` : ''}<p class="${creditCaseComplete(state, credit) ? 'ok' : 'warn'}">${creditCaseComplete(state, credit) ? 'Dossiê documental completo' : 'Há campos ou documentos pendentes'}</p><p class="muted">O crédito vale para o cliente, não para um imóvel. Enquanto estiver aprovado e dentro da validade, ele libera o vínculo de imóveis financiados e a etapa de proposta.</p><small>A aprovação é registrada manualmente; não existe integração com os sistemas da CAIXA.</small></section>`;
}

function renderContracting() {
  const properties = state.properties.filter(item => item.purchase_mode !== 'À vista');
  if (!properties.length) return '<div class="card empty">Nenhum imóvel com contratação CAIXA.</div>';
  return properties.map(property => {
    const completed = completedStepCodes(state, property.id);
    const creditSteps = flowFor(property).filter(item => item.sector === SECTOR.CREDIT);
    const credit = creditOf(property.investor_id);
    const boleto = property.boleto_paid_at ? `Boleto pago em ${formatDate(property.boleto_paid_at)}` : boletoOverdue(property) ? 'Boleto vencido' : property.boleto_due_at ? `Boleto vence em ${formatDate(property.boleto_due_at)}` : 'Boleto não emitido';
    return `<section class="card"><div class="row between"><div><span class="pill">${escapeHtml(property.purchase_mode)}</span><h3>${escapeHtml(property.name)}</h3><p>${escapeHtml(investorName(property.investor_id))}</p><p>${creditBadge(credit)} <small class="muted">${escapeHtml(boleto)}${property.purchase_mode === 'FGTS' && property.fgts_value ? ` · FGTS ${money(property.fgts_value)}` : ''}</small></p></div><span class="pill ${debtsReleased(state, property) ? 'ok' : 'warning'}">${debtsReleased(state, property) ? 'Liberado para regularização' : 'Em contratação'}</span></div><div class="journey">${creditSteps.map(item => {
      const index = flowFor(property).findIndex(step => step.code === item.code);
      const done = completed.has(item.code);
      const disabled = ![ROLE.ADMIN, ROLE.CREDIT].includes(profile.app_role) || !nextStepAvailable(state, property, index);
      return `<div class="journey-step ${done ? 'complete' : ''}"><span class="journey-number">${index + 1}</span><b>${escapeHtml(item.label)}</b><button type="button" class="${done ? 'alt' : ''}" data-action="toggle-step" data-property-id="${property.id}" data-step-code="${item.code}" data-complete="${done}" ${disabled ? 'disabled' : ''}>${done ? 'Reabrir' : 'Concluir'}</button></div>`;
    }).join('')}</div></section>`;
  }).join('');
}

function renderSe091() {
  const properties = state.properties.filter(item => item.purchase_mode === 'Financiado');
  if (!properties.length) return '<div class="card empty">Nenhum imóvel financiado aplicável ao SE 091.</div>';
  const editable = [ROLE.ADMIN, ROLE.CREDIT].includes(profile.app_role);
  return properties.map(property => {
    const record = state.se091.find(item => item.property_id === property.id) ?? {};
    const docsReady = se091DocumentsReady(state, property);
    const sent = Boolean(record.documentation_sent_at);
    const confirmed = Boolean(record.guarantee_release_confirmed_at);
    const labels = { contrato_caixa_registrado: 'Contrato CAIXA registrado', rgi_registrado: 'RGI registrado em nome do comprador' };
    return `<section class="card"><div class="row between"><div><h3>${escapeHtml(property.name)}</h3><p>${isRegistered(state, property) ? `Registro concluído, retorno ao Crédito${record.created_at ? ` · SE 091 aberto em ${formatDate(record.created_at)}` : ''}` : 'Aguardando registro'}</p></div><span class="pill ${isSe091Complete(state, property) ? 'ok' : record.property_id ? 'warning' : 'info'}">${isSe091Complete(state, property) ? 'SE 091 concluído' : record.property_id ? 'SE 091 pendente' : 'Abre quando o registro for concluído'}</span></div><h4>Documentos obrigatórios</h4>${SE091_REQUIRED_CODES.map(code => `<label class="checkbox"><input type="checkbox" ${isDocumentChecked(state, property.id, code) ? 'checked' : ''} disabled> ${escapeHtml(labels[code])}</label>`).join('')}<small>Esses dois registros são reaproveitados do checklist documental; não há documentação complementar no SE 091.</small><h4>Controle operacional</h4><label class="checkbox"><input type="checkbox" data-action="se091" data-property-id="${property.id}" data-field="documentation_sent_at" ${sent ? 'checked' : ''} ${editable && docsReady ? '' : 'disabled'}> Documentação enviada — SE 091</label><label class="checkbox"><input type="checkbox" data-action="se091" data-property-id="${property.id}" data-field="guarantee_release_confirmed_at" ${confirmed ? 'checked' : ''} ${editable && docsReady && sent ? '' : 'disabled'}> Baixa da garantia confirmada</label></section>`;
  }).join('');
}

const STAGE_LABEL = { andamento: 'Em andamento', apto: 'Apto a faturar', faturado: 'Faturado', recebido: 'Recebido' };
const monthKey = value => String(value ?? '').slice(0, 7);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function billingStepsOf(property) {
  return state.billingSteps.filter(item => item.property_id === property.id).sort((a, b) => a.position - b.position);
}

function invoiceOf(property) {
  return state.invoiceBatches.find(batch => (batch.property_ids ?? []).includes(property.id));
}

function renderForecast() {
  const today = todayInSaoPaulo();
  const rows = state.properties.map(property => ({ property, stage: billingStage(state, property), step: currentStep(state, property) }));
  const sum = list => money(list.reduce((total, item) => total + commissionOf(item.property), 0));
  const open = rows.filter(item => ['andamento', 'apto'].includes(item.stage));
  const near = rows.filter(item => item.stage === 'apto' || (item.stage === 'andamento' && ['registro_concluido', 'iptu_atualizado', 'entrada_registro'].includes(item.step?.code)));
  const receivedMonth = state.properties.filter(property => monthKey(property.commission_received_at) === monthKey(today));
  const table = rows.filter(item => item.stage !== 'recebido').map(({ property, stage, step }) => `<tr><td><b>${escapeHtml(property.name)}</b><br><small class="muted">${escapeHtml(investorName(property.investor_id))}</small></td><td>${escapeHtml(property.purchase_mode)}</td><td>${escapeHtml(step?.label ?? 'Jornada concluída')}</td><td>${money(commissionOf(property))}<br><small class="muted">${Number(property.commission_rate)}% de ${money(property.sale_value)}</small></td><td><span class="pill ${stage === 'apto' ? 'ok' : stage === 'faturado' ? 'info' : 'warning'}">${STAGE_LABEL[stage]}</span></td></tr>`).join('');
  return `<div class="kpis">${kpi('Previsão total', sum(open), plural(open.length, 'imóvel ainda sem nota', 'imóveis ainda sem nota'), true)}${kpi('Previsão próxima', sum(near), 'aptos ou já no cartório')}${kpi('A receber', sum(rows.filter(item => item.stage === 'faturado')), 'notas emitidas')}${kpi('Recebido no mês', money(receivedMonth.reduce((total, property) => total + Number(property.commission_received_value || 0), 0)), plural(receivedMonth.length, 'recebimento', 'recebimentos'))}</div>
    <section class="card"><h3>Previsão de comissão</h3><div class="scroll"><table><thead><tr><th>Imóvel</th><th>Modalidade</th><th>Etapa atual</th><th>Comissão</th><th>Situação</th></tr></thead><tbody>${table || '<tr><td colspan="5">Nenhum imóvel em aberto.</td></tr>'}</tbody></table></div><p class="muted">A comissão é a taxa do imóvel (5% por padrão) sobre o valor de aquisição. "Previsão próxima" soma os aptos a faturar e os que já deram entrada no cartório.</p></section>`;
}

function billingStepRows(property, codes) {
  const steps = billingStepsOf(property);
  const ready = isReadyForBilling(state, property);
  return steps.filter(item => codes.includes(item.step_code)).map(item => {
    const index = steps.indexOf(item);
    const done = Boolean(item.completed_at);
    const previousDone = index === 0 || Boolean(steps[index - 1]?.completed_at);
    const disabled = !ready || !previousDone;
    return `<label class="checkbox"><input type="checkbox" data-action="billing-step" data-property-id="${property.id}" data-step-code="${item.step_code}" data-complete="${done}" ${done ? 'checked' : ''} ${disabled ? 'disabled' : ''}> ${escapeHtml(item.label)}${done ? ` <small class="muted">${formatDate(item.completed_at)}</small>` : ''}</label>`;
  }).join('');
}

function renderReadyToBill() {
  const ready = state.properties.filter(property => billingStage(state, property) === 'apto');
  const cards = ready.map(property => `<section class="card"><div class="row between"><div><h3>${escapeHtml(property.name)}</h3><small class="muted">${escapeHtml(investorName(property.investor_id))} · ${escapeHtml(property.purchase_mode)}</small></div><div class="money-tag">${money(commissionOf(property))}</div></div>
      <div class="row"><span class="pill ok">RGI arquivado</span><span class="pill ok">IPTU arquivado</span></div>
      ${billingStepRows(property, ['conferencia_gerencial', 'documentacao_enviada_caixa', 'ateste_autorizado'])}</section>`).join('');
  const candidates = ready.filter(property => state.billingSteps.some(item => item.property_id === property.id && item.step_code === 'ateste_autorizado' && item.completed_at));
  const batch = `<section class="card"><h3>Emitir nota fiscal (lote)</h3><form data-form="invoice-batch">${candidates.map(property => `<label class="checkbox"><input type="checkbox" name="property_ids" value="${property.id}" checked> ${escapeHtml(property.name)} · ${money(commissionOf(property))}</label>`).join('') || '<p class="muted">Nenhum imóvel com ateste autorizado.</p>'}<div class="row"><input name="invoice_number" required placeholder="Número da NF emitida no sistema da prefeitura"><button type="submit" ${candidates.length ? '' : 'disabled'}>Registrar nota</button></div></form><p class="muted">A nota é emitida fora da Central. Aqui fica o registro do número e dos imóveis que ela cobre.</p></section>`;
  return `<div class="kpis">${kpi('Aptos a faturar', ready.length, money(ready.reduce((total, property) => total + commissionOf(property), 0)), true)}${kpi('Com ateste autorizado', candidates.length, 'prontos para a nota')}</div>${cards || '<div class="card empty">Nenhum imóvel apto a faturar. Um imóvel fica apto quando o registro é concluído e o RGI e o IPTU estão arquivados.</div>'}${batch}`;
}

function renderBilling() {
  const today = todayInSaoPaulo();
  const invoiced = state.properties.filter(property => billingStage(state, property) === 'faturado');
  const received = state.properties.filter(property => billingStage(state, property) === 'recebido')
    .sort((a, b) => String(b.commission_received_at).localeCompare(String(a.commission_received_at)));
  const receivedMonth = received.filter(property => monthKey(property.commission_received_at) === monthKey(today));
  const pending = invoiced.map(property => {
    const sent = state.billingSteps.some(item => item.property_id === property.id && item.step_code === 'nota_fiscal_enviada' && item.completed_at);
    const invoice = invoiceOf(property);
    return `<section class="card"><div class="row between"><div><h3>${escapeHtml(property.name)}</h3><small class="muted">${invoice ? `${escapeHtml(invoice.invoice_number)} · ` : ''}${escapeHtml(investorName(property.investor_id))}</small></div><div class="money-tag">${money(commissionOf(property))}</div></div>
      ${billingStepRows(property, ['nota_fiscal_enviada'])}
      <form class="row" data-form="commission-receipt" data-property-id="${property.id}"><div><label>Valor recebido</label><input name="value" type="number" min="0.01" step="0.01" value="${commissionOf(property)}" required ${sent ? '' : 'disabled'}></div><div><label>Recebido em</label><input name="received_at" type="date" value="${today}" required ${sent ? '' : 'disabled'}></div><button type="submit" ${sent ? '' : 'disabled'}>Registrar recebimento</button></form>
      ${sent ? '' : '<p class="muted">Marque a nota como enviada para registrar o recebimento.</p>'}</section>`;
  }).join('');
  const receivedRows = received.map(property => {
    const difference = Number(property.commission_received_value || 0) - commissionOf(property);
    return `<tr><td><b>${escapeHtml(property.name)}</b><br><small class="muted">${escapeHtml(invoiceOf(property)?.invoice_number ?? '')}</small></td><td>${formatDate(property.commission_received_at)}</td><td>${money(property.commission_received_value)}${Math.abs(difference) > 0.009 ? `<br><small class="warn">${money(Math.abs(difference))} ${difference > 0 ? 'acima' : 'abaixo'} do previsto</small>` : ''}</td><td><button type="button" class="alt" data-action="billing-step" data-property-id="${property.id}" data-step-code="comissao_recebida" data-complete="true">Desfazer</button></td></tr>`;
  }).join('');
  return `<div class="kpis">${kpi('A receber', money(invoiced.reduce((total, property) => total + commissionOf(property), 0)), plural(invoiced.length, 'nota emitida', 'notas emitidas'), true)}${kpi('Recebido no mês', money(receivedMonth.reduce((total, property) => total + Number(property.commission_received_value || 0), 0)), plural(receivedMonth.length, 'recebimento', 'recebimentos'))}${kpi('Recebido no total', money(received.reduce((total, property) => total + Number(property.commission_received_value || 0), 0)), plural(received.length, 'imóvel', 'imóveis'))}</div>
    <h3 class="section-title">Faturados, aguardando recebimento</h3>${pending || '<div class="card empty">Nenhuma nota aguardando recebimento.</div>'}
    <section class="card"><h3>Recebidos</h3><div class="scroll"><table><thead><tr><th>Imóvel</th><th>Data</th><th>Valor</th><th></th></tr></thead><tbody>${receivedRows || '<tr><td colspan="4">Nenhum recebimento registrado.</td></tr>'}</tbody></table></div></section>
    <section class="card"><h3>Notas registradas</h3>${state.invoiceBatches.map(batch => `<p>${escapeHtml(batch.invoice_number)} · ${money(batch.amount)} · ${batch.property_ids.length} ${batch.property_ids.length === 1 ? 'imóvel' : 'imóveis'}</p>`).join('') || '<p class="muted">Nenhuma nota registrada.</p>'}</section>`;
}

function renderAudit() {
  const visible = state.auditLog.filter(item => {
    if (profile.app_role === ROLE.ADMIN) return true;
    if (profile.app_role === ROLE.CREDIT) return item.sector === SECTOR.CREDIT;
    if (profile.app_role === ROLE.FLAVIA) return [SECTOR.GENERAL, SECTOR.REGULARIZATION].includes(item.sector);
    if (profile.app_role === ROLE.PETERSON) return item.sector === SECTOR.DEBTS;
    return false;
  });
  return `<div class="card"><p class="muted">Registro imutável das alterações visíveis ao setor. No Supabase real, o histórico é criado por gatilhos do banco, não pelo navegador.</p><div class="scroll"><table><thead><tr><th>Data</th><th>Responsável</th><th>Área</th><th>Ação</th><th>Resumo</th></tr></thead><tbody>${visible.map(item => `<tr><td>${new Date(item.occurred_at).toLocaleString('pt-BR')}</td><td>${escapeHtml(item.actor_name || 'Sistema')}</td><td>${escapeHtml(item.sector)}</td><td>${escapeHtml(item.action)}</td><td>${escapeHtml(item.summary || `${item.table_name} · ${item.record_id}`)}</td></tr>`).join('') || '<tr><td colspan="5">Nenhuma alteração visível.</td></tr>'}</tbody></table></div></div>`;
}

function renderSettings() {
  return `<section class="card"><h3>Documentos obrigatórios adicionais</h3><form class="row" data-form="setting-document"><input type="hidden" name="kind" value="property"><input name="label" required placeholder="Nome do documento"><button type="submit">Adicionar</button></form>${(state.settings.extra_documents ?? []).map(label => `<p>${escapeHtml(label)}</p>`).join('')}</section><section class="card"><h3>Documentos adicionais de crédito</h3><form class="row" data-form="setting-document"><input type="hidden" name="kind" value="credit"><input name="label" required placeholder="Nome do documento"><button type="submit">Adicionar</button></form>${(state.settings.credit_extra_documents ?? []).map(label => `<p>${escapeHtml(label)}</p>`).join('')}</section><section class="card"><h3>Modelos de jornada preservados</h3>${Object.entries(FLOWS).map(([mode, steps]) => `<h4>${escapeHtml(mode)}</h4><p>${steps.map(item => escapeHtml(item.label)).join(' → ')}</p>`).join('')}</section><section class="card"><h3>Limites desta versão</h3><p>Sem Gmail, WhatsApp, integração automática com a CAIXA, leitura automática de PDFs ou armazenamento liberado de documentos reais. Consulte README.md antes de implantar.</p>${modeIsDemo() ? '<button type="button" class="danger" data-action="reset-demo">Restaurar dados fictícios</button>' : ''}</section>`;
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('login-error').textContent = '';
  const form = new FormData(event.currentTarget);
  try {
    profile = await store.signIn(form.get('cpf'), form.get('password'));
    await enterApplication();
  } catch (error) {
    $('login-error').textContent = error.message || 'Não foi possível entrar.';
  }
});

$('logout-button').addEventListener('click', async () => {
  await store.signOut();
  profile = null;
  state = null;
  showLogin();
});

document.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'open-attachment') {
    const item = state.attachments.find(entry => entry.id === target.dataset.attachmentId);
    if (!item) return;
    const viewer = window.open('', '_blank');
    try {
      const url = await store.attachmentUrl(item);
      if (viewer) { viewer.opener = null; viewer.location.href = url; } else window.location.assign(url);
    } catch (error) {
      viewer?.close();
      toast(error.message, true);
    }
  } else if (action === 'read-attachment') {
    const item = state.attachments.find(entry => entry.id === target.dataset.attachmentId);
    if (item) item.ai_status = 'lendo';
    render();
    await run(async () => {
      const result = await store.readAttachment(target.dataset.attachmentId);
      if (result?.status === 'indisponivel') toast('A leitura automática ainda não está ligada neste ambiente.');
    });
  } else if (action === 'discard-ai') {
    await run(() => store.reviewAttachments(target.dataset.attachmentIds.split(',').filter(Boolean), 'descartado'), 'Leitura descartada. A ficha não mudou.');
  } else if (action === 'fill-demo-login') {
    $('login-cpf').value = target.dataset.cpf;
    $('login-password').value = 'Demo@123';
    $('login-cpf').focus();
  } else if (action === 'go') {
    page = target.dataset.page;
    render();
    $('app').focus();
  } else if (action === 'switch-role') {
    await run(async () => {
      profile = await store.setDemoRole(target.dataset.role);
      page = MENUS[profile.app_role][0];
      state = await store.loadState(profile);
    });
  } else if (action === 'select-property') {
    selectedPropertyId = target.dataset.propertyId;
    if (!['Documentação', 'Imóveis'].includes(page)) page = profile.app_role === ROLE.PETERSON ? 'Débitos' : profile.app_role === ROLE.INVESTOR ? 'Meus imóveis' : 'Imóveis';
    render();
  } else if (action === 'crm-origin') {
    crmOrigin = target.dataset.origin;
    render();
  } else if (action === 'open-investor') {
    selectedInvestorId = target.dataset.investorId;
    page = 'Ficha do investidor';
    render();
    $('app').focus();
  } else if (action === 'request-credit') {
    await run(() => store.requestCredit(target.dataset.investorId), 'Análise de crédito aberta. Ela aparece para o Crédito.');
  } else if (action === 'convert-lead') {
    await run(() => store.updateInvestor(target.dataset.investorId, { crm_stage: NEGOTIATED }), 'Status alterado para Investidor. Saiu do CRM e entrou em Investidores.');
  } else if (action === 'select-investor') {
    selectedInvestorId = target.dataset.investorId;
    page = 'Aprovação de crédito';
    render();
  } else if (action === 'toggle-step') {
    await run(() => store.toggleJourneyStep(target.dataset.propertyId, target.dataset.stepCode, target.dataset.complete === 'true'), 'Jornada atualizada.');
  } else if (action === 'toggle-requirement') {
    await run(() => store.toggleRequirement(target.dataset.requirementId, target.dataset.resolved === 'true'), 'Exigência atualizada.');
  } else if (action === 'toggle-access') {
    const activate = target.dataset.active !== 'true';
    await run(() => store.manageAccess({ action: 'set_active', user_id: target.dataset.userId, active: activate }), activate ? 'Acesso reativado.' : 'Acesso desativado.');
  } else if (action === 'reset-demo') {
    await run(() => store.resetDemo(), 'Dados fictícios restaurados.');
  }
});

document.addEventListener('change', async event => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'upload-file') {
    const files = [...(target.files ?? [])];
    target.value = '';
    await uploadFiles(target, files);
  } else if (action === 'person-status') {
    const toInvestor = target.value === 'investidor';
    await run(() => store.updateInvestor(target.dataset.investorId, { crm_stage: toInvestor ? NEGOTIATED : 'Em negociação' }),
      toInvestor ? 'Status alterado para Investidor. Saiu do CRM e entrou em Investidores.' : 'Status alterado para Lead. Voltou para o CRM em "Em negociação".');
    render();
  } else if (action === 'lead-stage') {
    await run(() => store.updateInvestor(target.dataset.investorId, { crm_stage: target.value }), target.value === NEGOTIATED ? 'Cliente marcado como negociado.' : 'Etapa atualizada.');
  } else if (action === 'property-selector') {
    selectedPropertyId = target.value;
    render();
  } else if (action === 'credit-investor-selector') {
    selectedInvestorId = target.value;
    render();
  } else if (action === 'toggle-document') {
    await run(() => store.toggleDocument(target.dataset.propertyId, target.dataset.code, target.dataset.checked === 'true'), 'Documento atualizado.');
  } else if (action === 'debt-status') {
    await run(() => store.updateDebt(target.dataset.debtId, { status: target.value }), `Tratativa: ${DEBT_LABEL[target.value] ?? target.value}.`);
    if (state.debts.find(item => item.id === target.dataset.debtId)?.status !== target.value) render();
  } else if (action === 'credit-field') {
    const value = target.type === 'number' ? (target.value === '' ? null : Number(target.value)) : (target.type === 'date' && !target.value ? null : target.value);
    await run(() => store.updateCreditCase(currentCreditCase().investor_id, { [target.dataset.key]: value }));
  } else if (action === 'credit-boolean') {
    await run(() => store.updateCreditCase(currentCreditCase().investor_id, { [target.dataset.key]: target.value === 'true' }));
  } else if (action === 'credit-document') {
    await run(() => store.toggleCreditDocument(target.dataset.investorId, target.dataset.label, target.dataset.complete === 'true'), 'Checklist de crédito atualizado.');
  } else if (action === 'requirement-status') {
    await run(() => store.updateRequirement(target.dataset.requirementId, { status: target.value }), 'Exigência atualizada.');
  } else if (action === 'requirement-due') {
    await run(() => store.updateRequirement(target.dataset.requirementId, { due_at: target.value || null }), 'Prazo atualizado.');
  } else if (action === 'credit-status') {
    const credit = currentCreditCase();
    if (['Em análise', 'Aprovado'].includes(target.value) && !creditCaseComplete(state, credit)) {
      toast('Complete os campos e documentos obrigatórios antes de avançar o status.', true);
      render();
      return;
    }
    const changes = { status: target.value };
    if (target.value === 'Aprovado') {
      if (!(Number(credit.approved_limit) > 0)) {
        toast('Informe o valor aprovado antes de aprovar o crédito.', true);
        render();
        return;
      }
      if (!credit.validity) changes.validity = addDays(todayInSaoPaulo(), CREDIT_DEFAULT_VALIDITY_DAYS);
    }
    if (target.value === 'Reprovado' && !String(credit.rejection_reason ?? '').trim()) {
      toast('Escreva o motivo da reprovação antes de reprovar.', true);
      render();
      return;
    }
    await run(() => store.updateCreditCase(credit.investor_id, changes), changes.validity ? `Crédito aprovado com validade até ${formatDate(changes.validity)}. Ajuste a data se o prazo for outro.` : 'Status de crédito atualizado.');
  } else if (action === 'se091') {
    await run(() => store.updateSe091(target.dataset.propertyId, target.dataset.field, target.checked), 'SE 091 atualizado.');
  } else if (action === 'billing-step') {
    await run(() => store.toggleBillingStep(target.dataset.propertyId, target.dataset.stepCode, target.dataset.complete === 'true'), 'Faturamento atualizado.');
  } else if (action === 'access-role') {
    setHidden($('access-investor-field'), target.value !== ROLE.INVESTOR);
  }
});

document.addEventListener('dragover', event => {
  const zone = event.target.closest?.('[data-dropzone]');
  if (!zone) return;
  event.preventDefault();
  zone.classList.add('dragging');
});
document.addEventListener('dragleave', event => event.target.closest?.('[data-dropzone]')?.classList.remove('dragging'));
document.addEventListener('drop', async event => {
  const zone = event.target.closest?.('[data-dropzone]');
  if (!zone) return;
  event.preventDefault();
  zone.classList.remove('dragging');
  await uploadFiles(zone.querySelector('input[type=file]'), [...(event.dataTransfer?.files ?? [])]);
});

document.addEventListener('input', event => {
  if (event.target.dataset?.action !== 'investor-search') return;
  const term = event.target.value.trim().toLowerCase();
  const digits = term.replace(/\D/g, '');
  document.querySelectorAll('#investor-rows tr[data-search]').forEach(row => {
    const text = row.dataset.search;
    row.hidden = Boolean(term) && !text.includes(term) && !(digits.length >= 3 && text.includes(digits));
  });
});

// Converte o formulário em campos do banco: vazio vira nulo, CPF e CEP só com dígitos.
function personPayload(data) {
  const text = key => {
    const value = String(data.get(key) ?? '').trim();
    return value === '' ? null : value;
  };
  const cpf = normalizeCpf(data.get('cpf'));
  if (cpf && !isValidCpf(cpf)) throw new Error('CPF inválido. Confira os dígitos.');
  return {
    display_name: text('display_name'), cpf: cpf || null, mobile: text('mobile'), phone: text('phone'), email: text('email'),
    interest: text('interest'), purpose: text('purpose'), origin: text('origin'),
    ...(data.has('birth_date') ? (() => {
      const cep = normalizeCpf(data.get('cep'));
      if (cep && cep.length !== 8) throw new Error('CEP precisa ter 8 dígitos.');
      return { birth_date: text('birth_date'), rg_number: text('rg_number'), address: text('address'), cep: cep || null };
    })() : {}),
    ...(data.has('city') ? { city: text('city'), state: text('state')?.toUpperCase() ?? null, notes: text('notes'), external_ref: text('external_ref'), last_contact_at: text('last_contact_at'), next_contact_at: text('next_contact_at') } : {}),
  };
}

function propertyPayload(data) {
  const text = key => {
    const value = String(data.get(key) ?? '').trim();
    return value === '' ? null : value;
  };
  const cep = normalizeCpf(data.get('cep'));
  if (cep && cep.length !== 8) throw new Error('CEP precisa ter 8 dígitos.');
  return {
    investor_id: data.get('investor_id'), name: text('name'), caixa_property_ref: text('caixa_property_ref'), purchase_mode: data.get('purchase_mode'),
    sale_value: Number(data.get('sale_value')), commission_rate: Number(data.get('commission_rate')), property_type: text('property_type'),
    address: text('address'), city: text('city'), state: text('state')?.toUpperCase() ?? null, cep: cep || null,
    registry_number: text('registry_number'), registry_office: text('registry_office'), proposal_date: text('proposal_date'), auction_date: text('auction_date'),
  };
}

document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  const data = new FormData(form);
  const kind = form.dataset.form;
  if (kind === 'add-lead') {
    await run(async () => {
      const lead = await store.createInvestor(personPayload(data));
      selectedInvestorId = lead.id;
    }, 'Lead cadastrado no CRM.');
  } else if (kind === 'apply-ai') {
    await run(async () => {
      const { investor, credit } = applyPayload(form);
      if (!Object.keys(investor).length && !Object.keys(credit).length) throw new Error('Marque pelo menos um dado para aplicar.');
      if (Object.keys(investor).length) await store.updateInvestor(form.dataset.investorId, investor);
      if (Object.keys(credit).length) await store.updateCreditCase(form.dataset.investorId, credit);
      await store.reviewAttachments(form.dataset.attachmentIds.split(',').filter(Boolean), 'conferido');
    }, 'Dados aplicados na ficha.');
  } else if (kind === 'investor-data') {
    await run(() => store.updateInvestor(form.dataset.investorId, personPayload(data)), 'Dados salvos.');
  } else if (kind === 'add-property') {
    await run(async () => {
      const property = await store.createProperty(propertyPayload(data));
      selectedPropertyId = property.id;
    }, 'Imóvel vinculado ao cliente.');
  } else if (kind === 'property-payment') {
    const numberOrNull = key => (data.get(key) === null || data.get(key) === '' ? null : Number(data.get(key)));
    const dateOrNull = key => data.get(key) || null;
    await run(() => store.setPropertyPayment(form.dataset.propertyId, {
      boleto_value: numberOrNull('boleto_value'),
      boleto_issued_at: dateOrNull('boleto_issued_at'),
      boleto_due_at: dateOrNull('boleto_due_at'),
      boleto_paid_at: dateOrNull('boleto_paid_at'),
      fgts_value: numberOrNull('fgts_value'),
      own_funds_value: numberOrNull('own_funds_value'),
    }), 'Pagamento atualizado.');
  } else if (kind === 'add-requirement') {
    await run(() => store.addRequirement(data.get('property_id'), data.get('description'), data.get('due_at') || null), 'Exigência adicionada.');
  } else if (kind === 'commission-receipt') {
    await run(() => store.registerCommissionReceipt(form.dataset.propertyId, Number(data.get('value')), data.get('received_at')), 'Recebimento registrado.');
  } else if (kind === 'debt') {
    const amount = key => (data.get(key) === '' || data.get(key) === null ? null : Number(data.get(key)));
    const text = key => (data.get(key) ?? '').trim() || null;
    const changes = {
      responsibility: data.get('responsibility'),
      total_amount: amount('total_amount'), investor_share: amount('investor_share'), caixa_share: amount('caixa_share'),
      reference_period: text('reference_period'), contact_name: text('contact_name'), contact_phone: text('contact_phone'), contact_email: text('contact_email'),
      certificate_confirmed: data.get('certificate_confirmed') === 'on',
    };
    if (form.querySelector('[name=payment_confirmed]')) changes.payment_confirmed = data.get('payment_confirmed') === 'on';
    const current = state.debts.find(item => item.id === form.dataset.debtId);
    if (current && current.responsibility !== changes.responsibility) Object.assign(changes, { payment_confirmed: false, certificate_confirmed: false });
    // Com valor total e uma das parcelas, a outra é calculada.
    if (changes.total_amount !== null) {
      if (changes.responsibility === 'CAIXA') { changes.caixa_share = changes.total_amount; changes.investor_share = 0; }
      else if (changes.responsibility === 'Arrematante') { changes.investor_share = changes.total_amount; changes.caixa_share = 0; }
      else if (changes.investor_share !== null && changes.caixa_share === null) changes.caixa_share = Math.round((changes.total_amount - changes.investor_share) * 100) / 100;
      else if (changes.caixa_share !== null && changes.investor_share === null) changes.investor_share = Math.round((changes.total_amount - changes.caixa_share) * 100) / 100;
    }
    if (changes.responsibility === 'Sem débitos') Object.assign(changes, { total_amount: 0, investor_share: 0, caixa_share: 0 });
    await run(() => store.updateDebt(form.dataset.debtId, changes), 'Débito atualizado.');
  } else if (kind === 'property-regularization') {
    const textOrNull = key => (data.get(key) ?? '').trim() || null;
    await run(() => store.setPropertyRegularization(form.dataset.propertyId, {
      itbi_value: data.get('itbi_value') ? Number(data.get('itbi_value')) : null,
      itbi_issued_at: data.get('itbi_issued_at') || null,
      itbi_due_at: data.get('itbi_due_at') || null,
      itbi_paid_at: data.get('itbi_paid_at') || null,
      escritura_signed_at: data.get('escritura_signed_at') || null,
      registry_protocol: textOrNull('registry_protocol'),
      registry_entered_at: data.get('registry_entered_at') || null,
      iptu_registration: textOrNull('iptu_registration'),
    }), 'Regularização atualizada.');
  } else if (kind === 'invoice-batch') {
    const propertyIds = data.getAll('property_ids');
    if (!propertyIds.length) return toast('Selecione pelo menos um imóvel.', true);
    await run(() => store.createInvoiceBatch(data.get('invoice_number'), propertyIds), 'Lote de nota fiscal registrado.');
  } else if (kind === 'setting-document') {
    await run(() => store.addSettingDocument(data.get('kind'), data.get('label')), 'Configuração atualizada.');
  } else if (kind === 'reset-password') {
    await run(() => store.manageAccess({ action: 'reset_password', user_id: data.get('user_id'), password: data.get('password') }), 'Senha redefinida. Repasse a nova senha ao usuário.');
  } else if (kind === 'create-access') {
    const role = data.get('app_role');
    await run(() => store.createAccess({
      display_name: data.get('display_name'), cpf: data.get('cpf'), password: data.get('password'),
      app_role: role, investor_id: role === ROLE.INVESTOR ? data.get('investor_id') : null,
    }), 'Acesso criado.');
  }
});

bootstrap();
