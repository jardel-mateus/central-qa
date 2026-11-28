(function () {
  const apiBase = '/api/centralqa';
  const root = document.getElementById('centralqaRailApp');
  if (!root) return;

  const state = {
    view: 'dashboard',
    projects: [],
    users: [],
    activeProjectId: null,
    suites: [],
    sections: [],
    selectedSuiteId: null,
    selectedSectionId: null,
    activeRunId: null,
    activePlanId: null,
    activeCaseId: null,
    activeMilestoneId: null,
    planTab: 'overview',
    localRole: 'Viewer',
    can: { view:true, execute:false, create:false, edit:false, delete:false, close:false, admin:false },
    localUser: null,
    runTests: [],
    caseRows: [],
    runStatusFilter: '',
    runMilestoneFilter: '',
    projectFilter: 'active',
    projectSearch: '',
    projectPage: 1,
    projectPageSize: 12,
    notifications: [],
    dark: localStorage.getItem('centralqa_rail_dark') !== '0'
  };

  const viewPaths = {
    dashboard: '/qa_center',
    projects: '/qa_center/projects',
    cases: '/qa_center/cases',
    runs: '/qa_center/runs',
    plans: '/qa_center/plans',
    defects: '/qa_center/defects',
    reports: '/qa_center/reports',
    milestones: '/qa_center/milestones',
    users: '/qa_center/users',
    settings: '/qa_center/settings'
  };

  const content = document.getElementById('cqaContent');
  const title = document.getElementById('cqaViewTitle');
  const projectSelect = document.getElementById('cqaProjectSelect');
  const modal = document.getElementById('cqaModal');
  const modalBody = document.getElementById('cqaModalBody');
  const toast = document.getElementById('cqaToast');
  const notificationBtn = document.getElementById('cqaNotificationBtn');
  const notificationBadge = document.getElementById('cqaNotificationBadge');
  const notificationPanel = document.getElementById('cqaNotificationPanel');
  const projectBadge = document.getElementById('cqaProjectBadge');
  const userAvatar = document.getElementById('cqaUserAvatar');
  const sidebarAvatar = document.getElementById('cqaSidebarAvatar');
  const sidebarUserName = document.getElementById('cqaSidebarUserName');
  const sidebarUserRole = document.getElementById('cqaSidebarUserRole');
  const breadcrumbText = document.getElementById('cqaBreadcrumbText');
  const globalSearch = document.getElementById('cqaGlobalSearch');

  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const pct = (part, total) => total ? Math.round((Number(part || 0) / Number(total || 0)) * 100) : 0;
  const moneyDate = value => value ? String(value).slice(0, 10) : '-';
  const statusLabels = {
    Passed:'Aprovado', Failed:'Falhou', Blocked:'Bloqueado', Skipped:'Ignorado',
    Untested:'Não testado', Retest:'Retestar', Open:'Aberto', Closed:'Fechado',
    Draft:'Rascunho', Review:'Em revisão', Approved:'Aprovado'
  };
  const activeProjects = () => state.projects.filter(p => Number(p.is_active) === 1);
  const activeProject = () => activeProjects().find(p => Number(p.id) === Number(state.activeProjectId)) || activeProjects()[0] || null;
  const can = key => !!(state.can && state.can[key]);
  const buttonIf = (key, html) => can(key) ? html : '';

  async function api(path, options = {}) {
    const init = Object.assign({ headers: {} }, options);
    if (init.body && !(init.body instanceof FormData)) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(init.body);
    }
    const res = await fetch(`${apiBase}${path}`, init);
    const type = res.headers.get('content-type') || '';
    const data = type.includes('application/json') ? await res.json() : await res.text();
    if (!res.ok || (data && data.ok === false)) {
      throw new Error((data && data.error) || `Erro ${res.status}`);
    }
    return data;
  }

  function notify(message) {
    toast.textContent = message;
    toast.classList.remove('ok', 'error');
    toast.classList.add('show', message.toLowerCase().includes('erro') ? 'error' : 'ok');
    window.setTimeout(() => toast.classList.remove('show'), 2600);
  }

  function failOrNotify(error) {
    notify(error && error.message ? error.message : String(error || 'Erro inesperado.'));
  }

  function setTitle(text) {
    title.textContent = text;
    const project = activeProject();
    if (breadcrumbText) breadcrumbText.textContent = project ? `Central QA > ${project.name}` : 'Central QA';
    document.querySelectorAll('.cqa-nav').forEach(btn => btn.classList.toggle('is-active', btn.dataset.view === state.view));
  }

  function pathForView(view) {
    if (view === 'runs' && state.activeRunId) return `/qa_center/runs/${state.activeRunId}`;
    if (view === 'plans' && state.activePlanId) return `/qa_center/plans/${state.activePlanId}`;
    if (view === 'cases' && state.activeCaseId) return `/qa_center/cases/${state.activeCaseId}`;
    if (view === 'milestones' && state.activeMilestoneId) return `/qa_center/milestones/${state.activeMilestoneId}`;
    return viewPaths[view] || viewPaths.dashboard;
  }

  function routeFromLocation() {
    const path = window.location.pathname;
    const runMatch = path.match(/^\/qa_center\/runs\/(\d+)/);
    if (runMatch) {
      state.activeRunId = Number(runMatch[1]);
      return { view:'runs', opts:{ keepRun:true, skipHistory:true } };
    }
    const planMatch = path.match(/^\/qa_center\/plans\/(\d+)/);
    if (planMatch) {
      state.activePlanId = Number(planMatch[1]);
      state.planTab = 'overview';
      return { view:'plans', opts:{ keepPlan:true, skipHistory:true } };
    }
    const caseMatch = path.match(/^\/qa_center\/cases\/(\d+)/);
    if (caseMatch) {
      state.activeCaseId = Number(caseMatch[1]);
      return { view:'cases', opts:{ keepCase:true, skipHistory:true } };
    }
    const milestoneMatch = path.match(/^\/qa_center\/milestones\/(\d+)/);
    if (milestoneMatch) {
      state.activeMilestoneId = Number(milestoneMatch[1]);
      return { view:'milestones', opts:{ keepMilestone:true, skipHistory:true } };
    }
    if (path.includes('/projects')) return { view:'projects', opts:{ skipHistory:true } };
    if (path.includes('/cases') || path.includes('/repository')) return { view:'cases', opts:{ skipHistory:true } };
    if (path.includes('/runs')) return { view:'runs', opts:{ skipHistory:true } };
    if (path.includes('/plans')) return { view:'plans', opts:{ skipHistory:true } };
    if (path.includes('/defects') || path.includes('/bugs')) return { view:'defects', opts:{ skipHistory:true } };
    if (path.includes('/reports')) return { view:'reports', opts:{ skipHistory:true } };
    if (path.includes('/milestones')) return { view:'milestones', opts:{ skipHistory:true } };
    if (path.includes('/users')) return { view:'users', opts:{ skipHistory:true } };
    if (path.includes('/settings')) return { view:'settings', opts:{ skipHistory:true } };
    return { view:'dashboard', opts:{ skipHistory:true } };
  }

  function setLoading(text = 'Carregando...') {
    content.innerHTML = `<div class="cqa-skeleton-wrap" aria-label="${escape(text)}">
      <div class="cqa-skeleton big"></div><div class="cqa-skeleton"></div><div class="cqa-skeleton"></div><div class="cqa-skeleton short"></div>
    </div>`;
  }

  function breadcrumb(items = []) {
    const project = activeProject();
    const parts = ['Central QA'];
    if (project) parts.push(project.name);
    items.filter(Boolean).forEach(item => parts.push(item));
    return `<nav class="cqa-breadcrumb">${parts.map(escape).join('<span>/</span>')}</nav>`;
  }

  function emptyState(titleText, bodyText, actionHtml='') {
    return `<div class="cqa-empty-state"><div class="cqa-empty-illo">QA</div><strong>${escape(titleText)}</strong><p>${escape(bodyText)}</p>${actionHtml ? `<div class="cqa-split-actions">${actionHtml}</div>` : ''}</div>`;
  }

  function conceptGuide(active = '') {
    const items = [
      ['projects', 'Projeto', 'O produto ou sistema que voce vai testar. Tudo fica dentro dele.'],
      ['milestones', 'Entrega', 'Uma sprint, release ou marco. Agrupa planos e execuções do projeto.'],
      ['cases', 'Casos', 'A biblioteca reutilizavel: o que precisa ser testado.'],
      ['plans', 'Plano', 'Agrupa runs por estrategia ou configuracoes, como browsers e ambientes.'],
      ['runs', 'Execução', 'A validação real da entrega. Aqui você registra resultado, evidência e defeito.']
    ];
    return `<section class="cqa-concept-map">
      ${items.map(([view, label, text], index) => `<button class="${active === view ? 'is-active' : ''}" type="button" data-view-to="${view}">
        <small>${index + 1}</small><strong>${escape(label)}</strong><span>${escape(text)}</span>
      </button>`).join('')}
    </section>`;
  }

  function statusBadge(status) {
    const tone = String(status || 'Untested').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    return `<span class="cqa-badge ${tone}">${escape(statusLabels[status] || status || statusLabels.Untested)}</span>`;
  }

  function progressBar(value) {
    const n = Math.max(0, Math.min(100, Number(value || 0)));
    return `<div class="cqa-progress" title="${n}%"><span style="width:${n}%"></span></div>`;
  }

  function optionUsers(selected) {
    return ['<option value="">Sem responsavel</option>'].concat(state.users.map(u => `<option value="${u.id}" ${Number(selected) === Number(u.id) ? 'selected' : ''}>${escape(u.name)} (${escape(u.role)})</option>`)).join('');
  }

  function optionProjects(selected) {
    const rows = activeProjects();
    if (!rows.length) return '<option value="">Nenhum projeto ativo</option>';
    return rows.map(p => `<option value="${p.id}" ${Number(selected) === Number(p.id) ? 'selected' : ''}>${escape(p.project_key || `P${p.id}`)} - ${escape(p.name)}</option>`).join('');
  }

  async function projectSettings() {
    return api(`/settings?project_id=${state.activeProjectId || ''}`);
  }

  function configuredList(settingsData, key, fallback) {
    const values = settingsData && settingsData.settings && settingsData.settings[key];
    return Array.isArray(values) && values.length ? values : fallback;
  }

  function customFieldsSection(settingsData, entityType, values={}) {
    const fields = (settingsData && settingsData.customFields || []).filter(field => field.entity_type === entityType);
    if (!fields.length) return '';
    const controls = fields.map(field => {
      const key = `field_${field.id}`;
      const value = values && values[key] !== undefined ? values[key] : '';
      const required = field.is_required ? 'required' : '';
      const label = `${escape(field.label)}${field.is_required ? ' *' : ''}`;
      if (field.type === 'textarea') return `<label class="cqa-field full"><span>${label}</span><textarea class="cqa-textarea" data-custom-field="${key}" ${required}>${escape(value)}</textarea></label>`;
      if (field.type === 'dropdown') return `<label class="cqa-field"><span>${label}</span><select class="cqa-select" data-custom-field="${key}" ${required}><option value="">Selecione</option>${(field.options || []).map(option => `<option value="${escape(option)}" ${String(value) === String(option) ? 'selected' : ''}>${escape(option)}</option>`).join('')}</select></label>`;
      if (field.type === 'checkbox') return `<label class="cqa-field"><span>${label}</span><select class="cqa-select" data-custom-field="${key}" ${required}><option value="">Nao</option><option value="1" ${String(value) === '1' || value === true ? 'selected' : ''}>Sim</option></select></label>`;
      if (field.type === 'user') return `<label class="cqa-field"><span>${label}</span><select class="cqa-select" data-custom-field="${key}" ${required}>${optionUsers(value)}</select></label>`;
      const inputType = field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : 'text';
      return `<label class="cqa-field"><span>${label}</span><input class="cqa-input" type="${inputType}" data-custom-field="${key}" value="${escape(value)}" ${required}></label>`;
    }).join('');
    return `<div class="full cqa-custom-fields-title"><h3>Campos adicionais</h3><p>Campos configurados para este projeto.</p></div>${controls}`;
  }

  function collectCustomFields(form) {
    let values = {};
    try { values = JSON.parse(decodeURIComponent(form.dataset.customFields || '%7B%7D')); } catch (err) {}
    form.querySelectorAll('[data-custom-field]').forEach(field => {
      values[field.dataset.customField] = field.value;
    });
    return values;
  }

  function customValuesDetails(settingsData, entityType, values={}) {
    const fields = (settingsData && settingsData.customFields || []).filter(field => field.entity_type === entityType);
    const rows = fields.map(field => {
      const value = values && values[`field_${field.id}`];
      if (value === undefined || value === null || String(value).trim() === '') return '';
      const display = field.type === 'user' ? userName(value) : field.type === 'checkbox' ? (String(value) === '1' ? 'Sim' : 'Nao') : value;
      return `<dt>${escape(field.label)}</dt><dd>${escape(display)}</dd>`;
    }).filter(Boolean);
    return rows.length ? rows.join('') : '';
  }

  function syncProjectFromEntity(entity) {
    if (!entity || !entity.project_id || Number(entity.project_id) === Number(state.activeProjectId)) return;
    state.activeProjectId = Number(entity.project_id);
    localStorage.setItem('centralqa_active_project', state.activeProjectId);
    renderProjectPicker();
  }

  function openModal(html) {
    modalBody.innerHTML = html;
    if (!modal.open) modal.showModal();
  }

  function closeModal() {
    if (modal.open) modal.close();
    modalBody.innerHTML = '';
  }

  function formValue(form, name) {
    const field = form.elements[name];
    if (!field) return '';
    if (field.type === 'checkbox') return field.checked;
    return field.value;
  }

  async function loadBootstrap() {
    const data = await api('/bootstrap');
    state.projects = data.projects || [];
    state.users = data.users || [];
    state.localRole = data.localRole || 'Viewer';
    state.can = data.can || state.can;
    state.localUser = data.localUser || null;
    const storedId = Number(localStorage.getItem('centralqa_active_project') || 0);
    const suggestedId = Number(data.activeProjectId || 0);
    const available = activeProjects();
    const chosen = available.find(project => Number(project.id) === storedId)
      || available.find(project => Number(project.id) === suggestedId)
      || available[0]
      || null;
    state.activeProjectId = chosen ? Number(chosen.id) : null;
    if (chosen) localStorage.setItem('centralqa_active_project', String(chosen.id));
    else localStorage.removeItem('centralqa_active_project');
    renderProjectPicker();
    await loadNotifications();
  }

  function renderProjectPicker() {
    projectSelect.innerHTML = optionProjects(state.activeProjectId);
    projectSelect.disabled = activeProjects().length === 0;
    const project = activeProject();
    if (projectBadge) projectBadge.textContent = project ? project.name : 'Sem projeto ativo';
    if (breadcrumbText) breadcrumbText.textContent = project ? `Central QA > ${project.name}` : 'Central QA';
    if (userAvatar) {
      const raw = (state.localUser && (state.localUser.avatar || state.localUser.name || state.localUser.email)) || 'QA';
      const initials = String(raw).trim().split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase() || 'QA';
      userAvatar.textContent = initials;
      if (sidebarAvatar) sidebarAvatar.textContent = initials;
    }
    if (sidebarUserName) sidebarUserName.textContent = (state.localUser && state.localUser.name) || 'Central QA';
    if (sidebarUserRole) sidebarUserRole.textContent = state.localRole || 'tester';
  }

  async function loadNotifications() {
    if (!notificationBtn) return;
    try {
      const data = await api('/notifications');
      state.notifications = data.rows || [];
      const unread = Number(data.unread || 0);
      notificationBadge.textContent = unread;
      notificationBadge.hidden = unread === 0;
    } catch (err) {
      notificationBadge.hidden = true;
    }
  }

  function renderNotificationPanel() {
    if (!notificationPanel) return;
    const rows = state.notifications || [];
    notificationPanel.innerHTML = rows.length ? rows.map(n => `<button class="cqa-notification ${n.lido ? '' : 'is-new'}" data-action="read-notification" data-id="${n.id}">
      <strong>${escape(n.tipo || 'Notificacao')}</strong><span>${escape(n.mensagem || '')}</span><small>${escape(moneyDate(n.created_at))}</small>
    </button>`).join('') : '<div class="cqa-empty mini">Sem notificacoes novas.</div>';
    notificationPanel.classList.toggle('is-open');
  }

  async function route(view, opts = {}) {
    if (view) state.view = view;
    if (!opts.keepRun) state.activeRunId = null;
      if (!opts.keepPlan) state.activePlanId = null;
      if (!opts.keepCase) state.activeCaseId = null;
      if (!opts.keepMilestone) state.activeMilestoneId = null;
    if (!opts.skipHistory) {
      const nextPath = pathForView(state.view);
      if (window.location.pathname !== nextPath) window.history.pushState({}, '', nextPath);
    }
    setLoading();
    try {
      const projectScoped = ['cases','plans','runs','defects','reports','milestones','settings'];
      if (projectScoped.includes(state.view) && !activeProject()) {
        setTitle('Projeto necessario');
        content.innerHTML = `${breadcrumb(['Projetos'])}${emptyState(
          'Nenhum projeto ativo.',
          'Crie um projeto ou restaure um projeto arquivado para usar casos, entregas, planos, execucoes e relatorios.',
          buttonIf('create', '<button class="cqa-primary" data-action="new-project">Criar projeto</button>') + '<button class="cqa-ghost" data-view-to="projects">Gerenciar projetos</button>'
        )}`;
        return;
      }
      if (state.view === 'dashboard') return renderDashboard();
      if (state.view === 'projects') return renderProjects();
      if (state.view === 'cases') return renderCases();
      if (state.view === 'plans') return renderPlans();
      if (state.view === 'runs') return renderRuns();
      if (state.view === 'defects') return renderDefects();
      if (state.view === 'reports') return renderReports();
      if (state.view === 'milestones') return renderMilestones();
      if (state.view === 'users') return renderUsers();
      if (state.view === 'settings') return renderSettings();
    } catch (err) {
      content.innerHTML = `<div class="cqa-empty">${escape(err.message)}</div>`;
    }
  }

  function chartBars(items) {
    const total = items.reduce((sum, item) => sum + Number(item.total || 0), 0);
    if (!total) return '<div class="cqa-empty">Sem resultados registrados.</div>';
    return `<div class="cqa-chart-bars">${items.map(item => {
      const p = pct(item.total, total);
      return `<div class="cqa-chart-row">
        <span>${escape(item.name)}</span>
        <div class="cqa-progress"><span class="${escape(item.tone || '')}" style="width:${p}%"></span></div>
        <strong>${item.total}</strong>
      </div>`;
    }).join('')}</div>`;
  }

  function lineChart(rows) {
    if (!rows || !rows.length) return '<div class="cqa-empty">Sem atividade suficiente para tendencia.</div>';
    const max = Math.max(...rows.map(r => Number(r.total || 0)), 1);
    const width = 720, height = 210, pad = 22;
    const points = rows.map((r, i) => {
      const x = pad + (rows.length === 1 ? 0 : i * ((width - pad * 2) / (rows.length - 1)));
      const y = height - pad - (Number(r.total || 0) / max) * (height - pad * 2);
      return `${x},${y}`;
    }).join(' ');
    return `<svg class="cqa-chart-line" viewBox="0 0 ${width} ${height}" role="img" aria-label="Tendencia">
      <path d="M${pad} ${height - pad} H${width - pad}" stroke="currentColor" opacity=".18"/>
      <path d="M${pad} ${pad} V${height - pad}" stroke="currentColor" opacity=".18"/>
      <polyline fill="none" stroke="var(--cqa-primary)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" points="${points}"></polyline>
      ${rows.map((r, i) => {
        const [x, y] = points.split(' ')[i].split(',');
        return `<circle cx="${x}" cy="${y}" r="5" fill="var(--cqa-green)"><title>${escape(r.day)}: ${r.total}</title></circle>`;
      }).join('')}
    </svg>`;
  }

  function actionAttrs(item = {}) {
    const id = item.id || item.entity_id || '';
    if (item.view) return `data-view-to="${escape(item.view)}"`;
    if (item.action) return `data-action="${escape(item.action)}"${id ? ` data-id="${escape(id)}"` : ''}`;
    return 'data-view-to="dashboard"';
  }

  function recommendationButton(item, className = 'cqa-primary') {
    const action = item.action || '';
    const needsCreate = ['new-project', 'new-flow', 'new-run', 'new-case', 'new-plan', 'new-milestone'].includes(action);
    if (needsCreate && !can('create')) return '<span class="cqa-muted-note">Perfil atual nao cria itens.</span>';
    return `<button class="${className}" type="button" ${actionAttrs(item)}>${escape(item.primary || 'Abrir')}</button>`;
  }

  function dashboardAiPrompt(intelligence = {}) {
    const metrics = intelligence.metrics || {};
    const risks = (intelligence.risks || []).map(r => `- ${r.title}: ${r.detail}`).join('\n') || '- Sem riscos criticos calculados.';
    const recs = (intelligence.recommendations || []).map(r => `- ${r.priority || ''} ${r.title}: ${r.detail}`).join('\n') || '- Sem recomendacoes pendentes.';
    return [
      'Analise este projeto como um QA Lead senior.',
      `Resumo: ${intelligence.executiveSummary || 'Sem resumo disponivel.'}`,
      `Saude: ${intelligence.score || 0}/100 (${intelligence.level || '-'})`,
      `Etapa: ${intelligence.stage || '-'}`,
      `Execucao: ${metrics.executionProgress || 0}% | Aprovacao: ${metrics.approvalRate || 0}% | Bugs abertos: ${metrics.bugsOpen || 0}`,
      '',
      'Riscos:',
      risks,
      '',
      'Recomendacoes atuais:',
      recs,
      '',
      'Quero uma resposta objetiva com: decisao, risco principal, 3 proximas acoes e mensagem curta para lideranca.'
    ].join('\n');
  }

  function commandCenter(intelligence = {}, cards = {}, context = {}) {
    const metrics = intelligence.metrics || {};
    const recommendations = intelligence.recommendations || [];
    const risks = intelligence.risks || [];
    const focus = intelligence.focus || recommendations[0] || {};
    const model = intelligence.operatingModel || [];
    const score = Number(intelligence.score || 0);
    const scoreTone = score >= 85 ? 'good' : score >= 70 ? 'ok' : score >= 50 ? 'warn' : 'bad';
    const topRuns = intelligence.focusRuns || [];
    const prompt = escape(dashboardAiPrompt(intelligence));
    return `<section class="cqa-command-center">
      <article class="cqa-command-score ${scoreTone}">
        <span class="cqa-kicker">Saude do projeto</span>
        <strong>${score}</strong>
        <small>${escape(intelligence.level || 'Em analise')}</small>
        ${progressBar(score)}
      </article>
      <article class="cqa-command-main">
        <div class="cqa-command-title">
          <div>
            <span class="cqa-kicker">${escape(intelligence.stage || 'Diagnostico')}</span>
            <h2>${escape(intelligence.executiveSummary || 'Central QA pronto para diagnosticar o projeto.')}</h2>
          </div>
          <button class="cqa-ghost" type="button" data-action="ask-ai-dashboard" data-prompt="${prompt}">Pedir analise IA</button>
        </div>
        <div class="cqa-command-focus">
          <div>
            <span class="cqa-kicker">Decisao recomendada</span>
            <strong>${escape(focus.title || 'Abrir cockpit')}</strong>
            <p>${escape(focus.detail || 'Use os dados do projeto para decidir a proxima acao.')}</p>
          </div>
          ${recommendationButton(focus)}
        </div>
        <div class="cqa-command-metrics">
          <span><b>${metrics.executionProgress || 0}%</b> executado</span>
          <span><b>${metrics.approvalRate || cards.approvalRate || 0}%</b> aprovado</span>
          <span><b>${metrics.automationRate || 0}%</b> automatizado</span>
          <span><b>${metrics.failed || 0}/${metrics.blocked || 0}</b> failed/blocked</span>
        </div>
        <div class="cqa-operating-model">
          ${model.map((item, index) => `<div><span>${index + 1}</span><strong>${escape(item.label)}</strong><small>${escape(item.detail)}</small></div>`).join('')}
        </div>
      </article>
      <aside class="cqa-command-side">
        <div>
          <span class="cqa-kicker">Riscos que importam</span>
          <ul class="cqa-risk-list">
            ${risks.length ? risks.map(r => `<li class="tone-${escape(r.tone || 'neutral')}"><strong>${escape(r.title)}</strong><small>${escape(r.detail)}</small></li>`).join('') : '<li class="tone-good"><strong>Sem risco critico</strong><small>Continue executando e registrando evidencias.</small></li>'}
          </ul>
        </div>
        ${topRuns.length ? `<div>
          <span class="cqa-kicker">Runs em foco</span>
          <div class="cqa-focus-runs">
            ${topRuns.map(r => `<button type="button" data-action="open-run" data-id="${r.id}">
              <strong>${escape(r.name)}</strong><span>${r.progress || 0}% | F:${r.failed || 0} B:${r.blocked || 0} U:${r.untested || 0}</span>
            </button>`).join('')}
          </div>
        </div>` : ''}
      </aside>
    </section>`;
  }

  async function renderDashboard() {
    setTitle('Visão do projeto');
    const project = activeProject();
    if (!project) {
      content.innerHTML = `
        ${breadcrumb(['Visao geral'])}
        <div class="cqa-toolbar">
          <div><h2>Comece por um projeto</h2><p>Projetos isolam casos, entregas, planos, execucoes, defeitos e relatorios.</p></div>
        </div>
        ${conceptGuide('projects')}
        ${emptyState(
          'Nenhum projeto ativo.',
          'Crie um projeto novo ou restaure um projeto arquivado. Nada existente foi apagado.',
          buttonIf('create', '<button class="cqa-primary" data-action="new-project">Criar projeto</button>') + '<button class="cqa-ghost" data-view-to="projects">Ver arquivados</button>'
        )}`;
      return;
    }
    const [data, milestones, plans, runs] = await Promise.all([
      api(`/dashboard?project_id=${state.activeProjectId}`),
      state.activeProjectId ? api(`/milestones?project_id=${state.activeProjectId}`) : Promise.resolve({ rows:[] }),
      state.activeProjectId ? api(`/plans?project_id=${state.activeProjectId}`) : Promise.resolve({ rows:[] }),
      state.activeProjectId ? api(`/projects/${state.activeProjectId}/runs`) : Promise.resolve({ rows:[] })
    ]);
    const dashboardContext = { milestones:milestones.rows || [], plans:plans.rows || [], runs:runs.rows || [], intelligence:data.intelligence || {} };
    content.innerHTML = `
      ${breadcrumb(['Visão do projeto'])}
      <div class="cqa-toolbar">
        <div>
          <h2>${escape(project ? project.name : 'Todos os projetos')}</h2>
          <p>${escape(project ? project.announcement || project.description || 'Projeto ativo' : 'Visao geral')}</p>
        </div>
        <div class="cqa-split-actions">
          <button class="cqa-primary" data-action="guided-mode">Modo guiado</button>
          ${buttonIf('create', '<button class="cqa-ghost" data-action="new-flow">Criar fluxo completo</button>')}
          ${buttonIf('create', '<button class="cqa-primary" data-action="new-project">Novo projeto</button>')}
        </div>
      </div>
      ${commandCenter(data.intelligence || {}, data.cards || {}, dashboardContext)}
      <section class="cqa-grid cols-4">
        <article class="cqa-card cqa-kpi"><strong>${data.cards.totalCases}</strong><span>Total de casos</span></article>
        <article class="cqa-card cqa-kpi"><strong>${data.cards.activeRuns}</strong><span>Execucoes ativas</span></article>
        <article class="cqa-card cqa-kpi"><strong>${data.cards.approvalRate}%</strong><span>Taxa de aprovacao</span></article>
        <article class="cqa-card cqa-kpi"><strong>${data.cards.bugsOpen}</strong><span>Bugs abertos</span></article>
      </section>
      ${conceptGuide('dashboard')}
      ${projectWorkspace(data.cards, dashboardContext)}
      <section class="cqa-grid cols-2" style="margin-top:14px">
        <article class="cqa-card">
          <div class="cqa-card-header"><h2>Status dos testes</h2><button class="cqa-small" data-view-to="runs">Abrir execucoes</button></div>
          <div class="cqa-card pad">${chartBars(data.status)}</div>
        </article>
        <article class="cqa-card">
          <div class="cqa-card-header"><h2>Progresso ao longo do tempo</h2><button class="cqa-small" data-view-to="reports">Relatorios</button></div>
          <div class="cqa-card pad">${lineChart(data.trend)}</div>
        </article>
      </section>
      <section class="cqa-card" style="margin-top:14px">
        <div class="cqa-card-header"><h2>Atividades recentes</h2></div>
        ${activityTable(data.activity)}
      </section>`;
  }

  function projectWorkspace(cards, context = {}) {
    const onboardingNeeded = (!state.projects.length || Number(cards.totalCases || 0) === 0) && localStorage.getItem('centralqa_onboarding_skip') !== '1';
    if (onboardingNeeded) return `<section class="cqa-card pad" style="margin-top:14px">
      <div class="cqa-toolbar"><div><h2>Bem-vindo ao Central QA</h2><p>Siga estes passos para preparar o primeiro fluxo de teste.</p></div><button class="cqa-ghost" data-action="skip-onboarding">Pular onboarding</button></div>
      <div class="cqa-progress" style="margin-bottom:12px"><span style="width:25%"></span></div>
      <div class="cqa-flow">
        <button class="cqa-flow-step" data-action="new-project"><strong>1. Criar projeto</strong><span>Cadastre o sistema que sera testado.</span></button>
        <button class="cqa-flow-step" data-action="new-case"><strong>2. Criar caso</strong><span>Ou importe CSV no formato TestRail.</span></button>
        <button class="cqa-flow-step" data-action="new-run"><strong>3. Criar execucao</strong><span>Escolha os casos para a validacao.</span></button>
        <button class="cqa-flow-step is-primary" data-view-to="runs"><strong>4. Executar</strong><span>Registre status, evidencia e defeito.</span></button>
      </div>
    </section>`;
    const project = activeProject();
    const milestones = context.milestones || [];
    const plans = context.plans || [];
    const runs = context.runs || [];
    const readyItems = [
      ['projects', !!project, 'Projeto cadastrado', project ? project.name : 'Crie um projeto para separar produtos e historico.'],
      ['cases', Number(cards.totalCases || 0) > 0, 'Biblioteca de casos', `${cards.totalCases || 0} caso(s) reutilizavel(is) no projeto.`],
      ['milestones', milestones.length > 0, 'Milestone / entrega', milestones.length ? `${milestones.length} entrega(s) cadastrada(s).` : 'Crie uma sprint, release ou pacote para agrupar runs.'],
      ['plans', plans.length > 0, 'Plano de teste', plans.length ? `${plans.length} plano(s) pronto(s).` : 'Opcional, mas recomendado para estrategia e configuracoes.'],
      ['runs', runs.length > 0, 'Run executavel', runs.length ? `${runs.length} run(s) criada(s).` : 'Crie uma run para executar e registrar evidencias.']
    ];
    const readyPercent = pct(readyItems.filter(item => item[1]).length, readyItems.length);
    return `<section class="cqa-card pad cqa-project-home" style="margin-top:14px">
      <div class="cqa-toolbar cqa-project-title">
        <div>
          <span class="cqa-kicker">Workspace do projeto</span>
          <h2>${escape(project ? project.name : 'Selecione um projeto')}</h2>
          <p>Use sempre nesta ordem: mantenha o repositorio de casos, crie uma run para a validacao atual e execute os testes dentro da run.</p>
        </div>
        <div class="cqa-split-actions">
          <button class="cqa-ghost" data-view-to="cases">Abrir repositorio</button>
          <button class="cqa-primary" data-view-to="runs">Abrir runs</button>
        </div>
      </div>
      ${nextActionCard(cards, context)}
      <div class="cqa-workflow-grid">
        <button class="cqa-workflow-card" data-view-to="cases">
          <small>1</small><strong>Suítes e casos</strong>
          <span>Biblioteca reutilizavel: suites, secoes e casos. Aqui voce cria, importa, revisa e organiza.</span>
        </button>
        <button class="cqa-workflow-card" data-action="new-run">
          <small>2</small><strong>Criar execução</strong>
          <span>Escolha os casos que serao testados nesta entrega, build ou ambiente.</span>
        </button>
        <button class="cqa-workflow-card is-primary" data-view-to="runs">
          <small>3</small><strong>Resultados e evidências</strong>
          <span>Execute os testes, registre o resultado, o comentário, a evidência e o defeito.</span>
        </button>
        <button class="cqa-workflow-card" data-view-to="reports">
          <small>4</small><strong>Reports</strong>
          <span>Acompanhe progresso, falhas, produtividade, rastreabilidade e saude da entrega.</span>
        </button>
      </div>
      <div class="cqa-readiness" style="margin-top:14px">
        <div class="cqa-toolbar">
          <div><h2>Checklist de uso real</h2><p>Quando estes itens ficam verdes, o projeto esta pronto para rodar uma validacao completa.</p></div>
          <strong>${readyPercent}% pronto</strong>
        </div>
        ${progressBar(readyPercent)}
        <div class="cqa-readiness-grid">
          ${readyItems.map(([view, ok, label, text]) => `<button type="button" data-view-to="${view}" class="${ok ? 'is-done' : ''}">
            <span>${ok ? 'OK' : 'Falta'}</span>
            <strong>${escape(label)}</strong>
            <small>${escape(text)}</small>
          </button>`).join('')}
        </div>
      </div>
    </section>`;
  }

  function nextAction(cards, context = {}) {
    const runs = context.runs || [];
    const milestones = context.milestones || [];
    const plans = context.plans || [];
    if (!activeProject()) return { label:'Criar projeto', text:'Comece cadastrando o produto ou sistema que sera testado.', action:'new-project', primary:'Novo projeto' };
    if (!Number(cards.totalCases || 0)) return { label:'Montar biblioteca de casos', text:'Sem casos nao existe execucao. Crie ou importe casos primeiro.', view:'cases', primary:'Abrir casos' };
    if (!milestones.length) return { label:'Criar entrega', text:'Uma milestone representa a sprint, release ou pacote que voce vai validar.', action:'new-flow', primary:'Criar fluxo completo' };
    if (!plans.length) return { label:'Criar plano', text:'O plano agrupa runs por estrategia, ambiente ou configuracao.', action:'new-flow', primary:'Criar fluxo completo' };
    const openRun = runs.find(r => String(r.status) !== 'Closed' && Number(r.progress || 0) < 100) || runs.find(r => String(r.status) !== 'Closed');
    if (openRun) return { label:'Executar run aberta', text:`Continue a execucao "${openRun.name}" ate todos os casos terem resultado.`, action:'open-run', id:openRun.id, primary:'Abrir run' };
    if (Number(cards.bugsOpen || 0)) return { label:'Tratar defeitos', text:'Existem bugs abertos que precisam de acompanhamento antes da entrega.', view:'defects', primary:'Ver defeitos' };
    return { label:'Analisar relatorios', text:'O projeto tem base executada. Acompanhe saude da entrega, falhas e rastreabilidade.', view:'reports', primary:'Abrir relatorios' };
  }

  function nextActionCard(cards, context = {}) {
    const next = nextAction(cards, context);
    return `<div class="cqa-next-action">
      <div>
        <span class="cqa-kicker">Proxima acao recomendada</span>
        <strong>${escape(next.label)}</strong>
        <p>${escape(next.text)}</p>
      </div>
      <button class="cqa-primary" type="button" ${actionAttrs(next)}>${escape(next.primary)}</button>
    </div>`;
  }

  function activityTable(rows) {
    if (!rows || !rows.length) return '<div class="cqa-empty">Nenhuma atividade registrada.</div>';
    return `<table class="cqa-table"><thead><tr><th>Quando</th><th>Acao</th><th>Resumo</th><th>Usuario</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${escape(moneyDate(r.created_at))}</td><td>${escape(r.action)}</td><td>${escape(r.summary)}</td><td>${escape(r.user_name || '-')}</td></tr>`).join('')}
    </tbody></table>`;
  }

  async function renderProjects() {
    setTitle('Projetos');
    const query = new URLSearchParams({
      include_archived:'1',
      status:state.projectFilter,
      limit:String(state.projectPageSize),
      offset:String((state.projectPage - 1) * state.projectPageSize)
    });
    if (state.projectSearch) query.set('q', state.projectSearch);
    const data = await api(`/projects?${query}`);
    const allActive = activeProjects().length;
    const allArchived = state.projects.filter(project => Number(project.is_active) === 0).length;
    const pagination = data.pagination || { page:1, pages:1, total:(data.rows || []).length };
    content.innerHTML = `
      ${breadcrumb(['Projetos'])}
      <div class="cqa-toolbar">
        <div><h2>Projetos de qualidade</h2><p>Cada projeto isola sua biblioteca de casos, entregas, planos, execucoes, defeitos, equipe e historico.</p></div>
        <div class="cqa-split-actions">
          ${buttonIf('create', '<button class="cqa-primary" data-action="new-project">Novo projeto</button>')}
          ${activeProject() && can('create') ? '<button class="cqa-ghost" data-action="new-flow">Criar fluxo no projeto ativo</button>' : ''}
        </div>
      </div>
      <section class="cqa-project-model">
        <div><strong>Projeto</strong><span>Produto ou sistema testado</span></div>
        <b>›</b><div><strong>Entrega</strong><span>Sprint, release ou marco</span></div>
        <b>›</b><div><strong>Plano</strong><span>Estrategia e ambientes</span></div>
        <b>›</b><div><strong>Execucao</strong><span>Resultados, evidencias e defeitos</span></div>
      </section>
      <section class="cqa-project-controls">
        <div class="cqa-project-tabs" role="tablist" aria-label="Situacao dos projetos">
          <button type="button" class="${state.projectFilter === 'active' ? 'is-active' : ''}" data-action="filter-projects" data-filter="active">Ativos <strong>${allActive}</strong></button>
          <button type="button" class="${state.projectFilter === 'archived' ? 'is-active' : ''}" data-action="filter-projects" data-filter="archived">Arquivados <strong>${allArchived}</strong></button>
          <button type="button" class="${state.projectFilter === 'all' ? 'is-active' : ''}" data-action="filter-projects" data-filter="all">Todos <strong>${state.projects.length}</strong></button>
        </div>
        <form id="cqaProjectSearchForm" class="cqa-project-search">
          <input class="cqa-input" name="q" type="search" value="${escape(state.projectSearch)}" placeholder="Buscar por nome, chave ou descricao">
          <button class="cqa-ghost" type="submit">Buscar</button>
          ${state.projectSearch ? '<button class="cqa-small" type="button" data-action="clear-project-search">Limpar</button>' : ''}
        </form>
      </section>
      <section class="cqa-grid cols-3">
        ${data.rows.length ? data.rows.map(p => projectCard(p)).join('') : emptyState('Nenhum projeto cadastrado.', 'Crie o primeiro projeto para comecar a separar repositorio, runs e relatorios.', buttonIf('create', '<button class="cqa-primary" data-action="new-project">Novo projeto</button>'))}
      </section>
      ${pagination.pages > 1 ? `<nav class="cqa-project-pager" aria-label="Paginacao de projetos">
        <button class="cqa-ghost" type="button" data-action="project-page" data-page="${pagination.page - 1}" ${pagination.page <= 1 ? 'disabled' : ''}>Anterior</button>
        <span>Pagina ${pagination.page} de ${pagination.pages} · ${pagination.total} projeto(s)</span>
        <button class="cqa-ghost" type="button" data-action="project-page" data-page="${pagination.page + 1}" ${pagination.page >= pagination.pages ? 'disabled' : ''}>Proxima</button>
      </nav>` : ''}`;
  }

  function projectCard(p) {
    const active = Number(p.id) === Number(state.activeProjectId);
    const archived = Number(p.is_active) !== 1;
    const stats = [
      ['Suites', p.suites_count || 0, 'project-open-cases'],
      ['Casos', p.cases_count || 0, 'project-open-cases'],
      ['Runs', p.runs_count || 0, 'project-open-runs'],
      ['Trabalho', p.work_items_count || 0, 'project-open-work']
    ];
    return `<article class="cqa-card pad cqa-project-card ${active ? 'is-selected' : ''} ${archived ? 'is-archived' : ''}">
      <div class="cqa-toolbar">
        <div>
          <span class="cqa-kicker">${escape(p.project_key || `P${p.id}`)} - ${escape(p.type || 'Multi Suite')}</span>
          <h2>${escape(p.name)}</h2>
          <p>${escape(p.description || 'Sem descricao')}</p>
        </div>
        ${archived ? '<span class="cqa-badge inactive">Arquivado</span>' : `<span class="cqa-badge success">${active ? 'Selecionado' : 'Ativo'}</span>`}
      </div>
      ${p.announcement ? `<div class="cqa-project-announcement">${escape(p.announcement)}</div>` : ''}
      <div class="cqa-project-stats">
        ${stats.map(([label, value, action]) => archived
          ? `<div><strong>${value}</strong><span>${label}</span></div>`
          : `<button data-action="${action}" data-id="${p.id}"><strong>${value}</strong><span>${label}</span></button>`).join('')}
      </div>
      <dl class="cqa-project-meta">
        <dt>URL</dt><dd>${p.url ? `<a class="cqa-evidence-link" href="${escape(p.url)}" target="_blank">${escape(p.url)}</a>` : '-'}</dd>
        <dt>Atualizado</dt><dd>${moneyDate(p.updated_at)}</dd>
        ${archived ? `<dt>Arquivado</dt><dd>${moneyDate(p.archived_at)}</dd>` : `<dt>Entregas</dt><dd>${p.milestones_count || 0} milestone(s) · ${p.plans_count || 0} plano(s)</dd>`}
      </dl>
      <div class="cqa-split-actions" style="margin-top:12px">
        ${archived ? `
          ${buttonIf('edit', `<button class="cqa-primary" data-action="restore-project" data-id="${p.id}">Restaurar</button>`)}
          ${buttonIf('edit', `<button class="cqa-ghost" data-action="edit-project" data-id="${p.id}">Editar dados</button>`)}
          ${buttonIf('admin', `<button class="cqa-danger" data-action="delete-project-permanently" data-id="${p.id}">Excluir definitivamente</button>`)}
        ` : `
          <button class="cqa-primary" data-action="open-project" data-id="${p.id}">${active ? 'Selecionado' : 'Selecionar'}</button>
          <button class="cqa-ghost" data-action="project-open-cases" data-id="${p.id}">Casos</button>
          <button class="cqa-ghost" data-action="project-new-flow" data-id="${p.id}">Criar fluxo</button>
          ${buttonIf('admin', `<button class="cqa-ghost" data-action="manage-project-members" data-id="${p.id}">Equipe</button>`)}
          ${buttonIf('edit', `<button class="cqa-ghost" data-action="edit-project" data-id="${p.id}">Editar</button>`)}
          ${buttonIf('delete', `<button class="cqa-danger" data-action="archive-project" data-id="${p.id}">Arquivar</button>`)}
        `}
      </div>
    </article>`;
  }

  async function loadSuitesAndSections() {
    const suitesData = await api(`/projects/${state.activeProjectId}/suites`);
    state.suites = suitesData.rows || [];
    if (!state.suites.some(s => Number(s.id) === Number(state.selectedSuiteId)) && state.suites[0]) state.selectedSuiteId = state.suites[0].id;
    if (!state.selectedSuiteId) return;
    const sectionsData = await api(`/suites/${state.selectedSuiteId}/sections`);
    state.sections = sectionsData.rows || [];
    if (!state.sections.some(s => Number(s.id) === Number(state.selectedSectionId))) state.selectedSectionId = state.sections[0] ? state.sections[0].id : null;
  }

  function renderSectionTree(parentId = null, depth = 0) {
    const nodes = state.sections.filter(s => Number(s.parent_id || 0) === Number(parentId || 0));
    return nodes.map(s => `<div class="cqa-tree-node ${Number(s.id) === Number(state.selectedSectionId) ? 'is-active' : ''}" draggable="true" data-section-id="${s.id}" data-action="select-section" data-id="${s.id}" style="margin-left:${depth * 14}px">
      <span class="cqa-drag" title="Arrastar">::</span>
      <strong>${escape(s.name)}</strong>
      <span class="cqa-tree-count">${caseCountForSection(s.id)}</span>
      <span class="cqa-tree-actions">
        ${buttonIf('create', `<button class="cqa-icon" type="button" data-action="add-subsection" data-id="${s.id}" title="Adicionar subsecao">+</button>`)}
        ${buttonIf('edit', `<button class="cqa-icon" type="button" data-action="edit-section" data-id="${s.id}" title="Editar secao">e</button>`)}
        ${buttonIf('delete', `<button class="cqa-icon" type="button" data-action="delete-section" data-id="${s.id}" title="Excluir secao">x</button>`)}
      </span>
    </div>${renderSectionTree(s.id, depth + 1)}`).join('');
  }

  function caseCountForSection(sectionId) {
    return (state.caseRows || []).filter(row => Number(row.section_id) === Number(sectionId)).length;
  }

  async function renderCases() {
    setTitle('Suítes e casos');
    if (state.activeCaseId) return renderCaseDetail(state.activeCaseId);
    if (!state.activeProjectId) return content.innerHTML = '<div class="cqa-empty">Crie ou selecione um projeto.</div>';
    await loadSuitesAndSections();
    const allQuery = new URLSearchParams({ project_id:state.activeProjectId });
    const [allCases, settingsData] = await Promise.all([
      api(`/cases?${allQuery}`),
      projectSettings()
    ]);
    const caseStatuses = configuredList(settingsData, 'case_statuses', ['Draft','Review','Approved','Needs Update','Obsolete']);
    state.caseRows = allCases.rows || [];
    const visibleRows = state.selectedSectionId
      ? state.caseRows.filter(row => Number(row.section_id) === Number(state.selectedSectionId))
      : state.caseRows;
    const currentSection = state.sections.find(s => Number(s.id) === Number(state.selectedSectionId));
    content.innerHTML = `
      ${breadcrumb(['Suítes e casos', currentSection ? currentSection.name : 'Todos os casos'])}
      <div class="cqa-toolbar">
        <div><h2>${escape(currentSection ? currentSection.name : 'Todos os casos')}</h2><p>${visibleRows.length} caso(s) no escopo atual. Biblioteca reutilizavel organizada por suite, secao e caso.</p></div>
        <div class="cqa-split-actions">
          ${buttonIf('create', '<button class="cqa-ghost" data-action="new-suite">Nova suíte</button>')}
          ${buttonIf('create', '<button class="cqa-ghost" data-action="new-section">Nova seção</button>')}
          ${buttonIf('create', '<button class="cqa-ghost" data-action="import-cases">Importar CSV</button>')}
          <button class="cqa-ghost" data-action="export-cases">Exportar CSV</button>
          ${buttonIf('create', '<button class="cqa-primary" data-action="new-case">Novo caso</button>')}
        </div>
      </div>
      <div class="cqa-hint">
        <strong>Esta tela e a biblioteca, nao a execucao</strong>
        <p>Use aqui para organizar, importar, criar e manter casos reutilizaveis. Para testar de verdade, crie uma execucao e execute os casos dentro dela.</p>
      </div>
      <section class="cqa-case-layout">
        <aside class="cqa-card cqa-tree">
          <label class="cqa-field"><span>Suite</span><select class="cqa-select" id="cqaSuiteSelect">${state.suites.map(s => `<option value="${s.id}" ${Number(s.id) === Number(state.selectedSuiteId) ? 'selected' : ''}>${escape(s.name)}</option>`).join('')}</select></label>
          <div class="cqa-split-actions cqa-suite-actions">
            ${buttonIf('edit', `<button class="cqa-small" type="button" data-action="edit-suite" data-id="${state.selectedSuiteId || ''}">Editar suite</button>`)}
            ${buttonIf('delete', `<button class="cqa-small cqa-danger" type="button" data-action="delete-suite" data-id="${state.selectedSuiteId || ''}">Arquivar suite</button>`)}
          </div>
          <button class="cqa-tree-node cqa-tree-all ${state.selectedSectionId ? '' : 'is-active'}" type="button" data-action="select-section" data-id="" style="margin-top:12px"><strong>Todos os casos</strong><span class="cqa-tree-count">${state.caseRows.length}</span></button>
          <div id="cqaSectionTree" style="margin-top:8px">${renderSectionTree() || '<div class="cqa-empty">Nenhuma secao.</div>'}</div>
          <div class="cqa-tree-footer">${buttonIf('create', '<button class="cqa-primary cqa-small" type="button" data-action="new-section">Nova secao</button>')}</div>
        </aside>
        <article class="cqa-card">
          <div class="cqa-card-header">
            <h2>Casos da secao</h2>
            <div class="cqa-filters">
              <input id="cqaCaseSearch" class="cqa-input" placeholder="Buscar por texto">
              <select id="cqaCaseStatus" class="cqa-select"><option value="">Status</option>${caseStatuses.map(status => `<option>${escape(status)}</option>`).join('')}</select>
              <select id="cqaCasePriority" class="cqa-select"><option value="">Prioridade</option><option>Critical</option><option>High</option><option>Medium</option><option>Low</option></select>
              <select id="cqaCaseType" class="cqa-select"><option value="">Tipo</option><option>Functional</option><option>Regression</option><option>Smoke</option><option>Acceptance</option><option>API</option><option>Exploratory</option><option>Automation</option></select>
            </div>
          </div>
          ${caseTable(visibleRows)}
        </article>
      </section>`;
    initSortables();
  }

  function caseTable(rows) {
    if (!rows || !rows.length) return emptyState('Nenhum caso nesta secao.', 'Crie um caso ou importe um CSV para montar a biblioteca deste projeto.', `${buttonIf('create', '<button class="cqa-ghost" data-action="import-cases">Importar CSV</button>')}${buttonIf('create', '<button class="cqa-primary" data-action="new-case">Novo caso</button>')}`);
    return `<div id="cqaBulkBar" class="cqa-bulk-bar" hidden><strong><span id="cqaBulkCount">0</span> caso(s) selecionado(s)</strong><button class="cqa-danger cqa-small" type="button" data-action="delete-selected-cases">Excluir selecionados</button></div>
    <table class="cqa-table"><thead><tr><th><input type="checkbox" id="cqaSelectAllCases"></th><th></th><th>ID</th><th>Titulo</th><th>Secao</th><th>Tipo</th><th>Prioridade</th><th>Status</th><th>Estimativa</th><th>Resp.</th><th></th></tr></thead><tbody id="cqaCaseRows">
      ${rows.map(c => `<tr data-case-id="${c.id}">
        <td><input type="checkbox" class="cqa-case-check" value="${c.id}"></td>
        <td class="cqa-drag" title="Arrastar para reordenar">::</td><td>C-${String(c.id).padStart(3, '0')}</td><td><button class="cqa-linklike" data-action="open-case-detail" data-id="${c.id}"><strong>${escape(c.title)}</strong><br><span>${escape(c.refs || '')}</span></button></td>
        <td>${escape(c.section_name || '-')}</td><td>${escape(c.type)}</td><td>${priorityBadge(c.priority)}</td><td>${statusBadge(c.status)}</td><td>${escape(c.estimate || '-')}</td><td>${escape(c.assigned_name || '-')}</td>
        <td>${buttonIf('edit', `<button class="cqa-small" data-action="edit-case" data-id="${c.id}" title="Editar caso">Editar</button> <button class="cqa-small" data-action="clone-case" data-id="${c.id}" title="Clonar caso">Clonar</button> <button class="cqa-danger cqa-small" data-action="delete-case" data-id="${c.id}" title="Excluir caso">Excluir</button>`)}</td>
      </tr>`).join('')}
    </tbody></table><div class="cqa-table-footer">Mostrando ${rows.length} caso(s)</div>`;
  }

  function priorityBadge(priority) {
    return `<span class="cqa-badge priority-${String(priority || 'medium').toLowerCase()}">${escape(priority || 'Medium')}</span>`;
  }

  function initSortables() {
    if (!window.Sortable || !can('edit')) return;
    const sectionTree = document.getElementById('cqaSectionTree');
    if (sectionTree) {
      window.Sortable.create(sectionTree, {
        animation: 120,
        handle: '.cqa-drag',
        onEnd: async () => {
          const rows = Array.from(sectionTree.querySelectorAll('[data-section-id]')).map((el, i) => ({ id:Number(el.dataset.sectionId), order:i + 1 }));
          try { await api('/sections/reorder', { method:'PATCH', body:rows }); notify('Ordem das secoes salva.'); } catch (err) { notify(err.message); }
        }
      });
    }
    const caseRows = document.getElementById('cqaCaseRows');
    if (caseRows) {
      window.Sortable.create(caseRows, {
        animation: 120,
        handle: '.cqa-drag',
        onEnd: async () => {
          const rows = Array.from(caseRows.querySelectorAll('[data-case-id]')).map((el, i) => ({ id:Number(el.dataset.caseId), section_id:state.selectedSectionId, order:i + 1 }));
          try { await api('/cases/reorder', { method:'PATCH', body:rows }); notify('Ordem dos casos salva.'); } catch (err) { notify(err.message); }
        }
      });
    }
  }

  async function renderPlans() {
    setTitle('Planos de teste');
    if (state.activePlanId) return renderPlanDetail(state.activePlanId);
    const data = await api(`/plans?project_id=${state.activeProjectId || ''}`);
    content.innerHTML = `
      ${breadcrumb(['Planos de teste'])}
      <div class="cqa-toolbar"><div><h2>Planos de teste</h2><p>Agrupe execuções por entrega, ambiente e configuração.</p></div>${buttonIf('create', '<button class="cqa-primary" data-action="new-plan">Novo plano</button>')}</div>
      <section class="cqa-card">${planTable(data.rows)}</section>`;
  }

  function planTable(rows) {
    if (!rows || !rows.length) return emptyState('Nenhum plano cadastrado.', 'Crie um plano para agrupar execucoes por entrega, ambiente e configuracao.', buttonIf('create', '<button class="cqa-primary" data-action="new-plan">Novo plano</button>'));
    return `<table class="cqa-table"><thead><tr><th>Plano</th><th>Entrega</th><th>Status</th><th>Execucoes</th><th>Configuracoes</th><th></th></tr></thead><tbody>
      ${rows.map(p => `<tr><td><button class="cqa-linklike" data-action="open-plan" data-id="${p.id}"><strong>${escape(p.name)}</strong><br><span>${escape(p.description || '')}</span></button></td><td>${escape(p.milestone_name || '-')}</td><td>${statusBadge(p.status)}</td><td>${p.runs_count || 0}</td><td>${(p.configurations || []).map(escape).join(', ')}</td><td><div class="cqa-split-actions">${buttonIf('edit', `<button class="cqa-small" data-action="edit-plan" data-id="${p.id}">Editar</button>`)}${buttonIf('delete', `<button class="cqa-danger cqa-small" data-action="delete-plan" data-id="${p.id}">Excluir</button>`)}</div></td></tr>`).join('')}
    </tbody></table>`;
  }

  async function renderPlanDetail(planId) {
    const [planData, matrixData] = await Promise.all([
      api(`/plans/${planId}`),
      api(`/plans/${planId}/matrix`)
    ]);
    const p = planData.row;
    syncProjectFromEntity(p);
    const tab = state.planTab || 'overview';
    const failed = (p.summary && p.summary.Failed) || 0;
    content.innerHTML = `
      ${breadcrumb(['Planos', p.name])}
      <div class="cqa-toolbar">
        <div><h2>${escape(p.name)}</h2><p>${escape(p.description || 'Plano de teste')}</p></div>
        <div class="cqa-split-actions">
          ${buttonIf('create', '<button class="cqa-primary" data-action="new-run-in-plan">Criar execucao neste plano</button>')}
          ${buttonIf('edit', `<button class="cqa-ghost" data-action="edit-plan" data-id="${p.id}">Editar</button>`)}
          ${buttonIf('delete', `<button class="cqa-danger" data-action="delete-plan" data-id="${p.id}">Excluir</button>`)}
          <button class="cqa-ghost" data-action="back-plans">Voltar</button>
        </div>
      </div>
      <div class="cqa-tabs">
        <button class="${tab === 'overview' ? 'is-active' : ''}" data-action="plan-tab" data-tab="overview">Visao geral</button>
        <button class="${tab === 'runs' ? 'is-active' : ''}" data-action="plan-tab" data-tab="runs">Execucoes do plano</button>
        <button class="${tab === 'matrix' ? 'is-active' : ''}" data-action="plan-tab" data-tab="matrix">Matriz de configuracoes</button>
      </div>
      ${tab === 'overview' ? planOverview(p, failed) : tab === 'runs' ? planRuns(p.runs || []) : planMatrix(matrixData)}
    `;
  }

  function planOverview(p, failed) {
    const summary = p.summary || {};
    return `<section class="cqa-grid cols-4">
      <article class="cqa-card cqa-kpi"><strong>${(p.runs || []).length}</strong><span>Execucoes</span></article>
      <article class="cqa-card cqa-kpi"><strong>${summary.progress || 0}%</strong><span>Concluido</span></article>
      <article class="cqa-card cqa-kpi"><strong>${summary.approvalRate || 0}%</strong><span>Aprovacao</span></article>
      <article class="cqa-card cqa-kpi"><strong>${failed}</strong><span>Casos com falha</span></article>
      <article class="cqa-card pad" style="grid-column:1/-1"><h2>Configuracoes</h2><p>${(p.configurations || []).map(escape).join(', ') || 'Nenhuma configuracao definida.'}</p>${progressBar(summary.progress || 0)}</article>
    </section>`;
  }

  function planRuns(rows) {
    if (!rows.length) return emptyState('Plano sem execucoes.', 'Crie uma execucao vinculada ao plano para acompanhar progresso por configuracao.', buttonIf('create', '<button class="cqa-primary" data-action="new-run-in-plan">Criar execucao</button>'));
    return `<section class="cqa-card"><table class="cqa-table"><thead><tr><th>Execucao</th><th>Status</th><th>Config</th><th>Progresso</th><th>Responsavel</th><th>Acoes</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><strong>${escape(r.name)}</strong></td><td>${statusBadge(r.status)}</td><td>${escape(r.config || '-')}</td><td>${progressBar(r.progress || 0)}<small>${r.progress || 0}%</small></td><td>${escape(userName(r.assigned_to))}</td><td><button class="cqa-primary cqa-small" data-action="open-run" data-id="${r.id}">Abrir</button></td></tr>`).join('')}
    </tbody></table></section>`;
  }

  function planMatrix(data) {
    const configs = data.configurations || [];
    const cases = data.cases || [];
    if (!configs.length || !cases.length) return emptyState('Matriz ainda vazia.', 'Crie execucoes neste plano para ver o mesmo caso por navegador, ambiente ou configuracao.');
    return `<section class="cqa-card cqa-matrix-wrap"><table class="cqa-table cqa-matrix"><thead><tr><th>Caso</th>${configs.map(c => `<th>${escape(c.name)}</th>`).join('')}</tr></thead><tbody>
      ${cases.map(c => `<tr><td><strong>C${c.id}</strong><br>${escape(c.title)}</td>${configs.map(cfg => {
        const result = data.results && data.results[c.id] && data.results[c.id][cfg.run_id];
        return `<td>${statusBadge(result ? result.status : 'Untested')}</td>`;
      }).join('')}</tr>`).join('')}
    </tbody></table></section>`;
  }

  function userName(id) {
    const u = state.users.find(x => Number(x.id) === Number(id));
    return u ? u.name : '-';
  }

  async function renderRuns() {
    setTitle('Execuções e resultados');
    if (state.activeRunId) return renderRunDetail(state.activeRunId);
    const [data, milestones] = await Promise.all([
      api(`/projects/${state.activeProjectId}/runs`),
      api(`/milestones?project_id=${state.activeProjectId}`)
    ]);
    const rows = (data.rows || []).filter(row => !state.runMilestoneFilter || Number(row.milestone_id) === Number(state.runMilestoneFilter));
    content.innerHTML = `
      ${breadcrumb(['Execuções e resultados'])}
      <div class="cqa-toolbar">
        <div><h2>Execuções e resultados</h2><p>Abra uma execução para registrar resultado, comentário, tempo, evidência e defeito.</p></div>
        <div class="cqa-split-actions">
          <select id="cqaRunMilestoneFilter" class="cqa-select"><option value="">Todas as entregas</option>${(milestones.rows || []).map(m => `<option value="${m.id}" ${Number(state.runMilestoneFilter) === Number(m.id) ? 'selected' : ''}>${escape(m.name)}</option>`).join('')}</select>
          ${buttonIf('create', '<button class="cqa-primary" data-action="new-flow">Criar fluxo completo</button>')}
          ${buttonIf('create', '<button class="cqa-ghost" data-action="new-run">Nova execução</button>')}
        </div>
      </div>
      ${conceptGuide('runs')}
      <div class="cqa-hint">
        <strong>Como usar esta tela</strong>
        <p>A execução é a validação real. Ela pertence a uma entrega e pode seguir um plano. A entrega define o objetivo, o plano define a estratégia e a execução registra o que aconteceu.</p>
      </div>
      <section class="cqa-card">${runTable(rows)}</section>`;
  }

  function runTable(rows) {
    if (!rows || !rows.length) return emptyState('Nenhuma execucao criada.', 'Quando a biblioteca tiver casos, crie uma execucao para transformar esses casos em tarefas executaveis.', buttonIf('create', '<button class="cqa-primary" data-action="new-run">Criar primeira execucao</button>'));
    return `<table class="cqa-table"><thead><tr><th>Execucao</th><th>Milestone</th><th>Plano</th><th>Status</th><th>Progresso</th><th>Aprovacao</th><th>Responsavel</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr>
        <td><button class="cqa-linklike" data-action="open-run" data-id="${r.id}"><strong>${escape(r.name)}</strong><br><span>${escape(r.config || '')}</span></button></td>
        <td>${escape(r.milestone_name || '-')}</td><td>${escape(r.plan_name || '-')}</td><td>${statusBadge(r.status)}</td>
        <td>${progressBar(r.progress)}<small>${r.progress}%</small></td><td>${r.approvalRate}%</td><td>${escape(r.assigned_name || '-')}</td>
        <td><div class="cqa-split-actions"><button class="cqa-primary cqa-small" data-action="open-run" data-id="${r.id}">Abrir</button>${buttonIf('edit', `<button class="cqa-small" data-action="edit-run" data-id="${r.id}">Editar</button>`)}${buttonIf('delete', `<button class="cqa-danger cqa-small" data-action="delete-run" data-id="${r.id}">Excluir</button>`)}</div></td>
      </tr>`).join('')}
    </tbody></table>`;
  }

  async function renderRunDetail(runId) {
    const runData = await api(`/runs/${runId}`);
    const testsData = await api(`/runs/${runId}/tests`);
    const r = runData.row;
    syncProjectFromEntity(r);
    state.runTests = testsData.rows || [];
    const nextTest = state.runTests.find(test => ['Untested','Retest','Failed'].includes(String(test.status)));
    content.innerHTML = `
      ${breadcrumb(['Execucoes', r.name])}
      <div class="cqa-toolbar">
        <div><h2>${escape(r.name)}</h2><p>${escape(r.plan_name || 'Execucao avulsa')} - ${escape(r.config || 'Sem configuracao')}</p></div>
        <div class="cqa-split-actions">
          ${nextTest && can('execute') ? `<button class="cqa-primary" data-action="execute-test" data-id="${nextTest.id}">Executar proximo</button>` : ''}
          ${buttonIf('edit', `<button class="cqa-ghost" data-action="edit-run" data-id="${r.id}">Editar run</button>`)}
          ${buttonIf('execute', '<button class="cqa-ghost" data-action="import-automation">Importar automacao</button>')}
          <button class="cqa-ghost" data-action="show-audit" data-type="run" data-id="${r.id}">Historico</button>
          <button class="cqa-ghost" data-action="export-run-cases">Exportar casos da execucao</button>
          <button class="cqa-ghost" data-action="back-runs">Voltar</button>
          ${buttonIf('close', `<button class="cqa-danger" data-action="close-run" data-id="${r.id}">Fechar execucao</button>`)}
        </div>
      </div>
      <section class="cqa-run-context">
        <article><span>Projeto</span><strong>${escape(activeProject() ? activeProject().name : '-')}</strong></article>
        <article><span>Milestone / entrega</span><strong>${escape(r.milestone_name || 'Sem entrega vinculada')}</strong></article>
        <article><span>Plano</span><strong>${escape(r.plan_name || 'Execucao avulsa')}</strong></article>
        <article><span>Proximo passo</span><strong>${nextTest ? `Executar C-${String(nextTest.case_id).padStart(3, '0')}` : 'Revisar e fechar run'}</strong></article>
      </section>
      <section class="cqa-grid cols-4">
        <article class="cqa-card cqa-kpi"><strong>${r.total}</strong><span>Total</span></article>
        <article class="cqa-card cqa-kpi"><strong>${r.progress}%</strong><span>Concluido</span></article>
        <article class="cqa-card cqa-kpi"><strong>${r.approvalRate}%</strong><span>Aprovacao</span></article>
        <article class="cqa-card cqa-kpi"><strong>${r.counts.Failed + r.counts.Blocked}</strong><span>Riscos</span></article>
      </section>
      <div class="cqa-hint" style="margin-top:14px">
        <strong>Onde executa o caso?</strong>
        <p>A execucao acontece nesta tela. Cada linha abaixo e um caso desta validacao; clique em "Executar agora", escolha o status, comente e anexe a evidencia. Quando todos estiverem executados, feche a run.</p>
      </div>
      <div class="cqa-status-filter">${runStatusFilterChips()}</div>
      <section class="cqa-card" style="margin-top:14px">${runCasesTable(filteredRunTests())}</section>`;
  }

  function filteredRunTests() {
    return state.runStatusFilter ? (state.runTests || []).filter(row => String(row.status) === state.runStatusFilter) : (state.runTests || []);
  }

  function runStatusFilterChips() {
    const statuses = ['Untested','Passed','Failed','Blocked','Retest','Skipped'];
    return [`<button class="cqa-chip ${state.runStatusFilter ? '' : 'is-active'}" data-action="filter-run-status" data-status="">Todos</button>`]
      .concat(statuses.map(status => `<button class="cqa-chip ${state.runStatusFilter === status ? 'is-active' : ''}" data-action="filter-run-status" data-status="${status}">${statusBadge(status)}</button>`))
      .join('');
  }

  function runCasesTable(rows) {
    if (!rows || !rows.length) return emptyState('Esta execucao ainda nao tem casos.', 'Crie uma nova execucao selecionando casos do repositorio.');
    return `<table class="cqa-table"><thead><tr><th>Caso</th><th>Secao</th><th>Prioridade</th><th>Status</th><th>Comentario</th><th>Evidencia</th><th>Defeitos</th><th></th></tr></thead><tbody>
      ${rows.map(t => `<tr>
        <td><strong>C${t.case_id}</strong> ${escape(t.title)}</td><td>${escape(t.section_name || '-')}</td><td>${escape(t.priority)}</td>
        <td>${statusBadge(t.status)}</td><td>${escape(t.last_comment || '-')}</td><td>${t.evidence_url ? `<a class="cqa-evidence-link" href="${escape(t.evidence_url)}" target="_blank" title="Abrir evidencia">Anexo</a>` : '-'}</td><td>${escape(t.defects || '-')}</td>
        <td>${buttonIf('execute', `<button class="cqa-primary cqa-small" data-action="execute-test" data-id="${t.id}">Executar agora</button>`)}</td>
      </tr>`).join('')}</tbody></table>`;
  }

  async function renderDefects() {
    setTitle('Defeitos');
    const data = await api(`/defects?project_id=${state.activeProjectId || ''}`);
    content.innerHTML = `
      ${breadcrumb(['Defeitos'])}
      <div class="cqa-toolbar">
        <div><h2>Defeitos</h2><p>Falhas reportadas nas execucoes e links para rastreadores externos.</p></div>
        ${buttonIf('execute', '<button class="cqa-primary" data-action="new-defect">Novo defeito</button>')}
      </div>
      <section class="cqa-card">${defectTable(data.rows)}</section>`;
  }

  function defectTable(rows) {
    if (!rows || !rows.length) return emptyState('Nenhum defeito aberto.', 'Defeitos criados a partir de resultados com falha aparecem aqui.');
    return `<table class="cqa-table"><thead><tr><th>Defeito</th><th>Caso</th><th>Run</th><th>Status</th><th>Severidade</th><th>Prioridade</th><th>Externo</th><th></th></tr></thead><tbody>
      ${rows.map(d => `<tr>
        <td><strong>D${d.id} - ${escape(d.title)}</strong><br><span>${escape(d.description || '')}</span></td>
        <td>${d.case_id ? `C${d.case_id} - ${escape(d.case_title || '')}` : '-'}</td>
        <td>${escape(d.run_name || '-')}</td>
        <td>${statusBadge(d.status)}</td>
        <td>${escape(d.severity || '-')}</td>
        <td>${escape(d.priority || '-')}</td>
        <td>${d.external_url ? `<a class="cqa-evidence-link" href="${escape(d.external_url)}" target="_blank">${escape(d.external_id || d.external_system || 'Abrir')}</a>` : escape(d.external_id || '-')}</td>
        <td>${buttonIf('edit', `<button class="cqa-small" data-action="edit-defect" data-id="${d.id}">Editar</button>`)}</td>
      </tr>`).join('')}</tbody></table>`;
  }

  async function renderReports() {
    setTitle('Reports');
    const [projectReport, executive, activity] = await Promise.all([
      api(`/reports/project/${state.activeProjectId}`),
      api(`/reports/executive?project_id=${state.activeProjectId}&period=30`),
      api(`/reports/activity?project_id=${state.activeProjectId}`)
    ]);
    content.innerHTML = `
      ${breadcrumb(['Reports'])}
      <div class="cqa-toolbar">
        <div><h2>Relatorios</h2><p>Progresso, cobertura, atividade e saude do projeto.</p></div>
        <div class="cqa-split-actions"><button class="cqa-ghost" data-action="print-report">Exportar PDF</button><button class="cqa-ghost" data-action="export-report-csv">Exportar Excel</button><button class="cqa-ghost" data-action="export-cases">Exportar casos CSV</button></div>
      </div>
      <section class="cqa-report-scope">
      <section class="cqa-grid cols-2">
        <article class="cqa-card pad"><h2>Resumo do projeto</h2>${chartBars((projectReport.byStatus || []).map(x => Object.assign({ name:x.status }, x, { tone:String(x.status).toLowerCase() })))}</article>
        <article class="cqa-card pad"><h2>Casos por prioridade</h2>${chartBars((projectReport.byPriority || []).map(x => ({ name:x.priority, total:x.total })))}</article>
      </section>
      <section class="cqa-grid cols-2" style="margin-top:14px">
        <article class="cqa-card pad"><h2>Saude da entrega</h2>${releaseHealthTable(executive.releaseHealth)}</article>
        <article class="cqa-card pad"><h2>Ranking de falhas</h2>${failureRankingTable(executive.failureRanking)}</article>
      </section>
      <section class="cqa-grid cols-2" style="margin-top:14px">
        <article class="cqa-card pad"><h2>Produtividade por usuario</h2>${productivityTable(executive.productivity)}</article>
        <article class="cqa-card pad"><h2>Rastreabilidade</h2>${traceabilityTable(executive.traceability)}</article>
      </section>
      <section class="cqa-card" style="margin-top:14px"><div class="cqa-card-header"><h2>Atividade recente</h2></div>${activityTable(activity.rows)}</section>
      </section>`;
    window.__centralQaExecutiveReport = executive;
  }

  function releaseHealthTable(rows) {
    if (!rows || !rows.length) return emptyState('Sem entregas para avaliar.', 'Cadastre entregas e vincule execucoes para gerar o semaforo.');
    return `<table class="cqa-table"><thead><tr><th>Entrega</th><th>Runs</th><th>Aprovacao</th><th>Semaforo</th></tr></thead><tbody>${rows.map(r => `<tr><td>${escape(r.name)}</td><td>${r.runs || 0}</td><td>${r.approval || 0}%</td><td><span class="cqa-semaphore ${escape(r.semaphore)}"></span>${escape(r.semaphore === 'green' ? 'Saudavel' : r.semaphore === 'yellow' ? 'Atencao' : 'Critico')}</td></tr>`).join('')}</tbody></table>`;
  }

  function failureRankingTable(rows) {
    if (!rows || !rows.length) return emptyState('Sem falhas historicas.', 'Quando um resultado Failed for registrado, ele aparecera aqui.');
    return `<table class="cqa-table"><thead><tr><th>Caso</th><th>Secao</th><th>Falhas</th><th>Ultima falha</th></tr></thead><tbody>${rows.map(r => `<tr><td>C${r.case_id} - ${escape(r.title)}</td><td>${escape(r.section_name || '-')}</td><td>${r.failures}</td><td>${moneyDate(r.last_failure)}</td></tr>`).join('')}</tbody></table>`;
  }

  function productivityTable(rows) {
    if (!rows || !rows.length) return emptyState('Sem produtividade no periodo.', 'Execute casos para preencher este relatorio.');
    return `<table class="cqa-table"><thead><tr><th>Usuario</th><th>Executados</th><th>Passed</th><th>Failed</th><th>Tempo medio</th></tr></thead><tbody>${rows.map(r => `<tr><td>${escape(r.user_name)}</td><td>${r.executed || 0}</td><td>${r.passed || 0}</td><td>${r.failed || 0}</td><td>${r.avg_elapsed ? `${Number(r.avg_elapsed).toFixed(1)}m` : '-'}</td></tr>`).join('')}</tbody></table>`;
  }

  function traceabilityTable(rows) {
    if (!rows || !rows.length) return emptyState('Sem referencias rastreaveis.', 'Preencha o campo Refs nos casos para mapear requisito, caso e resultado.');
    return `<div class="cqa-table-scroll"><table class="cqa-table"><thead><tr><th>Referencia</th><th>Caso</th><th>Status caso</th><th>Ultimo resultado</th><th>Run</th></tr></thead><tbody>${rows.slice(0, 80).map(r => `<tr><td>${escape(r.refs || '-')}</td><td>C${r.case_id} - ${escape(r.title)}</td><td>${statusBadge(r.case_status)}</td><td>${statusBadge(r.latest_status || 'Untested')}</td><td>${escape(r.run_name || '-')}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function exportExecutiveCsv() {
    const report = window.__centralQaExecutiveReport || {};
    const rows = [
      ['Relatorio','Campo 1','Campo 2','Campo 3','Campo 4'],
      ...(report.releaseHealth || []).map(r => ['Saude da entrega', r.name, r.runs || 0, `${r.approval || 0}%`, r.semaphore]),
      ...(report.failureRanking || []).map(r => ['Ranking de falhas', `C${r.case_id} - ${r.title}`, r.section_name || '', r.failures || 0, r.last_failure || '']),
      ...(report.productivity || []).map(r => ['Produtividade', r.user_name || '', r.executed || 0, r.passed || 0, r.failed || 0]),
      ...(report.traceability || []).map(r => ['Rastreabilidade', r.refs || '', `C${r.case_id} - ${r.title}`, r.case_status || '', r.latest_status || 'Untested'])
    ];
    const csv = rows.map(row => row.map(value => `"${String(value ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type:'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'centralqa_relatorio_executivo.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function renderMilestones() {
    setTitle('Entregas');
    if (state.activeMilestoneId) return renderMilestoneDetail(state.activeMilestoneId);
    const [data, plans, runs] = await Promise.all([
      api(`/milestones?project_id=${state.activeProjectId}`),
      api(`/plans?project_id=${state.activeProjectId}`),
      api(`/projects/${state.activeProjectId}/runs`)
    ]);
    content.innerHTML = `${breadcrumb(['Entregas'])}
      <div class="cqa-toolbar"><div><h2>Entregas</h2><p>Represente uma sprint, release ou pacote e vincule seus planos e execuções.</p></div><div class="cqa-split-actions">${buttonIf('create', '<button class="cqa-primary" data-action="new-flow">Criar fluxo completo</button>')}${buttonIf('create', '<button class="cqa-ghost" data-action="new-milestone">Nova entrega</button>')}</div></div>
      ${conceptGuide('milestones')}
      <section class="cqa-grid cols-2">${milestoneCards(data.rows, plans.rows || [], runs.rows || [])}</section>`;
  }

  function milestoneCards(rows, plans, runs) {
    if (!rows || !rows.length) return `<div class="cqa-card pad">${emptyState('Nenhuma entrega cadastrada.', 'Crie uma milestone para agrupar as runs e planos de uma sprint ou release.', buttonIf('create', '<button class="cqa-primary" data-action="new-milestone">Nova entrega</button>'))}</div>`;
    return rows.map(m => {
      const mPlans = plans.filter(p => Number(p.milestone_id) === Number(m.id));
      const mRuns = runs.filter(r => Number(r.milestone_id) === Number(m.id));
      const executed = mRuns.reduce((sum, r) => sum + Number(r.executed || 0), 0);
      const total = mRuns.reduce((sum, r) => sum + Number(r.total || 0), 0);
      const passed = mRuns.reduce((sum, r) => sum + Number(r.passed || 0), 0);
      const progress = pct(executed, total);
      const approval = pct(passed, executed);
      return `<article class="cqa-card pad cqa-milestone-card">
        <div class="cqa-toolbar">
          <div><h2>${escape(m.name)}</h2><p>${escape(m.description || 'Sprint, release ou pacote de entrega')}</p></div>
          ${m.is_completed ? statusBadge('Closed') : statusBadge('Open')}
        </div>
        <div class="cqa-milestone-meta">
          <span>Inicio: ${moneyDate(m.start_on)}</span><span>Fim: ${moneyDate(m.due_on)}</span>
        </div>
        <div class="cqa-grid cols-4">
          <div><strong>${mPlans.length}</strong><span>Planos</span></div>
          <div><strong>${mRuns.length}</strong><span>Runs</span></div>
          <div><strong>${progress}%</strong><span>Concluido</span></div>
          <div><strong>${approval}%</strong><span>Aprovacao</span></div>
        </div>
        ${progressBar(progress)}
        <button class="cqa-release-open" type="button" data-action="open-milestone" data-id="${m.id}">
          <span>Abrir command center</span><strong>Escopo, testes, riscos e decisão</strong>
        </button>
        <div class="cqa-related-list"><strong>Planos</strong>${mPlans.length ? mPlans.slice(0, 4).map(p => `<button data-action="open-plan" data-id="${p.id}">${escape(p.name)}</button>`).join('') : '<span>Nenhum plano vinculado.</span>'}</div>
        <div class="cqa-related-list"><strong>Runs</strong>${mRuns.length ? mRuns.slice(0, 4).map(r => `<button data-action="open-run-from-milestone" data-id="${r.id}">${escape(r.name)}</button>`).join('') : '<span>Nenhuma run vinculada.</span>'}</div>
        <div class="cqa-split-actions" style="margin-top:12px">
          <button class="cqa-primary cqa-small" data-action="filter-runs-by-milestone" data-id="${m.id}">Ver runs desta entrega</button>
          ${buttonIf('create', `<button class="cqa-ghost cqa-small" data-action="new-plan-for-milestone" data-id="${m.id}">Novo plano aqui</button>`)}
          ${buttonIf('create', `<button class="cqa-ghost cqa-small" data-action="new-run-for-milestone" data-id="${m.id}">Nova run aqui</button>`)}
          ${buttonIf('edit', `<button class="cqa-ghost cqa-small" data-action="edit-milestone" data-id="${m.id}">Editar</button>`)}
          ${buttonIf('delete', `<button class="cqa-danger cqa-small" data-action="delete-milestone" data-id="${m.id}">Excluir</button>`)}
        </div>
      </article>`;
    }).join('');
  }

  function releaseDecisionLabel(value) {
    return ({
      Approved:'Aprovada',
      'Approved with restrictions':'Aprovada com restrições',
      Blocked:'Bloqueada',
      Pending:'Pendente'
    })[value] || value || 'Sem decisão';
  }

  function releaseGateLabel(value) {
    return ({ Ready:'Pronta para liberar', 'At Risk':'Liberar com atenção', 'Not Ready':'Não está pronta', 'Not Started':'Ainda não iniciada' })[value] || value;
  }

  async function renderMilestoneDetail(id) {
    const data = await api(`/milestones/${id}/detail`);
    const m = data.milestone;
    const s = data.summary;
    const latest = data.latestDecision;
    const gateTone = String(data.gate.status || '').toLowerCase().replace(/\s+/g, '-');
    content.innerHTML = `${breadcrumb(['Entregas', m.name])}
      <div class="cqa-toolbar cqa-release-heading">
        <div>
          <button class="cqa-back-link" type="button" data-action="back-milestones">← Todas as entregas</button>
          <h2>${escape(m.name)}</h2>
          <p>${escape(m.description || 'Escopo integrado de trabalho, qualidade e decisão de liberação.')}</p>
        </div>
        <div class="cqa-split-actions">
          <a class="cqa-ghost" href="/trabalho?project_id=${m.project_id}&milestone_id=${m.id}">Abrir demandas</a>
          ${buttonIf('edit', `<button class="cqa-ghost" data-action="edit-milestone" data-id="${m.id}">Editar</button>`)}
          ${buttonIf('edit', `<button class="cqa-primary" data-action="release-decision" data-id="${m.id}">Registrar decisão</button>`)}
        </div>
      </div>
      <section class="cqa-release-hero ${gateTone}">
        <div>
          <span class="cqa-release-kicker">Quality gate</span>
          <strong>${escape(releaseGateLabel(data.gate.status))}</strong>
          <p>${data.gate.passed} de ${data.gate.total} critérios atendidos. Período: ${moneyDate(m.start_on)} a ${moneyDate(m.due_on)}.</p>
        </div>
        <div class="cqa-release-score"><strong>${data.gate.score}%</strong><span>prontidão</span></div>
        <div class="cqa-release-current-decision">
          <span>Decisão atual</span>
          <strong>${escape(releaseDecisionLabel(latest && latest.decision))}</strong>
          <small>${latest ? `${escape(latest.decided_by_name)} · ${moneyDate(latest.created_at)}` : 'Ainda não registrada'}</small>
        </div>
      </section>
      <section class="cqa-release-kpis">
        <article><span>Escopo concluído</span><strong>${s.work.progress}%</strong><small>${s.work.done} de ${s.work.total} demandas</small></article>
        <article><span>Execução</span><strong>${s.tests.progress}%</strong><small>${s.tests.executed} de ${s.tests.total} testes</small></article>
        <article><span>Aprovação</span><strong>${s.tests.approval}%</strong><small>${s.tests.Passed} aprovados</small></article>
        <article><span>Riscos de teste</span><strong>${s.tests.Failed + s.tests.Blocked + s.tests.Retest}</strong><small>falhas, bloqueios e retestes</small></article>
        <article><span>Defeitos abertos</span><strong>${s.defects.open}</strong><small>${s.defects.critical} críticos/altos</small></article>
      </section>
      <section class="cqa-grid cols-2 cqa-release-main">
        <article class="cqa-card pad">
          <div class="cqa-card-header"><div><h2>Critérios de liberação</h2><p>O gate é recalculado com os dados atuais.</p></div></div>
          <div class="cqa-release-checks">${data.gate.checks.map(check => `<div class="${check.passed ? 'is-passed' : 'is-failed'}"><span>${check.passed ? '✓' : '!'}</span><div><strong>${escape(check.label)}</strong><small>${escape(check.detail)}</small></div></div>`).join('')}</div>
        </article>
        <article class="cqa-card pad">
          <div class="cqa-card-header"><div><h2>Resultado dos testes</h2><p>Distribuição consolidada de todas as runs da entrega.</p></div></div>
          ${chartBars([
            { name:'Aprovado', total:s.tests.Passed, tone:'passed' },
            { name:'Falhou', total:s.tests.Failed, tone:'failed' },
            { name:'Bloqueado', total:s.tests.Blocked, tone:'blocked' },
            { name:'Retestar', total:s.tests.Retest, tone:'retest' },
            { name:'Não testado', total:s.tests.Untested, tone:'untested' }
          ])}
        </article>
      </section>
      <section class="cqa-card cqa-release-section">
        <div class="cqa-card-header"><div><h2>Escopo da entrega</h2><p>Demandas e histórias que precisam estar prontas.</p></div><a class="cqa-ghost cqa-small" href="/trabalho?project_id=${m.project_id}&milestone_id=${m.id}">Gerenciar escopo</a></div>
        ${data.work.length ? `<div class="cqa-table-scroll"><table class="cqa-table"><thead><tr><th>Chave</th><th>Demanda</th><th>Status</th><th>Prioridade</th><th>Sprint</th><th>Responsável</th></tr></thead><tbody>${data.work.map(item => `<tr><td><a href="/trabalho?project_id=${m.project_id}&item_id=${item.id}"><strong>${escape(item.issue_key)}</strong></a></td><td>${escape(item.demanda)}</td><td>${statusBadge(item.status)}</td><td>${escape(item.prioridade || '-')}</td><td>${escape(item.sprint_name || 'Backlog')}</td><td>${escape(item.responsavel || '-')}</td></tr>`).join('')}</tbody></table></div>` : emptyState('Escopo ainda vazio.', 'Vincule demandas a esta entrega pela Gestão do Trabalho.')}
      </section>
      <section class="cqa-grid cols-2 cqa-release-section">
        <article class="cqa-card"><div class="cqa-card-header"><div><h2>Planos</h2><p>${data.plans.length} plano(s) vinculado(s).</p></div>${buttonIf('create', `<button class="cqa-small" data-action="new-plan-for-milestone" data-id="${m.id}">Novo plano</button>`)}</div>
          ${data.plans.length ? `<table class="cqa-table"><thead><tr><th>Plano</th><th>Status</th><th>Runs</th></tr></thead><tbody>${data.plans.map(plan => `<tr data-action="open-plan" data-id="${plan.id}"><td><strong>${escape(plan.name)}</strong></td><td>${statusBadge(plan.status)}</td><td>${plan.runs_count || 0}</td></tr>`).join('')}</tbody></table>` : emptyState('Nenhum plano.', 'Crie a estratégia de validação desta entrega.')}</article>
        <article class="cqa-card"><div class="cqa-card-header"><div><h2>Execuções</h2><p>${data.runs.length} run(s) vinculada(s).</p></div>${buttonIf('create', `<button class="cqa-small" data-action="new-run-for-milestone" data-id="${m.id}">Nova run</button>`)}</div>
          ${data.runs.length ? `<table class="cqa-table"><thead><tr><th>Run</th><th>Progresso</th><th>Riscos</th></tr></thead><tbody>${data.runs.map(run => `<tr data-action="open-run-from-milestone" data-id="${run.id}"><td><strong>${escape(run.name)}</strong></td><td>${pct(run.executed, run.total)}%</td><td>${Number(run.failed || 0) + Number(run.blocked || 0) + Number(run.retest || 0)}</td></tr>`).join('')}</tbody></table>` : emptyState('Nenhuma execução.', 'Crie uma run para validar o escopo da entrega.')}</article>
      </section>
      <section class="cqa-grid cols-2 cqa-release-section">
        <article class="cqa-card"><div class="cqa-card-header"><div><h2>Defeitos relacionados</h2><p>Riscos encontrados nas runs ou casos da entrega.</p></div></div>
          ${data.defects.length ? `<table class="cqa-table"><thead><tr><th>Defeito</th><th>Severidade</th><th>Status</th></tr></thead><tbody>${data.defects.slice(0,20).map(defect => `<tr><td>${escape(defect.title)}</td><td>${escape(defect.severity)}</td><td>${statusBadge(defect.status)}</td></tr>`).join('')}</tbody></table>` : emptyState('Nenhum defeito relacionado.', 'Os defeitos das execuções aparecerão automaticamente aqui.')}</article>
        <article class="cqa-card"><div class="cqa-card-header"><div><h2>Histórico de decisão</h2><p>Registro auditável de go/no-go.</p></div></div>
          ${data.decisions.length ? `<div class="cqa-release-decisions">${data.decisions.map(decision => `<article><div><strong>${escape(releaseDecisionLabel(decision.decision))}</strong><span>${escape(decision.decided_by_name)} · ${moneyDate(decision.created_at)}</span></div><p>${escape(decision.rationale || 'Sem justificativa.')}</p>${decision.conditions ? `<small>Condições: ${escape(decision.conditions)}</small>` : ''}</article>`).join('')}</div>` : emptyState('Nenhuma decisão registrada.', 'Quando o gate for analisado, registre a aprovação ou o bloqueio da entrega.')}</article>
      </section>`;
  }

  async function renderUsers() {
    setTitle('Usuarios & Permissoes');
    const data = await api('/users');
    content.innerHTML = `${breadcrumb(['Usuarios & Permissoes'])}<div class="cqa-toolbar"><div><h2>Usuarios & Permissoes</h2><p>Papeis locais do Central QA: Admin, Lead, Tester e Viewer. Seu papel atual: ${escape(state.localRole)}.</p></div>${buttonIf('admin', '<button class="cqa-primary" data-action="new-user">Novo usuario</button>')}</div>
      <section class="cqa-card"><table class="cqa-table"><thead><tr><th>Usuario</th><th>E-mail</th><th>Papel</th><th>Status</th><th></th></tr></thead><tbody>
        ${data.rows.map(u => `<tr><td><strong>${escape(u.name)}</strong></td><td>${escape(u.email || '-')}</td><td>${escape(u.role)}</td><td>${u.is_active ? statusBadge('Active') : statusBadge('Inactive')}</td><td><div class="cqa-split-actions">${buttonIf('admin', `<button class="cqa-small" data-action="edit-user" data-id="${u.id}">Editar</button>${u.is_active ? `<button class="cqa-danger cqa-small" data-action="delete-user" data-id="${u.id}">Desativar</button>` : ''}`)}</div></td></tr>`).join('')}
      </tbody></table></section>`;
  }

  async function renderSettings() {
    setTitle('Configuracoes');
    const data = await projectSettings();
    const settings = data.settings || {};
    const statusDefaults = (settings.result_statuses || ['Passed','Failed','Blocked','Skipped','Untested','Retest']).join('\n');
    const caseStatusDefaults = (settings.case_statuses || ['Draft','Review','Approved','Needs Update','Obsolete']).join('\n');
    content.innerHTML = `
      ${breadcrumb(['Configuracoes'])}
      <div class="cqa-toolbar"><div><h2>Configuracoes</h2><p>Campos customizados, configuracoes de ambiente, status, templates e integracoes do projeto ativo.</p></div><div class="cqa-split-actions">${buttonIf('admin', '<button class="cqa-primary" data-action="new-field">Novo campo</button><button class="cqa-ghost" data-action="new-config">Nova configuracao</button>')}</div></div>
      <section class="cqa-grid cols-2">
        <article class="cqa-card"><div class="cqa-card-header"><h2>Campos customizados</h2></div>
          ${data.customFields.length ? `<table class="cqa-table"><thead><tr><th>Entidade</th><th>Campo</th><th>Tipo</th><th>Obrigatorio</th><th></th></tr></thead><tbody>${data.customFields.map(f => `<tr><td>${escape(f.entity_type)}</td><td>${escape(f.label)}</td><td>${escape(f.type)}</td><td>${f.is_required ? 'Sim' : 'Nao'}</td><td>${buttonIf('admin', `<button class="cqa-danger cqa-small" data-action="delete-field" data-id="${f.id}">Excluir</button>`)}</td></tr>`).join('')}</tbody></table>` : emptyState('Sem campos customizados.', 'Crie campos extras para casos, runs, resultados, planos ou defeitos.', buttonIf('admin', '<button class="cqa-primary" data-action="new-field">Novo campo</button>'))}
        </article>
        <article class="cqa-card"><div class="cqa-card-header"><h2>Configuracoes</h2></div>
          ${data.configurations.length ? `<table class="cqa-table"><thead><tr><th>Grupo</th><th>Nome</th><th>Projeto</th><th></th></tr></thead><tbody>${data.configurations.map(c => `<tr><td>${escape(c.group_name)}</td><td>${escape(c.name)}</td><td>${c.project_id || 'Global'}</td><td>${buttonIf('admin', `<button class="cqa-danger cqa-small" data-action="delete-config" data-id="${c.id}">Excluir</button>`)}</td></tr>`).join('')}</tbody></table>` : emptyState('Sem configuracoes.', 'Cadastre browsers, sistemas operacionais, ambientes e dispositivos.', buttonIf('admin', '<button class="cqa-primary" data-action="new-config">Nova configuracao</button>'))}
        </article>
      </section>
      <section class="cqa-card pad" style="margin-top:14px">
        <form id="cqaSettingsForm" class="cqa-form-grid">
          <div class="full"><h2>Status, templates e integracoes</h2><p>Estas configuracoes ficam salvas no modulo e servem como base operacional do projeto.</p></div>
          <label class="cqa-field"><span>URL Jira</span><input class="cqa-input" name="jira_url" value="${escape(settings.jira_url || '')}" placeholder="https://empresa.atlassian.net"></label>
          <label class="cqa-field"><span>Projeto Jira</span><input class="cqa-input" name="jira_project" value="${escape(settings.jira_project || '')}" placeholder="QA"></label>
          <label class="cqa-field"><span>Repositorio GitHub Issues</span><input class="cqa-input" name="github_repo" value="${escape(settings.github_repo || '')}" placeholder="org/repositorio"></label>
          <label class="cqa-field"><span>Webhook</span><input class="cqa-input" name="webhook_url" value="${escape(settings.webhook_url || '')}" placeholder="https://..."></label>
          <label class="cqa-field full"><span>Status de resultado</span><textarea class="cqa-textarea" name="result_statuses">${escape(statusDefaults)}</textarea></label>
          <label class="cqa-field full"><span>Status de caso</span><textarea class="cqa-textarea" name="case_statuses">${escape(caseStatusDefaults)}</textarea></label>
          <label class="cqa-field full"><span>Template padrao de caso</span><textarea class="cqa-textarea" name="case_template">${escape(settings.case_template || 'Pre-condicoes:\\n\\nPassos:\\n1. \\n\\nResultado esperado:\\n')}</textarea></label>
          <div class="full cqa-split-actions">${buttonIf('admin', '<button class="cqa-primary" type="submit">Salvar configuracoes</button>')}<button class="cqa-ghost" type="button" data-view-to="projects">Voltar para projetos</button></div>
        </form>
      </section>`;
  }

  async function showProjectForm(id) {
    let p = { name:'', project_key:'', description:'', type:'Multi Suite', announcement:'', url:'' };
    if (id) p = (await api(`/projects/${id}`)).project;
    openModal(`<h2>${id ? 'Editar projeto' : 'Novo projeto'}</h2>
      <p class="cqa-modal-intro">O projeto e a fronteira principal dos dados: casos, entregas, planos, execucoes, defeitos, equipe e relatorios ficam vinculados a ele.</p>
      <form id="cqaProjectForm" class="cqa-form-grid" data-id="${id || ''}">
        <label class="cqa-field"><span>Nome</span><input class="cqa-input" name="name" value="${escape(p.name)}" required></label>
        <label class="cqa-field"><span>Chave unica</span><input class="cqa-input" name="project_key" value="${escape(p.project_key || '')}" maxlength="12" placeholder="EX: ERP" required></label>
        <label class="cqa-field"><span>Tipo</span><select class="cqa-select" name="type"><option ${p.type === 'Single Suite' ? 'selected' : ''}>Single Suite</option><option ${p.type !== 'Single Suite' ? 'selected' : ''}>Multi Suite</option></select></label>
        <label class="cqa-field"><span>URL do produto</span><input class="cqa-input" type="url" name="url" value="${escape(p.url || '')}" placeholder="https://..."></label>
        <label class="cqa-field full"><span>Descricao</span><textarea class="cqa-textarea" name="description">${escape(p.description || '')}</textarea></label>
        <label class="cqa-field full"><span>Anuncio</span><textarea class="cqa-textarea" name="announcement">${escape(p.announcement || '')}</textarea></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showProjectArchiveForm(id) {
    const data = await api(`/projects/${id}`);
    const p = data.project;
    const counts = data.counts || {};
    openModal(`<h2>Arquivar projeto</h2>
      <p class="cqa-modal-intro">Arquivar remove o projeto do seletor de trabalho, mas preserva todos os dados e permite restauracao posterior.</p>
      <section class="cqa-impact-summary">
        <strong>${escape(p.name)}</strong>
        <div><span>${counts.cases || 0} casos</span><span>${counts.runs || 0} execucoes</span><span>${counts.milestones || 0} entregas</span><span>${counts.workItems || 0} itens de trabalho</span></div>
      </section>
      <form id="cqaProjectArchiveForm" data-id="${p.id}" class="cqa-form-grid">
        <div class="full cqa-hint"><strong>Nada sera excluido.</strong> O projeto aparecera na aba Arquivados e podera ser restaurado.</div>
        <div class="full cqa-split-actions"><button class="cqa-danger" type="submit">Arquivar projeto</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showProjectDeleteForm(id) {
    const data = await api(`/projects/${id}`);
    const p = data.project;
    const counts = data.counts || {};
    const replacements = activeProjects().filter(project => Number(project.id) !== Number(id));
    const hasWork = Number(counts.workItems || 0) + Number(counts.sprints || 0) > 0;
    openModal(`<h2>Excluir projeto definitivamente</h2>
      <p class="cqa-modal-intro">Esta acao remove permanentemente o projeto e seu historico de qualidade. Ela nao pode ser desfeita.</p>
      <section class="cqa-impact-summary danger">
        <strong>${escape(p.name)}</strong>
        <div>
          <span>${counts.cases || 0} casos</span><span>${counts.plans || 0} planos</span><span>${counts.runs || 0} execucoes</span>
          <span>${counts.results || 0} resultados</span><span>${counts.milestones || 0} entregas</span><span>${counts.bugs || 0} defeitos abertos</span>
        </div>
      </section>
      <form id="cqaProjectDeleteForm" data-id="${p.id}" class="cqa-form-grid">
        ${hasWork ? `<label class="cqa-field full"><span>Transferir ${counts.workItems || 0} item(ns) e ${counts.sprints || 0} sprint(s) do Trabalho para</span>
          <select class="cqa-select" name="replacement_project_id" required>
            <option value="">Selecione outro projeto ativo</option>
            ${replacements.map(project => `<option value="${project.id}">${escape(project.project_key || project.id)} - ${escape(project.name)}</option>`).join('')}
          </select>
          <small>Os vinculos com milestones deste projeto serao removidos durante a transferencia.</small>
        </label>` : ''}
        <label class="cqa-field full"><span>Digite o nome exato para confirmar</span><input class="cqa-input" name="confirm_name" autocomplete="off" data-expected="${escape(p.name)}" required placeholder="${escape(p.name)}"></label>
        <div class="full cqa-hint danger"><strong>Exclusao permanente.</strong> Use esta opcao somente para projetos duplicados ou criados por engano.</div>
        <div class="full cqa-split-actions"><button class="cqa-danger" type="submit">Excluir definitivamente</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showProjectMembers(projectId) {
    const project = state.projects.find(item => Number(item.id) === Number(projectId));
    const data = await api(`/projects/${projectId}/members`);
    const active = data.rows.filter(row => row.membership_id && Number(row.membership_active) === 1);
    openModal(`<h2>Equipe do projeto</h2>
      <p>${escape(project ? project.name : `Projeto ${projectId}`)}. Quando houver membros ativos, somente eles e administradores globais poderão acessar este projeto.</p>
      <div class="cqa-card" style="margin:14px 0">
        ${active.length ? `<table class="cqa-table"><thead><tr><th>Usuario</th><th>Papel no projeto</th><th></th></tr></thead><tbody>
          ${active.map(row => `<tr><td><strong>${escape(row.name)}</strong><br><small>${escape(row.email || '')}</small></td><td>${escape(row.project_role)}</td><td><button type="button" class="cqa-danger cqa-small" data-action="remove-project-member" data-project="${projectId}" data-user="${row.user_id}">Remover</button></td></tr>`).join('')}
        </tbody></table>` : '<div class="cqa-empty">Acesso legado aberto. Adicione o primeiro membro para restringir este projeto.</div>'}
      </div>
      <form id="cqaProjectMemberForm" class="cqa-form-grid" data-project="${projectId}">
        <label class="cqa-field"><span>Usuario</span><select class="cqa-select" name="user_id" required><option value="">Selecione</option>${data.rows.filter(row => row.user_active).map(row => `<option value="${row.user_id}">${escape(row.name)} - ${escape(row.email || row.global_role)}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Papel no projeto</span><select class="cqa-select" name="role">${['Viewer','Tester','Lead','Admin'].map(role => `<option>${role}</option>`).join('')}</select></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Adicionar ou atualizar</button><button class="cqa-ghost" type="button" data-action="close-modal">Fechar</button></div>
      </form>`);
  }

  async function showSectionForm(id, parentId = '') {
    if (!state.sections.length) await loadSuitesAndSections();
    const sec = id ? state.sections.find(s => Number(s.id) === Number(id)) || {} : { name:'', description:'', parent_id:parentId };
    openModal(`<h2>${id ? 'Editar secao' : 'Nova secao'}</h2>
      <form id="cqaSectionForm" class="cqa-form-grid" data-id="${id || ''}">
        <label class="cqa-field"><span>Nome</span><input class="cqa-input" name="name" value="${escape(sec.name || '')}" required></label>
        <label class="cqa-field"><span>Secao pai</span><select class="cqa-select" name="parent_id"><option value="">Raiz</option>${state.sections.filter(s => Number(s.id) !== Number(id)).map(s => `<option value="${s.id}" ${Number(sec.parent_id || parentId) === Number(s.id) ? 'selected' : ''}>${escape(s.name)}</option>`).join('')}</select></label>
        <label class="cqa-field full"><span>Descricao</span><textarea class="cqa-textarea" name="description">${escape(sec.description || '')}</textarea></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showSuiteForm(id) {
    if (!state.suites.length) await loadSuitesAndSections();
    const suite = id ? state.suites.find(s => Number(s.id) === Number(id)) || {} : {};
    openModal(`<h2>${id ? 'Editar suite' : 'Nova suite'}</h2>
      <form id="cqaSuiteForm" class="cqa-form-grid" data-id="${id || ''}">
        <label class="cqa-field"><span>Nome</span><input class="cqa-input" name="name" value="${escape(suite.name || '')}" required></label>
        <label class="cqa-field full"><span>Descricao</span><textarea class="cqa-textarea" name="description">${escape(suite.description || '')}</textarea></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  function stepsEditor(steps) {
    const rows = steps && steps.length ? steps : [{ action:'', expected_result:'' }];
    return `<div id="cqaSteps">${rows.map((s, i) => `<div class="cqa-step-row">
      <input class="cqa-input" name="step_action" placeholder="Acao do passo ${i + 1}" value="${escape(s.action || '')}">
      <input class="cqa-input" name="step_expected" placeholder="Resultado esperado" value="${escape(s.expected_result || '')}">
      <button class="cqa-icon" type="button" data-action="remove-step">x</button>
    </div>`).join('')}</div><button class="cqa-ghost" type="button" data-action="add-step">Adicionar passo</button>`;
  }

  async function showCaseForm(id) {
    if (!state.sections.length) await loadSuitesAndSections();
    const settingsData = await projectSettings();
    const caseStatuses = configuredList(settingsData, 'case_statuses', ['Draft','Review','Approved','Needs Update','Obsolete']);
    let c = { title:'', type:'Functional', priority:'Medium', status:'Draft', section_id:state.selectedSectionId, preconditions:'', estimate:'', refs:'', is_automated:0, steps:[] };
    if (id) c = (await api(`/cases/${id}`)).row;
    openModal(`<h2>${id ? 'Editar caso' : 'Novo caso'}</h2>
      <form id="cqaCaseForm" class="cqa-form-grid" data-id="${id || ''}" data-custom-fields="${escape(encodeURIComponent(JSON.stringify(c.custom_fields || {})))}">
        <label class="cqa-field full"><span>Titulo</span><input class="cqa-input" name="title" value="${escape(c.title)}" required></label>
        <label class="cqa-field"><span>Secao</span><select class="cqa-select" name="section_id">${state.sections.map(s => `<option value="${s.id}" ${Number(c.section_id) === Number(s.id) ? 'selected' : ''}>${escape(s.name)}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Tipo</span><select class="cqa-select" name="type">${['Functional','Regression','Smoke','Acceptance','API','Exploratory','Automation'].map(x => `<option ${c.type === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Prioridade</span><select class="cqa-select" name="priority">${['Critical','High','Medium','Low'].map(x => `<option ${c.priority === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Status</span><select class="cqa-select" name="status">${caseStatuses.map(x => `<option ${c.status === x ? 'selected' : ''}>${escape(x)}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Estimativa</span><input class="cqa-input" name="estimate" value="${escape(c.estimate || '')}"></label>
        <label class="cqa-field"><span>Refs</span><input class="cqa-input" name="refs" value="${escape(c.refs || '')}"></label>
        <label class="cqa-field"><span>Responsavel</span><select class="cqa-select" name="assigned_to">${optionUsers(c.assigned_to)}</select></label>
        <label class="cqa-field full"><span>Pre-condicoes</span><textarea class="cqa-textarea" name="preconditions">${escape(c.preconditions || '')}</textarea></label>
        <label class="cqa-field"><span>Automatizado</span><select class="cqa-select" name="is_automated"><option value="0">Nao</option><option value="1" ${c.is_automated ? 'selected' : ''}>Sim</option></select></label>
        <div class="full"><label class="cqa-field"><span>Passos</span></label>${stepsEditor(c.steps)}</div>
        ${customFieldsSection(settingsData, 'case', c.custom_fields || {})}
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showImportCasesForm() {
    if (!state.sections.length) await loadSuitesAndSections();
    const sample = 'Section;Title;Template;Type;Priority;Estimate;References;Automation ID;Preconditions;Steps;Expected Result;Status\\nLogin;Validar login valido;Test Case (Steps);Functional;High;5m;REQ-1;;Usuario ativo;Informar usuario e senha validos;Dashboard deve abrir;Approved';
    openModal(`<h2>Importar casos por CSV</h2>
      <div class="cqa-hint">
        <strong>Formato compativel com fluxo TestRail</strong>
        <p>Use ponto e virgula ou virgula. A coluna Section pode criar secoes automaticamente dentro da suite selecionada.</p>
      </div>
      <form id="cqaImportForm" class="cqa-form-grid">
        <label class="cqa-field"><span>Suite destino</span><select class="cqa-select" name="suite_id">${state.suites.map(s => `<option value="${s.id}" ${Number(s.id) === Number(state.selectedSuiteId) ? 'selected' : ''}>${escape(s.name)}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Secao padrao</span><select class="cqa-select" name="section_id">${state.sections.map(s => `<option value="${s.id}" ${Number(s.id) === Number(state.selectedSectionId) ? 'selected' : ''}>${escape(s.name)}</option>`).join('')}</select></label>
        <label class="cqa-field full"><span>CSV</span><textarea class="cqa-textarea" name="csv" style="min-height:220px" placeholder="${escape(sample)}"></textarea></label>
        <div class="full cqa-hint">
          <strong>Colunas aceitas</strong>
          <code>Section;Title;Template;Type;Priority;Estimate;References;Automation ID;Preconditions;Steps;Expected Result;Status</code>
        </div>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Importar casos</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showPlanForm(id) {
    const defaults = typeof id === 'object' ? id : {};
    const editId = typeof id === 'object' ? '' : id;
    const [milestones, settingsData] = await Promise.all([
      api(`/milestones?project_id=${state.activeProjectId}`),
      projectSettings()
    ]);
    let p = { name:'', description:'', milestone_id:defaults.milestone_id || '', configurations:['Chrome / QA','Edge / QA'] };
    if (editId) p = (await api(`/plans/${editId}`)).row;
    openModal(`<h2>${editId ? 'Editar plano' : 'Novo plano'}</h2>
      <form id="cqaPlanForm" class="cqa-form-grid" data-id="${editId || ''}" data-custom-fields="${escape(encodeURIComponent(JSON.stringify(p.custom_fields || {})))}">
        <label class="cqa-field"><span>Nome</span><input class="cqa-input" name="name" value="${escape(p.name || '')}" required></label>
        <label class="cqa-field"><span>Entrega</span><select class="cqa-select" name="milestone_id"><option value="">Nenhuma</option>${milestones.rows.map(m => `<option value="${m.id}" ${Number(p.milestone_id) === Number(m.id) ? 'selected' : ''}>${escape(m.name)}</option>`).join('')}</select></label>
        <label class="cqa-field full"><span>Descricao</span><textarea class="cqa-textarea" name="description">${escape(p.description || '')}</textarea></label>
        <label class="cqa-field full"><span>Configuracoes (uma por linha)</span><textarea class="cqa-textarea" name="configurations">${escape((p.configurations || []).join('\n'))}</textarea></label>
        ${customFieldsSection(settingsData, 'plan', p.custom_fields || {})}
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showRunForm(defaults = '') {
    const defaultPlanId = typeof defaults === 'object' ? (defaults.plan_id || '') : defaults;
    const defaultMilestoneId = typeof defaults === 'object' ? (defaults.milestone_id || '') : '';
    const editId = typeof defaults === 'object' ? (defaults.run_id || '') : '';
    const [plans, suites, cases, milestones, settingsData] = await Promise.all([
      api(`/plans?project_id=${state.activeProjectId}`),
      api(`/projects/${state.activeProjectId}/suites`),
      api(`/cases?project_id=${state.activeProjectId}`),
      api(`/milestones?project_id=${state.activeProjectId}`),
      projectSettings()
    ]);
    let r = { name:`Execucao ${new Date().toLocaleDateString('pt-BR')}`, plan_id:defaultPlanId, suite_id:'', milestone_id:defaultMilestoneId, config:'Chrome / QA', assigned_to:'', description:'' };
    if (editId) r = Object.assign(r, (await api(`/runs/${editId}`)).row || {});
    openModal(`<h2>${editId ? 'Editar execucao' : 'Nova execucao'}</h2>
      <div class="cqa-hint">
        <strong>Para que serve uma execucao?</strong>
        <p>A execucao transforma casos da biblioteca em testes do dia. Depois de salvar, abra a execucao para marcar Passed, Failed, Blocked, anexar evidencia e reportar defeito.</p>
      </div>
      <form id="cqaRunForm" class="cqa-form-grid" data-id="${editId || ''}" data-custom-fields="${escape(encodeURIComponent(JSON.stringify(r.custom_fields || {})))}">
        <label class="cqa-field"><span>Nome</span><input class="cqa-input" name="name" value="${escape(r.name || '')}" required></label>
        <label class="cqa-field"><span>Plano</span><select class="cqa-select" name="plan_id"><option value="">Execucao avulsa</option>${plans.rows.map(p => `<option value="${p.id}" ${Number(r.plan_id) === Number(p.id) ? 'selected' : ''}>${escape(p.name)}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Suite</span><select class="cqa-select" name="suite_id"><option value="">Todas</option>${suites.rows.map(s => `<option value="${s.id}" ${Number(r.suite_id) === Number(s.id) ? 'selected' : ''}>${escape(s.name)}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Entrega / Milestone</span><select class="cqa-select" name="milestone_id"><option value="">Nenhuma</option>${milestones.rows.map(m => `<option value="${m.id}" ${Number(r.milestone_id) === Number(m.id) ? 'selected' : ''}>${escape(m.name)}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Configuracao</span><input class="cqa-input" name="config" value="${escape(r.config || '')}"></label>
        <label class="cqa-field"><span>Responsavel</span><select class="cqa-select" name="assigned_to">${optionUsers(r.assigned_to)}</select></label>
        <label class="cqa-field full"><span>Descricao</span><textarea class="cqa-textarea" name="description">${escape(r.description || '')}</textarea></label>
        ${customFieldsSection(settingsData, 'run', r.custom_fields || {})}
        <div class="full"><label class="cqa-field"><span>Casos que vao para esta execucao</span></label>
          <div class="cqa-card pad" style="max-height:220px;overflow:auto">${editId ? '<div class="cqa-hint" style="margin:0">Edicao da run altera nome, plano, entrega, configuracao e responsavel. Para trocar a selecao de casos, crie uma nova run a partir da biblioteca.</div>' : (cases.rows.length ? cases.rows.map(c => `<label style="display:block;margin-bottom:6px"><input type="checkbox" name="case_id" value="${c.id}" checked> C${c.id} - ${escape(c.title)}</label>`).join('') : '<div class="cqa-empty">Nenhum caso disponivel. Feche este modal e crie/importe casos no Repositorio de Casos.</div>')}</div>
        </div>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">${editId ? 'Salvar execucao' : 'Criar execucao'}</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showFlowForm(defaultMilestoneId = '') {
    const [cases, milestones] = await Promise.all([
      api(`/cases?project_id=${state.activeProjectId}`),
      api(`/milestones?project_id=${state.activeProjectId}`)
    ]);
    const today = new Date().toISOString().slice(0, 10);
    openModal(`<h2>Criar fluxo completo de teste</h2>
      <div class="cqa-hint">
        <strong>Esse assistente cria a estrutura inteira</strong>
        <p>Ele monta Entrega/Milestone, Test Plan e Test Run vinculados entre si. Depois voce cai direto na run para executar os casos.</p>
      </div>
      <form id="cqaFlowForm" class="cqa-form-grid">
        <label class="cqa-field"><span>Entrega existente</span><select class="cqa-select" name="existing_milestone_id"><option value="">Criar nova entrega</option>${(milestones.rows || []).map(m => `<option value="${m.id}" ${Number(defaultMilestoneId) === Number(m.id) ? 'selected' : ''}>${escape(m.name)}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Nome da entrega</span><input class="cqa-input" name="milestone_name" value="Release ${today}" required></label>
        <label class="cqa-field"><span>Inicio</span><input class="cqa-input" type="date" name="start_on" value="${today}"></label>
        <label class="cqa-field"><span>Fim</span><input class="cqa-input" type="date" name="due_on"></label>
        <label class="cqa-field full"><span>Descricao da entrega</span><textarea class="cqa-textarea" name="milestone_description">Entrega criada pelo fluxo completo do Central QA.</textarea></label>
        <label class="cqa-field"><span>Nome do plano</span><input class="cqa-input" name="plan_name" value="Plano de Regressao ${today}" required></label>
        <label class="cqa-field"><span>Nome da run</span><input class="cqa-input" name="run_name" value="Run de Validacao ${today}" required></label>
        <label class="cqa-field"><span>Configuracao</span><input class="cqa-input" name="configuration" value="Chrome / QA"></label>
        <label class="cqa-field"><span>Responsavel</span><select class="cqa-select" name="assigned_to">${optionUsers('')}</select></label>
        <label class="cqa-field full"><span>Configuracoes do plano (uma por linha)</span><textarea class="cqa-textarea" name="configurations">Chrome / QA
Edge / QA
Mobile / QA</textarea></label>
        <div class="full"><label class="cqa-field"><span>Casos da run</span></label>
          <div class="cqa-card pad cqa-case-picker">${(cases.rows || []).length ? cases.rows.map(c => `<label><input type="checkbox" name="case_id" value="${c.id}" checked> <strong>C-${String(c.id).padStart(3, '0')}</strong> ${escape(c.title)} <span>${escape(c.section_name || '')}</span></label>`).join('') : '<div class="cqa-empty">Nenhum caso disponível. Crie os casos primeiro em Suítes e casos.</div>'}</div>
        </div>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Criar e abrir run</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showResultForm(runCaseId) {
    const [tests, settingsData] = await Promise.all([
      api(`/runs/${state.activeRunId}/tests`),
      projectSettings()
    ]);
    state.runTests = tests.rows || [];
    const t = tests.rows.find(row => Number(row.id) === Number(runCaseId));
    if (!t) return;
    const index = tests.rows.findIndex(row => Number(row.id) === Number(runCaseId));
    const steps = (t.snapshot && t.snapshot.steps) || [];
    const resultStatuses = configuredList(settingsData, 'result_statuses', ['Passed','Failed','Blocked','Skipped','Retest']).filter(status => status !== 'Untested');
    openModal(`<h2>Executar C${t.case_id}</h2>
      <div class="cqa-run-counter">Caso ${index + 1} de ${tests.rows.length}</div>
      <div class="cqa-card pad" style="margin-bottom:12px">
        <strong>${escape(t.title)}</strong>
        <p>${escape(t.snapshot.preconditions || '')}</p>
        <table class="cqa-table"><thead><tr><th>Acao</th><th>Resultado esperado</th></tr></thead><tbody>${steps.map(s => `<tr><td>${escape(s.action)}</td><td>${escape(s.expected_result)}</td></tr>`).join('')}</tbody></table>
      </div>
      <form id="cqaResultForm" class="cqa-form-grid" data-id="${runCaseId}" data-index="${index}" data-custom-fields="%7B%7D">
        <input type="hidden" name="status" value="">
        <div class="cqa-field full"><span>Selecionar status *</span><div class="cqa-status-buttons">
          ${resultStatuses.map(status => `<button class="cqa-status-btn ${String(status).toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}" type="button" data-action="pick-result-status" data-status="${escape(status)}">${escape(status)}</button>`).join('')}
        </div></div>
        <label class="cqa-field"><span>Tempo gasto</span><input class="cqa-input" name="elapsed" placeholder="ex: 7m"></label>
        <label class="cqa-field full"><span>Comentario</span><textarea class="cqa-textarea" name="comment" placeholder="Obrigatorio para Failed, Blocked ou Retest"></textarea></label>
        <label class="cqa-field"><span>Defeito / link externo</span><input class="cqa-input" name="defects" placeholder="JIRA-123 ou URL"></label>
        <label class="cqa-field"><span>Titulo do defeito</span><input class="cqa-input" name="defect_title" placeholder="Criar bug interno se falhar"></label>
        <label class="cqa-field full"><span>Upload de evidencia</span><input class="cqa-input" type="file" name="evidence_file" accept=".jpg,.jpeg,.png,.gif,.pdf,.zip"></label>
        <div class="full" id="cqaEvidencePreview"></div>
        <label class="cqa-field full"><span>Link externo de evidencia (opcional)</span><input class="cqa-input" name="evidence_link" placeholder="https://..."></label>
        ${customFieldsSection(settingsData, 'result', {})}
        <div class="full cqa-split-actions">
          <button class="cqa-ghost" type="button" data-action="prev-test" ${index <= 0 ? 'disabled' : ''}>Anterior</button>
          <button class="cqa-primary" type="submit" data-submit-mode="next">Salvar e ir para o proximo</button>
          <button class="cqa-ghost" type="submit" data-submit-mode="close">Salvar e fechar</button>
          <button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button>
          <button class="cqa-ghost" type="button" data-action="next-test" ${index >= tests.rows.length - 1 ? 'disabled' : ''}>Proximo</button>
        </div>
      </form>`);
  }

  async function renderCaseDetail(caseId) {
    const data = await api(`/cases/${caseId}/detail`);
    const c = data.row;
    syncProjectFromEntity(c);
    const settingsData = await projectSettings();
    content.innerHTML = `
      ${breadcrumb(['Repositorio de Casos', c.section_name || 'Secao', `C${c.id}`])}
      <div class="cqa-toolbar">
        <div><h2>${escape(c.title)}</h2><p>${escape(c.refs || 'Sem referencia')} - ${escape(c.section_name || '')}</p></div>
        <div class="cqa-split-actions">
          ${reviewButtons(c)}
          ${buttonIf('edit', `<button class="cqa-ghost" data-action="edit-case" data-id="${c.id}">Editar</button><button class="cqa-ghost" data-action="clone-case" data-id="${c.id}">Clonar</button><button class="cqa-danger" data-action="delete-case" data-id="${c.id}">Excluir</button>`)}
          <button class="cqa-ghost" data-action="show-audit" data-type="case" data-id="${c.id}">Historico</button>
          <button class="cqa-ghost" data-action="back-cases">Voltar</button>
        </div>
      </div>
      <section class="cqa-grid cols-4">
        <article class="cqa-card cqa-kpi"><strong>${statusBadge(c.status)}</strong><span>Status</span></article>
        <article class="cqa-card cqa-kpi"><strong>${escape(c.priority)}</strong><span>Prioridade</span></article>
        <article class="cqa-card cqa-kpi"><strong>${escape(c.type)}</strong><span>Tipo</span></article>
        <article class="cqa-card cqa-kpi"><strong>${c.is_automated ? 'Sim' : 'Nao'}</strong><span>Automatizado</span></article>
      </section>
      <section class="cqa-grid cols-2" style="margin-top:14px">
        <article class="cqa-card pad"><h2>Informacoes</h2>
          <dl class="cqa-dl"><dt>Secao</dt><dd>${escape(c.section_name || '-')}</dd><dt>Responsavel</dt><dd>${escape(userName(c.assigned_to))}</dd><dt>Estimativa</dt><dd>${escape(c.estimate || '-')}</dd><dt>Refs</dt><dd>${escape(c.refs || '-')}</dd>${customValuesDetails(settingsData, 'case', c.custom_fields || {})}</dl>
          <h3>Pre-condicoes</h3><p>${escape(c.preconditions || 'Nao informado.')}</p>
        </article>
        <article class="cqa-card pad"><h2>Passos</h2>${stepsTable(c.steps || [])}</article>
      </section>
      <section class="cqa-grid cols-2" style="margin-top:14px">
        <article class="cqa-card pad"><h2>Historico de resultados</h2>${caseResultsTable(c.results || [])}</article>
        <article class="cqa-card pad"><h2>Defeitos vinculados</h2>${caseDefectsTable(c.defects || [])}</article>
      </section>`;
  }

  function reviewButtons(c) {
    if (!can('execute') && !can('edit')) return '';
    if (c.status === 'Draft' || c.status === 'Needs Update') return `<button class="cqa-primary" data-action="review-case" data-review="submit" data-id="${c.id}">Enviar para revisao</button>`;
    if (can('close') && c.status === 'Review') return `<button class="cqa-primary" data-action="review-case" data-review="approve" data-id="${c.id}">Aprovar</button><button class="cqa-ghost" data-action="review-case" data-review="reject" data-id="${c.id}">Solicitar ajuste</button>`;
    if (can('close') && c.status === 'Approved') return `<button class="cqa-ghost" data-action="review-case" data-review="obsolete" data-id="${c.id}">Tornar obsoleto</button>`;
    return '';
  }

  function stepsTable(rows) {
    if (!rows.length) return emptyState('Sem passos.', 'Edite o caso para adicionar passos estruturados.');
    return `<table class="cqa-table"><thead><tr><th>#</th><th>Acao</th><th>Resultado esperado</th></tr></thead><tbody>${rows.map((s, i) => `<tr><td>${i + 1}</td><td>${escape(s.action || '')}</td><td>${escape(s.expected_result || '')}</td></tr>`).join('')}</tbody></table>`;
  }

  function caseResultsTable(rows) {
    if (!rows.length) return emptyState('Sem execucoes.', 'Quando este caso entrar em uma run, o historico aparece aqui.');
    return `<table class="cqa-table"><thead><tr><th>Execucao</th><th>Data</th><th>Status</th><th>Responsavel</th><th>Comentario</th><th>Defeito</th></tr></thead><tbody>${rows.map(r => `<tr><td>${escape(r.run_name || '-')}</td><td>${moneyDate(r.created_at)}</td><td>${statusBadge(r.status)}</td><td>${escape(r.user_name || '-')}</td><td>${escape(r.comment || '-')}</td><td>${escape(r.defects || '-')}</td></tr>`).join('')}</tbody></table>`;
  }

  function caseDefectsTable(rows) {
    if (!rows.length) return emptyState('Sem defeitos.', 'Defeitos abertos a partir de falhas deste caso aparecem aqui.');
    return `<table class="cqa-table"><thead><tr><th>ID</th><th>Titulo</th><th>Status</th><th>Severidade</th><th>Responsavel</th><th>Criado em</th></tr></thead><tbody>${rows.map(d => `<tr><td>D${d.id}</td><td>${escape(d.title)}</td><td>${statusBadge(d.status)}</td><td>${escape(d.severity)}</td><td>${escape(d.assigned_name || '-')}</td><td>${moneyDate(d.created_at)}</td></tr>`).join('')}</tbody></table>`;
  }

  function showAutomationForm() {
    openModal(`<h2>Importar resultado de automacao</h2>
      <div class="cqa-hint"><strong>Arquivos aceitos</strong><p>XML JUnit, JSON Playwright ou JSON Cypress. O Central QA tenta encontrar o caso pelo titulo dentro desta execucao.</p></div>
      <form id="cqaAutomationForm" class="cqa-form-grid">
        <label class="cqa-field full"><span>Arquivo</span><input class="cqa-input" type="file" name="file" accept=".xml,.json" required></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Importar resultados</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showDefectForm(id) {
    const settingsData = await projectSettings();
    let d = { title:'', description:'', status:'Open', severity:'Medium', priority:'Medium', external_system:'Manual', external_id:'', external_url:'', assigned_to:'' };
    if (id) {
      const data = await api(`/defects?project_id=${state.activeProjectId || ''}`);
      d = (data.rows || []).find(item => Number(item.id) === Number(id)) || d;
    }
    openModal(`<h2>${id ? 'Editar defeito' : 'Novo defeito'}</h2>
      <form id="cqaDefectForm" class="cqa-form-grid" data-id="${id || ''}" data-custom-fields="${escape(encodeURIComponent(JSON.stringify(d.custom_fields || {})))}">
        <label class="cqa-field full"><span>Titulo</span><input class="cqa-input" name="title" value="${escape(d.title || '')}" required></label>
        <label class="cqa-field"><span>Status</span><select class="cqa-select" name="status">${['Open','In Progress','Blocked','Closed','Cancelled'].map(x => `<option ${d.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Severidade</span><select class="cqa-select" name="severity">${['Critical','High','Medium','Low'].map(x => `<option ${d.severity === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Prioridade</span><select class="cqa-select" name="priority">${['Critical','High','Medium','Low'].map(x => `<option ${d.priority === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Responsavel</span><select class="cqa-select" name="assigned_to">${optionUsers(d.assigned_to)}</select></label>
        <label class="cqa-field"><span>Sistema externo</span><input class="cqa-input" name="external_system" value="${escape(d.external_system || 'Manual')}"></label>
        <label class="cqa-field"><span>ID externo</span><input class="cqa-input" name="external_id" value="${escape(d.external_id || '')}"></label>
        <label class="cqa-field full"><span>URL externa</span><input class="cqa-input" name="external_url" value="${escape(d.external_url || '')}"></label>
        <label class="cqa-field full"><span>Descricao</span><textarea class="cqa-textarea" name="description">${escape(d.description || '')}</textarea></label>
        ${customFieldsSection(settingsData, 'defect', d.custom_fields || {})}
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showAuditModal(type, id) {
    const data = await api(`/audit?entity_type=${encodeURIComponent(type)}&entity_id=${encodeURIComponent(id)}`);
    openModal(`<h2>Historico de alteracoes</h2>
      ${data.rows.length ? `<table class="cqa-table"><thead><tr><th>Data</th><th>Campo</th><th>Valor anterior</th><th>Novo valor</th><th>Usuario</th></tr></thead><tbody>${data.rows.map(a => `<tr><td>${escape(moneyDate(a.changed_at))}</td><td>${escape(a.field)}</td><td>${escape(a.old_value || '')}</td><td>${escape(a.new_value || '')}</td><td>${escape(a.user_name || '-')}</td></tr>`).join('')}</tbody></table>` : emptyState('Sem historico.', 'Este item ainda nao possui alteracoes registradas.')}
      <div class="cqa-split-actions" style="margin-top:12px"><button class="cqa-primary" type="button" data-action="close-modal">Fechar</button></div>`);
  }

  async function reviewCase(caseId, action) {
    let comment = '';
    if (action === 'reject') {
      comment = prompt('Informe o motivo do ajuste:') || '';
      if (!comment.trim()) return notify('Comentario obrigatorio para solicitar ajuste.');
    }
    await api(`/cases/${caseId}/review`, { method:'POST', body:{ action, comment } });
    notify('Status de revisao atualizado.');
    state.activeCaseId = Number(caseId);
    return route('cases', { keepCase:true });
  }

  async function showMilestoneForm(id) {
    let m = { name:'', description:'', start_on:'', due_on:'', is_completed:0 };
    if (id) {
      const data = await api(`/milestones?project_id=${state.activeProjectId}`);
      m = (data.rows || []).find(item => Number(item.id) === Number(id)) || m;
    }
    openModal(`<h2>${id ? 'Editar entrega' : 'Nova entrega'}</h2>
      <form id="cqaMilestoneForm" class="cqa-form-grid" data-id="${id || ''}">
        <label class="cqa-field"><span>Nome</span><input class="cqa-input" name="name" value="${escape(m.name || '')}" required></label>
        <label class="cqa-field"><span>Inicio</span><input class="cqa-input" type="date" name="start_on" value="${escape(m.start_on || '')}"></label>
        <label class="cqa-field"><span>Fim</span><input class="cqa-input" type="date" name="due_on" value="${escape(m.due_on || '')}"></label>
        <label class="cqa-field"><span>Status</span><select class="cqa-select" name="is_completed"><option value="0">Aberta</option><option value="1" ${m.is_completed ? 'selected' : ''}>Concluida</option></select></label>
        <label class="cqa-field full"><span>Descricao</span><textarea class="cqa-textarea" name="description">${escape(m.description || '')}</textarea></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
        </form>`);
  }

  async function showReleaseDecisionForm(id) {
    const data = await api(`/milestones/${id}/detail`);
    const latest = data.latestDecision || {};
    openModal(`<h2>Decisão de liberação</h2>
      <p>Registre o go/no-go de <strong>${escape(data.milestone.name)}</strong>. O quality gate atual está em ${data.gate.score}%.</p>
      <div class="cqa-release-modal-gate ${String(data.gate.status || '').toLowerCase().replace(/\s+/g, '-')}">
        <strong>${escape(releaseGateLabel(data.gate.status))}</strong>
        <span>${data.gate.passed} de ${data.gate.total} critérios atendidos</span>
      </div>
      <form id="cqaReleaseDecisionForm" class="cqa-form-grid" data-id="${id}">
        <label class="cqa-field full"><span>Decisão</span><select class="cqa-select" name="decision" required>
          <option value="Approved" ${latest.decision === 'Approved' ? 'selected' : ''}>Aprovar</option>
          <option value="Approved with restrictions" ${latest.decision === 'Approved with restrictions' ? 'selected' : ''}>Aprovar com restrições</option>
          <option value="Blocked" ${latest.decision === 'Blocked' ? 'selected' : ''}>Bloquear liberação</option>
          <option value="Pending" ${latest.decision === 'Pending' ? 'selected' : ''}>Manter pendente</option>
        </select></label>
        <label class="cqa-field full"><span>Justificativa</span><textarea class="cqa-textarea" name="rationale" placeholder="Por que esta decisão foi tomada?">${escape(latest.rationale || '')}</textarea></label>
        <label class="cqa-field full"><span>Condições e plano de ação</span><textarea class="cqa-textarea" name="conditions" placeholder="Pendências aceitas, responsáveis, rollback ou validações pós-release">${escape(latest.conditions || '')}</textarea></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Registrar decisão</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showUserForm(id) {
    const u = id ? state.users.find(item => Number(item.id) === Number(id)) || {} : {};
    openModal(`<h2>${id ? 'Editar usuario' : 'Novo usuario'}</h2>
      <form id="cqaUserForm" class="cqa-form-grid" data-id="${id || ''}">
        <label class="cqa-field"><span>Nome</span><input class="cqa-input" name="name" value="${escape(u.name || '')}" required></label>
        <label class="cqa-field"><span>E-mail</span><input class="cqa-input" name="email" value="${escape(u.email || '')}"></label>
        <label class="cqa-field"><span>Papel</span><select class="cqa-select" name="role">${['Admin','Lead','Tester','Viewer'].map(role => `<option ${u.role === role ? 'selected' : ''}>${role}</option>`).join('')}</select></label>
        <label class="cqa-field"><span>Avatar</span><input class="cqa-input" name="avatar" value="${escape(u.avatar || '')}" maxlength="2"></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  function showFieldForm() {
    openModal(`<h2>Novo campo customizado</h2>
      <form id="cqaFieldForm" class="cqa-form-grid">
        <label class="cqa-field"><span>Entidade</span><select class="cqa-select" name="entity_type"><option>case</option><option>result</option><option>run</option><option>plan</option><option>defect</option></select></label>
        <label class="cqa-field"><span>Label</span><input class="cqa-input" name="label" required></label>
        <label class="cqa-field"><span>Tipo</span><select class="cqa-select" name="type"><option>text</option><option>textarea</option><option>dropdown</option><option>checkbox</option><option>date</option><option>url</option><option>user</option></select></label>
        <label class="cqa-field"><span>Obrigatorio</span><select class="cqa-select" name="is_required"><option value="0">Nao</option><option value="1">Sim</option></select></label>
        <label class="cqa-field full"><span>Opcoes (uma por linha)</span><textarea class="cqa-textarea" name="options"></textarea></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  function showConfigForm() {
    openModal(`<h2>Nova configuracao</h2>
      <form id="cqaConfigForm" class="cqa-form-grid">
        <label class="cqa-field"><span>Grupo</span><input class="cqa-input" name="group_name" placeholder="Browser, Ambiente, OS" required></label>
        <label class="cqa-field"><span>Nome</span><input class="cqa-input" name="name" placeholder="Chrome, QA, Windows" required></label>
        <div class="full cqa-split-actions"><button class="cqa-primary" type="submit">Salvar</button><button class="cqa-ghost" type="button" data-action="close-modal">Cancelar</button></div>
      </form>`);
  }

  async function showGuidedMode() {
    const [dashboard, milestones, plans, runs] = await Promise.all([
      api(`/dashboard?project_id=${state.activeProjectId || ''}`),
      state.activeProjectId ? api(`/milestones?project_id=${state.activeProjectId}`) : Promise.resolve({ rows:[] }),
      state.activeProjectId ? api(`/plans?project_id=${state.activeProjectId}`) : Promise.resolve({ rows:[] }),
      state.activeProjectId ? api(`/projects/${state.activeProjectId}/runs`) : Promise.resolve({ rows:[] })
    ]);
    const cards = dashboard.cards || {};
    const context = { milestones:milestones.rows || [], plans:plans.rows || [], runs:runs.rows || [] };
    const intelligence = dashboard.intelligence || {};
    const intelMetrics = intelligence.metrics || {};
    const intelRecs = intelligence.recommendations || [];
    const next = nextAction(cards, context);
    const attr = next.view ? `data-view-to="${next.view}"` : `data-action="${next.action}"${next.id ? ` data-id="${next.id}"` : ''}`;
    openModal(`<h2>Modo guiado Central QA</h2>
      <div class="cqa-guide-intel">
        <div><span class="cqa-kicker">Saude</span><strong>${Number(intelligence.score || 0)}/100</strong><small>${escape(intelligence.level || 'Em analise')} - ${escape(intelligence.stage || 'Diagnostico')}</small></div>
        <div><span class="cqa-kicker">Execucao</span><strong>${Number(intelMetrics.executionProgress || 0)}%</strong><small>${Number(intelMetrics.failed || 0)} failed, ${Number(intelMetrics.blocked || 0)} blocked, ${Number(intelMetrics.bugsOpen || 0)} bug(s)</small></div>
        <div><span class="cqa-kicker">Prioridade</span><strong>${escape((intelRecs[0] || {}).priority || 'P1')}</strong><small>${escape((intelRecs[0] || {}).title || next.label)}</small></div>
      </div>
      <div class="cqa-next-action" style="margin-bottom:12px">
        <div>
          <span class="cqa-kicker">Faca agora</span>
          <strong>${escape(next.label)}</strong>
          <p>${escape(next.text)}</p>
        </div>
        <button class="cqa-primary" type="button" ${attr}>${escape(next.primary)}</button>
      </div>
      <div class="cqa-guide-steps">
        <article class="${activeProject() ? 'is-done' : ''}"><span>1</span><strong>Projeto</strong><p>Cadastro do produto/sistema. Tudo nasce aqui.</p></article>
        <article class="${Number(cards.totalCases || 0) ? 'is-done' : ''}"><span>2</span><strong>Casos</strong><p>Biblioteca reutilizavel do que precisa ser testado.</p></article>
        <article class="${context.milestones.length ? 'is-done' : ''}"><span>3</span><strong>Milestone</strong><p>Sprint, release ou pacote da entrega.</p></article>
        <article class="${context.plans.length ? 'is-done' : ''}"><span>4</span><strong>Plano</strong><p>Estrategia de validacao por ambiente/configuracao.</p></article>
        <article class="${context.runs.length ? 'is-done' : ''}"><span>5</span><strong>Run</strong><p>Execucao real: status, comentario, evidencia e defeito.</p></article>
      </div>
      <div class="cqa-hint" style="margin-top:12px">
        <strong>Regra simples</strong>
        <p>Milestone diz qual entrega. Plano diz qual estrategia. Run e onde voce executa os casos de verdade.</p>
      </div>
      <div class="cqa-split-actions" style="margin-top:12px">
        ${buttonIf('create', '<button class="cqa-ghost" type="button" data-action="new-flow">Criar tudo automaticamente</button>')}
        <button class="cqa-ghost" type="button" data-action="close-modal">Fechar</button>
      </div>`);
  }

  function collectSteps(form) {
    const actions = Array.from(form.querySelectorAll('[name="step_action"]'));
    const expected = Array.from(form.querySelectorAll('[name="step_expected"]'));
    return actions.map((input, i) => ({ action:input.value, expected_result:expected[i] ? expected[i].value : '' })).filter(s => s.action || s.expected_result);
  }

  function selectedCaseIds() {
    return Array.from(document.querySelectorAll('.cqa-case-check:checked')).map(input => Number(input.value)).filter(Boolean);
  }

  function updateBulkBar() {
    const ids = selectedCaseIds();
    const bar = document.getElementById('cqaBulkBar');
    const count = document.getElementById('cqaBulkCount');
    if (bar) bar.hidden = ids.length === 0;
    if (count) count.textContent = ids.length;
  }

  async function applyCaseFilters() {
    const query = new URLSearchParams({ project_id:state.activeProjectId });
    if (state.selectedSectionId) query.set('section_id', state.selectedSectionId);
    const q = document.getElementById('cqaCaseSearch')?.value;
    const status = document.getElementById('cqaCaseStatus')?.value;
    const priority = document.getElementById('cqaCasePriority')?.value;
    const type = document.getElementById('cqaCaseType')?.value;
    if (q) query.set('q', q);
    if (status) query.set('status', status);
    if (priority) query.set('priority', priority);
    if (type) query.set('type', type);
    const data = await api(`/cases?${query}`);
    const card = document.querySelector('.cqa-case-layout article.cqa-card');
    if (card) {
      const header = card.querySelector('.cqa-card-header');
      card.innerHTML = '';
      card.appendChild(header);
      card.insertAdjacentHTML('beforeend', caseTable(data.rows));
      initSortables();
    }
  }

  async function handleSubmit(event) {
    const form = event.target;
    if (!form || !form.id || !form.id.startsWith('cqa')) return;
    event.preventDefault();
    try {
      if (form.id === 'cqaProjectForm') {
        const id = form.dataset.id;
        const body = Object.fromEntries(new FormData(form).entries());
        const result = await api(id ? `/projects/${id}` : '/projects', { method:id ? 'PUT' : 'POST', body });
        await loadBootstrap();
        if (!id && result.id) {
          state.activeProjectId = Number(result.id);
          localStorage.setItem('centralqa_active_project', String(result.id));
          renderProjectPicker();
        }
        closeModal(); notify('Projeto salvo.'); return route('projects');
      }
      if (form.id === 'cqaProjectSearchForm') {
        state.projectSearch = String(formValue(form, 'q') || '').trim();
        state.projectPage = 1;
        return route('projects');
      }
      if (form.id === 'cqaProjectArchiveForm') {
        await api(`/projects/${form.dataset.id}`, { method:'DELETE' });
        await loadBootstrap();
        closeModal();
        notify('Projeto arquivado e dados preservados.');
        state.projectFilter = 'archived';
        state.projectPage = 1;
        return route('projects');
      }
      if (form.id === 'cqaProjectDeleteForm') {
        const body = Object.fromEntries(new FormData(form).entries());
        const expected = form.querySelector('[name="confirm_name"]')?.dataset.expected || '';
        if (body.confirm_name !== expected) throw new Error('Digite o nome exato do projeto para confirmar.');
        await api(`/projects/${form.dataset.id}?hard=1`, { method:'DELETE', body });
        await loadBootstrap();
        closeModal();
        notify('Projeto excluido definitivamente.');
        state.projectPage = 1;
        return route('projects');
      }
      if (form.id === 'cqaProjectMemberForm') {
        const projectId = form.dataset.project;
        await api(`/projects/${projectId}/members`, { method:'POST', body:Object.fromEntries(new FormData(form).entries()) });
        notify('Acesso ao projeto atualizado.');
        return showProjectMembers(projectId);
      }
      if (form.id === 'cqaSuiteForm') {
        const id = form.dataset.id;
        await api(id ? `/suites/${id}` : `/projects/${state.activeProjectId}/suites`, { method:id ? 'PUT' : 'POST', body:Object.fromEntries(new FormData(form).entries()) });
        if (!id) state.selectedSuiteId = null;
        closeModal(); notify(id ? 'Suite atualizada.' : 'Suite criada.'); return route('cases');
      }
      if (form.id === 'cqaSectionForm') {
        const id = form.dataset.id;
        await api(id ? `/sections/${id}` : `/suites/${state.selectedSuiteId}/sections`, { method:id ? 'PUT' : 'POST', body:Object.fromEntries(new FormData(form).entries()) });
        closeModal(); notify(id ? 'Secao atualizada.' : 'Secao criada.'); return route('cases');
      }
      if (form.id === 'cqaCaseForm') {
        const id = form.dataset.id;
        const body = Object.fromEntries(new FormData(form).entries());
        body.is_automated = body.is_automated === '1';
        body.steps = collectSteps(form);
        body.custom_fields = collectCustomFields(form);
        await api(id ? `/cases/${id}` : '/cases', { method:id ? 'PUT' : 'POST', body });
        closeModal(); notify('Caso salvo.'); return route('cases');
      }
      if (form.id === 'cqaImportForm') {
        const body = Object.fromEntries(new FormData(form).entries());
        body.project_id = state.activeProjectId;
        const result = await api('/cases/import', { method:'POST', body });
        closeModal(); notify(`${result.imported || 0} caso(s) importado(s).`); return route('cases');
      }
      if (form.id === 'cqaPlanForm') {
        const id = form.dataset.id;
        const body = Object.fromEntries(new FormData(form).entries());
        body.project_id = state.activeProjectId;
        body.configurations = String(body.configurations || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
        body.custom_fields = collectCustomFields(form);
        await api(id ? `/plans/${id}` : '/plans', { method:id ? 'PUT' : 'POST', body });
        closeModal(); notify('Plano salvo.'); return route('plans', { keepPlan:!!state.activePlanId });
      }
      if (form.id === 'cqaRunForm') {
        const id = form.dataset.id;
        const data = new FormData(form);
        const body = Object.fromEntries(data.entries());
        body.project_id = state.activeProjectId;
        body.case_ids = data.getAll('case_id').map(Number);
        body.custom_fields = collectCustomFields(form);
        if (!id && !body.case_ids.length) throw new Error('Selecione pelo menos um caso para criar a execucao.');
        await api(id ? `/runs/${id}` : '/runs', { method:id ? 'PUT' : 'POST', body });
        closeModal(); notify(id ? 'Execucao atualizada.' : 'Execucao criada.');
        if (id) { state.activeRunId = Number(id); return route('runs', { keepRun:true }); }
        return route('runs');
      }
      if (form.id === 'cqaFlowForm') {
        const data = new FormData(form);
        const values = Object.fromEntries(data.entries());
        const caseIds = data.getAll('case_id').map(Number).filter(Boolean);
        if (!caseIds.length) throw new Error('Crie ou selecione pelo menos um caso antes de montar o fluxo completo.');
        let milestoneId = values.existing_milestone_id;
        if (!milestoneId) {
          const milestone = await api('/milestones', { method:'POST', body:{
            project_id:state.activeProjectId,
            name:values.milestone_name,
            description:values.milestone_description || '',
            start_on:values.start_on || '',
            due_on:values.due_on || ''
          }});
          milestoneId = milestone.id;
        }
        const plan = await api('/plans', { method:'POST', body:{
          project_id:state.activeProjectId,
          milestone_id:milestoneId,
          name:values.plan_name,
          description:`Plano criado para a entrega ${values.milestone_name || milestoneId}.`,
          configurations:String(values.configurations || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean)
        }});
        const run = await api('/runs', { method:'POST', body:{
          project_id:state.activeProjectId,
          plan_id:plan.id,
          milestone_id:milestoneId,
          name:values.run_name,
          description:'Run criada pelo fluxo completo do Central QA.',
          config:values.configuration || '',
          assigned_to:values.assigned_to || null,
          case_ids:caseIds
        }});
        closeModal();
        notify('Fluxo completo criado. Abrindo execucao.');
        state.activeRunId = run.id;
        state.runMilestoneFilter = milestoneId;
        return route('runs', { keepRun:true });
      }
      if (form.id === 'cqaResultForm') {
        const data = new FormData(form);
        const file = data.get('evidence_file');
        const body = Object.fromEntries(data.entries());
        delete body.evidence_file;
        const attachment = body.evidence_link ? [{ name:body.evidence_link, type:'link', url:body.evidence_link }] : [];
        body.attachments = attachment;
        body.evidence_url = body.evidence_link || '';
        body.custom_fields = collectCustomFields(form);
        if (!body.status) throw new Error('Selecione um status para salvar o resultado.');
        const result = await api(`/tests/${form.dataset.id}/results`, { method:'POST', body });
        if (file && file.name) {
          const upload = new FormData();
          upload.append('file', file);
          await api(`/results/${result.id}/evidence/upload`, { method:'POST', body:upload });
        }
        notify('Resultado registrado.');
        const mode = event.submitter && event.submitter.dataset.submitMode;
        const nextIndex = Number(form.dataset.index || 0) + 1;
        if (mode === 'next' && state.runTests[nextIndex]) return showResultForm(state.runTests[nextIndex].id);
        closeModal(); return route('runs', { keepRun:true });
      }
      if (form.id === 'cqaAutomationForm') {
        const data = new FormData(form);
        const result = await api(`/runs/${state.activeRunId}/automation/upload`, { method:'POST', body:data });
        closeModal(); notify(`${(result.imported || []).length} resultado(s) importado(s).`); return route('runs', { keepRun:true });
      }
      if (form.id === 'cqaDefectForm') {
        const id = form.dataset.id;
        const body = Object.fromEntries(new FormData(form).entries());
        body.project_id = state.activeProjectId;
        body.custom_fields = collectCustomFields(form);
        await api(id ? `/defects/${id}` : '/defects', { method:id ? 'PUT' : 'POST', body });
        closeModal(); notify('Defeito salvo.'); return route('defects');
      }
      if (form.id === 'cqaMilestoneForm') {
        const id = form.dataset.id;
        const body = Object.fromEntries(new FormData(form).entries());
        body.project_id = state.activeProjectId;
        body.is_completed = body.is_completed === '1';
        await api(id ? `/milestones/${id}` : '/milestones', { method:id ? 'PUT' : 'POST', body });
        closeModal(); notify('Entrega salva.');
        if (id) { state.activeMilestoneId = Number(id); return route('milestones', { keepMilestone:true }); }
        return route('milestones');
      }
      if (form.id === 'cqaReleaseDecisionForm') {
        const id = form.dataset.id;
        await api(`/milestones/${id}/decision`, { method:'POST', body:Object.fromEntries(new FormData(form).entries()) });
        closeModal();
        notify('Decisão de liberação registrada.');
        state.activeMilestoneId = Number(id);
        return route('milestones', { keepMilestone:true });
      }
      if (form.id === 'cqaUserForm') {
        const id = form.dataset.id;
        await api(id ? `/users/${id}` : '/users', { method:id ? 'PUT' : 'POST', body:Object.fromEntries(new FormData(form).entries()) });
        await loadBootstrap();
        closeModal(); notify('Usuario salvo.'); return route('users');
      }
      if (form.id === 'cqaFieldForm') {
        const body = Object.fromEntries(new FormData(form).entries());
        body.project_id = state.activeProjectId;
        body.is_required = body.is_required === '1';
        body.options = String(body.options || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
        await api('/settings/custom-fields', { method:'POST', body });
        closeModal(); notify('Campo criado.'); return route('settings');
      }
      if (form.id === 'cqaConfigForm') {
        const body = Object.fromEntries(new FormData(form).entries());
        body.project_id = state.activeProjectId;
        await api('/settings/configurations', { method:'POST', body });
        closeModal(); notify('Configuracao criada.'); return route('settings');
      }
      if (form.id === 'cqaSettingsForm') {
        const body = Object.fromEntries(new FormData(form).entries());
        body.result_statuses = String(body.result_statuses || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
        body.case_statuses = String(body.case_statuses || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
        await api('/settings', { method:'POST', body });
        notify('Configuracoes salvas.'); return route('settings');
      }
    } catch (err) {
      notify(err.message);
    }
  }

  async function handleClick(event) {
    const target = event.target.closest('[data-view], [data-view-to], [data-action]');
    if (!target) return;
    const view = target.dataset.view || target.dataset.viewTo;
    if (view) return route(view);
    const action = target.dataset.action;
    try {
      if (action === 'close-modal') return closeModal();
      if (action === 'guided-mode') return showGuidedMode();
      if (action === 'ask-ai-dashboard') {
        const prompt = target.dataset.prompt || 'Analise o projeto atual e recomende proximas acoes de QA.';
        if (window.CentralQAModuleAI && typeof window.CentralQAModuleAI.openWithPrompt === 'function') {
          window.CentralQAModuleAI.openWithPrompt(prompt);
          return;
        }
        window.location.href = `/ia_center?prompt=${encodeURIComponent(prompt)}`;
        return;
      }
      if (action === 'skip-onboarding') { localStorage.setItem('centralqa_onboarding_skip', '1'); return route('dashboard'); }
      if (action === 'new-project') return showProjectForm();
      if (action === 'edit-project') return showProjectForm(target.dataset.id);
      if (action === 'filter-projects') {
        state.projectFilter = target.dataset.filter || 'active';
        state.projectPage = 1;
        return route('projects');
      }
      if (action === 'clear-project-search') {
        state.projectSearch = '';
        state.projectPage = 1;
        return route('projects');
      }
      if (action === 'project-page') {
        state.projectPage = Math.max(1, Number(target.dataset.page || 1));
        return route('projects');
      }
      if (action === 'manage-project-members') return showProjectMembers(target.dataset.id);
      if (action === 'remove-project-member') {
        if (confirm('Remover o acesso deste usuario ao projeto?')) {
          await api(`/projects/${target.dataset.project}/members/${target.dataset.user}`, { method:'DELETE' });
          notify('Acesso removido.');
          return showProjectMembers(target.dataset.project);
        }
      }
      if (action === 'archive-project') {
        return showProjectArchiveForm(target.dataset.id);
      }
      if (action === 'restore-project') {
        await api(`/projects/${target.dataset.id}/restore`, { method:'POST', body:{} });
        await loadBootstrap();
        state.activeProjectId = Number(target.dataset.id);
        localStorage.setItem('centralqa_active_project', String(state.activeProjectId));
        state.projectFilter = 'active';
        state.projectPage = 1;
        renderProjectPicker();
        notify('Projeto restaurado e selecionado.');
        return route('projects');
      }
      if (action === 'delete-project-permanently') {
        return showProjectDeleteForm(target.dataset.id);
      }
      if (action === 'open-project') {
        const project = state.projects.find(item => Number(item.id) === Number(target.dataset.id));
        if (!project || Number(project.is_active) !== 1) throw new Error('Restaure o projeto antes de seleciona-lo.');
        state.activeProjectId = Number(target.dataset.id); localStorage.setItem('centralqa_active_project', state.activeProjectId); renderProjectPicker(); return route('dashboard');
      }
      if (action === 'project-open-cases') {
        state.activeProjectId = Number(target.dataset.id); localStorage.setItem('centralqa_active_project', state.activeProjectId); renderProjectPicker(); state.selectedSuiteId = null; state.selectedSectionId = null; return route('cases');
      }
      if (action === 'project-open-runs') {
        state.activeProjectId = Number(target.dataset.id); localStorage.setItem('centralqa_active_project', state.activeProjectId); renderProjectPicker(); return route('runs');
      }
      if (action === 'project-open-defects') {
        state.activeProjectId = Number(target.dataset.id); localStorage.setItem('centralqa_active_project', state.activeProjectId); renderProjectPicker(); return route('defects');
      }
      if (action === 'project-open-work') {
        window.location.href = `/trabalho?project_id=${encodeURIComponent(target.dataset.id)}`;
        return;
      }
      if (action === 'project-new-flow') {
        state.activeProjectId = Number(target.dataset.id); localStorage.setItem('centralqa_active_project', state.activeProjectId); renderProjectPicker(); return showFlowForm();
      }
      if (action === 'new-suite') return showSuiteForm();
      if (action === 'edit-suite') return target.dataset.id ? showSuiteForm(target.dataset.id) : null;
      if (action === 'delete-suite') {
        if (target.dataset.id && confirm('Arquivar esta suite? Secoes e casos deixam de aparecer nesta suite.')) {
          await api(`/suites/${target.dataset.id}`, { method:'DELETE' });
          state.selectedSuiteId = null; state.selectedSectionId = null; notify('Suite arquivada.'); return route('cases');
        }
      }
      if (action === 'new-section') return showSectionForm();
      if (action === 'add-subsection') return showSectionForm('', target.dataset.id);
      if (action === 'edit-section') return showSectionForm(target.dataset.id);
      if (action === 'delete-section') {
        if (confirm('Arquivar esta secao? Os casos continuam preservados no banco.')) {
          await api(`/sections/${target.dataset.id}`, { method:'DELETE' });
          if (Number(state.selectedSectionId) === Number(target.dataset.id)) state.selectedSectionId = null;
          notify('Secao arquivada.'); return route('cases');
        }
      }
      if (action === 'select-section') { state.selectedSectionId = target.dataset.id ? Number(target.dataset.id) : null; return route('cases'); }
      if (action === 'new-case') return showCaseForm();
      if (action === 'import-cases') return showImportCasesForm();
      if (action === 'open-case-detail') { state.activeCaseId = Number(target.dataset.id); return route('cases', { keepCase:true }); }
      if (action === 'back-cases') { state.activeCaseId = null; return route('cases'); }
      if (action === 'edit-case') return showCaseForm(target.dataset.id);
      if (action === 'clone-case') { await api(`/cases/${target.dataset.id}/clone`, { method:'POST', body:{} }); notify('Caso clonado.'); return route('cases'); }
      if (action === 'delete-case') {
        if (confirm('Excluir logicamente este caso?')) { await api(`/cases/${target.dataset.id}`, { method:'DELETE' }); notify('Caso excluido.'); state.activeCaseId = null; return route('cases'); }
      }
      if (action === 'delete-selected-cases') {
        const ids = selectedCaseIds();
        if (!ids.length) return;
        if (confirm(`Excluir ${ids.length} caso(s) selecionado(s)?`)) {
          for (const id of ids) await api(`/cases/${id}`, { method:'DELETE' });
          notify(`${ids.length} caso(s) excluido(s).`); return route('cases');
        }
      }
      if (action === 'review-case') return reviewCase(target.dataset.id, target.dataset.review);
      if (action === 'add-step') {
        document.getElementById('cqaSteps').insertAdjacentHTML('beforeend', `<div class="cqa-step-row"><input class="cqa-input" name="step_action" placeholder="Acao"><input class="cqa-input" name="step_expected" placeholder="Resultado esperado"><button class="cqa-icon" type="button" data-action="remove-step">x</button></div>`);
      }
      if (action === 'remove-step') target.closest('.cqa-step-row')?.remove();
      if (action === 'new-plan') return showPlanForm();
      if (action === 'new-flow') return showFlowForm();
      if (action === 'edit-plan') return showPlanForm(target.dataset.id);
      if (action === 'delete-plan') {
        if (confirm('Excluir este plano? As runs vinculadas continuam no historico, mas sem este agrupador.')) {
          await api(`/plans/${target.dataset.id}`, { method:'DELETE' });
          notify('Plano excluido.'); state.activePlanId = null; return route('plans');
        }
      }
      if (action === 'open-plan') { state.activePlanId = Number(target.dataset.id); state.planTab = 'overview'; return route('plans', { keepPlan:true }); }
      if (action === 'back-plans') { state.activePlanId = null; return route('plans'); }
      if (action === 'plan-tab') { state.planTab = target.dataset.tab || 'overview'; return route('plans', { keepPlan:true }); }
      if (action === 'new-run-in-plan') return showRunForm({ plan_id:state.activePlanId });
      if (action === 'new-run') return showRunForm();
      if (action === 'edit-run') return showRunForm({ run_id:target.dataset.id });
      if (action === 'delete-run') {
        if (confirm('Excluir esta execucao e seus testes/resultados vinculados?')) {
          await api(`/runs/${target.dataset.id}`, { method:'DELETE' });
          notify('Execucao excluida.'); state.activeRunId = null; return route('runs');
        }
      }
      if (action === 'open-run') { state.activeRunId = Number(target.dataset.id); return route('runs', { keepRun:true }); }
      if (action === 'open-run-from-milestone') { state.activeRunId = Number(target.dataset.id); return route('runs', { keepRun:true }); }
      if (action === 'back-runs') { state.activeRunId = null; return route('runs'); }
      if (action === 'filter-runs-by-milestone') { state.runMilestoneFilter = target.dataset.id || ''; return route('runs'); }
      if (action === 'new-run-for-milestone') return showFlowForm(target.dataset.id);
      if (action === 'filter-run-status') { state.runStatusFilter = target.dataset.status || ''; return route('runs', { keepRun:true }); }
      if (action === 'execute-test') return showResultForm(target.dataset.id);
      if (action === 'pick-result-status') {
        const form = target.closest('form');
        if (!form) return;
        form.elements.status.value = target.dataset.status || '';
        form.querySelectorAll('.cqa-status-btn').forEach(btn => btn.classList.toggle('is-selected', btn === target));
        return;
      }
      if (action === 'prev-test' || action === 'next-test') {
        const form = target.closest('form');
        const index = Number(form && form.dataset.index || 0) + (action === 'next-test' ? 1 : -1);
        if (state.runTests[index]) return showResultForm(state.runTests[index].id);
      }
      if (action === 'remove-evidence') {
        const input = document.querySelector('[name="evidence_file"]');
        if (input) input.value = '';
        const preview = document.getElementById('cqaEvidencePreview');
        if (preview) preview.innerHTML = '';
        return;
      }
      if (action === 'import-automation') return showAutomationForm();
      if (action === 'show-audit') return showAuditModal(target.dataset.type, target.dataset.id);
      if (action === 'close-run') {
        const force = confirm('Fechar a execucao? Se houver testes pendentes, confirme novamente para forcar.');
        await api(`/runs/${target.dataset.id}/close`, { method:'POST', body:{ force } });
        notify('Execucao fechada.'); state.activeRunId = Number(target.dataset.id); return route('runs', { keepRun:true });
      }
      if (action === 'export-cases') {
        window.location.href = `${apiBase}/cases/export?project_id=${state.activeProjectId}`;
        return;
      }
      if (action === 'export-run-cases') {
        window.location.href = `${apiBase}/cases/export?project_id=${state.activeProjectId}&run_id=${state.activeRunId}`;
        return;
      }
      if (action === 'print-report') { window.print(); return; }
      if (action === 'export-report-csv') { exportExecutiveCsv(); return; }
      if (action === 'new-milestone') return showMilestoneForm();
      if (action === 'open-milestone') { state.activeMilestoneId = Number(target.dataset.id); return route('milestones', { keepMilestone:true }); }
      if (action === 'back-milestones') { state.activeMilestoneId = null; return route('milestones'); }
      if (action === 'release-decision') return showReleaseDecisionForm(target.dataset.id);
      if (action === 'new-plan-for-milestone') return showPlanForm({ milestone_id:target.dataset.id });
      if (action === 'edit-milestone') return showMilestoneForm(target.dataset.id);
      if (action === 'delete-milestone') {
        if (confirm('Excluir esta milestone? Planos e runs ficam preservados, mas sem o vinculo da entrega.')) {
          await api(`/milestones/${target.dataset.id}`, { method:'DELETE' });
          notify('Entrega excluida.'); state.activeMilestoneId = null; return route('milestones');
        }
      }
      if (action === 'new-defect') return showDefectForm();
      if (action === 'edit-defect') return showDefectForm(target.dataset.id);
      if (action === 'new-user') return showUserForm();
      if (action === 'edit-user') return showUserForm(target.dataset.id);
      if (action === 'delete-user') {
        if (confirm('Desativar este usuario no Central QA?')) {
          await api(`/users/${target.dataset.id}`, { method:'DELETE' });
          await loadBootstrap(); notify('Usuario desativado.'); return route('users');
        }
      }
      if (action === 'new-field') return showFieldForm();
      if (action === 'new-config') return showConfigForm();
      if (action === 'delete-field') {
        if (confirm('Excluir este campo customizado?')) {
          await api(`/settings/custom-fields/${target.dataset.id}`, { method:'DELETE' });
          notify('Campo excluido.'); return route('settings');
        }
      }
      if (action === 'delete-config') {
        if (confirm('Excluir esta configuracao?')) {
          await api(`/settings/configurations/${target.dataset.id}`, { method:'DELETE' });
          notify('Configuracao excluida.'); return route('settings');
        }
      }
      if (action === 'toggle-notifications') return renderNotificationPanel();
      if (action === 'read-notification') {
        await api(`/notifications/${target.dataset.id}/read`, { method:'POST', body:{} });
        await loadNotifications();
        renderNotificationPanel();
      }
    } catch (err) {
      notify(err.message);
    }
  }

  document.addEventListener('submit', handleSubmit);
  document.addEventListener('click', handleClick);
  projectSelect.addEventListener('change', () => {
    if (!projectSelect.value) return route('projects');
    state.activeProjectId = Number(projectSelect.value);
    localStorage.setItem('centralqa_active_project', state.activeProjectId);
    state.selectedSuiteId = null;
    state.selectedSectionId = null;
    route(state.view);
  });
  window.addEventListener('centralqa:project-change', event => {
    const projectId = Number(event.detail && event.detail.projectId || 0);
    if (!projectId || projectId === Number(state.activeProjectId)) return;
    if (!state.projects.some(project => Number(project.id) === projectId && Number(project.is_active) === 1)) return;
    state.activeProjectId = projectId;
    localStorage.setItem('centralqa_active_project', String(projectId));
    state.selectedSuiteId = null;
    state.selectedSectionId = null;
    renderProjectPicker();
    route(state.view);
  });
  document.getElementById('cqaThemeToggle')?.addEventListener('click', () => {
    notify('Use o seletor de tema global no topo da plataforma.');
  });
  document.getElementById('cqaMenuToggle')?.addEventListener('click', () => {
    root.classList.toggle('cqa-menu-open');
  });
  document.getElementById('cqaQuickCase').addEventListener('click', () => {
    if (!activeProject()) return route('projects');
    if (!can('create')) return notify('Seu perfil nao pode criar casos.');
    showCaseForm().catch(failOrNotify);
  });
  document.getElementById('cqaQuickRun').addEventListener('click', () => {
    if (!activeProject()) return route('projects');
    if (!can('create')) return notify('Seu perfil nao pode criar execucoes.');
    showRunForm().catch(failOrNotify);
  });
  document.addEventListener('change', event => {
    if (event.target && event.target.id === 'cqaSuiteSelect') {
      state.selectedSuiteId = Number(event.target.value);
      state.selectedSectionId = null;
      route('cases');
    }
    if (event.target && event.target.id === 'cqaRunMilestoneFilter') {
      state.runMilestoneFilter = event.target.value || '';
      route('runs');
    }
    if (event.target && event.target.name === 'evidence_file') {
      const file = event.target.files && event.target.files[0];
      const preview = document.getElementById('cqaEvidencePreview');
      if (!preview) return;
      if (!file) { preview.innerHTML = ''; return; }
      const isImage = /^image\//.test(file.type);
      const url = isImage ? URL.createObjectURL(file) : '';
      preview.innerHTML = `<div class="cqa-evidence-preview">
        ${isImage ? `<img src="${url}" alt="Preview da evidencia">` : `<div class="cqa-doc-preview">${escape(file.name.split('.').pop().toUpperCase())}</div>`}
        <span>${escape(file.name)} (${Math.round(file.size / 1024)} KB)</span>
        <button type="button" class="cqa-small" data-action="remove-evidence">Remover</button>
      </div>`;
    }
    if (event.target && event.target.id === 'cqaSelectAllCases') {
      document.querySelectorAll('.cqa-case-check').forEach(input => { input.checked = event.target.checked; });
      updateBulkBar();
    }
    if (event.target && event.target.classList && event.target.classList.contains('cqa-case-check')) updateBulkBar();
    if (event.target && ['cqaCaseStatus','cqaCasePriority','cqaCaseType'].includes(event.target.id)) {
      applyCaseFilters().catch(failOrNotify);
    }
  });
  document.addEventListener('input', async event => {
    if (event.target && event.target.id === 'cqaGlobalSearch') {
      clearTimeout(window.__cqaGlobalSearchTimer);
      window.__cqaGlobalSearchTimer = setTimeout(() => {
        const value = String(event.target.value || '').trim();
        if (!value) return;
        state.activeCaseId = null;
        state.view = 'cases';
        route('cases').then(() => {
          const input = document.getElementById('cqaCaseSearch');
          if (input) {
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles:true }));
          }
        });
      }, 450);
      return;
    }
    if (!['cqaCaseSearch','cqaCaseStatus','cqaCasePriority','cqaCaseType'].includes(event.target.id)) return;
    clearTimeout(window.__cqaCaseFilterTimer);
    window.__cqaCaseFilterTimer = setTimeout(async () => {
      applyCaseFilters().catch(failOrNotify);
    }, 250);
  });
  document.addEventListener('keydown', event => {
    if (!modal.open || !document.getElementById('cqaResultForm')) return;
    const keyMap = { p:'Passed', f:'Failed', b:'Blocked', s:'Skipped', r:'Retest' };
    const key = String(event.key || '').toLowerCase();
    if (keyMap[key] && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement && document.activeElement.tagName)) {
      event.preventDefault();
      document.querySelector(`.cqa-status-btn[data-status="${keyMap[key]}"]`)?.click();
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      document.querySelector('#cqaResultForm [data-submit-mode="close"]')?.click();
    } else if (event.key === 'Enter' && !['TEXTAREA'].includes(document.activeElement && document.activeElement.tagName)) {
      event.preventDefault();
      document.querySelector('#cqaResultForm [data-submit-mode="next"]')?.click();
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      document.querySelector('[data-action="next-test"]:not([disabled])')?.click();
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      document.querySelector('[data-action="prev-test"]:not([disabled])')?.click();
    }
  });
  window.addEventListener('popstate', () => {
    const next = routeFromLocation();
    route(next.view, next.opts);
  });

  async function init() {
    root.classList.toggle('cqa-dark', state.dark);
    try {
      await loadBootstrap();
      document.getElementById('cqaQuickCase')?.toggleAttribute('hidden', !can('create'));
      document.getElementById('cqaQuickRun')?.toggleAttribute('hidden', !can('create'));
      const initial = routeFromLocation();
      await route(initial.view, initial.opts);
    } catch (err) {
      content.innerHTML = `<div class="cqa-empty">${escape(err.message)}</div>`;
    }
  }

  init();
})();
