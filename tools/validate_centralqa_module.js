const fs = require('fs');
const path = require('path');

const baseUrl = (process.env.CQA_BASE_URL || 'http://127.0.0.1:5080').replace(/\/$/, '');
const username = process.env.CQA_USER || 'gestor';
const password = process.env.CQA_PASSWORD || 'x';
let cookie = '';
const created = {};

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
  return res;
}

async function json(route, options = {}) {
  const headers = Object.assign({ 'Content-Type':'application/json' }, options.headers || {});
  const res = await request(route, Object.assign({}, options, {
    headers,
    body:options.body === undefined ? undefined : JSON.stringify(options.body)
  }));
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch (err) { fail(`${route} nao retornou JSON valido: ${text.slice(0, 120)}`); }
  if (!res.ok || data.ok === false) fail(`${options.method || 'GET'} ${route}: ${res.status} ${data.error || text}`);
  return data;
}

async function page(route) {
  const res = await request(route);
  if (!res.ok) fail(`Pagina ${route}: status ${res.status}`);
  const html = await res.text();
  if (!html.includes('centralqaRailApp')) fail(`Pagina ${route} nao carregou o shell Central QA.`);
  ok(`pagina ${route}`);
}

async function login() {
  await request('/login');
  const body = new URLSearchParams({ usuario:username, senha:password });
  await request('/login', {
    method:'POST',
    headers:{ 'Content-Type':'application/x-www-form-urlencoded' },
    body
  });
  const me = await json('/api/centralqa/auth/me');
  if (!me.can || !me.can.view) fail('Login sem permissao para Central QA.');
  ok(`login ${me.user && (me.user.username || me.user.name) || username} como ${me.localRole}`);
  return me;
}

function validateFrontendActions() {
  const file = path.resolve(__dirname, '..', 'static', 'js', 'centralqa-rail.js');
  const src = fs.readFileSync(file, 'utf8');
  const actionAttrs = [...src.matchAll(/data-action="([^"]+)"/g)]
    .map(match => match[1].replace(/\$\{[^}]+\}/g, '').trim())
    .filter(Boolean);
  const actions = [...new Set(actionAttrs)].sort();
  const handled = new Set([...src.matchAll(/action === '([^']+)'/g)].map(match => match[1]));
  const missing = actions.filter(action => !handled.has(action));
  if (missing.length) fail(`Botoes sem handler: ${missing.join(', ')}`);
  ok(`${actions.length} acoes de interface com handler`);
}

async function cleanupProject(id) {
  if (created.workId) await json('/api/planner/delete', { method:'POST', body:{ id:created.workId } }).catch(() => {});
  if (created.sprintId) await json(`/api/work/sprints/${created.sprintId}`, { method:'DELETE' }).catch(() => {});
  if (!id) return;
  const detail = await json(`/api/centralqa/projects/${id}`).catch(() => null);
  if (detail && detail.project && Number(detail.project.is_active) === 1) {
    await request(`/api/centralqa/projects/${id}`, { method:'DELETE' });
  }
  await request(`/api/centralqa/projects/${id}?hard=1`, {
    method:'DELETE',
    headers:{ 'Content-Type':'application/json' },
    body:JSON.stringify({ confirm_name:detail && detail.project && detail.project.name || '' })
  });
}

