import { APP_CONFIG } from './config.js';
import { DemoStore, DEMO_ACCOUNTS } from './demo-store.js';
import {
  BILLING_STEPS,
  CREDIT_FIELDS,
  DEBT_RESPONSIBILITIES,
  FINAL_DOCUMENTS,
  FLOWS,
  INITIAL_DOCUMENTS,
  MENUS,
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
} from './domain.js';

const $ = id => document.getElementById(id);

let store;
let profile;
let state;
let page = 'Painel';
let selectedPropertyId = null;
let selectedInvestorId = null;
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
  setHidden($('login-view'), false);
  setHidden($('app-shell'), true);
  setHidden($('logout-button'), true);
}

async function enterApplication() {
  state = await store.loadState(profile);
  page = MENUS[profile.app_role]?.[0] ?? 'Painel';
  normalizeSelections();
  setHidden($('login-view'), true);
  setHidden($('app-shell'), false);
  setHidden($('logout-button'), false);
  render();
}

function render() {
  renderNavigation();
  const title = page === 'Meus imóveis' ? 'Meus imóveis' : page;
  let html = `<div class="row between"><div><h1>${escapeHtml(title)}</h1><p class="muted">Perfil: ${escapeHtml(ROLE_LABEL[profile.app_role])} · Nível: ${escapeHtml(profile.access_level)}</p></div><span class="pill info">Exclusivo CAIXA</span></div>`;

  if (page === 'Painel') html += renderDashboard();
  else if (page === 'Acessos') html += renderAccesses();
  else if (page === 'Investidores') html += renderInvestors();
  else if (['Imóveis', 'Documentação', 'Débitos', 'Meus imóveis'].includes(page)) html += renderPropertyWorkspace();
  else if (page === 'Aprovação de crédito') html += renderCredit();
  else if (page === 'Contratação') html += renderContracting();
  else if (page === 'SE 091') html += renderSe091();
  else if (page === 'Faturamento') html += renderBilling();
  else if (page === 'Histórico') html += renderAudit();
  else if (page === 'Configurações') html += renderSettings();
  else html += '<div class="card empty">Área indisponível para este perfil.</div>';

  $('app').innerHTML = html;
}

