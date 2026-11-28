const baseUrl = (process.env.CQA_BASE_URL || 'http://127.0.0.1:5080').replace(/\/$/, '');
const fs = require('fs');
const path = require('path');
const username = process.env.CQA_USER || 'gestor';
const password = process.env.CQA_PASSWORD || 'x';
let cookie = '';

function ok(message) {
  console.log(`OK  ${message}`);
}

function fail(message) {
  throw new Error(message);
}

function rememberCookie(headers) {
  const raw = headers.get('set-cookie');
  if (!raw) return;
  cookie = raw.split(',').map(part => part.split(';')[0]).join('; ');
}

async function request(route, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${baseUrl}${route}`, Object.assign({ redirect:'manual' }, options, { headers }));
  rememberCookie(res.headers);
  if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location') && (options._redirects || 0) < 5) {
    const next = new URL(res.headers.get('location'), baseUrl);
    return request(`${next.pathname}${next.search}`, Object.assign({}, options, { _redirects:(options._redirects || 0) + 1 }));
  }
  return res;
}

async function json(route, options = {}) {
  const headers = Object.assign({ 'Content-Type':'application/json' }, options.headers || {});
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  const res = await request(route, Object.assign({}, options, { headers, body }));
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch (err) { fail(`${route} nao retornou JSON valido: ${text.slice(0, 120)}`); }
  if (!res.ok || data.ok === false) fail(`${options.method || 'GET'} ${route}: ${res.status} ${data.error || text}`);
  return data;
}

async function page(route) {
  const res = await request(route);
  if (!res.ok && res.status !== 302) fail(`Pagina ${route}: status ${res.status}`);
  ok(`pagina ${route}`);
}

async function pageHtml(route) {
  const res = await request(route);
  if (!res.ok) fail(`Pagina ${route}: status ${res.status}`);
  return res.text();
}

async function login() {
  await request('/login');
  await request('/login', {
    method:'POST',
    headers:{ 'Content-Type':'application/x-www-form-urlencoded' },
    body:new URLSearchParams({ usuario:username, senha:password })
  });
  const me = await json('/api/me');
  if (!me.user) fail('Login nao retornou usuario.');
  ok(`login ${me.user.username || me.user.name}`);
  return me;
}

async function validatePages() {
  const pages = [
    '/inicio',
    '/trabalho',
    '/dashboard',
    '/pipeline',
    '/alocacao',
    '/roi',
    '/relatorios',
    '/ia_center',
    '/ia_casos',
    '/logs',
    '/system_logs',
    '/config',
    '/usuarios',
    '/planner',
    '/planner_projetos',
    '/planner_portfolio',
    '/planner_portfolio/cronograma',
    '/planner_classico',
    '/qa_center'
  ];
  for (const route of pages) await page(route);
  ok('paginas principais');
}

async function validateDashboardsAndAdmin() {
  const overview = await json('/api/home/overview');
  if (!overview.modules || !overview.readiness) fail('Pagina inicial sem visao operacional.');
  if (overview.modules.filter(item => item.endpoint === 'dashboard').length !== 1) fail('Pagina inicial duplicou dashboards.');
  if (overview.modules.some(item => ['planner','planner_projetos','planner_classico'].includes(item.endpoint))) fail('Pagina inicial voltou a duplicar as visoes de planejamento.');
  const shell = await pageHtml('/inicio');
  if (!shell.includes('/static/css/platform-unified.css')) fail('Tema unificado nao foi carregado.');
  if (!shell.includes('data-theme="dark"') || !shell.includes('id="cqThemeToggle"') || !shell.includes('/static/css/theme-corporate.css') || !shell.includes('/static/js/platform-theme.js')) fail('Sistema global de temas nao foi carregado.');
  if (shell.includes('/static/js/v9-premium.js') || shell.includes('/static/js/v10-final.js')) fail('Scripts globais redundantes voltaram ao shell.');
  const configPage = await pageHtml('/config');
  if (configPage.includes('Prontidão V10') || configPage.includes('Snapshot de suporte V9')) fail('Configuracoes voltou a exibir rotulos de versao interna.');
  const iaPage = await pageHtml('/ia_center');
  if (iaPage.includes('Agora a tela mudou de verdade') || iaPage.includes('INTERFACE NOVA')) fail('IA Center voltou a exibir texto de prototipo.');
  const iaSource = fs.readFileSync(path.resolve(__dirname, '..', 'views', 'ia_center.html'), 'utf8');
  if (!iaSource.includes("!e.isComposing") || !iaSource.includes("void enviar()")) fail('Envio por Enter da IA nao esta protegido.');
  const projectPlanner = await pageHtml('/planner_projetos');
  if ((projectPlanner.match(/<!DOCTYPE html>/gi) || []).length !== 1 || (projectPlanner.match(/<html/gi) || []).length !== 1) fail('Planner Projetos contem documento HTML aninhado.');
  const health = await json('/api/platform/health');
  if (!health.health || !Array.isArray(health.modules)) fail('Status global da plataforma incompleto.');
  const projects = await json('/api/platform/projects');
  if (!Array.isArray(projects.rows) || !projects.rows.length) fail('Seletor global sem projetos ativos.');
  const cockpit = await json(`/api/home/project?project_id=${projects.rows[0].id}`);
  if (!cockpit.project || !cockpit.work || !cockpit.quality || !Array.isArray(cockpit.actions)) fail('Cockpit do projeto incompleto.');
  await json('/api/access/catalog');
  await json('/api/users');
  await json('/api/roles/modules');
  await json('/api/login-audit');
  await json('/api/access-audit');
  const weakPassword = await request('/api/users', {
    method:'POST',
    headers:{ 'Content-Type':'application/json' },
    body:JSON.stringify({ name:'Validacao senha', username:`weak_${Date.now()}`, password:'123456', role:'viewer' })
  });
  if (weakPassword.status !== 400) fail('Cadastro de usuario aceitou senha fraca.');
  await json('/api/v20/dashboard/access');
  await json('/api/v19/dashboard/qa');
  await json('/api/v19/dashboard/projetos');
  await json('/api/v19/dashboard/glpi');
  await json('/api/v20/glpi/config');
  ok('dashboards, usuarios e config');
}

async function validateWorkManagement() {
  const projectCatalog = await json('/api/platform/projects');
  const projectId = projectCatalog.rows[0] && projectCatalog.rows[0].id;
  if (!projectId) fail('Gestao do Trabalho sem projeto ativo.');
  const bootstrap = await json(`/api/work/bootstrap?project_id=${projectId}`);
  if (!Array.isArray(bootstrap.statuses) || !bootstrap.statuses.length) fail('Gestao do Trabalho sem fluxo configurado.');
  let milestoneId = bootstrap.milestones && bootstrap.milestones[0] && bootstrap.milestones[0].id;
  let temporaryMilestoneId = null;
  if (!milestoneId) {
    const milestone = await json('/api/centralqa/milestones', {
      method:'POST',
      body:{ project_id:projectId, name:`Entrega Validacao Trabalho ${Date.now()}`, description:'Entrega temporaria da validacao.' }
    });
    milestoneId = milestone.id;
    temporaryMilestoneId = milestone.id;
  }
  const sprint = await json('/api/work/sprints', {
    method:'POST',
    body:{ project_id:projectId, milestone_id:milestoneId, name:`Sprint Validacao ${Date.now()}`, goal:'Validar fluxo operacional.', status:'Planned' }
  });
  const created = await json('/api/work/items', {
    method:'POST',
    body:{
      title:'Validacao Gestao do Trabalho',
      project_id:projectId,
      description:'Item temporario da validacao automatica.',
      type:'Story',
      priority:'High',
      status:'Backlog',
      sprint_id:sprint.id,
      milestone_id:milestoneId,
      labels:['validacao','qa'],
      story_points:2.5
    }
  });
  await json(`/api/work/items/${created.id}`, {
    method:'PUT',
    body:{ title:'Validacao Gestao do Trabalho Editada', component:'Central QA', story_points:3.5 }
  });
  await json(`/api/work/items/${created.id}/transition`, { method:'POST', body:{ status:'Em andamento' } });
  await json(`/api/work/items/${created.id}/comments`, { method:'POST', body:{ body:'Comentario de validacao do fluxo.' } });
  const link = await json(`/api/work/items/${created.id}/links`, {
    method:'POST',
    body:{ relationship:'tests', target_type:'issue', target_ref:'VAL-CQA' }
  });
  const detail = await json(`/api/work/items/${created.id}`);
  if (Number(detail.item.project_id) !== Number(projectId) || Number(detail.item.milestone_id) !== Number(milestoneId) || Number(detail.item.story_points) !== 3.5 || !detail.comments.length || !detail.links.length) fail('Detalhe da demanda nao preservou projeto, entrega, pontos, comentario ou vinculo.');
  const scoped = await json(`/api/work/items?project_id=${projectId}&status=Em%20andamento&milestone_id=${milestoneId}`);
  if (!scoped.rows.some(item => Number(item.id) === Number(created.id))) fail('Item nao apareceu no projeto selecionado.');
  const generatedCase = await json(`/api/work/items/${created.id}/test-case`, { method:'POST', body:{} });
  if (!generatedCase.id) fail('Demanda nao gerou caso de teste rastreado.');
  const generatedCaseDetail = await json(`/api/centralqa/cases/${generatedCase.id}`);
  if (!String(generatedCaseDetail.row.refs || '').includes(created.issue_key)) fail('Caso gerado nao manteve referencia da demanda.');
  await json(`/api/centralqa/cases/${generatedCase.id}`, { method:'DELETE' });
  await json(`/api/work/links/${link.id}`, { method:'DELETE' });
  await json(`/api/work/items/${created.id}`, { method:'DELETE' });
  await json(`/api/work/sprints/${sprint.id}`, { method:'DELETE' });
  if (temporaryMilestoneId) await json(`/api/centralqa/milestones/${temporaryMilestoneId}`, { method:'DELETE' });
  ok('gestao do trabalho');
}

async function validatePlanner() {
  const created = await json('/api/planner/create', {
    method:'POST',
    body:{ demanda:'Validacao Planner', responsavel:'QA', status:'Backlog', observacoes:'Temporario', tipo:'Teste' }
  });
  await json('/api/planner');
  await json('/api/planner/update', {
    method:'POST',
    body:{ id:created.id, demanda:'Validacao Planner Editada', responsavel:'QA', status:'Em andamento', observacoes:'Editado', tipo:'Teste' }
  });
  await json('/api/planner/move', { method:'POST', body:{ id:created.id, status:'Concluido' } });
  await json(`/api/planner/historico/${created.id}`);
  await json('/api/planner/delete', { method:'POST', body:{ id:created.id } });
  await json('/config/pesos/status');
  await json('/config/pesos/projeto');
  ok('planner kanban');
}

async function validatePortfolio() {
  const created = await json('/api/planner_portfolio/novo', {
    method:'POST',
    body:{
      projeto:'Validacao Portfolio',
      modulo:'QA',
      area_solicitante:'Qualidade',
      gp:'Gestor',
      responsavel:'QA',
      Status:'Em andamento',
      Etapa:'Backlog'
    }
  });
  await json('/api/planner_portfolio');
  await json('/api/planner_portfolio/congelados');
  await json('/api/planner_portfolio/cancelados');
  await json('/api/planner_portfolio/concluidos_todos');
  await json('/api/planner_portfolio/editar', {
    method:'POST',
    body:{ id:created.id, Projeto_Demanda:'Validacao Portfolio Editada', 'Módulo':'QA', 'Área_solicitante':'Qualidade', Gestor_de_Projetos:'Gestor', Recurso_Ativo:'QA', Status:'Em andamento', Etapa:'Execucao' }
  });
  await json('/api/planner_portfolio/move', { method:'POST', body:{ id:created.id, etapa:'Concluido', responsavel:'QA' } });
  await json(`/api/planner_portfolio/historico/${created.id}`);
  await json('/api/planner_portfolio/deletar', { method:'POST', body:{ id:created.id } });
  ok('planner projetos');
}

async function validatePlannerClassico() {
  const created = await json('/api/planner_classico/novo', {
    method:'POST',
    body:{ projeto:'Validacao Classico', titulo:'Item temporario', responsavel:'QA', status:'Nao iniciado', etapa:'Iniciacao' }
  });
  await json('/api/planner_classico');
  await json('/api/planner_classico/config');
  await json('/api/planner_classico/editar', {
    method:'POST',
    body:{ id:created.id, projeto:'Validacao Classico', titulo:'Item temporario editado', responsavel:'QA', status:'Em andamento', etapa:'Execucao' }
  });
  await json('/api/planner_classico/move', { method:'POST', body:{ id:created.id, etapa:'Concluido' } });
  await json(`/api/planner_classico/historico/${created.id}`);
  await json('/api/planner_classico/deletar', { method:'POST', body:{ id:created.id } });
  ok('planner classico');
}

async function validateBusinessModules() {
  await json('/api/alocacao');
  await json('/api/alocacao/v2');
  await json('/api/roi');
  await request('/api/roi/exportar');
  const projects = await json('/api/relatorios/projetos');
  const firstProject = (projects.projetos || [])[0];
  if (firstProject) {
    await json('/api/relatorios/memorial', { method:'POST', body:{ projeto:firstProject, modo:'executivo' } });
  }
  ok('alocacao, ROI e relatorios');
}

async function validateIa() {
  const projectCatalog = await json('/api/platform/projects');
  const activeProject = projectCatalog.rows[0];
  const config = await json('/api/config/get');
  if ('api_key' in config || 'hf_key' in config || 'chave_api' in config) fail('Configuracao da IA expos credencial no frontend.');
  const providers = await json('/api/ia/providers');
  if (!Array.isArray(providers.providers) || !providers.providers.length) fail('Catalogo de providers IA vazio.');
  const diagnose = await json('/api/ia/auto-diagnose');
  const order = diagnose.auto_order || [];
  if (order.indexOf('pollinations') < 0 || (order.indexOf('ollama') >= 0 && order.indexOf('pollinations') > order.indexOf('ollama'))) fail('Roteador IA nao prioriza a rota online antes do Ollama.');
  if (order.indexOf('lmstudio') >= 0 && order.indexOf('pollinations') > order.indexOf('lmstudio')) fail('Roteador IA nao prioriza a rota online antes do LM Studio.');
  await json('/api/v16/ia/provider_status');
  await json('/api/config/test', { method:'POST', body:{ provider:'local', model:'centralqa-local', prompt:'Responda somente: ok' } });
  const moduleReply = await json('/api/ia/modulo', { method:'POST', body:{ provider:'local', project_id:activeProject && activeProject.id, module:'QA Center', action:'resumo', prompt:'Resuma esta tela para validacao automatica.', page_text:'Tela de teste automatizado da plataforma Central QA.' } });
  if (!moduleReply.reply) fail('IA por modulo nao retornou resposta.');
  const chat = await json('/api/ia/chats/create', { method:'POST', body:{ title:'Validacao IA' } });
  await json('/api/ia/chats');
  await json('/api/ia/chats/rename', { method:'POST', body:{ id:chat.id || chat.chat_id, title:'Validacao IA Editada' } });
  await json(`/api/ia/messages/${chat.id || chat.chat_id}`);
  await json('/api/ia/prompts');
  const context = await json(`/api/ia/platform-context${activeProject ? `?project_id=${activeProject.id}` : ''}`);
  if (activeProject && !String(context.context || '').includes(activeProject.name)) fail('IA nao recebeu o contexto do projeto ativo.');
  await json('/api/ia/estatisticas');
  await json('/api/ia/chats/delete', { method:'POST', body:{ id:chat.id || chat.chat_id } });
  ok('IA Center');
}

async function main() {
  await login();
  await validatePages();
  await validateDashboardsAndAdmin();
  await validateWorkManagement();
  await validatePlanner();
  await validatePortfolio();
  await validatePlannerClassico();
  await validateBusinessModules();
  await validateIa();
  console.log('Plataforma validada de ponta a ponta.');
}

main().catch(err => {
  console.error(`ERRO ${err.message}`);
  process.exit(1);
});