async function runCrudFlow(me) {
  const stamp = Date.now();
  const project = await json('/api/centralqa/projects', {
    method:'POST',
    body:{
      name:`Validacao Central QA ${stamp}`,
      project_key:`V${String(stamp).slice(-6)}`,
      description:'Projeto temporario criado pela validacao automatica.',
      type:'Multi Suite',
      announcement:'Validacao em andamento.'
    }
  });
  created.projectId = project.id;
  ok('criar projeto');
  const members = await json(`/api/centralqa/projects/${project.id}/members`);
  if (!members.restricted || !members.rows.some(row => row.membership_id && Number(row.membership_active) === 1)) {
    fail('Projeto novo nao restringiu acesso ao membro criador.');
  }
  ok('permissoes por projeto');

  await json(`/api/centralqa/projects/${project.id}`, { method:'DELETE' });
  const archived = await json(`/api/centralqa/projects/${project.id}`);
  if (Number(archived.project && archived.project.is_active) !== 0) fail('Projeto nao foi arquivado.');
  await json(`/api/centralqa/projects/${project.id}/restore`, { method:'POST', body:{} });
  const restored = await json(`/api/centralqa/projects/${project.id}`);
  if (Number(restored.project && restored.project.is_active) !== 1) fail('Projeto nao foi restaurado.');
  ok('arquivar e restaurar projeto');

  let requiredFieldId = null;
  if (me.can && me.can.admin) {
    const requiredField = await json('/api/centralqa/settings/custom-fields', {
      method:'POST',
      body:{ project_id:project.id, entity_type:'case', label:'Criterio de aceite', type:'text', options:[], is_required:true }
    });
    requiredFieldId = requiredField.id;
  }

  const suite = await json(`/api/centralqa/projects/${project.id}/suites`, {
    method:'POST',
    body:{ name:'Suite Validacao', description:'Suite temporaria.' }
  });
  await json(`/api/centralqa/suites/${suite.id}`, {
    method:'PUT',
    body:{ name:'Suite Validacao Editada', description:'Suite temporaria editada.' }
  });
  ok('criar e editar suite');

  const section = await json(`/api/centralqa/suites/${suite.id}/sections`, {
    method:'POST',
    body:{ name:'Secao Validacao', description:'Secao temporaria.' }
  });
  await json(`/api/centralqa/sections/${section.id}`, {
    method:'PUT',
    body:{ name:'Secao Validacao Editada', description:'Secao temporaria editada.' }
  });
  ok('criar e editar secao');

  const testCase = await json('/api/centralqa/cases', {
    method:'POST',
    body:{
      section_id:section.id,
      title:'Caso de validacao automatica Central QA',
      type:'Functional',
      priority:'High',
      status:'Approved',
      preconditions:'Ambiente QA disponivel.',
      estimate:'3m',
      refs:'VAL-CQA',
      custom_fields:requiredFieldId ? { [`field_${requiredFieldId}`]:'Aceite validado automaticamente.' } : {},
      steps:[
        { action:'Acessar o fluxo validado.', expected_result:'Tela abre sem erro.' },
        { action:'Executar a acao principal.', expected_result:'Resultado fica registrado.' }
      ]
    }
  });
  const caseDetail = await json(`/api/centralqa/cases/${testCase.id}/detail`);
  if (requiredFieldId && caseDetail.row.custom_fields[`field_${requiredFieldId}`] !== 'Aceite validado automaticamente.') {
    fail('Campo customizado obrigatorio nao foi preservado no caso.');
  }
  ok('criar e abrir caso');

  const milestone = await json('/api/centralqa/milestones', {
    method:'POST',
    body:{ project_id:project.id, name:'Entrega Validacao', description:'Entrega temporaria.' }
  });
  const sprint = await json('/api/work/sprints', {
    method:'POST',
    body:{ project_id:project.id, milestone_id:milestone.id, name:'Sprint QA Validacao', goal:'Cobrir entrega no command center.', status:'Planned' }
  });
  created.sprintId = sprint.id;
  const workItem = await json('/api/work/items', {
    method:'POST',
    body:{ project_id:project.id, milestone_id:milestone.id, sprint_id:sprint.id, title:'Historia rastreavel da entrega', type:'Story', priority:'High', status:'Em andamento', labels:['release'], story_points:3 }
  });
  created.workId = workItem.id;
  const workScoped = await json(`/api/work/items?project_id=${project.id}&milestone_id=${milestone.id}`);
  if (!workScoped.rows.some(row => Number(row.id) === Number(workItem.id))) fail('Demanda nao ficou vinculada a entrega.');
  const plan = await json('/api/centralqa/plans', {
    method:'POST',
    body:{ project_id:project.id, milestone_id:milestone.id, name:'Plano Validacao', configurations:['Chrome / QA','Edge / QA'] }
  });
  await json(`/api/centralqa/plans/${plan.id}`);
  await json(`/api/centralqa/plans/${plan.id}/matrix`);
  ok('criar milestone e plano');

  const run = await json('/api/centralqa/runs', {
    method:'POST',
    body:{
      project_id:project.id,
      plan_id:plan.id,
      milestone_id:milestone.id,
      name:'Run Validacao',
      config:'Chrome / QA',
      case_ids:[testCase.id]
    }
  });
  await json(`/api/centralqa/runs/${run.id}`);
  const tests = await json(`/api/centralqa/runs/${run.id}/tests`);
  if (!tests.rows.length) fail('Run criada sem testes.');
  ok('criar run com casos');

  await json(`/api/centralqa/tests/${tests.rows[0].id}/results`, {
    method:'POST',
    body:{ status:'Passed', comment:'Resultado registrado pela validacao automatica.', elapsed:'1m' }
  });
  await json(`/api/centralqa/runs/${run.id}/close`, { method:'POST', body:{ force:true } });
  ok('registrar resultado e fechar run');

  const releaseDetail = await json(`/api/centralqa/milestones/${milestone.id}/detail`);
  if (!releaseDetail.gate || !releaseDetail.summary || !releaseDetail.work.length || !releaseDetail.runs.length) fail('Command center da entrega nao consolidou escopo, gate e execucoes.');
  await json(`/api/centralqa/milestones/${milestone.id}/decision`, {
    method:'POST',
    body:{ decision:'Approved with restrictions', rationale:'Validacao automatica aprovou o fluxo com pendencias controladas.', conditions:'Monitorar pos-release.' }
  });
  const releaseAfterDecision = await json(`/api/centralqa/milestones/${milestone.id}/detail`);
  if (!releaseAfterDecision.latestDecision || releaseAfterDecision.latestDecision.decision !== 'Approved with restrictions') fail('Decisao da entrega nao ficou registrada.');
  ok('command center e decisao de entrega');

  const defect = await json('/api/centralqa/defects', {
    method:'POST',
    body:{ project_id:project.id, title:'Defeito temporario validacao', description:'Criado pela validacao.', severity:'Low', priority:'Low' }
  });
  await json(`/api/centralqa/defects/${defect.id}`, {
    method:'PUT',
    body:{ status:'Closed', title:'Defeito temporario validacao encerrado' }
  });
  ok('criar e editar defeito');

  await json(`/api/centralqa/reports/project/${project.id}`);
  await json(`/api/centralqa/reports/executive?project_id=${project.id}&period=30`);
  await json(`/api/centralqa/reports/activity?project_id=${project.id}`);
  ok('relatorios do projeto');

  if (me.can && me.can.admin) {
    const field = await json('/api/centralqa/settings/custom-fields', {
      method:'POST',
      body:{ project_id:project.id, entity_type:'case', label:'Campo Validacao', type:'text', options:[], is_required:false }
    });
    const config = await json('/api/centralqa/settings/configurations', {
      method:'POST',
      body:{ project_id:project.id, group_name:'Browser', name:'Validacao Browser' }
    });
    await json('/api/centralqa/settings', {
      method:'POST',
      body:{ jira_url:'', jira_project:'', github_repo:'', webhook_url:'', result_statuses:['Passed','Failed','Blocked','Skipped','Untested','Retest'], case_statuses:['Draft','Review','Approved','Needs Update','Obsolete'], case_template:'Template validado.' }
    });
    await request(`/api/centralqa/settings/custom-fields/${field.id}`, { method:'DELETE' });
    await request(`/api/centralqa/settings/configurations/${config.id}`, { method:'DELETE' });
    ok('settings admin');
  } else {
    ok('settings admin ignorado para perfil sem admin');
  }

  await cleanupProject(project.id);
  ok('limpar dados temporarios');
}

async function main() {
  validateFrontendActions();
  const me = await login();
  const bootstrap = await json('/api/centralqa/bootstrap');
  if (!bootstrap.projects || !bootstrap.projects.length) fail('Bootstrap sem projetos.');
  const projectId = bootstrap.projects[0].id;
  await page('/qa_center');
  await page('/qa_center/projects');
  await page('/qa_center/cases');
  await page('/qa_center/runs');
  await page('/qa_center/plans');
  await page('/qa_center/milestones');
  await page('/qa_center/reports');
  await json(`/api/centralqa/dashboard?project_id=${projectId}`);
  await json(`/api/centralqa/projects/${projectId}/suites`);
  await json(`/api/centralqa/cases?project_id=${projectId}`);
  await json(`/api/centralqa/projects/${projectId}/runs`);
  await json(`/api/centralqa/milestones?project_id=${projectId}`);
  await json('/api/centralqa/settings');
  ok('rotas e APIs principais');
  await runCrudFlow(me);
  console.log('Central QA validado de ponta a ponta.');
}

main().catch(async err => {
  console.error(`ERRO ${err.message}`);
  await cleanupProject(created.projectId).catch(() => {});
  process.exit(1);
});
