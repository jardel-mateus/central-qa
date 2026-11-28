(function () {
  const fallbackModules = [
    { label: 'Inicio', url: '/inicio', group: 'principal', endpoint: 'inicio' },
    { label: 'Gestao do Trabalho', url: '/trabalho', group: 'principal', endpoint: 'trabalho' },
    { label: 'Dashboards', url: '/dashboard', group: 'dashboard', endpoint: 'dashboard' },
    { label: 'Pipeline QA', url: '/pipeline', group: 'qa', endpoint: 'pipeline' },
    { label: 'Central QA', url: '/qa_center', group: 'qa', endpoint: 'qa_center' },
    { label: 'Relatorios', url: '/relatorios', group: 'reports', endpoint: 'relatorios' },
    { label: 'IA Center', url: '/ia_center', group: 'ia', endpoint: 'ia_center' },
    { label: 'Usuarios', url: '/usuarios', group: 'admin', endpoint: 'usuarios' },
    { label: 'Configuracoes', url: '/config', group: 'admin', endpoint: 'config' }
  ];

  const quickActionCatalog = [
    { label: 'Abrir projetos QA', url: '/qa_center/projects', group: 'Central QA', keywords: 'projetos projeto cadastro qa' },
    { label: 'Cadastrar casos de teste', url: '/qa_center/cases', group: 'Central QA', keywords: 'casos teste steps suites secoes' },
    { label: 'Executar test runs', url: '/qa_center/runs', group: 'Central QA', keywords: 'execucao run resultado evidencias' },
    { label: 'Planejar milestone', url: '/qa_center/milestones', group: 'Central QA', keywords: 'milestone entrega versao release' },
    { label: 'Ver planos de teste', url: '/qa_center/plans', group: 'Central QA', keywords: 'planos plano suites configs' },
    { label: 'Revisar defeitos', url: '/qa_center/defects', group: 'Central QA', keywords: 'defeitos bugs falhas' },
    { label: 'Organizar backlog e sprints', url: '/trabalho', group: 'Trabalho', keywords: 'kanban tarefas backlog sprint demanda issue' },
    { label: 'Relatorios executivos', url: '/relatorios', group: 'Relatorios', keywords: 'relatorio memorial csv pdf' },
    { label: 'Gerenciar usuarios', url: '/usuarios', group: 'Administracao', keywords: 'usuarios perfis permissoes acesso' },
    { label: 'Configuracoes globais', url: '/config', group: 'Administracao', keywords: 'configuracoes parametros acessos' }
  ];

  const state = {
    health: null,
    overlay: null,
    topStatus: null,
    statusInfo: null,
    lastQuery: ''
  };

  function html(value) {
    return String(value ?? '').replace(/[&<>"']/g, match => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[match]));
  }

  function normalize(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function visibleModules() {
    const modules = state.health && Array.isArray(state.health.modules) && state.health.modules.length
      ? state.health.modules
      : fallbackModules;
    const seen = new Set();
    return modules
      .map(item => ({
        label: item.label || item.endpoint || 'Modulo',
        url: item.url || (item.endpoint ? `/${item.endpoint}` : '/dashboard'),
        group: item.group || 'principal',
        endpoint: item.endpoint || '',
        type: 'module',
        badge: item.tab ? 'Dashboard' : 'Modulo',
        keywords: `${item.endpoint || ''} ${item.permission || ''} ${item.tab || ''}`
      }))
      .filter(item => {
        const key = `${item.label}|${item.url}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  function moduleAvailable(endpoint) {
    const modules = visibleModules();
    return modules.some(item => item.endpoint === endpoint || item.url.includes(`/${endpoint}`));
  }

  function quickActions() {
    return quickActionCatalog
      .filter(action => {
        if (action.url.startsWith('/qa_center')) return moduleAvailable('qa_center');
        if (action.url.startsWith('/planner_projetos')) return moduleAvailable('planner_projetos');
        if (action.url.startsWith('/planner')) return moduleAvailable('planner');
        if (action.url.startsWith('/relatorios')) return moduleAvailable('relatorios');
        if (action.url.startsWith('/usuarios')) return moduleAvailable('usuarios');
        if (action.url.startsWith('/config')) return moduleAvailable('config');
        return true;
      })
      .map(action => Object.assign({ type: 'action', badge: 'Atalho' }, action));
  }

  function recommendedAction() {
    const counts = state.health && state.health.counts ? state.health.counts : {};
    if (!moduleAvailable('qa_center')) {
      return { label: 'Abrir Dashboard QA', url: '/dashboard#qa', description: 'Veja a visao geral disponivel para seu perfil.' };
    }
    if (!counts.qa_projects) {
      return { label: 'Criar primeiro projeto QA', url: '/qa_center/projects', description: 'Comece cadastrando o projeto que vai receber suites, casos e runs.' };
    }
    if (!counts.qa_cases) {
      return { label: 'Cadastrar casos de teste', url: '/qa_center/cases', description: 'Monte a base de testes antes de abrir execucoes.' };
    }
    if (!counts.qa_runs_open) {
      return { label: 'Abrir uma execucao', url: '/qa_center/runs', description: 'Transforme os casos em uma rodada de validacao acompanhavel.' };
    }
    if (counts.defects_open) {
      return { label: 'Revisar defeitos abertos', url: '/qa_center/defects', description: 'Priorize falhas que ainda estao pendentes.' };
    }
    return { label: 'Ver Dashboard QA', url: '/dashboard#qa', description: 'Acompanhe progresso, riscos e proximas entregas.' };
  }

  function records() {
    return [
      ...quickActions(),
      ...visibleModules()
    ].filter(Boolean);
  }

  function recommendedActionRecord() {
    const next = recommendedAction();
    return {
      label: next.label,
      url: next.url,
      group: 'Proximo passo',
      type: 'recommended',
      badge: 'Recomendado',
      description: next.description,
      keywords: 'proximo recomendado prioridade'
    };
  }

  function healthClass() {
    const score = state.health && state.health.health ? Number(state.health.health.score) : null;
    if (score === null || Number.isNaN(score)) return 'unknown';
    if (score >= 90) return 'ok';
    if (score >= 70) return 'warn';
    return 'danger';
  }

  function healthLabel() {
    const health = state.health && state.health.health;
    if (!health) return 'Status';
    return `${health.status || 'Status'} ${health.score || 0}%`;
  }

  function countItems() {
    const c = state.health && state.health.counts ? state.health.counts : {};
    return [
      ['Projetos QA', c.qa_projects],
      ['Casos', c.qa_cases],
      ['Runs abertas', c.qa_runs_open],
      ['Defeitos', c.defects_open],
      ['Planner', c.planner],
      ['Usuarios', c.users]
    ];
  }

  function healthBasis() {
    const health = state.health && state.health.health ? state.health.health : {};
    if (Array.isArray(health.basis) && health.basis.length) return health.basis;
    const warnings = state.health && Array.isArray(state.health.warnings) ? state.health.warnings.length : 0;
    const score = health.score ?? Math.max(0, 100 - warnings * 15);
    return [
      { label: 'Pontuacao inicial', value: '100%', detail: 'Base padrao da plataforma quando nao ha alerta critico.' },
      { label: 'Alertas criticos', value: `-${warnings * 15}%`, detail: 'Cada alerta critico reduz 15 pontos.' },
      { label: 'Resultado final', value: `${score}%`, detail: 'Valor limitado entre 0% e 100%.' }
    ];
  }

  function basisListHtml() {
    return `<div class="pcmd-basis-list">
      ${healthBasis().map(item => `
        <div>
          <strong>${html(item.value)}</strong>
          <span>${html(item.label)}</span>
          <small>${html(item.detail || '')}</small>
        </div>
      `).join('')}
    </div>`;
  }

  function openUrl(url) {
    if (!url) return;
    window.location.href = url;
  }

  function renderResults(query) {
    const list = state.overlay && state.overlay.querySelector('[data-pcmd-results]');
    if (!list) return;
    const q = normalize(query);
    const filtered = records().filter(item => {
      const text = normalize(`${item.label} ${item.group} ${item.url} ${item.keywords || ''} ${item.description || ''}`);
      return !q || text.includes(q);
    });
    list.innerHTML = filtered.length
      ? filtered.map((item, index) => `
          <a class="pcmd-result ${index === 0 ? 'is-first' : ''}" href="${html(item.url)}" data-pcmd-url="${html(item.url)}">
            <span>
              <strong>${html(item.label)}</strong>
              <small>${html(item.description || item.group || item.url)} · ${html(item.url)}</small>
            </span>
            <em>${html(item.badge || item.group || '')}</em>
          </a>
        `).join('')
      : '<div class="pcmd-empty">Nada encontrado. Tente buscar por modulo, projeto, casos, runs ou usuarios.</div>';
  }

  function renderSidePanel() {
    const side = state.overlay && state.overlay.querySelector('[data-pcmd-side]');
    if (!side) return;
    const warnings = state.health && Array.isArray(state.health.warnings) ? state.health.warnings : [];
    const score = state.health && state.health.health ? Number(state.health.health.score || 0) : 0;
    side.innerHTML = `
      <div class="pcmd-health-card ${healthClass()}">
        <div>
          <span>Status da plataforma</span>
          <strong>${html(healthLabel())}</strong>
          <small>${warnings.length ? `${warnings.length} ponto(s) de atencao` : 'Tudo essencial esta operacional'}</small>
        </div>
        <i style="--score:${Math.max(0, Math.min(100, score))}%">${state.health && state.health.health ? html(state.health.health.score) : '--'}</i>
      </div>
      <div class="pcmd-calc-card">
        <span>Base de calculo</span>
        <p>${html((state.health && state.health.health && state.health.health.formula) || '100% - 15 pontos por alerta critico.')}</p>
        ${basisListHtml()}
      </div>
      <div class="pcmd-warnings">
        <span>Alertas</span>
        ${warnings.length
          ? warnings.map(warning => `<p>${html(warning)}</p>`).join('')
          : '<p>Sem alertas criticos agora.</p>'}
      </div>
    `;
  }

  function closePalette() {
    if (!state.overlay) return;
    state.overlay.remove();
    state.overlay = null;
    document.body.classList.remove('pcmd-open');
  }

  function closeStatusInfo() {
    if (!state.statusInfo) return;
    state.statusInfo.remove();
    state.statusInfo = null;
    const status = state.topStatus || document.querySelector('[data-pcmd-status]');
    if (status) status.setAttribute('aria-expanded', 'false');
  }

  function toggleStatusInfo(event) {
    event.preventDefault();
    event.stopPropagation();
    if (state.statusInfo) {
      closeStatusInfo();
      return;
    }
    closePalette();
    const status = event.currentTarget;
    const warnings = state.health && Array.isArray(state.health.warnings) ? state.health.warnings : [];
    const popover = document.createElement('div');
    popover.className = `pcmd-status-popover ${healthClass()}`;
    popover.innerHTML = `
      <span>Status da plataforma</span>
      <strong>${html(healthLabel())}</strong>
      <p>${html((state.health && state.health.health && state.health.health.formula) || '100% - 15 pontos por alerta critico.')}</p>
      ${basisListHtml()}
      ${warnings.length
        ? `<ul>${warnings.slice(0, 4).map(warning => `<li>${html(warning)}</li>`).join('')}</ul>`
        : '<p class="pcmd-status-ok">Sem alertas criticos agora.</p>'}
    `;
    document.body.appendChild(popover);
    const rect = status.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
    popover.style.width = `${width}px`;
    popover.style.left = `${left}px`;
    popover.style.top = `${rect.bottom + 8}px`;
    state.statusInfo = popover;
    status.setAttribute('aria-expanded', 'true');
  }

  function openPalette(initialQuery) {
    closeStatusInfo();
    state.lastQuery = initialQuery || state.lastQuery || '';
    if (state.overlay) {
      const input = state.overlay.querySelector('[data-pcmd-search]');
      input.focus();
      input.select();
      return;
    }
    const overlay = document.createElement('div');
    overlay.className = 'pcmd-shell';
    overlay.innerHTML = `
      <div class="pcmd-backdrop" data-pcmd-close></div>
      <section class="pcmd-panel" role="dialog" aria-modal="true" aria-label="Central de comandos">
        <header class="pcmd-head">
          <div>
            <span>Central da plataforma</span>
            <h2>Atalhos da plataforma</h2>
          </div>
          <button class="pcmd-close" type="button" data-pcmd-close aria-label="Fechar">x</button>
        </header>
        <input class="pcmd-search" data-pcmd-search placeholder="Digite: modulo, projeto, dashboard, usuario..." autocomplete="off" value="${html(state.lastQuery)}">
        <div class="pcmd-body">
          <main>
            <div class="pcmd-section-title">
              <span>Resultados</span>
              <small>Enter abre o primeiro item</small>
            </div>
            <div class="pcmd-results" data-pcmd-results></div>
          </main>
          <aside data-pcmd-side></aside>
        </div>
      </section>
    `;
    state.overlay = overlay;
    document.body.appendChild(overlay);
    document.body.classList.add('pcmd-open');

    const input = overlay.querySelector('[data-pcmd-search]');
    input.focus();
    input.select();
    renderResults(input.value);
    renderSidePanel();

    overlay.addEventListener('click', event => {
      const closeTarget = event.target.closest('[data-pcmd-close]');
      if (closeTarget) closePalette();
    });
    input.addEventListener('input', () => {
      state.lastQuery = input.value;
      renderResults(input.value);
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        const first = overlay.querySelector('[data-pcmd-results] a');
        if (first) {
          event.preventDefault();
          openUrl(first.getAttribute('data-pcmd-url'));
        }
      }
      if (event.key === 'Escape') {
        closePalette();
        closeStatusInfo();
      }
    });
  }

  function injectTopbar() {
    const actions = document.querySelector('.cq-top-actions');
    if (!actions || actions.querySelector('[data-pcmd-open]')) return;
    const status = document.createElement('button');
    status.type = 'button';
    status.className = `pcmd-status ${healthClass()}`;
    status.setAttribute('data-pcmd-status', '');
    status.setAttribute('aria-label', 'Ver detalhes do status da plataforma');
    status.setAttribute('aria-expanded', 'false');
    status.innerHTML = `<span></span><strong>${html(healthLabel())}</strong><em aria-hidden="true">i</em>`;
    status.addEventListener('click', toggleStatusInfo);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pcmd-top-button';
    button.setAttribute('data-pcmd-open', '');
    button.innerHTML = '<strong>Atalhos</strong><span>Ctrl+K</span>';
    button.addEventListener('click', () => openPalette(''));

    actions.prepend(button);
    actions.prepend(status);
    state.topStatus = status;

    const floating = document.createElement('button');
    floating.type = 'button';
    floating.className = 'pcmd-floating';
    floating.setAttribute('aria-label', 'Abrir atalhos');
    floating.textContent = 'Atalhos';
    floating.addEventListener('click', () => openPalette(''));
    document.body.appendChild(floating);
  }

  function refreshTopbar() {
    const status = state.topStatus || document.querySelector('[data-pcmd-status]');
    if (!status) return;
    status.className = `pcmd-status ${healthClass()}`;
    status.innerHTML = `<span></span><strong>${html(healthLabel())}</strong><em aria-hidden="true">i</em>`;
  }

  async function loadHealth() {
    try {
      const res = await fetch('/api/platform/health', { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.health = await res.json();
    } catch (error) {
      state.health = {
        ok: false,
        health: { score: 0, status: 'Offline' },
        modules: fallbackModules,
        counts: {},
        warnings: ['Nao foi possivel ler o status em tempo real.']
      };
    }
    refreshTopbar();
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.body.classList.add('v16-polish', 'pcmd-ready');
    injectTopbar();
    loadHealth();

    document.addEventListener('keydown', event => {
      const key = String(event.key || '').toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault();
        openPalette('');
      }
      if (event.key === 'Escape') closePalette();
    });
    document.addEventListener('click', event => {
      if (!event.target.closest('[data-pcmd-status]') && !event.target.closest('.pcmd-status-popover')) closeStatusInfo();
    });
    window.addEventListener('resize', closeStatusInfo);
  });
})();