function renderNavigation() {
  const roles = $('role-switcher');
  if (modeIsDemo()) {
    roles.innerHTML = Object.values(ROLE).map(role => `<button type="button" class="${role === profile.app_role ? 'active' : 'alt'}" data-action="switch-role" data-role="${role}">${escapeHtml(ROLE_LABEL[role])}</button>`).join('');
    setHidden(roles, false);
  } else {
    roles.innerHTML = `<span class="muted">Acesso autenticado como <b>${escapeHtml(profile.display_name)}</b></span>`;
  }
  $('main-menu').innerHTML = (MENUS[profile.app_role] ?? []).map(item => `<button type="button" class="${item === page ? 'active' : 'alt'}" data-action="go" data-page="${escapeHtml(item)}">${escapeHtml(item)}</button>`).join('');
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

function renderDashboard() {
  const registered = state.properties.filter(property => isRegistered(state, property)).length;
  const debtComplete = state.properties.filter(property => {
    const debts = state.debts.filter(item => item.property_id === property.id);
    return debts.length === 2 && debts.every(debtIsComplete);
  }).length;
  const commissions = state.properties.reduce((sum, property) => sum + Number(property.sale_value) * Number(property.commission_rate) / 100, 0);
  const creditMetrics = profile.app_role === ROLE.CREDIT
    ? metric('Clientes em coleta', state.creditCases.filter(item => item.status === 'Coleta').length)
      + metric('Créditos aprovados', state.creditCases.filter(item => item.status === 'Aprovado').length)
      + metric('SE 091 pendentes', state.properties.filter(item => item.purchase_mode === 'Financiado' && isRegistered(state, item) && !isSe091Complete(state, item)).length)
    : metric('Imóveis', state.properties.length)
      + metric('Registros concluídos', registered)
      + metric('Débitos concluídos', debtComplete)
      + (profile.app_role === ROLE.ADMIN ? metric('Comissões previstas', money(commissions)) : '');
  return `<div class="grid">${creditMetrics}</div>${renderKanban()}`;
}

function renderInvestors() {
  const form = profile.app_role === ROLE.ADMIN ? `<form class="card" data-form="add-investor">
    <h3>Novo investidor</h3>
    <p class="muted">Cadastre apenas dados fictícios no modo local. O CPF de acesso é criado separadamente pela função administrativa segura.</p>
    <div class="field-grid"><div><label>Nome</label><input name="display_name" required></div><div><label>Referência interna</label><input name="external_ref" required placeholder="Ex.: CLIENTE-001"></div></div>
    <div class="actions"><button type="submit">Cadastrar</button></div>
  </form>` : '';
  const rows = state.investors.map(investor => `<tr><td>${escapeHtml(investor.display_name)}</td><td>${escapeHtml(investor.external_ref || '—')}</td><td>${state.properties.filter(item => item.investor_id === investor.id).length}</td><td><button type="button" class="alt" data-action="select-investor" data-investor-id="${investor.id}">Abrir crédito</button></td></tr>`).join('');
  return `${form}<div class="card scroll"><table><thead><tr><th>Investidor</th><th>Referência</th><th>Imóveis</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="4">Nenhum cadastro.</td></tr>'}</tbody></table></div>`;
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
      <div id="access-investor-field" class="hidden"><label>Investidor vinculado</label><select name="investor_id"><option value="">Selecione</option>${state.investors.map(investor => `<option value="${investor.id}">${escapeHtml(investor.display_name)}</option>`).join('')}</select></div>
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
  const showForm = page === 'Imóveis' && profile.app_role === ROLE.ADMIN;
  const property = state.properties.find(item => item.id === selectedPropertyId) ?? state.properties[0];
  const form = showForm ? `<form class="card" data-form="add-property">
    <h3>Novo imóvel CAIXA</h3>
    <div class="field-grid">
      <div><label>Identificação</label><input name="name" required></div>
      <div><label>Modalidade</label><select name="purchase_mode">${Object.keys(FLOWS).map(mode => `<option>${escapeHtml(mode)}</option>`).join('')}</select></div>
      <div><label>Valor da venda</label><input name="sale_value" type="number" min="1" step="0.01" required></div>
      <div><label>Comissão (%)</label><input name="commission_rate" type="number" min="0" max="100" step="0.01" value="5" required></div>
      <div><label>Investidor</label><select name="investor_id">${state.investors.map(investor => `<option value="${investor.id}">${escapeHtml(investor.display_name)}</option>`).join('')}</select></div>
    </div><div class="actions"><button type="submit">Cadastrar imóvel</button></div>
  </form>` : '';
  if (!property) {
    if (!showForm) return '<div class="card empty">Nenhum imóvel disponível.</div>';
    return state.investors.length ? `${form}<div class="card empty">Nenhum imóvel cadastrado ainda.</div>` : '<div class="card empty">Cadastre um investidor em Investidores antes do primeiro imóvel.</div>';
  }
  if (profile.app_role === ROLE.INVESTOR) {
    return `${investorPropertyTabs()}${renderInvestorTimeline(property)}${renderDocuments(property)}${renderRequirements(property)}${renderDebts(property)}`;
  }
  let details = `${propertySelector()}${form}${renderPropertySummary(property)}`;
  if (page !== 'Débitos') details += renderJourney(property) + renderDocuments(property) + renderRequirements(property);
  if (page !== 'Documentação' && page !== 'Imóveis' || profile.app_role === ROLE.INVESTOR) details += renderDebts(property);
  return details;
}

function renderPropertySummary(property) {
  const progress = progressFor(state, property);
  return `<div class="card"><div class="row between"><div><h2>${escapeHtml(property.name)}</h2><p>${escapeHtml(property.purchase_mode)} · ${money(property.sale_value)} · ${escapeHtml(investorName(property.investor_id))}</p></div><span class="pill ${processComplete(state, property) ? 'ok' : 'warning'}">${processComplete(state, property) ? 'Processo finalizado' : 'Em andamento'}</span></div><div class="bar"><i style="width:${progress}%"></i></div><p>${progress}% da jornada de registro</p></div>`;
}

function renderJourney(property) {
  const completed = completedStepCodes(state, property.id);
  const rows = flowFor(property).map((item, index) => {
    const done = completed.has(item.code);
    const blocked = stepBlocked(property, index);
    return `<div class="journey-step ${done ? 'complete' : ''}"><span class="journey-number">${index + 1}</span><div><b>${escapeHtml(item.label)}</b><br><small>${escapeHtml(item.sector)}</small></div><button type="button" class="${done ? 'alt' : ''}" data-action="toggle-step" data-property-id="${property.id}" data-step-code="${item.code}" data-complete="${done}" ${blocked ? 'disabled' : ''}>${done ? 'Reabrir' : 'Concluir'}</button></div>`;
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
  return `<section class="card"><h3>Exigências do cartório</h3>${requirements.map(item => `<label class="checkbox"><input type="checkbox" data-action="toggle-requirement" data-requirement-id="${item.id}" data-resolved="${Boolean(item.resolved_at)}" ${item.resolved_at ? 'checked' : ''} ${allowed ? '' : 'disabled'}><span>${escapeHtml(item.description)}</span></label>`).join('') || '<p class="muted">Nenhuma exigência aberta.</p>'}${allowed ? `<form class="row" data-form="add-requirement"><input type="hidden" name="property_id" value="${property.id}"><input name="description" required placeholder="Descrição da exigência"><button type="submit">Adicionar</button></form>` : ''}</section>`;
}

function renderDebts(property) {
  const released = debtsReleased(state, property);
  const debts = state.debts.filter(item => item.property_id === property.id);
  const allowed = [ROLE.ADMIN, ROLE.PETERSON].includes(profile.app_role);
  return `<section class="card"><div class="row between"><h3>Tratativas de débitos paralelas</h3><span class="pill ${released ? 'ok' : 'warning'}">${released ? 'Liberadas' : 'Aguardando gatilho'}</span></div>${debts.map(debt => {
    const complete = debtIsComplete(debt);
    if (profile.app_role === ROLE.INVESTOR) return `<div class="debt-row"><b>${escapeHtml(debt.kind)}</b><p class="${complete ? 'ok' : 'warn'}">${complete ? 'Tratativa concluída' : 'Em acompanhamento'}</p></div>`;
    const disabled = !released || !allowed;
    const needsPayment = ['CAIXA', 'Compartilhada'].includes(debt.responsibility);
    return `<div class="card subtle"><div class="row between"><b>${escapeHtml(debt.kind)}</b><span class="pill ${complete ? 'ok' : 'warning'}">${complete ? 'Concluída' : 'Pendente'}</span></div><label>Responsabilidade</label><select data-action="debt-responsibility" data-debt-id="${debt.id}" ${disabled ? 'disabled' : ''}>${DEBT_RESPONSIBILITIES.map(value => `<option ${value === debt.responsibility ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}</select>${needsPayment ? `<label class="checkbox"><input type="checkbox" data-action="debt-flag" data-debt-id="${debt.id}" data-field="payment_confirmed" ${debt.payment_confirmed ? 'checked' : ''} ${disabled ? 'disabled' : ''}> Pagamento CAIXA confirmado</label>` : ''}<label class="checkbox"><input type="checkbox" data-action="debt-flag" data-debt-id="${debt.id}" data-field="certificate_confirmed" ${debt.certificate_confirmed ? 'checked' : ''} ${disabled ? 'disabled' : ''}> ${['CAIXA', 'Sem débitos'].includes(debt.responsibility) ? 'Certidão negativa confirmada' : 'Certidão atualizada com saldo do arrematante'}</label></div>`;
  }).join('')}</section>`;
}

function currentCreditCase() {
  const investorId = selectedInvestorId ?? state.investors[0]?.id;
  return state.creditCases.find(item => item.investor_id === investorId) ?? {
    investor_id: investorId, email: '', phone: '', profession: '', income: '', pis: '', married: false,
    job: 'CLT', spouse_job: 'CLT', ir: false, spouse_ir: false, status: 'Coleta', approved_limit: 0, validity: '',
  };
}

function renderCredit() {
  if (!state.investors.length) return '<div class="card empty">Cadastre um investidor antes de abrir o dossiê de crédito.</div>';
  const credit = currentCreditCase();
  const editable = [ROLE.ADMIN, ROLE.CREDIT].includes(profile.app_role);
  const completed = new Set(state.creditDocuments.filter(item => item.investor_id === credit.investor_id && item.complete).map(item => item.label));
  const required = requiredCreditDocuments(credit, state.settings.credit_extra_documents ?? []);
  const selector = `<div class="card"><label>Cliente</label><select data-action="credit-investor-selector">${state.investors.map(investor => `<option value="${investor.id}" ${investor.id === credit.investor_id ? 'selected' : ''}>${escapeHtml(investor.display_name)}</option>`).join('')}</select></div>`;
  const fields = CREDIT_FIELDS.map(([key, label]) => `<div><label>${escapeHtml(label)}</label><input data-action="credit-field" data-key="${key}" value="${escapeHtml(credit[key] ?? '')}" ${editable ? '' : 'disabled'}></div>`).join('');
  const documents = required.map(label => `<label class="checkbox"><input type="checkbox" data-action="credit-document" data-investor-id="${credit.investor_id}" data-label="${escapeHtml(label)}" data-complete="${completed.has(label)}" ${completed.has(label) ? 'checked' : ''} ${editable ? '' : 'disabled'}> ${escapeHtml(label)}</label>`).join('');
  return `${selector}<section class="card"><h3>Dados para aprovação</h3><div class="field-grid">${fields}<div><label>Perfil profissional</label><select data-action="credit-field" data-key="job" ${editable ? '' : 'disabled'}>${['CLT', 'Autônomo', 'Outro'].map(value => `<option ${value === credit.job ? 'selected' : ''}>${value}</option>`).join('')}</select></div><div><label>Casado</label><select data-action="credit-boolean" data-key="married" ${editable ? '' : 'disabled'}><option value="false" ${!credit.married ? 'selected' : ''}>Não</option><option value="true" ${credit.married ? 'selected' : ''}>Sim</option></select></div><div><label>Declarou IR</label><select data-action="credit-boolean" data-key="ir" ${editable ? '' : 'disabled'}><option value="false" ${!credit.ir ? 'selected' : ''}>Não</option><option value="true" ${credit.ir ? 'selected' : ''}>Sim</option></select></div>${credit.married ? `<div><label>Perfil do cônjuge</label><select data-action="credit-field" data-key="spouse_job" ${editable ? '' : 'disabled'}>${['CLT', 'Autônomo', 'Outro'].map(value => `<option ${value === credit.spouse_job ? 'selected' : ''}>${value}</option>`).join('')}</select></div><div><label>Cônjuge declarou IR</label><select data-action="credit-boolean" data-key="spouse_ir" ${editable ? '' : 'disabled'}><option value="false" ${!credit.spouse_ir ? 'selected' : ''}>Não</option><option value="true" ${credit.spouse_ir ? 'selected' : ''}>Sim</option></select></div>` : ''}</div></section><section class="card"><h3>Checklist de aprovação</h3>${documents}<p>${required.filter(label => completed.has(label)).length}/${required.length} documentos confirmados</p></section><section class="card"><h3>Decisão de crédito</h3><div class="field-grid"><div><label>Status</label><select data-action="credit-status" ${editable ? '' : 'disabled'}>${['Coleta', 'Em análise', 'Aprovado', 'Reprovado'].map(value => `<option ${value === credit.status ? 'selected' : ''}>${value}</option>`).join('')}</select></div><div><label>Valor aprovado</label><input type="number" min="0" data-action="credit-field" data-key="approved_limit" value="${Number(credit.approved_limit || 0)}" ${editable ? '' : 'disabled'}></div><div><label>Validade</label><input type="date" data-action="credit-field" data-key="validity" value="${escapeHtml(credit.validity || '')}" ${editable ? '' : 'disabled'}></div></div><p class="${creditCaseComplete(state, credit) ? 'ok' : 'warn'}">${creditCaseComplete(state, credit) ? 'Dossiê documental completo' : 'Há campos ou documentos pendentes'}</p><small>A aprovação é registrada manualmente; não existe integração com os sistemas da CAIXA.</small></section>`;
}

function renderContracting() {
  const properties = state.properties.filter(item => item.purchase_mode !== 'À vista');
  if (!properties.length) return '<div class="card empty">Nenhum imóvel com contratação CAIXA.</div>';
  return properties.map(property => {
    const completed = completedStepCodes(state, property.id);
    const creditSteps = flowFor(property).filter(item => item.sector === SECTOR.CREDIT);
    return `<section class="card"><div class="row between"><div><span class="pill">${escapeHtml(property.purchase_mode)}</span><h3>${escapeHtml(property.name)}</h3><p>${escapeHtml(investorName(property.investor_id))}</p></div><span class="pill ${debtsReleased(state, property) ? 'ok' : 'warning'}">${debtsReleased(state, property) ? 'Liberado para regularização' : 'Em contratação'}</span></div><div class="journey">${creditSteps.map(item => {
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
    return `<section class="card"><div class="row between"><div><h3>${escapeHtml(property.name)}</h3><p>${isRegistered(state, property) ? 'Registro concluído — retorno ao crédito' : 'Aguardando registro'}</p></div><span class="pill ${isSe091Complete(state, property) ? 'ok' : 'warning'}">${isSe091Complete(state, property) ? 'SE 091 concluído' : 'SE 091 pendente'}</span></div><h4>Documentos obrigatórios</h4>${SE091_REQUIRED_CODES.map(code => `<label class="checkbox"><input type="checkbox" ${isDocumentChecked(state, property.id, code) ? 'checked' : ''} disabled> ${escapeHtml(labels[code])}</label>`).join('')}<small>Esses dois registros são reaproveitados do checklist documental; não há documentação complementar no SE 091.</small><h4>Controle operacional</h4><label class="checkbox"><input type="checkbox" data-action="se091" data-property-id="${property.id}" data-field="documentation_sent_at" ${sent ? 'checked' : ''} ${editable && docsReady ? '' : 'disabled'}> Documentação enviada — SE 091</label><label class="checkbox"><input type="checkbox" data-action="se091" data-property-id="${property.id}" data-field="guarantee_release_confirmed_at" ${confirmed ? 'checked' : ''} ${editable && docsReady && sent ? '' : 'disabled'}> Baixa da garantia confirmada</label></section>`;
  }).join('');
}

function renderBilling() {
  const readyCount = state.properties.filter(property => isReadyForBilling(state, property)).length;
  const received = state.properties.filter(property => billingComplete(state, property)).reduce((sum, property) => sum + Number(property.sale_value) * Number(property.commission_rate) / 100, 0);
  const editable = profile.app_role === ROLE.ADMIN;
  const cards = state.properties.map(property => {
    const steps = state.billingSteps.filter(item => item.property_id === property.id).sort((a, b) => a.position - b.position);
    const ready = isReadyForBilling(state, property);
    return `<section class="card"><div class="row between"><div><h3>${escapeHtml(property.name)}</h3><b>${money(Number(property.sale_value) * Number(property.commission_rate) / 100)}</b> · ${Number(property.commission_rate)}%</div><span class="pill ${ready ? 'ok' : 'warning'}">${ready ? 'Pronto para faturamento' : 'Aguardando registro/documentos'}</span></div>${steps.map((item, index) => {
      const done = Boolean(item.completed_at);
      const previousDone = index === 0 || Boolean(steps[index - 1]?.completed_at);
      const disabled = !editable || !ready || !previousDone || item.step_code === 'nota_fiscal_emitida';
      return `<label class="checkbox"><input type="checkbox" data-action="billing-step" data-property-id="${property.id}" data-step-code="${item.step_code}" data-complete="${done}" ${done ? 'checked' : ''} ${disabled ? 'disabled' : ''}> ${escapeHtml(item.label)}</label>`;
    }).join('')}<p>${processComplete(state, property) ? '<span class="ok">Processo totalmente finalizado</span>' : '<span class="warn">Processo ainda aberto</span>'}</p></section>`;
  }).join('');
  const candidates = state.properties.filter(property => state.billingSteps.some(item => item.property_id === property.id && item.step_code === 'ateste_autorizado' && item.completed_at) && !state.billingSteps.some(item => item.property_id === property.id && item.step_code === 'nota_fiscal_emitida' && item.completed_at));
  const batches = `<section class="card"><h3>Novo lote de nota fiscal</h3><form data-form="invoice-batch">${candidates.map(property => `<label class="checkbox"><input type="checkbox" name="property_ids" value="${property.id}"> ${escapeHtml(property.name)} · ${money(Number(property.sale_value) * Number(property.commission_rate) / 100)}</label>`).join('') || '<p class="muted">Nenhum imóvel com ateste autorizado.</p>'}<div class="row"><input name="invoice_number" required placeholder="Número da NF emitida externamente" ${editable ? '' : 'disabled'}><button type="submit" ${editable && candidates.length ? '' : 'disabled'}>Registrar lote</button></div></form>${state.invoiceBatches.map(batch => `<p>NF ${escapeHtml(batch.invoice_number)} · ${money(batch.amount)} · ${batch.property_ids.length} imóveis</p>`).join('')}</section>`;
  return `<div class="grid">${metric('Prontos para conferência', readyCount)}${metric('Comissão recebida', money(received))}</div>${cards}${batches}`;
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
  if (action === 'fill-demo-login') {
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
    page = profile.app_role === ROLE.PETERSON ? 'Débitos' : profile.app_role === ROLE.INVESTOR ? 'Meus imóveis' : 'Imóveis';
    render();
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
  if (action === 'property-selector') {
    selectedPropertyId = target.value;
    render();
  } else if (action === 'credit-investor-selector') {
    selectedInvestorId = target.value;
    render();
  } else if (action === 'toggle-document') {
    await run(() => store.toggleDocument(target.dataset.propertyId, target.dataset.code, target.dataset.checked === 'true'), 'Documento atualizado.');
  } else if (action === 'debt-responsibility') {
    await run(() => store.updateDebt(target.dataset.debtId, { responsibility: target.value }), 'Responsabilidade atualizada.');
  } else if (action === 'debt-flag') {
    await run(() => store.updateDebt(target.dataset.debtId, { [target.dataset.field]: target.checked }), 'Tratativa atualizada.');
  } else if (action === 'credit-field') {
    const value = target.type === 'number' ? Number(target.value) : target.value;
    await run(() => store.updateCreditCase(currentCreditCase().investor_id, { [target.dataset.key]: value }));
  } else if (action === 'credit-boolean') {
    await run(() => store.updateCreditCase(currentCreditCase().investor_id, { [target.dataset.key]: target.value === 'true' }));
  } else if (action === 'credit-document') {
    await run(() => store.toggleCreditDocument(target.dataset.investorId, target.dataset.label, target.dataset.complete === 'true'), 'Checklist de crédito atualizado.');
  } else if (action === 'credit-status') {
    const credit = currentCreditCase();
    if (['Em análise', 'Aprovado'].includes(target.value) && !creditCaseComplete(state, credit)) {
      toast('Complete os campos e documentos obrigatórios antes de avançar o status.', true);
      render();
      return;
    }
    await run(() => store.updateCreditCase(credit.investor_id, { status: target.value }), 'Status de crédito atualizado.');
  } else if (action === 'se091') {
    await run(() => store.updateSe091(target.dataset.propertyId, target.dataset.field, target.checked), 'SE 091 atualizado.');
  } else if (action === 'billing-step') {
    await run(() => store.toggleBillingStep(target.dataset.propertyId, target.dataset.stepCode, target.dataset.complete === 'true'), 'Faturamento atualizado.');
  } else if (action === 'access-role') {
    setHidden($('access-investor-field'), target.value !== ROLE.INVESTOR);
  }
});

document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  const data = new FormData(form);
  const kind = form.dataset.form;
  if (kind === 'add-investor') {
    await run(() => store.createInvestor({ display_name: data.get('display_name'), external_ref: data.get('external_ref') }), 'Investidor cadastrado.');
  } else if (kind === 'add-property') {
    await run(async () => {
      const property = await store.createProperty({ name: data.get('name'), purchase_mode: data.get('purchase_mode'), sale_value: Number(data.get('sale_value')), commission_rate: Number(data.get('commission_rate')), investor_id: data.get('investor_id') });
      selectedPropertyId = property.id;
    }, 'Imóvel cadastrado.');
  } else if (kind === 'add-requirement') {
    await run(() => store.addRequirement(data.get('property_id'), data.get('description')), 'Exigência adicionada.');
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
