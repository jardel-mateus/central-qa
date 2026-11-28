(function () {
  const root = document.getElementById('qtmcApp');
  if (!root) return;

  const $ = (id) => document.getElementById(id);
  const state = {
    user: (root.dataset.user || '').toLowerCase(),
    module: 'dashboard',
    project: '',
    search: '',
    projects: [],
    catalog: {},
    summary: {},
    activity: [],
    milestones: [],
    suites: [],
    sections: [],
    cases: [],
    plans: [],
    runs: [],
    executions: [],
    bugs: [],
    matrix: { runs: [], cases: [], matrix: {} },
    runDetail: null,
    currentRunId: '',
    selectedSuiteId: '',
    selectedSectionId: ''
  };

  const modules = [
    ['dashboard', 'Dashboard', '/qa_center'],
    ['projects', 'Projetos', '/qa_center/projects'],
    ['todos', 'To-dos', '/qa_center/executions?view=mine'],
    ['milestones', 'Milestones', '/qa_center/milestones'],
    ['suites', 'Test Suites & Cases', '/qa_center/repository'],
    ['runs', 'Test Runs & Results', '/qa_center/runs'],
    ['plans', 'Test Plans', '/qa_center/plans'],
    ['defects', 'Defeitos', '/qa_center/bugs'],
    ['reports', 'Relatorios', '/qa_center/reports'],
    ['requirements', 'Requisitos', '/qa_center/requirements'],
    ['automation', 'Automacao', '/qa_center/automation'],
    ['importExport', 'Importar/Exportar', '/qa_center/import-export'],
    ['admin', 'Administracao', '/qa_center/admin'],
    ['settings', 'Configuracoes', '/qa_center/settings'],
    ['help', 'Ajuda', '/qa_center/help']
  ];

  const statusLabels = {
    Passed: 'Passou',
    Failed: 'Falhou',
    Blocked: 'Bloqueado',
    Retest: 'Retestar',
    'Not Run': 'Nao testado',
    Running: 'Em andamento',
    'N/A': 'Nao aplicavel',
    CONFIRMED: 'Aprovado',
    DRAFT: 'Rascunho',
    REVIEW: 'Em revisao',
    OBSOLETE: 'Obsoleto',
    Ativo: 'Aberta',
    Finalizada: 'Fechada'
  };

  const statusOptions = ['Passed', 'Failed', 'Blocked', 'Retest', 'Running', 'N/A'];

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function norm(value) {
    return String(value == null ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function n(value) {
    return Number(value || 0);
  }

  function pct(part, total) {
    const t = n(total);
    return t ? Math.max(0, Math.min(100, Math.round(n(part) * 100 / t))) : 0;
  }

  function label(value) {
    return statusLabels[value] || value || '-';
  }

  function badgeClass(value) {
    const s = norm(value);
    if (/pass|aprov|fech|saud/.test(s)) return 'pass';
    if (/fail|falh|crit|nao recomendado/.test(s)) return 'fail';
    if (/block|bloq|atenc|revis|alta/.test(s)) return 'blocked';
    if (/retest|retar|exec|run|abert|andamento/.test(s)) return 'running';
    if (/nao aplic|obsoleto|cancel/.test(s)) return 'na';
    return '';
  }

  function badge(value) {
    return `<span class="qtmc-badge ${badgeClass(value)}">${esc(label(value))}</span>`;
  }

  function progress(percent, text) {
    return `<div class="qtmc-progress"><div class="qtmc-progress-track"><div class="qtmc-progress-bar" style="width:${Math.max(0, Math.min(100, percent))}%"></div></div><div class="qtmc-small">${esc(text || `${percent}%`)}</div></div>`;
  }

  function kpi(title, value, note, color) {
    return `<article class="qtmc-kpi"><div class="qtmc-kpi-label">${esc(title)}</div><div class="qtmc-kpi-value" style="color:${color || '#eef6ff'}">${esc(value)}</div><div class="qtmc-kpi-note">${esc(note || '')}</div></article>`;
  }

  function table(headers, rows, empty) {
    return `<div class="qtmc-table-wrap"><table class="qtmc-table"><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}"><div class="qtmc-empty">${esc(empty || 'Nenhum registro encontrado.')}</div></td></tr>`}</tbody></table></div>`;
  }

  function chart(items, empty) {
    const max = Math.max(1, ...(items || []).map((item) => n(item.total)));
    if (!items || !items.length) return `<div class="qtmc-empty">${esc(empty || 'Sem dados.')}</div>`;
    return `<div class="qtmc-chart-list">${items.map((item) => `<div class="qtmc-chart-row"><div class="qtmc-chart-name">${esc(label(item.name || item.status))}</div><div class="qtmc-chart-track"><div class="qtmc-chart-bar" style="width:${Math.max(4, pct(item.total, max))}%"></div></div><strong>${esc(item.total)}</strong></div>`).join('')}</div>`;
  }

  function qs(params) {
    const q = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).trim() !== '') q.set(key, value);
    });
    return q.toString();
  }

  async function api(url, options) {
    const response = await fetch(url, options || {});
    const type = response.headers.get('content-type') || '';
    const data = type.includes('application/json') ? await response.json().catch(() => ({})) : await response.text();
    if (!response.ok || (data && data.ok === false)) throw new Error((data && data.error) || 'Nao foi possivel concluir a operacao.');
    return data;
  }

  function toast(message) {
    const box = $('qtmcToast');
    box.textContent = message;
    box.classList.add('is-open');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => box.classList.remove('is-open'), 3200);
  }

  function fail(error) {
    toast(error && error.message ? error.message : String(error || 'Erro inesperado.'));
  }

  function routeModule() {
    const path = location.pathname;
    const run = path.match(/\/qa_center\/runs\/(\d+)/);
    state.currentRunId = run ? run[1] : '';
    const params = new URLSearchParams(location.search);
    state.project = params.get('projeto') || state.project || '';
    if (run) return 'runDetail';
    if (params.get('view') === 'mine') return 'todos';
    if (path.includes('/projects')) return 'projects';
    if (path.includes('/milestones')) return 'milestones';
    if (path.includes('/repository') || path.includes('/cases')) return 'suites';
    if (path.includes('/runs')) return 'runs';
    if (path.includes('/plans')) return 'plans';
    if (path.includes('/bugs')) return 'defects';
    if (path.includes('/reports')) return 'reports';
    if (path.includes('/requirements')) return 'requirements';
    if (path.includes('/automation')) return 'automation';
    if (path.includes('/import-export')) return 'importExport';
    if (path.includes('/admin')) return 'admin';
    if (path.includes('/settings')) return 'settings';
    if (path.includes('/help')) return 'help';
    return 'dashboard';
  }

  function modulePath(id) {
    if (id === 'runDetail') return `/qa_center/runs/${state.currentRunId}${state.project ? `?${qs({ projeto: state.project })}` : ''}`;
    const item = modules.find((m) => m[0] === id) || modules[0];
    const glue = item[2].includes('?') ? '&' : '?';
    return state.project ? `${item[2]}${glue}${qs({ projeto: state.project })}` : item[2];
  }

  function setModule(id, runId) {
    state.module = id;
    if (runId) state.currentRunId = String(runId);
    history.pushState({}, '', modulePath(id));
    if (id === 'runDetail') loadRunDetail(state.currentRunId).catch(fail);
    else render();
  }

  function projectRows(rows, project) {
    if (!project) return rows || [];
    return (rows || []).filter((row) => norm(row.projeto_nome || row.nome || row.product_nome) === norm(project));
  }

  function suiteRows(project) {
    return projectRows(state.suites, project);
  }

  function sectionRows(project, suiteId) {
    return projectRows(state.sections, project).filter((sec) => !suiteId || String(sec.suite_id) === String(suiteId));
  }

  function caseRows(project, suiteId, sectionId) {
    return projectRows(state.cases, project)
      .filter((item) => !suiteId || String(item.suite_id || '') === String(suiteId))
      .filter((item) => !sectionId || String(item.section_id || '') === String(sectionId));
  }

  function matchesSearch(row, fields) {
    if (!state.search) return true;
    return norm(fields.map((field) => row[field] || '').join(' ')).includes(norm(state.search));
  }

  function isMine(row) {
    if (!state.user) return true;
    return [row.assignee, row.executor, row.tested_by, row.default_tester, row.responsavel, row.manager].some((value) => norm(value) === state.user);
  }

  function isConfirmed(testCase) {
    return /confirmed|confirmado|aprovado/i.test(String(testCase.case_status || ''));
  }

  function runProgress(run) {
    const total = n(run.total_cases);
    const done = n(run.passed) + n(run.failed) + n(run.blocked);
    return { total, done, percent: pct(done, total) };
  }

  function releaseHealth() {
    const passed = (state.summary.status || []).filter((s) => norm(s.name).includes('pass')).reduce((a, b) => a + n(b.total), 0);
    const failed = (state.summary.status || []).filter((s) => norm(s.name).includes('fail')).reduce((a, b) => a + n(b.total), 0);
    const blocked = (state.summary.status || []).filter((s) => norm(s.name).includes('block')).reduce((a, b) => a + n(b.total), 0);
    const notRun = (state.summary.status || []).filter((s) => norm(s.name).includes('not run')).reduce((a, b) => a + n(b.total), 0);
    const total = passed + failed + blocked + notRun;
    const done = total - notRun;
    const approval = pct(passed, done || 1);
    const completion = pct(done, total || 1);
    const critical = state.bugs.filter((bug) => norm(bug.severity).includes('crit') && !norm(bug.status).includes('fechado')).length;
    const score = Math.max(0, Math.min(100, Math.round(approval * .45 + completion * .30 + Math.max(0, 100 - failed * 8 - blocked * 7 - critical * 25) * .25)));
    const labelText = score >= 90 ? 'Release saudavel' : score >= 75 ? 'Release com atencao' : score >= 60 ? 'Release em risco' : 'Nao recomendado liberar';
    return { score, labelText, approval, completion, failed, blocked, critical };
  }

  async function loadAll() {
    const query = qs({ projeto: state.project });
    const catalog = await api('/api/qa_center/catalog');
    const product = state.project ? (catalog.products || []).find((p) => norm(p.nome) === norm(state.project)) : null;
    state.catalog = product ? await api(`/api/qa_center/catalog?${qs({ product_id: product.id })}`) : catalog;
    const [projects, summary, activity, milestones, suites, sections, cases, plans, runs, executions, bugs, matrix] = await Promise.all([
      api('/api/qa_center/projects?mode=all&limit=500'),
      api(`/api/qa_center/reports/summary?${query}`),
      api(`/api/qa_center/activity?${query}`),
      api(`/api/qa_center/milestones?${query}`),
      api(`/api/qa_center/suites?${query}`),
      api(`/api/qa_center/sections?${query}`),
      api(`/api/qa_center/cases?${query}`),
      api(`/api/qa_center/plans?${query}`),
      api(`/api/qa_center/runs?${query}`),
      api(`/api/qa_center/executions?${query}`),
      api(`/api/qa_center/bugs?${query}`),
      api(`/api/qa_center/reports/matrix?${query}`)
    ]);
    state.projects = projects.items || [];
    state.summary = summary || {};
    state.activity = activity.items || [];
    state.milestones = milestones.items || [];
    state.suites = suites.items || [];
    state.sections = sections.items || [];
    state.cases = cases.items || [];
    state.plans = plans.items || [];
    state.runs = runs.items || [];
    state.executions = executions.items || [];
    state.bugs = bugs.items || [];
    state.matrix = matrix || { runs: [], cases: [], matrix: {} };
    renderProjectSelect();
  }

  async function refresh(message) {
    $('qtmcContent').innerHTML = `<div class="qtmc-loading">${esc(message || 'Carregando QA Rail Center...')}</div>`;
    await loadAll();
    if (state.module === 'runDetail' && state.currentRunId) await fetchRunDetail(state.currentRunId);
    render();
  }

  function renderProjectSelect() {
    $('qtmcProject').innerHTML = `<option value="">Todos os projetos</option>${state.projects.map((p) => `<option value="${esc(p.nome)}" ${p.nome === state.project ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}`;
  }

  function renderNav() {
    const counts = {
      projects: state.projects.length,
      todos: state.executions.filter(isMine).length,
      milestones: state.milestones.length,
      suites: state.cases.length,
      runs: state.runs.length,
      plans: state.plans.length,
      defects: state.bugs.length
    };
    $('qtmcNav').innerHTML = modules.map((m) => `<button class="qtmc-nav-btn ${state.module === m[0] ? 'is-active' : ''}" type="button" data-module="${m[0]}"><span>${esc(m[1])}</span><span class="qtmc-nav-count">${counts[m[0]] == null ? '' : counts[m[0]]}</span></button>`).join('');
  }

  function contextBar() {
    const project = state.project || 'Todos os projetos';
    const cases = projectRows(state.cases, state.project).length;
    const runs = projectRows(state.runs, state.project).length;
    const plans = projectRows(state.plans, state.project).length;
    const suites = projectRows(state.suites, state.project).length;
    return `<div class="qtmc-context"><div><strong>${esc(project)}</strong><div class="qtmc-context-path">${suites} suite(s) / ${cases} caso(s) / ${runs} run(s) / ${plans} plano(s)</div></div><div class="qtmc-tabs">${state.project ? '<button class="qtmc-btn ghost" type="button" data-action="clear-project">Trocar projeto</button>' : '<button class="qtmc-btn ghost" type="button" data-module="projects">Escolher projeto</button>'}<button class="qtmc-btn primary" type="button" data-module="suites">Suites & Cases</button></div></div>`;
  }

  function renderDashboard() {
    const cards = state.summary.cards || {};
    const health = releaseHealth();
    const todos = state.executions.filter(isMine);
    const recentProjects = state.projects.slice(0, 6);
    return `<section class="qtmc-section">
      <div class="qtmc-section-head"><div><h2>Dashboard geral</h2><p>Resumo executivo de qualidade, pendencias e risco.</p></div>${badge(health.labelText)}</div>
      <div class="qtmc-grid cols-4">
        ${kpi('Projetos ativos', cards.products || state.projects.length, 'Produtos sob QA', '#60a5fa')}
        ${kpi('Runs abertas', state.runs.filter((r) => !/finalizada|fechada|cancel/i.test(r.status || '')).length, 'Execucoes em andamento', '#a78bfa')}
        ${kpi('Meus testes', todos.length, 'Itens executaveis', '#32d583')}
        ${kpi('Score release', `${health.score}/100`, health.labelText, health.score >= 90 ? '#32d583' : health.score >= 75 ? '#fbbf24' : '#fb7185')}
      </div>
      <div class="qtmc-grid cols-3">
        <div class="qtmc-panel"><h3>Status geral</h3><div style="margin-top:14px">${chart(state.summary.status || [])}</div></div>
        <div class="qtmc-panel"><h3>Prioridades</h3><div style="margin-top:14px">${chart(state.summary.priority || [])}</div></div>
        <div class="qtmc-panel"><h3>Automacao</h3><div style="margin-top:14px">${chart(state.summary.automation || [])}</div></div>
      </div>
      <div class="qtmc-grid cols-2">
        <div class="qtmc-panel"><div class="qtmc-section-head"><h3>Meus to-dos</h3><button class="qtmc-btn ghost" data-module="todos" type="button">Abrir</button></div>${todoTable(todos.slice(0, 8))}</div>
        <div class="qtmc-panel"><div class="qtmc-section-head"><h3>Projetos recentes</h3><button class="qtmc-btn ghost" data-module="projects" type="button">Abrir</button></div><div class="qtmc-grid cols-2" style="margin-top:12px">${recentProjects.map(projectCard).join('') || '<div class="qtmc-empty">Nenhum projeto.</div>'}</div></div>
      </div>
    </section>`;
  }

  function projectCard(project) {
    const cases = projectRows(state.cases, project.nome).length;
    const runs = projectRows(state.runs, project.nome).length;
    const bugs = projectRows(state.bugs, project.nome).length;
    return `<button class="qtmc-flow-step" type="button" data-action="select-project" data-project="${esc(project.nome)}"><strong>${esc(project.nome)}</strong><span>${cases} casos / ${runs} runs / ${bugs} bugs</span></button>`;
  }

  function renderProjects() {
    const rows = state.projects.filter((p) => !state.search || norm([p.nome, p.owner_name, p.description, p.status].join(' ')).includes(norm(state.search)));
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Projetos</h2><p>Raiz da organizacao: cada projeto tem suites, secoes, casos, runs, planos e relatorios.</p></div><button class="qtmc-btn primary" data-action="new-project" type="button">Novo projeto</button></div><div class="qtmc-grid cols-3">${rows.map(projectCard).join('') || '<div class="qtmc-empty">Nenhum projeto habilitado.</div>'}</div></section>`;
  }

  function todoTable(items) {
    return table(['Teste', 'Run', 'Projeto', 'Status', 'Acao'], items.map((item) => `<tr><td><strong>${esc(item.case_code || item.case_id)}</strong> - ${esc(item.titulo || '')}<div class="qtmc-small">${esc(item.section_nome || item.suite_nome || '-')}</div></td><td>${esc(item.run_nome || '-')}</td><td>${esc(item.projeto_nome || '-')}</td><td>${badge(item.status || 'Not Run')}</td><td><button class="qtmc-btn primary" data-action="open-run" data-id="${esc(item.run_id)}" type="button">Executar</button></td></tr>`).join(''), 'Nenhum teste atribuido.');
  }

  function renderTodos() {
    const items = state.executions.filter((row) => isMine(row) || !state.user).filter((row) => matchesSearch(row, ['run_nome', 'titulo', 'case_code', 'projeto_nome', 'status']));
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>To-dos</h2><p>Fila operacional dos testadores.</p></div><button class="qtmc-btn ghost" data-module="runs" type="button">Ver runs</button></div>${todoTable(items)}</section>`;
  }

  function renderMilestones() {
    const rows = state.milestones.filter((m) => matchesSearch(m, ['nome', 'projeto_nome', 'status', 'descricao']));
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Milestones</h2><p>Releases, sprints e marcos de entrega.</p></div><button class="qtmc-btn primary" data-action="new-milestone" type="button">Nova milestone</button></div>${table(['Milestone', 'Projeto', 'Periodo', 'Status', 'Runs'], rows.map((m) => `<tr><td><strong>${esc(m.nome)}</strong><div class="qtmc-small">${esc(m.descricao || '-')}</div></td><td>${esc(m.projeto_nome || '-')}</td><td>${esc(m.data_inicio || '-')} - ${esc(m.data_fim || '-')}</td><td>${badge(m.status || 'Aberto')}</td><td>${esc(m.total_runs || 0)}</td></tr>`).join(''), 'Nenhuma milestone.')}</section>`;
  }

  function treeNode(title, count, action, data) {
    const attrs = Object.entries(data || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
    return `<button class="qtmc-nav-btn" type="button" data-action="${esc(action)}" ${attrs}><span>${esc(title)}</span><span class="qtmc-nav-count">${esc(count)}</span></button>`;
  }

  function renderSuitesCases() {
    const project = state.project || (state.projects[0] && state.projects[0].nome) || '';
    const suites = suiteRows(project);
    if (!project) return `<section class="qtmc-section"><div class="qtmc-empty">Escolha ou crie um projeto para abrir Test Suites & Cases.</div></section>`;
    const suiteId = state.selectedSuiteId || (suites[0] && suites[0].id) || '';
    const sections = sectionRows(project, suiteId);
    const sectionId = state.selectedSectionId || '';
    const cases = caseRows(project, suiteId, sectionId).filter((c) => matchesSearch(c, ['case_code', 'titulo', 'tipo', 'prioridade', 'case_status', 'tags']));
    return `<section class="qtmc-section">
      <div class="qtmc-section-head"><div><h2>Test Suites & Cases</h2><p>Suite -> Secao/Subsecao -> Caso de teste.</p></div><div class="qtmc-tabs"><button class="qtmc-btn ghost" data-action="new-suite" type="button">Add Suite</button><button class="qtmc-btn ghost" data-action="new-section" data-suite-id="${esc(suiteId)}" type="button">Add Section</button><button class="qtmc-btn primary" data-action="new-case" data-suite-id="${esc(suiteId)}" data-section-id="${esc(sectionId)}" type="button">Add Case</button></div></div>
      <div class="qtmc-workspace">
        <aside class="qtmc-tree">
          <h3>Arvore</h3>
          ${suites.map((suite) => `<div class="qtmc-folder-block">${treeNode(suite.nome, suite.total_cases || caseRows(project, suite.id).length, 'select-suite', { suite: suite.id })}${sectionRows(project, suite.id).map((sec) => treeNode(`  ${sec.nome}`, sec.total_cases || caseRows(project, suite.id, sec.id).length, 'select-section', { suite: suite.id, section: sec.id })).join('')}</div>`).join('') || '<div class="qtmc-empty">Crie a primeira suite.</div>'}
        </aside>
        <div class="qtmc-panel">
          ${table(['ID', 'Titulo', 'Secao', 'Tipo', 'Prioridade', 'Status', 'Acao'], cases.map((c) => `<tr><td>${esc(c.case_code || c.id)}</td><td><button class="qtmc-link" data-action="open-case" data-id="${esc(c.id)}" type="button">${esc(c.titulo)}</button><div class="qtmc-small">${esc(c.tags || '-')}</div></td><td>${esc(c.section_nome || c.suite_nome || '-')}</td><td>${esc(c.tipo || '-')}</td><td>${badge(c.prioridade || 'Media')}</td><td>${badge(c.case_status || '-')}</td><td><button class="qtmc-btn ghost" data-action="reuse-case" data-id="${esc(c.id)}" type="button">Copiar</button></td></tr>`).join(''), 'Nenhum caso nesta selecao.')}
        </div>
      </div>
    </section>`;
  }

  function renderRuns() {
    const rows = state.runs.filter((r) => matchesSearch(r, ['nome', 'projeto_nome', 'plan_nome', 'status', 'build', 'ambiente']));
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Test Runs & Results</h2><p>Execucoes reais e resultados dos testes.</p></div><button class="qtmc-btn primary" data-action="new-run" type="button">Add Test Run</button></div>${table(['Run', 'Projeto', 'Build / Ambiente', 'Status', 'Progresso', 'Acoes'], rows.map((r) => { const p = runProgress(r); return `<tr><td><button class="qtmc-link" data-action="open-run" data-id="${esc(r.id)}" type="button">${esc(r.nome)}</button><div class="qtmc-small">${esc(r.plan_nome || '-')}</div></td><td>${esc(r.projeto_nome || '-')}</td><td>${esc(r.build || '-')} / ${esc(r.ambiente || '-')}</td><td>${badge(r.status || '-')}</td><td>${progress(p.percent, `${p.done}/${p.total}`)}</td><td><button class="qtmc-btn ghost" data-action="clone-run" data-id="${esc(r.id)}" type="button">Clonar</button></td></tr>`; }).join(''), 'Nenhuma run.')}</section>`;
  }

  function renderPlans() {
    const rows = state.plans.filter((p) => matchesSearch(p, ['nome', 'projeto_nome', 'product_version', 'build', 'manager']));
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Test Plans</h2><p>Planos agrupam escopo e podem gerar uma ou varias runs.</p></div><button class="qtmc-btn primary" data-action="new-plan" type="button">Add Test Plan</button></div>${table(['Plano', 'Projeto', 'Versao / Build', 'Casos', 'Runs', 'Acoes'], rows.map((p) => `<tr><td><button class="qtmc-link" data-action="open-plan" data-id="${esc(p.id)}" type="button">${esc(p.nome)}</button><div class="qtmc-small">${esc(p.manager || '-')}</div></td><td>${esc(p.projeto_nome || '-')}</td><td>${esc(p.product_version || '-')} / ${esc(p.build || '-')}</td><td>${esc(p.total_cases || 0)}</td><td>${esc(p.total_runs || 0)}</td><td><button class="qtmc-btn ghost" data-action="create-run-from-plan" data-id="${esc(p.id)}" type="button">Gerar run</button></td></tr>`).join(''), 'Nenhum plano.')}</section>`;
  }

  function renderDefects() {
    const rows = state.bugs.filter((b) => matchesSearch(b, ['title', 'projeto_nome', 'status', 'severity', 'assigned_to', 'external_ref']));
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Defeitos</h2><p>Bugs vinculados aos testes e a ferramentas externas.</p></div><button class="qtmc-btn primary" data-action="new-bug" type="button">Novo defeito</button></div>${table(['ID', 'Defeito', 'Projeto', 'Severidade', 'Status', 'Origem'], rows.map((b) => `<tr><td>${esc(b.id)}</td><td><button class="qtmc-link" data-action="open-bug" data-id="${esc(b.id)}" type="button">${esc(b.title || '-')}</button><div class="qtmc-small">${esc(b.external_ref || b.external_url || '-')}</div></td><td>${esc(b.projeto_nome || '-')}</td><td>${badge(b.severity || 'Media')}</td><td>${badge(b.status || 'Aberto')}</td><td>${esc(b.run_nome || '-')} / ${esc(b.case_code || '-')}</td></tr>`).join(''), 'Nenhum defeito.')}</section>`;
  }

  function renderReports() {
    const health = releaseHealth();
    const matrixRows = (state.matrix.cases || []).slice(0, 18).map((c) => `<tr><td>${esc(c.case_code || c.id)}</td><td>${esc(c.titulo)}</td>${(state.matrix.runs || []).slice(0, 5).map((r) => `<td>${badge(state.matrix.matrix[`${c.id}:${r.id}`] || 'Not Run')}</td>`).join('')}</tr>`).join('');
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Relatorios</h2><p>Resumo, rastreabilidade, workload e saude de release.</p></div><div class="qtmc-tabs"><button class="qtmc-btn ghost" data-action="print" type="button">PDF</button><button class="qtmc-btn ghost" data-action="export-json" type="button">JSON</button></div></div><div class="qtmc-grid cols-4">${kpi('Release Health', `${health.score}/100`, health.labelText)}${kpi('Conclusao', `${health.completion}%`, 'Executados')}${kpi('Aprovacao', `${health.approval}%`, 'Passed / Executados')}${kpi('Criticos', health.critical, 'Bugs criticos')}</div><div class="qtmc-grid cols-2"><div class="qtmc-panel"><h3>Status de testes</h3>${chart(state.summary.status || [])}</div><div class="qtmc-panel"><h3>Defeitos e prioridades</h3>${chart(state.summary.priority || [])}</div></div><div class="qtmc-panel"><h3>Matriz de rastreabilidade</h3>${table(['Caso', 'Titulo'].concat((state.matrix.runs || []).slice(0, 5).map((r) => r.nome)), matrixRows, 'Sem matriz ainda.')}</div></section>`;
  }

  function renderPlaceholder(id, title, text) {
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>${esc(title)}</h2><p>${esc(text)}</p></div></div><div class="qtmc-grid cols-3">${['Configuracao', 'Historico', 'API pronta'].map((name) => `<div class="qtmc-panel"><h3>${esc(name)}</h3><p class="qtmc-small" style="margin-top:8px">Modulo integrado ao QA Rail Center e preparado para evolucao com persistencia conforme permissao.</p>${badge('Preparado')}</div>`).join('')}</div></section>`;
  }

  function renderRunDetail() {
    if (!state.runDetail) return '<div class="qtmc-loading">Carregando run...</div>';
    const run = state.runDetail.run;
    const items = (state.runDetail.items || []).filter((i) => matchesSearch(i, ['case_code', 'titulo', 'status', 'assignee', 'section_nome']));
    const total = items.length;
    const passed = items.filter((i) => norm(i.status).includes('pass')).length;
    const failed = items.filter((i) => norm(i.status).includes('fail')).length;
    const blocked = items.filter((i) => norm(i.status).includes('block')).length;
    const notRun = items.filter((i) => !i.status || norm(i.status).includes('not run')).length;
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>${esc(run.nome)}</h2><p>${esc(run.projeto_nome)} / ${esc(run.plan_nome || '-')} / ${esc(run.build || '-')} / ${esc(run.ambiente || '-')}</p></div><div class="qtmc-tabs"><button class="qtmc-btn ghost" data-module="runs" type="button">Voltar</button><button class="qtmc-btn ghost" data-action="start-run" data-id="${esc(run.id)}" type="button">Iniciar</button><button class="qtmc-btn primary" data-action="finish-run" data-id="${esc(run.id)}" type="button">Fechar run</button></div></div><div class="qtmc-grid cols-4">${kpi('Total', total, 'Testes')}${kpi('Passed', passed, 'Aprovados', '#32d583')}${kpi('Failed', failed, 'Falhas', '#fb7185')}${kpi('Blocked', blocked, `Untested ${notRun}`, '#fbbf24')}</div><div class="qtmc-run-layout"><aside class="qtmc-tree">${items.map((item) => `<button class="qtmc-nav-btn" data-action="focus-test" data-id="${esc(item.id)}" type="button"><span>${esc(item.case_code || item.id)}</span>${badge(item.status || 'Not Run')}</button>`).join('')}</aside><div class="qtmc-section">${items.map((item) => executionCard(item, run)).join('')}</div></div></section>`;
  }

  function executionCard(item, run) {
    const steps = item.passos || [];
    return `<article class="qtmc-execution-card" id="test-${esc(item.id)}"><div class="qtmc-execution-top"><div><h3>${esc(item.case_code || item.case_id)} - ${esc(item.titulo)}</h3><div class="qtmc-small">${esc(item.suite_nome || '-')} / ${esc(item.section_nome || '-')} / ${esc(item.prioridade || '-')}</div></div>${badge(item.status || 'Not Run')}</div><div class="qtmc-grid cols-2"><div><div class="qtmc-label">Pre-condicoes</div><div class="qtmc-small">${esc(item.pre_condicoes || item.requirement || '-')}</div></div><div><div class="qtmc-label">Resultado esperado</div><div class="qtmc-small">${esc(item.resultado_esperado || '-')}</div></div></div><ul class="qtmc-step-list">${steps.length ? steps.map((s, i) => `<li><strong>Passo ${i + 1}</strong><div>${esc(s.acao || s.action || '-')}</div><div class="qtmc-small">${esc(s.resultado || s.expected || '-')}</div></li>`).join('') : '<li>Nenhum passo estruturado.</li>'}</ul><div class="qtmc-form-grid"><div class="wide"><label class="qtmc-label">Comentario / resultado observado</label><textarea id="comment-${esc(item.id)}" class="qtmc-textarea">${esc(item.comentario || '')}</textarea></div><div><label class="qtmc-label">Defeito externo</label><input id="defect-${esc(item.id)}" class="qtmc-input" value="${esc(item.defeito || '')}"></div><div><label class="qtmc-label">Evidencia</label><input id="file-${esc(item.id)}" class="qtmc-input" type="file" multiple></div></div><div class="qtmc-tabs">${statusOptions.map((s) => `<button class="qtmc-btn ${s === 'Passed' ? 'primary' : 'ghost'}" data-action="update-test" data-id="${esc(item.id)}" data-status="${esc(s)}" type="button">${esc(label(s))}</button>`).join('')}<button class="qtmc-btn ghost" data-action="new-bug" data-project="${esc(run.projeto_nome)}" data-run-id="${esc(run.id)}" data-run-case-id="${esc(item.id)}" data-case-id="${esc(item.case_id)}" data-title="${esc(item.case_code || '')} - ${esc(item.titulo)}" type="button">Abrir bug</button></div></article>`;
  }

  function render() {
    renderNav();
    let html = '';
    if (state.module === 'dashboard') html = renderDashboard();
    else if (state.module === 'projects') html = renderProjects();
    else if (state.module === 'todos') html = renderTodos();
    else if (state.module === 'milestones') html = renderMilestones();
    else if (state.module === 'suites') html = renderSuitesCases();
    else if (state.module === 'runs') html = renderRuns();
    else if (state.module === 'plans') html = renderPlans();
    else if (state.module === 'defects') html = renderDefects();
    else if (state.module === 'reports') html = renderReports();
    else if (state.module === 'runDetail') html = renderRunDetail();
    else if (state.module === 'requirements') html = renderPlaceholder('requirements', 'Requisitos', 'Rastreabilidade entre requisito, caso, execucao e defeito.');
    else if (state.module === 'automation') html = renderPlaceholder('automation', 'Automacao', 'Importacao futura de JUnit, Robot, Pytest, Playwright, Cypress e API de resultados.');
    else if (state.module === 'importExport') html = renderImportExport();
    else if (state.module === 'admin') html = renderAdmin();
    else if (state.module === 'settings') html = renderSettings();
    else html = renderHelp();
    $('qtmcContent').innerHTML = contextBar() + html;
  }

  function renderImportExport() {
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Importar/Exportar</h2><p>Entrada e saida de casos, resultados e relatorios.</p></div><div class="qtmc-tabs"><a class="qtmc-btn primary" href="/api/qa_center/cases/export${state.project ? `?${qs({ projeto: state.project })}` : ''}">Exportar casos CSV</a><button class="qtmc-btn ghost" data-action="export-json" type="button">Exportar JSON</button></div></div><div class="qtmc-grid cols-3">${['CSV/Excel de casos', 'JUnit/Robot/JSON resultados', 'Matriz de rastreabilidade'].map((name) => `<div class="qtmc-panel"><h3>${esc(name)}</h3><p class="qtmc-small" style="margin-top:8px">Fluxo preparado para validacao, previa e auditoria.</p></div>`).join('')}</div></section>`;
  }

  function renderAdmin() {
    const roles = ['Administrador Geral', 'Test Manager', 'QA Lead', 'Analista de QA', 'Testador', 'Desenvolvedor', 'Leitor'];
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Administracao</h2><p>Usuarios, grupos, permissoes, campos, status, templates e auditoria.</p></div></div>${table(['Perfil', 'Acesso'], roles.map((r) => `<tr><td><strong>${esc(r)}</strong></td><td>Perfil previsto no QA Rail Center com permissoes por projeto e objeto.</td></tr>`).join(''))}<div class="qtmc-panel"><h3>Auditoria recente</h3>${table(['Data', 'Objeto', 'Acao', 'Usuario'], state.activity.slice(0, 20).map((a) => `<tr><td>${esc(a.created_at || '-')}</td><td>${esc(a.entity_type || '-')} #${esc(a.entity_id || '')}</td><td>${esc(a.summary || a.action || '-')}</td><td>${esc(a.by_user || '-')}</td></tr>`).join(''), 'Sem auditoria.')}</div></section>`;
  }

  function renderSettings() {
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Configuracoes</h2><p>Campos customizados, status, prioridades, templates, integracoes e API tokens.</p></div></div><div class="qtmc-grid cols-3">${['Status customizados', 'Campos personalizados', 'Templates', 'Integracoes', 'API Tokens', 'Politica de evidencias'].map((name) => `<div class="qtmc-panel"><h3>${esc(name)}</h3><p class="qtmc-small" style="margin-top:8px">Configuracao prevista para uso global ou por projeto.</p>${badge('Configuravel')}</div>`).join('')}</div></section>`;
  }

  function renderHelp() {
    return `<section class="qtmc-section"><div class="qtmc-section-head"><div><h2>Ajuda</h2><p>Fluxo recomendado para uso real.</p></div></div><div class="qtmc-grid cols-2">${[
      ['1. Criar projeto', 'Admin cria o projeto e configura suites/permissoes.'],
      ['2. Criar estrutura', 'QA cria suite, secoes e casos.'],
      ['3. Aprovar casos', 'Lead revisa e aprova casos prontos.'],
      ['4. Criar run', 'Lead seleciona suite/casos, build, ambiente e responsaveis.'],
      ['5. Executar testes', 'Testador registra resultado, evidencia e bug.'],
      ['6. Fechar run', 'Lead revisa pendencias, gera relatorio e fecha a execucao.']
    ].map((i) => `<div class="qtmc-panel"><h3>${esc(i[0])}</h3><p class="qtmc-small" style="margin-top:8px">${esc(i[1])}</p></div>`).join('')}</div></section>`;
  }

  function options(items, value, text, selected) {
    return (items || []).map((item) => `<option value="${esc(item[value])}" ${String(item[value]) === String(selected || '') ? 'selected' : ''}>${esc(item[text] || item[value])}</option>`).join('');
  }

  function projectOptions(selected) {
    const names = new Set(state.projects.map((p) => p.nome));
    if (state.project) names.add(state.project);
    return `<option value="">Selecione</option>${Array.from(names).sort((a, b) => a.localeCompare(b)).map((name) => `<option value="${esc(name)}" ${name === selected ? 'selected' : ''}>${esc(name)}</option>`).join('')}`;
  }

  function modal(title, body, foot) {
    $('qtmcModalTitle').textContent = title;
    $('qtmcModalBody').innerHTML = body;
    $('qtmcModalFoot').innerHTML = foot || '<button class="qtmc-btn ghost" data-action="close-modal" type="button">Fechar</button>';
    $('qtmcModalBackdrop').classList.add('is-open');
  }

  function closeModal() {
    $('qtmcModalBackdrop').classList.remove('is-open');
  }

  function serialize(form) {
    const data = {};
    new FormData(form).forEach((value, key) => {
      if (data[key] !== undefined) {
        if (!Array.isArray(data[key])) data[key] = [data[key]];
        data[key].push(value);
      } else data[key] = value;
    });
    return data;
  }

  function bindSubmit(id, fn) {
    const form = $(id);
    form && form.addEventListener('submit', async (event) => {
      event.preventDefault();
      try { await fn(form, serialize(form)); } catch (error) { fail(error); }
    });
  }

  function stepRows() {
    return Array.from(document.querySelectorAll('[data-step-row]')).map((row) => ({
      acao: row.querySelector('[name="step_action"]').value,
      dados: row.querySelector('[name="step_data"]').value,
      resultado: row.querySelector('[name="step_expected"]').value
    })).filter((s) => s.acao || s.resultado);
  }

  function addStep(action, data, expected) {
    const list = $('stepRows');
    if (!list) return;
    const index = list.querySelectorAll('[data-step-row]').length + 1;
    const div = document.createElement('div');
    div.className = 'qtmc-form-grid wide';
    div.dataset.stepRow = String(index);
    div.innerHTML = `<div><label class="qtmc-label">Acao ${index}</label><input class="qtmc-input" name="step_action" value="${esc(action || '')}"></div><div><label class="qtmc-label">Dados</label><input class="qtmc-input" name="step_data" value="${esc(data || '')}"></div><div class="wide"><label class="qtmc-label">Resultado esperado</label><input class="qtmc-input" name="step_expected" value="${esc(expected || '')}"></div>`;
    list.appendChild(div);
  }

  function casePicker(project, selected) {
    const chosen = new Set((selected || []).map(String));
    const suites = suiteRows(project);
    return suites.map((suite) => `<div class="qtmc-folder-block"><div class="qtmc-section-head"><h3>${esc(suite.nome)}</h3><span class="qtmc-small">${esc(suite.total_cases || caseRows(project, suite.id).length)} casos</span></div><div class="qtmc-grid cols-2">${caseRows(project, suite.id).map((c) => `<label class="qtmc-flow-step"><input type="checkbox" name="case_ids" value="${esc(c.id)}" ${chosen.has(String(c.id)) ? 'checked' : ''}><strong>${esc(c.case_code || c.id)} - ${esc(c.titulo)}</strong><span>${esc(c.section_nome || '-')} / ${esc(label(c.case_status))}</span></label>`).join('') || '<div class="qtmc-empty">Sem casos.</div>'}</div></div>`).join('') || '<div class="qtmc-empty">Crie suites e casos antes.</div>';
  }

  function openProjectForm() {
    modal('Novo projeto', `<form id="projectForm" class="qtmc-form-grid"><div><label class="qtmc-label">Nome</label><input class="qtmc-input" name="nome" required></div><div><label class="qtmc-label">Responsavel</label><input class="qtmc-input" name="responsavel"></div><div class="wide"><label class="qtmc-label">Descricao</label><textarea class="qtmc-textarea" name="descricao"></textarea></div><div class="wide"><button class="qtmc-btn primary" type="submit">Criar projeto</button></div></form>`);
    bindSubmit('projectForm', async (form, data) => {
      await api('/api/qa_center/catalog/products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      await api('/api/qa_center/projects/enable', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      state.project = data.nome;
      closeModal();
      await refresh('Criando projeto...');
      setModule('suites');
    });
  }

  function openSuiteForm() {
    modal('Add Test Suite', `<form id="suiteForm" class="qtmc-form-grid"><div><label class="qtmc-label">Projeto</label><select class="qtmc-select" name="projeto_nome" required>${projectOptions(state.project)}</select></div><div><label class="qtmc-label">Suite</label><input class="qtmc-input" name="nome" required></div><div class="wide"><label class="qtmc-label">Descricao</label><textarea class="qtmc-textarea" name="descricao"></textarea></div><div class="wide"><button class="qtmc-btn primary" type="submit">Salvar suite</button></div></form>`);
    bindSubmit('suiteForm', async (form, data) => {
      await api('/api/qa_center/suites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      state.project = data.projeto_nome;
      closeModal();
      await refresh('Salvando suite...');
    });
  }

  function openSectionForm(suiteId) {
    const project = state.project || (state.projects[0] && state.projects[0].nome) || '';
    const suites = suiteRows(project);
    modal('Add Section', `<form id="sectionForm" class="qtmc-form-grid"><div><label class="qtmc-label">Suite</label><select class="qtmc-select" name="suite_id" required>${options(suites, 'id', 'nome', suiteId)}</select></div><input type="hidden" name="projeto_nome" value="${esc(project)}"><div><label class="qtmc-label">Secao</label><input class="qtmc-input" name="nome" required></div><div class="wide"><label class="qtmc-label">Descricao</label><textarea class="qtmc-textarea" name="descricao"></textarea></div><div class="wide"><button class="qtmc-btn primary" type="submit">Salvar secao</button></div></form>`);
    bindSubmit('sectionForm', async (form, data) => {
      await api('/api/qa_center/sections', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      closeModal();
      await refresh('Salvando secao...');
    });
  }

  function openCaseForm(defaults) {
    defaults = defaults || {};
    const project = defaults.project || state.project || (state.projects[0] && state.projects[0].nome) || '';
    const suites = suiteRows(project);
    const suiteId = defaults.suite_id || state.selectedSuiteId || (suites[0] && suites[0].id) || '';
    const sections = sectionRows(project, suiteId);
    const sectionId = defaults.section_id || state.selectedSectionId || (sections[0] && sections[0].id) || '';
    modal('Add Case', `<form id="caseForm" class="qtmc-form-grid"><input type="hidden" name="projeto_nome" value="${esc(project)}"><div><label class="qtmc-label">Suite</label><select id="caseSuite" class="qtmc-select" name="suite_id" required>${options(suites, 'id', 'nome', suiteId)}</select></div><div><label class="qtmc-label">Secao</label><select id="caseSection" class="qtmc-select" name="section_id" required>${options(sections, 'id', 'nome', sectionId)}</select></div><div class="wide"><label class="qtmc-label">Titulo</label><input class="qtmc-input" name="titulo" required></div><div><label class="qtmc-label">Tipo</label><select class="qtmc-select" name="tipo"><option>Funcional</option><option>Regressao</option><option>Smoke</option><option>Aceite</option><option>API</option><option>Exploratorio</option><option>BDD</option><option>Automacao</option></select></div><div><label class="qtmc-label">Prioridade</label><select class="qtmc-select" name="prioridade"><option>Critica</option><option>Alta</option><option selected>Media</option><option>Baixa</option></select></div><div><label class="qtmc-label">Status</label><select class="qtmc-select" name="case_status"><option value="DRAFT">Rascunho</option><option value="REVIEW">Em revisao</option><option value="CONFIRMED" selected>Aprovado</option></select></div><div><label class="qtmc-label">Automacao</label><select class="qtmc-select" name="automacao_status"><option>Manual</option><option>Automatizavel</option><option>Automatizado</option></select></div><div class="wide"><label class="qtmc-label">Pre-condicoes</label><textarea class="qtmc-textarea" name="pre_condicoes"></textarea></div><div class="wide"><label class="qtmc-label">Passos</label><div id="stepRows" class="qtmc-grid"></div><button class="qtmc-btn ghost" data-action="add-step" type="button">Adicionar passo</button></div><div class="wide"><label class="qtmc-label">Resultado esperado</label><textarea class="qtmc-textarea" name="resultado_esperado" required></textarea></div><div><label class="qtmc-label">Responsavel</label><input class="qtmc-input" name="default_tester"></div><div><label class="qtmc-label">Tags</label><input class="qtmc-input" name="tags"></div><div class="wide"><button class="qtmc-btn primary" type="submit">Salvar caso</button></div></form>`);
    addStep('Executar a acao principal', '', 'Resultado conforme requisito');
    $('caseSuite').addEventListener('change', (event) => { $('caseSection').innerHTML = options(sectionRows(project, event.target.value), 'id', 'nome'); });
    bindSubmit('caseForm', async (form, data) => {
      const payload = Object.assign({}, data, { passos: stepRows() });
      await api('/api/qa_center/cases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      closeModal();
      await refresh('Salvando caso...');
    });
  }

  function openPlanForm() {
    const project = state.project || (state.projects[0] && state.projects[0].nome) || '';
    modal('Add Test Plan', `<form id="planForm" class="qtmc-form-grid"><input type="hidden" name="projeto_nome" value="${esc(project)}"><div><label class="qtmc-label">Nome do plano</label><input class="qtmc-input" name="nome" required></div><div><label class="qtmc-label">Versao</label><input class="qtmc-input" name="product_version" value="1.0.0"></div><div><label class="qtmc-label">Build</label><input class="qtmc-input" name="build" value="build"></div><div><label class="qtmc-label">Ambiente</label><input class="qtmc-input" name="ambiente" value="QA"></div><div class="wide"><label class="qtmc-label">Descricao</label><textarea class="qtmc-textarea" name="descricao"></textarea></div><div class="wide"><label class="qtmc-label">Casos do plano</label>${casePicker(project)}</div><div class="wide"><button class="qtmc-btn primary" type="submit">Salvar plano</button></div></form>`);
    bindSubmit('planForm', async (form, data) => {
      const case_ids = Array.from(form.querySelectorAll('[name="case_ids"]:checked')).map((input) => Number(input.value));
      await api('/api/qa_center/plans', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, data, { case_ids })) });
      closeModal();
      await refresh('Salvando plano...');
    });
  }

  async function openRunForm(planId) {
    const project = state.project || (state.projects[0] && state.projects[0].nome) || '';
    const plans = projectRows(state.plans, project);
    modal('Add Test Run', `<form id="runForm" class="qtmc-form-grid"><input type="hidden" name="projeto_nome" value="${esc(project)}"><div><label class="qtmc-label">Nome da run</label><input class="qtmc-input" name="nome" required value="Run ${esc(new Date().toLocaleDateString('pt-BR'))}"></div><div><label class="qtmc-label">Plano opcional</label><select id="runPlan" class="qtmc-select" name="plan_id"><option value="">Sem plano</option>${options(plans, 'id', 'nome', planId)}</select></div><div><label class="qtmc-label">Build</label><input class="qtmc-input" name="build" value="build"></div><div><label class="qtmc-label">Ambiente</label><input class="qtmc-input" name="ambiente" value="QA"></div><div><label class="qtmc-label">Testador padrao</label><input class="qtmc-input" name="default_tester" value="${esc(root.dataset.user || '')}"></div><div class="wide"><label class="qtmc-label">Casos executaveis</label><div id="runCases">${casePicker(project)}</div></div><div class="wide"><button class="qtmc-btn primary" type="submit">Criar run</button></div></form>`);
    bindSubmit('runForm', async (form, data) => {
      const case_ids = Array.from(form.querySelectorAll('[name="case_ids"]:checked')).map((input) => Number(input.value));
      if (!case_ids.length) throw new Error('Selecione ao menos um caso para a run.');
      const result = await api('/api/qa_center/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, data, { case_ids })) });
      closeModal();
      await refresh('Criando run...');
      setModule('runDetail', result.id);
    });
  }

  function openBugForm(defaults) {
    defaults = defaults || {};
    modal('Novo defeito', `<form id="bugForm" class="qtmc-form-grid"><input type="hidden" name="run_id" value="${esc(defaults.run_id || '')}"><input type="hidden" name="run_case_id" value="${esc(defaults.run_case_id || '')}"><input type="hidden" name="case_id" value="${esc(defaults.case_id || '')}"><div><label class="qtmc-label">Projeto</label><select class="qtmc-select" name="projeto_nome" required>${projectOptions(defaults.project || state.project)}</select></div><div><label class="qtmc-label">Titulo</label><input class="qtmc-input" name="title" value="${esc(defaults.title || '')}" required></div><div><label class="qtmc-label">Severidade</label><select class="qtmc-select" name="severity"><option>Baixa</option><option selected>Media</option><option>Alta</option><option>Critica</option></select></div><div><label class="qtmc-label">Prioridade</label><select class="qtmc-select" name="priority"><option>Baixa</option><option selected>Media</option><option>Alta</option><option>Critica</option></select></div><div class="wide"><label class="qtmc-label">Descricao</label><textarea class="qtmc-textarea" name="description"></textarea></div><div><label class="qtmc-label">ID externo</label><input class="qtmc-input" name="external_ref"></div><div><label class="qtmc-label">Link externo</label><input class="qtmc-input" name="external_url"></div><div class="wide"><button class="qtmc-btn primary" type="submit">Salvar defeito</button></div></form>`);
    bindSubmit('bugForm', async (form, data) => {
      await api('/api/qa_center/bugs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      closeModal();
      await refresh('Salvando defeito...');
    });
  }

  function openMilestoneForm() {
    modal('Nova milestone', `<form id="milestoneForm" class="qtmc-form-grid"><div><label class="qtmc-label">Projeto</label><select class="qtmc-select" name="projeto_nome" required>${projectOptions(state.project)}</select></div><div><label class="qtmc-label">Nome</label><input class="qtmc-input" name="nome" required></div><div><label class="qtmc-label">Inicio</label><input class="qtmc-input" name="data_inicio" type="date"></div><div><label class="qtmc-label">Fim</label><input class="qtmc-input" name="data_fim" type="date"></div><div class="wide"><label class="qtmc-label">Descricao</label><textarea class="qtmc-textarea" name="descricao"></textarea></div><div class="wide"><button class="qtmc-btn primary" type="submit">Salvar milestone</button></div></form>`);
    bindSubmit('milestoneForm', async (form, data) => {
      await api('/api/qa_center/milestones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      closeModal();
      await refresh('Salvando milestone...');
    });
  }

  async function openCaseDetail(id) {
    const c = await api(`/api/qa_center/cases/${id}`);
    modal(`${c.case_code || c.id} - ${c.titulo}`, `<div class="qtmc-section"><div class="qtmc-grid cols-4">${kpi('Status', label(c.case_status), 'Revisao')}${kpi('Prioridade', c.prioridade || '-', 'Impacto')}${kpi('Suite', c.suite_nome || '-', 'Repositorio')}${kpi('Secao', c.section_nome || '-', 'Arvore')}</div><div class="qtmc-panel"><h3>Detalhes</h3><p class="qtmc-small">${esc(c.pre_condicoes || c.text || '-')}</p></div><div class="qtmc-panel"><h3>Passos</h3><ul class="qtmc-step-list">${(c.passos || []).map((s, i) => `<li><strong>Passo ${i + 1}</strong><div>${esc(s.acao || '-')}</div><div class="qtmc-small">${esc(s.resultado || '-')}</div></li>`).join('') || '<li>Sem passos.</li>'}</ul></div><div class="qtmc-panel"><h3>Resultado esperado</h3><p class="qtmc-small">${esc(c.resultado_esperado || '-')}</p></div><div class="qtmc-tabs"><button class="qtmc-btn ghost" data-action="case-review" data-id="${esc(id)}" type="button">Enviar para revisao</button><button class="qtmc-btn primary" data-action="case-confirm" data-id="${esc(id)}" type="button">Aprovar</button></div></div>`);
  }

  async function openPlanDetail(id) {
    const p = await api(`/api/qa_center/plans/${id}`);
    modal(`Plano #${id}`, `<div class="qtmc-section"><div class="qtmc-grid cols-4">${kpi('Casos', (p.cases || []).length, 'Escopo')}${kpi('Runs', (p.runs || []).length, 'Execucoes')}${kpi('Produto', p.plan.projeto_nome || '-', p.plan.product_version || '-')}${kpi('Build', p.plan.build || '-', p.plan.ambiente || '-')}</div><div class="qtmc-panel"><div class="qtmc-section-head"><h3>${esc(p.plan.nome)}</h3><button class="qtmc-btn primary" data-action="create-run-from-plan" data-id="${esc(id)}" type="button">Gerar run</button></div>${table(['Caso', 'Secao', 'Prioridade', 'Status'], (p.cases || []).map((c) => `<tr><td>${esc(c.case_code || c.id)} - ${esc(c.titulo)}</td><td>${esc(c.section_nome || c.suite_nome || '-')}</td><td>${badge(c.prioridade)}</td><td>${badge(c.case_status)}</td></tr>`).join(''), 'Sem casos.')}</div></div>`);
  }

  async function fetchRunDetail(id) {
    state.runDetail = await api(`/api/qa_center/runs/${id}`);
  }

  async function loadRunDetail(id) {
    state.module = 'runDetail';
    state.currentRunId = String(id);
    state.runDetail = null;
    render();
    await fetchRunDetail(id);
    render();
  }

  async function updateTest(button) {
    const id = button.dataset.id;
    const status = button.dataset.status;
    const comment = $(`comment-${id}`).value.trim();
    if ((status === 'Failed' || status === 'Blocked' || status === 'Retest') && !comment) throw new Error(`${label(status)} exige comentario ou justificativa.`);
    const form = new FormData();
    form.append('status', status);
    form.append('comentario', comment);
    form.append('defeito', $(`defect-${id}`).value.trim());
    Array.from(($(`file-${id}`) || {}).files || []).forEach((f) => form.append('files', f));
    await api(`/api/qa_center/run_cases/${id}`, { method: 'POST', body: form });
    await refresh('Registrando resultado...');
  }

  async function setCaseStatus(id, status) {
    await api(`/api/qa_center/cases/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ case_status: status }) });
    closeModal();
    await refresh('Atualizando caso...');
  }

  async function cloneRun(id) {
    const nome = window.prompt('Nome da run clonada:', `Reteste ${id}`);
    if (!nome) return;
    const result = await api(`/api/qa_center/runs/${id}/clone`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome }) });
    await refresh('Clonando run...');
    setModule('runDetail', result.id);
  }

  async function startRun(id) {
    await api(`/api/qa_center/runs/${id}/start`, { method: 'POST' });
    await refresh('Iniciando run...');
  }

  async function finishRun(id) {
    const pending = (state.runDetail && state.runDetail.items || []).filter((i) => !i.status || i.status === 'Not Run').length;
    const justification = pending ? window.prompt(`Existem ${pending} teste(s) sem resultado. Informe a justificativa:`) : '';
    if (pending && !justification) return;
    await api(`/api/qa_center/runs/${id}/finish`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ justification }) });
    await refresh('Fechando run...');
  }

  function exportJson() {
    const payload = { project: state.project, projects: state.projects, suites: state.suites, sections: state.sections, cases: state.cases, runs: state.runs, plans: state.plans, bugs: state.bugs, reports: state.summary };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'qa_rail_center_export.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function bind() {
    $('qtmcProject').addEventListener('change', async (event) => {
      state.project = event.target.value;
      state.selectedSuiteId = '';
      state.selectedSectionId = '';
      history.replaceState({}, '', modulePath(state.module));
      await refresh('Trocando projeto...');
    });
    $('qtmcSearch').addEventListener('input', (event) => {
      state.search = event.target.value;
      render();
    });
    $('qtmcModalClose').addEventListener('click', closeModal);
    $('qtmcModalBackdrop').addEventListener('click', (event) => { if (event.target.id === 'qtmcModalBackdrop') closeModal(); });
    window.addEventListener('popstate', async () => {
      state.module = routeModule();
      if (state.module === 'runDetail') await loadRunDetail(state.currentRunId);
      else render();
    });
    root.addEventListener('click', async (event) => {
      const moduleButton = event.target.closest('[data-module]');
      if (moduleButton) {
        setModule(moduleButton.dataset.module);
        return;
      }
      const button = event.target.closest('[data-action]');
      if (!button) return;
      try {
        const action = button.dataset.action;
        if (action === 'close-modal') closeModal();
        else if (action === 'new-project') openProjectForm();
        else if (action === 'new-suite') openSuiteForm();
        else if (action === 'new-section') openSectionForm(button.dataset.suiteId || state.selectedSuiteId);
        else if (action === 'new-case') openCaseForm({ suite_id: button.dataset.suiteId, section_id: button.dataset.sectionId });
        else if (action === 'new-plan') openPlanForm();
        else if (action === 'new-run') await openRunForm();
        else if (action === 'new-bug') openBugForm({ project: button.dataset.project, title: button.dataset.title, run_id: button.dataset.runId, run_case_id: button.dataset.runCaseId, case_id: button.dataset.caseId });
        else if (action === 'new-milestone') openMilestoneForm();
        else if (action === 'select-project') { state.project = button.dataset.project; await refresh('Abrindo projeto...'); setModule('suites'); }
        else if (action === 'clear-project') { state.project = ''; state.selectedSuiteId = ''; state.selectedSectionId = ''; await refresh('Abrindo todos os projetos...'); }
        else if (action === 'select-suite') { state.selectedSuiteId = button.dataset.suite; state.selectedSectionId = ''; render(); }
        else if (action === 'select-section') { state.selectedSuiteId = button.dataset.suite; state.selectedSectionId = button.dataset.section; render(); }
        else if (action === 'open-case') await openCaseDetail(button.dataset.id);
        else if (action === 'open-plan') await openPlanDetail(button.dataset.id);
        else if (action === 'open-run') setModule('runDetail', button.dataset.id);
        else if (action === 'create-run-from-plan') await openRunForm(button.dataset.id);
        else if (action === 'clone-run') await cloneRun(button.dataset.id);
        else if (action === 'start-run') await startRun(button.dataset.id);
        else if (action === 'finish-run') await finishRun(button.dataset.id);
        else if (action === 'update-test') await updateTest(button);
        else if (action === 'case-review') await setCaseStatus(button.dataset.id, 'REVIEW');
        else if (action === 'case-confirm') await setCaseStatus(button.dataset.id, 'CONFIRMED');
        else if (action === 'add-step') addStep();
        else if (action === 'print') window.print();
        else if (action === 'export-json') exportJson();
        else if (action === 'focus-test') document.getElementById(`test-${button.dataset.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (error) {
        fail(error);
      }
    });
  }

  async function init() {
    bind();
    state.module = routeModule();
    await refresh('Preparando QA Rail Center...');
  }

  init().catch((error) => {
    $('qtmcContent').innerHTML = `<div class="qtmc-empty">${esc(error.message || error)}</div>`;
  });
})();
