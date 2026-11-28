require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const nunjucks = require('nunjucks');
const multer = require('multer');
const XLSX = require('xlsx');

const db = require('./src/db');
const { ALL_PERMISSIONS, hashPassword, verifyPassword, getUserByUsername, permissionsForUser, logLogin, attachUser, requireLogin, requirePermission } = require('./src/auth');
const H = require('./src/helpers');

const app = express();
const PORT = Number(process.env.PORT || 5080);
const HOST = process.env.HOST || '0.0.0.0';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

app.disable('x-powered-by');
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(express.json({ limit: '50mb' }));
app.use(session({
  name: 'centralqa.sid',
  secret: process.env.SESSION_SECRET || 'centralqa-node-dev-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 }
}));
app.use('/static', express.static(path.join(__dirname, 'static')));
app.use('/img', express.static(path.join(__dirname, 'img')));
app.use('/qa/uploads', express.static(path.join(__dirname, 'data', 'qa_uploads')));
app.use('/qacenter_v2_static', express.static(path.join(__dirname, 'qacenter_v2_static')));

const env = nunjucks.configure(path.join(__dirname, 'views'), { autoescape: true, express: app, noCache: true, watch: false });
env.addFilter('tojson', v => JSON.stringify(v || {}));
env.addGlobal('range', function(start, stop, step=1){ const out=[]; if(stop===undefined){stop=start; start=0;} for(let i=start; step>0?i<stop:i>stop; i+=step) out.push(i); return out; });

const MENU = [
  { endpoint:'dashboard', label:'Dashboard QA', icon:'🧪', permission:'dashboard_qa', group:'dashboard', tab:'qa' },
  { endpoint:'dashboard', label:'Dashboard Projetos', icon:'📁', permission:'dashboard_projetos', group:'dashboard', tab:'projetos' },
  { endpoint:'dashboard', label:'Dashboard GLPI', icon:'🎧', permission:'dashboard_glpi', group:'dashboard', tab:'glpi' },
  { endpoint:'planner', label:'Planner Kanban', icon:'🗂️', permission:'planner', group:'planner' },
  { endpoint:'planner_projetos', label:'Planner Projetos', icon:'📁', permission:'planner_projetos', group:'planner' },
  { endpoint:'planner_classico', label:'Planner Tradicional', icon:'🧭', permission:'planner_classico', group:'planner' },
  { endpoint:'pipeline', label:'Pipeline QA', icon:'🔁', permission:'pipeline' },
  { endpoint:'qa_center', label:'QA Center', icon:'✅', permission:'qa_center' },
  { endpoint:'ia_center', label:'IA Center', icon:'🤖', permission:'ia_center' },
  { endpoint:'relatorios', label:'Relatórios', icon:'📄', permission:'relatorios' },
  { endpoint:'roi', label:'ROI', icon:'💰', permission:'roi' },
  { endpoint:'alocacao', label:'Alocação', icon:'👥', permission:'alocacao' },
  { endpoint:'logs', label:'Logs', icon:'🧾', permission:'logs' },
  { endpoint:'usuarios', label:'Usuários', icon:'🔐', permission:'users' },
  { endpoint:'config', label:'Configurações', icon:'⚙️', permission:'config' }
];
const ROLES = ['admin','gestor','qa','dev','viewer'];
const PERMISSION_CATALOG = [
  { key:'dashboard', label:'Dashboard geral', icon:'📊', group:'dashboard' },
  { key:'dashboard_qa', label:'Dashboard QA', icon:'🧪', group:'dashboard' },
  { key:'dashboard_projetos', label:'Dashboard Projetos', icon:'📁', group:'dashboard' },
  { key:'dashboard_glpi', label:'Dashboard GLPI', icon:'🎧', group:'glpi' },
  { key:'glpi_config', label:'Configurar GLPI', icon:'⚙️', group:'glpi' },
  { key:'planner', label:'Planner Kanban', icon:'🗂️', group:'planner' },
  { key:'planner_projetos', label:'Planner Projetos', icon:'📁', group:'planner' },
  { key:'planner_classico', label:'Planner Tradicional', icon:'🧭', group:'planner' },
  { key:'pipeline', label:'Pipeline QA', icon:'🔁', group:'qa' },
  { key:'alocacao', label:'Alocação', icon:'👥', group:'planner' },
  { key:'qa_center', label:'QA Center', icon:'✅', group:'qa' },
  { key:'relatorios', label:'Relatórios', icon:'📄', group:'outros' },
  { key:'roi', label:'ROI', icon:'💰', group:'planner' },
  { key:'ia_center', label:'IA Center', icon:'🤖', group:'ia' },
  { key:'logs', label:'Logs', icon:'🧾', group:'admin' },
  { key:'config', label:'Configurações', icon:'⚙️', group:'admin' },
  { key:'users', label:'Perfis e usuários', icon:'🔐', group:'admin' }
];
const FEATURE_FLAGS = [
  { key:'qa_evidence_required', label:'Exigir evidência em falhas/bloqueios', group:'QA Center' },
  { key:'advanced_reports', label:'Relatórios avançados', group:'Relatórios' }
];

app.use(attachUser);
app.use((req, res, next) => {
  res.locals.viewData = (extra={}) => {
    const permissions = req.userPermissions || [];
    const allowed = item => !item.permission || permissions.includes(item.permission) || (req.user && String(req.user.role).toLowerCase()==='admin');
    const menu_items = MENU.filter(allowed);
    const planner_items = menu_items.filter(i => i.group === 'planner');
    const dashboard_items = menu_items.filter(i => i.group === 'dashboard');
    const main_menu_items = menu_items.filter(i => !i.group);
    const current_user = req.user || { username:'', name:'Usuário', role:'viewer' };
    return Object.assign({
      current_user,
      roles: ROLES,
      avatar: String(current_user.name || current_user.username || 'U').slice(0,1).toUpperCase(),
      menu_items, planner_items, dashboard_items, main_menu_items,
      request: { endpoint: extra.endpoint || req.routeName || '' },
      endpoint: extra.endpoint || req.routeName || '',
      security_notice: req.session.security_notice || '',
      role_has_permission: (role, perm) => permissions.includes(perm) || String(role||'').toLowerCase()==='admin'
    }, extra);
  };
  next();
});

function page(route, template, permission, endpoint) {
  app.get(route, requirePermission(permission), (req, res) => res.render(template, res.locals.viewData({ endpoint: endpoint || route.replace('/','') || 'dashboard' })));
}
function ok(res, data={}) { res.json(Object.assign({ ok:true }, data)); }
function rows(res, data=[]) { res.json(data || []); }
async function log(modulo, mensagem, tipo='INFO', usuario='') {
  try { await db.run('main', 'INSERT INTO logs(tipo, modulo, usuario, mensagem, data, data_hora, acao) VALUES(?,?,?,?,?,?,?)', [tipo, modulo, usuario, mensagem, H.now(), H.now(), mensagem]); } catch(e) {}
}

// Auth
app.get('/login', (req, res) => res.render('login.html', { erro:null, aviso:null, usuario:'' }));
app.post('/login', async (req, res) => {
  const username = (req.body.usuario || req.body.username || '').trim();
  const senha = req.body.senha || req.body.password || '';
  const user = await getUserByUsername(username);
  if (!user || Number(user.is_active) === 0) {
    await logLogin(username, false, req, 'Usuário inexistente/inativo');
    return res.status(401).render('login.html', { erro:'Usuário ou senha inválidos.', aviso:null, usuario:username });
  }
  let valid = false;
  try { valid = verifyPassword(senha, user.password_hash); } catch(e) { console.error('hash verify:', e.message); }
  if (!valid && process.env.ALLOW_PASSWORD_BYPASS === 'true') valid = true;
  if (!valid) {
    await db.run('main', 'UPDATE users SET failed_login_count=coalesce(failed_login_count,0)+1 WHERE id=?', [user.id]).catch(()=>{});
    await logLogin(username, false, req, 'Senha inválida');
    return res.status(401).render('login.html', { erro:'Usuário ou senha inválidos.', aviso:null, usuario:username });
  }
  req.session.userId = user.id;
  await db.run('main', 'UPDATE users SET last_login_at=?, last_login_ip=?, failed_login_count=0 WHERE id=?', [H.now(), req.ip, user.id]).catch(()=>{});
  await logLogin(username, true, req, 'OK');
  res.redirect('/dashboard');
});
app.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/login')));
app.get('/', requireLogin, (req, res) => res.redirect('/dashboard'));

// Pages
page('/dashboard', 'dashboard.html', 'dashboard', 'dashboard');
page('/pipeline', 'pipeline.html', 'pipeline', 'pipeline');
page('/alocacao', 'alocacao.html', 'alocacao', 'alocacao');
page('/roi', 'roi.html', 'roi', 'roi');
page('/relatorios', 'relatorios.html', 'relatorios', 'relatorios');
page('/ia_center', 'ia_center.html', 'ia_center', 'ia_center');
page('/ia_casos', 'ia_casos.html', 'ia_center', 'ia_center');
page('/logs', 'logs.html', 'logs', 'logs');
page('/system_logs', 'logs.html', 'logs', 'logs');
page('/config', 'config.html', 'config', 'config');
page('/usuarios', 'usuarios.html', 'users', 'usuarios');
page('/planner', 'planner.html', 'planner', 'planner');
page('/planner_projetos', 'planner_projetos.html', 'planner_projetos', 'planner_projetos');
page('/planner_portfolio', 'planner_projetos.html', 'planner_projetos', 'planner_projetos');
page('/planner_portfolio/cronograma', 'cronograma.html', 'planner_projetos', 'planner_projetos');
page('/planner_classico', 'planner_classico.html', 'planner_classico', 'planner_classico');
page('/qa_center', 'qa_center_overview.html', 'qa_center', 'qa_center');
page('/qa_center/projects', 'qa_center_projects.html', 'qa_center', 'qa_center_projects');
page('/qa_center/catalog', 'qa_center_catalog.html', 'qa_center', 'qa_center_catalog');
page('/qa_center/plans', 'qa_center_plans.html', 'qa_center', 'qa_center_plans');
page('/qa_center/milestones', 'qa_center_milestones.html', 'qa_center', 'qa_center_milestones');
page('/qa_center/cases', 'qa_center_cases.html', 'qa_center', 'qa_center_cases');
page('/qa_center/runs', 'qa_center_runs.html', 'qa_center', 'qa_center_runs');
page('/qa_center/executions', 'qa_center_executions.html', 'qa_center', 'qa_center_executions');
page('/qa_center/reports', 'qa_center_reports.html', 'qa_center', 'qa_center_reports');
app.get('/qa_center/runs/:run_id', requirePermission('qa_center'), (req, res) => res.render('qa_center_run_detail.html', res.locals.viewData({ endpoint:'qa_center_run_detail', run_id:req.params.run_id })));

// Users / Access
async function ensureAccessTables(){
  await db.run('main','CREATE TABLE IF NOT EXISTS user_feature_flags (user_id INTEGER, flag TEXT, allowed INTEGER DEFAULT 0, updated_by TEXT, updated_at TEXT, PRIMARY KEY(user_id, flag))').catch(()=>{});
  await db.run('main','CREATE UNIQUE INDEX IF NOT EXISTS idx_user_module_permissions_unique ON user_module_permissions(user_id, permission)').catch(()=>{});
}
async function rolePermissionMatrix(){
  const rows=await db.all('main','SELECT role,permission,allowed FROM role_module_permissions ORDER BY role,permission').catch(()=>[]);
  const matrix={};
  for(const role of ROLES) matrix[role]={};
  for(const r of rows){ if(!matrix[r.role]) matrix[r.role]={}; matrix[r.role][r.permission]=Number(r.allowed)===1; }
  for(const p of ALL_PERMISSIONS) matrix.admin[p]=true;
  return matrix;
}
async function userFeatureFlags(userId){
  await ensureAccessTables();
  const rows=await db.all('main','SELECT flag,allowed FROM user_feature_flags WHERE user_id=?',[userId]).catch(()=>[]);
  return Object.fromEntries(rows.map(r=>[r.flag, Number(r.allowed)===1]));
}
async function effectivePermissionMap(user){
  const roleMatrix=await rolePermissionMatrix();
  const inherited=roleMatrix[String(user.role||'viewer').toLowerCase()] || {};
  const overrides=await db.all('main','SELECT permission,allowed FROM user_module_permissions WHERE user_id=?',[user.id]).catch(()=>[]);
  const overrideMap=new Map(overrides.map(r=>[r.permission, Number(r.allowed)===1]));
  const out={};
  for(const m of PERMISSION_CATALOG){
    const isAdmin=String(user.role||'').toLowerCase()==='admin';
    const hasOverride=overrideMap.has(m.key);
    const inheritedAllowed=isAdmin || inherited[m.key]===true;
    const effective=isAdmin || (hasOverride ? overrideMap.get(m.key) : inheritedAllowed);
    out[m.key]={ key:m.key, state:isAdmin?'admin':(hasOverride ? (overrideMap.get(m.key)?'allow':'deny') : 'inherit'), inherited:inheritedAllowed, effective };
  }
  return out;
}
async function auditAccess(actor, target, action, detail){
  await db.run('main','INSERT INTO access_audit(actor,target_user,action,detail,created_at) VALUES(?,?,?,?,?)',[actor||'system',target||'',action,typeof detail==='string'?detail:JSON.stringify(detail||{}),H.now()]).catch(()=>{});
}
app.get('/api/me', requireLogin, async (req, res) => res.json({ user:req.user, permissions:req.userPermissions || [] }));
app.get('/api/access/catalog', requirePermission('users'), async (req,res)=>res.json({ roles:ROLES, modules:PERMISSION_CATALOG, feature_flags:FEATURE_FLAGS, role_permissions:await rolePermissionMatrix() }));
app.get('/api/users', requirePermission('users'), async (req,res)=>{
  const users = await db.all('main', 'SELECT id,name,username,email,role,is_active,last_login_at,failed_login_count,locked_until,must_change_password,access_notes FROM users ORDER BY name, username');
  for(const u of users) u.overrides_count=await db.scalar('main','SELECT COUNT(*) FROM user_module_permissions WHERE user_id=?',[u.id]).catch(()=>0);
  res.json(users);
});
app.post('/api/users', requirePermission('users'), async (req,res)=>{
  const b=req.body||{}; if(!b.username) return res.status(400).json({error:'username obrigatório'});
  if(b.password && String(b.password).length<6) return res.status(400).json({error:'a senha deve ter pelo menos 6 caracteres'});
  const result = await db.insert('main','users',{ name:b.name||b.username, username:b.username, email:b.email||'', password_hash:hashPassword(b.password||'123456'), role:b.role||'viewer', is_active:b.is_active===false||b.is_active===0?0:1, created_at:H.now(), updated_at:H.now(), must_change_password:b.must_change_password?1:0 });
  await auditAccess(req.user.username,b.username,'criar_usuario',{role:b.role||'viewer'});
  ok(res,{id:result.lastID});
});
app.put('/api/users/:id', requirePermission('users'), async (req,res)=>{
  const b=req.body||{};
  const current=await db.get('main','SELECT username FROM users WHERE id=?',[req.params.id]).catch(()=>null);
  await db.updateById('main','users', req.params.id, { name:b.name, username:b.username, email:b.email, role:b.role, is_active:b.is_active===false?0:b.is_active, must_change_password:b.must_change_password===undefined?undefined:(b.must_change_password?1:0), access_notes:b.access_notes, updated_at:H.now(), updated_by:req.user.username });
  await auditAccess(req.user.username,current&&current.username,'atualizar_usuario',b);
  ok(res);
});
app.get('/api/users/:id', requirePermission('users'), async (req,res)=>{
  const user=await db.get('main','SELECT id,name,username,email,role,is_active,last_login_at,failed_login_count,locked_until,must_change_password,access_notes FROM users WHERE id=?',[req.params.id]);
  if(!user) return res.status(404).json({error:'usuário não encontrado'});
  user.permissions=await effectivePermissionMap(user);
  user.features=await userFeatureFlags(user.id);
  res.json(user);
});
app.post('/api/users/:id/reset-password', requirePermission('users'), async (req,res)=>{
  const current=await db.get('main','SELECT username FROM users WHERE id=?',[req.params.id]).catch(()=>null);
  if(!current) return res.status(404).json({error:'usuário não encontrado'});
  let pass=(req.body&&String(req.body.password||'').trim())||'';
  const generated=!pass;
  if(!pass) pass=crypto.randomBytes(9).toString('base64url').slice(0,12);
  if(pass.length<6) return res.status(400).json({error:'a senha deve ter pelo menos 6 caracteres'});
  await db.run('main','UPDATE users SET password_hash=?, failed_login_count=0, locked_until=NULL, must_change_password=?, last_password_reset_at=?, updated_at=? WHERE id=?',[hashPassword(pass),req.body&&req.body.must_change_password===false?0:1,H.now(),H.now(),req.params.id]);
  await auditAccess(req.user.username,current.username,'resetar_senha',generated?'senha gerada automaticamente':'senha definida pelo administrador');
  ok(res,{temporary_password:generated?pass:null});
});
app.post('/api/users/:id/unlock', requirePermission('users'), async (req,res)=>{ await db.run('main','UPDATE users SET failed_login_count=0, locked_until=NULL WHERE id=?',[req.params.id]); ok(res); });
app.post('/api/users/:id/permissions', requirePermission('users'), async (req,res)=>{
  const target=await db.get('main','SELECT id,username,role FROM users WHERE id=?',[req.params.id]).catch(()=>null);
  if(!target) return res.status(404).json({error:'usuário não encontrado'});
  const perms = (req.body&&req.body.permissions) || {};
  if(Number(req.params.id)===Number(req.user.id) && ['deny',false,0,'0'].includes(perms.users)) return res.status(400).json({error:'por segurança, você não pode bloquear seu próprio acesso a Perfis e Usuários'});
  await ensureAccessTables();
  for (const p of ALL_PERMISSIONS) {
    if (perms[p] === undefined) continue;
    if (perms[p] === 'inherit' || perms[p] === null || perms[p] === '') await db.run('main','DELETE FROM user_module_permissions WHERE user_id=? AND permission=?',[req.params.id,p]);
    else await db.run('main','INSERT INTO user_module_permissions(user_id,permission,allowed,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,permission) DO UPDATE SET allowed=excluded.allowed, updated_by=excluded.updated_by, updated_at=excluded.updated_at',[req.params.id,p,(['allow',true,1,'1'].includes(perms[p])?1:0),req.user.username,H.now()]);
  }
  for (const [flag,allowed] of Object.entries((req.body&&req.body.features)||{})) {
    if (FEATURE_FLAGS.some(f=>f.key===flag)) await db.run('main','INSERT INTO user_feature_flags(user_id,flag,allowed,updated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,flag) DO UPDATE SET allowed=excluded.allowed, updated_by=excluded.updated_by, updated_at=excluded.updated_at',[req.params.id,flag,allowed?1:0,req.user.username,H.now()]);
  }
  await auditAccess(req.user.username,target.username,'alterar_permissoes_usuario',{permissions:perms,features:req.body&&req.body.features||{}});
  ok(res,{permissions:await effectivePermissionMap(target),features:await userFeatureFlags(req.params.id)});
});
app.get('/api/roles/modules', requirePermission('users'), async (req,res)=>{
  const rows=await db.all('main','SELECT role,permission,allowed FROM role_module_permissions ORDER BY role,permission');
  const matrix={};
  for(const r of rows){ if(!matrix[r.role]) matrix[r.role]={}; matrix[r.role][r.permission]=Number(r.allowed)===1; }
  res.json({ok:true, roles:ROLES, modules:PERMISSION_CATALOG, rows, matrix, permissions:matrix});
});
app.post('/api/roles/modules', requirePermission('users'), async (req,res)=>{
  const role=req.body.role; const permissions=req.body.permissions||{}; if(!role) return res.status(400).json({error:'role obrigatório'});
  if(!ROLES.includes(String(role).toLowerCase())) return res.status(400).json({error:'perfil inválido'});
  const allowedSet = Array.isArray(permissions) ? new Set(permissions) : new Set(Object.entries(permissions).filter(([,v])=>!!v).map(([k])=>k));
  await db.run('main','DELETE FROM role_module_permissions WHERE role=?',[role]);
  for (const p of ALL_PERMISSIONS) await db.run('main','INSERT INTO role_module_permissions(role,permission,allowed) VALUES(?,?,?)',[role,p,allowedSet.has(p)?1:0]);
  await auditAccess(req.user.username,role,'alterar_perfil',{permissions:Array.from(allowedSet)});
  ok(res);
});
app.get('/api/login-audit', requirePermission('users'), async (req,res)=>res.json(await db.all('main','SELECT * FROM login_audit ORDER BY id DESC LIMIT ?',[Number(req.query.limit||80)])));
app.get('/api/access-audit', requirePermission('users'), async (req,res)=>res.json(await db.all('main','SELECT * FROM access_audit ORDER BY id DESC LIMIT ?',[Number(req.query.limit||80)])));

// Dashboard QA / Projetos / GLPI
app.get('/api/v20/dashboard/access', requireLogin, async (req,res)=>{
  const p = req.userPermissions || [];
  const cfg = await readGlpiConfig();
  res.json({ ok:true, tabs:{ qa:p.includes('dashboard_qa')||p.includes('dashboard'), projetos:p.includes('dashboard_projetos')||p.includes('dashboard'), glpi:p.includes('dashboard_glpi')||p.includes('dashboard'), glpi_config:p.includes('glpi_config') }, glpi_config: cfg });
});
app.get('/api/v19/dashboard/access', requireLogin, async (req,res)=>res.redirect(307,'/api/v20/dashboard/access'));

app.get('/api/v19/dashboard/qa', requirePermission('dashboard_qa'), async (req,res)=>{
  const qaRows = await db.all('main','SELECT * FROM qa_execucoes');
  const cases = await db.scalar('main','SELECT COUNT(*) FROM qa_cases').catch(()=>0);
  const runs = await db.scalar('main','SELECT COUNT(*) FROM qa_runs').catch(()=>0);
  const issues = await db.all('main','SELECT * FROM qa_issues WHERE coalesce(status,\'\') NOT IN (\'Fechado\',\'Concluído\',\'Concluido\')').catch(()=>[]);
  const status_counts = {};
  for (const r of qaRows) status_counts[H.qaStatusKey(r.status)] = (status_counts[H.qaStatusKey(r.status)]||0)+1;
  const total = qaRows.length + cases;
  const pass = status_counts.pass || 0;
  const fail = status_counts.fail || 0;
  const blocked = status_counts.blocked || 0;
  const retest = status_counts.retest || 0;
  const executed = pass + fail + blocked + retest + (status_counts.exec||0);
  const moduleMap = new Map(); let semModulo=0;
  for (const r of qaRows) { const mod = H.cleanName(r.modulo || r.section, ''); if(!mod){semModulo++; continue;} const o=moduleMap.get(mod)||{modulo:mod,total:0,pass:0}; o.total++; if(H.qaStatusKey(r.status)==='pass') o.pass++; moduleMap.set(mod,o); }
  const module_progress = Array.from(moduleMap.values()).sort((a,b)=>b.total-a.total).slice(0,20);
  const critical = qaRows.filter(r => ['fail','blocked','retest'].includes(H.qaStatusKey(r.status))).slice(0,30).map(r=>({titulo:r.titulo, status:r.status, projeto:r.projeto_nome||r.projeto, modulo:r.modulo||r.section}));
  res.json({
    ok:true,
    cards:{ qa_total: total, execution:H.pct(executed, Math.max(total, qaRows.length)), quality:H.pct(pass, Math.max(1, executed || total)), risk_total: fail+blocked+retest, issues_open: issues.length, qacenter_cases: cases, qacenter_runs: runs },
    status_counts,
    module_progress,
    module_progress_meta:{ sem_modulo_total: semModulo },
    critical,
    qacenter:{cases, runs}
  });
});

function mapPortfolioRow(r){
  return {
    id:r.id, projeto:r.Projeto_Demanda, nome:r.Projeto_Demanda, modulo:r['Módulo'], area_solicitante:r['Área_solicitante'], gp:r.Gestor_de_Projetos,
    status_texto:r.Status, status:r.Status, etapa:r.Etapa || 'Backlog', responsavel:r.Recurso_Ativo,
    data_conclusao_etapa:r['Data_Conclusão_Etapa'], conclusao_projeto:r['Conclusão_projeto'], data_final:r['Conclusão_projeto'] || r['Data_Conclusão_Etapa'],
    perc_planejado:r.perc_Planejado, perc_realizado:r.perc_Realizado, criticidade:r.Criticidade_Demanda, categoria:r.Categoria,
    observacoes:r['Diário_de_Bordo'], tipo:r.Categoria || r.Priorização || '', pontuacao:r['Pontuação']
  };
}
app.get('/api/v19/dashboard/projetos', requirePermission('dashboard_projetos'), async (req,res)=>{
  const rowsRaw = await db.all('main','SELECT * FROM planner_portfolio ORDER BY id DESC');
  const rows = rowsRaw.map(mapPortfolioRow);
  const active = rows.filter(r => !['concluído','concluido','cancelado','congelado'].includes(H.normalizeText(r.status_texto)) && !['Concluído'].includes(r.etapa));
  const atrasados = rows.filter(r => H.isPast(r.data_final) && !H.normalizeText(r.status_texto).includes('concl'));
  const sem = rows.filter(r => !r.responsavel);
  const status_counts = H.groupCount(rows, r => r.status_texto || r.etapa, 'status');
  const responsaveis = H.groupCount(rows, r => r.responsavel || 'Sem responsável', 'nome');
  const tree = status_counts.map(st => ({ status: st.status, total: st.total, responsaveis: responsaveis.map(o => ({ responsavel:o.nome, total:o.total, projetos: rows.filter(r => (r.status_texto||r.etapa||'Sem valor')===st.status && (r.responsavel||'Sem responsável')===o.nome).slice(0,20) })).filter(o=>o.projetos.length) }));
  res.json({ ok:true, cards:{ total:rows.length, ativos:active.length, atrasados:atrasados.length, sem_responsavel:sem.length, responsaveis:responsaveis.filter(x=>x.nome!=='Sem responsável').length }, status_counts, responsaveis, tree });
});

function dateFieldExpr(field){ return `date(substr(${field},7,4)||'-'||substr(${field},4,2)||'-'||substr(${field},1,2))`; }
function ticketIsOpenWhere(alias='') { const p = alias ? alias + '.' : ''; return `coalesce(${p}status_bucket,'') NOT IN ('fechado','resolvido','finalizado') AND lower(coalesce(${p}status,'')) NOT LIKE '%fech%' AND lower(coalesce(${p}status,'')) NOT LIKE '%soluc%'`; }
async function glpiData(days='today') {
  const all = await db.all('glpi','SELECT * FROM tickets ORDER BY imported_at DESC, opened_at DESC LIMIT 10000').catch(()=>[]);
  const latest = await db.get('glpi','SELECT * FROM snapshots ORDER BY id DESC LIMIT 1').catch(()=>null);
  let filtered = all;
  const now = new Date();
  if (days && days !== 'all') {
    const n = days === 'today' ? 1 : Number(days || 7);
    const start = H.addDays(now, -(n-1)); start.setHours(0,0,0,0);
    filtered = all.filter(t => { const d = H.toDate(t.opened_at || t.opening_date || t.imported_at); return d && d >= start; });
  }
  const open = all.filter(t => ticketOpen(t));
  const filteredOpen = filtered.filter(t => ticketOpen(t));
  const closed = filtered.filter(t => !ticketOpen(t));
  const by = (arr, fn, label) => H.groupCount(arr, fn, label);
  const totalAtual = open.length;
  const slaVenc = open.filter(t => H.normalizeText(t.sla_state).includes('venc') || Number(t.is_overdue)===1).length;
  const slaRisk = open.filter(t => H.normalizeText(t.sla_state).includes('risco') || Number(t.is_sla_risk)===1).length;
  const semTec = open.filter(t => !t.technician || H.normalizeText(t.technician).includes('sem')).length;
  const critical = open.filter(t => Number(t.is_overdue)||Number(t.is_sla_risk)||!t.technician||H.normalizeText(t.priority).includes('alta')).slice(0,30);
  const monthlyMap = new Map();
  for (const t of filtered) {
    const d = H.toDate(t.opened_at || t.opening_date || t.imported_at); const k = d ? d.toISOString().slice(0,7) : 'Sem mês';
    const o = monthlyMap.get(k) || { month:k, opened:0, closed:0 }; o.opened++; if(!ticketOpen(t)) o.closed++; monthlyMap.set(k,o);
  }
  return {
    ok:true,
    criterio: days==='today' ? 'Hoje/última carga' : (days==='all' ? 'Todos os registros importados' : `Últimos ${days} dias`),
    cards:{ total_atual_glpi:totalAtual, total_carteira_aberta:totalAtual, total_periodo:filtered.length, abertos:filteredOpen.length, finalizados:closed.length, media_finalizados_dia: days==='all'?closed.length: Math.round((closed.length/Math.max(1, Number(days==='today'?1:days||7)))*10)/10, dias_base_media:days==='today'?1:Number(days||7), taxa_resolucao:H.pct(closed.length, filtered.length), sem_tecnico:semTec, sla_vencido:slaVenc, sla_risco:slaRisk, em_atendimento_abertos:open.filter(t=>H.statusBucket(t.status)==='andamento').length, novos_abertos:open.filter(t=>H.statusBucket(t.status)==='novo').length, pendentes_abertos:open.filter(t=>H.statusBucket(t.status)==='pendente').length },
    status_current_open: by(open, t=>H.statusBucket(t.status_bucket||t.status), 'status_bucket'),
    modules_open: by(filteredOpen, t=>t.module_name||t.system_name||t.category_short||'Outros', 'module_name'),
    top_open_technicians: by(filteredOpen, t=>H.cleanName(t.technician,'Sem técnico'), 'technician_clean'),
    top_closed_technicians: by(closed, t=>H.cleanName(t.technician,'Sem técnico'), 'technician_clean'),
    top_requesters: by(filtered, t=>H.cleanName(t.requester,'Sem requerente'), 'requester'),
    monthly_flow: Array.from(monthlyMap.values()).sort((a,b)=>String(a.month).localeCompare(String(b.month))),
    critical_current: critical,
    snapshots: latest ? [latest] : [],
    recent: filtered.slice(0,150)
  };
}
function ticketOpen(t) { return !['fechado','resolvido','finalizado'].includes(H.statusBucket(t.status_bucket||t.status)); }
app.get('/api/v19/dashboard/glpi', requirePermission('dashboard_glpi'), async (req,res)=>res.json(await glpiData(req.query.days || 'today')));

async function readGlpiConfig(){
  const p=path.join(db.DATA_DIR,'glpi_config.json');
  try { const c=JSON.parse(fs.readFileSync(p,'utf8')); c.has_password=!!c.password; if(c.password) c.password=''; return c; } catch(e){ return {}; }
}
async function writeGlpiConfig(data){
  const p=path.join(db.DATA_DIR,'glpi_config.json');
  let current={}; try{current=JSON.parse(fs.readFileSync(p,'utf8'));}catch(e){}
  const out=Object.assign({}, current, data, {updated_at:H.now()});
  if (!data.password && current.password) out.password=current.password;
  fs.writeFileSync(p, JSON.stringify(out,null,2), 'utf8');
  const safe=Object.assign({},out,{password:'',has_password:!!out.password});
  return safe;
}
app.get('/api/v20/glpi/config', requirePermission('glpi_config'), async (req,res)=>res.json({ok:true, config:await readGlpiConfig()}));
app.post('/api/v20/glpi/config', requirePermission('glpi_config'), async (req,res)=>res.json({ok:true, config:await writeGlpiConfig(req.body||{})}));
app.post('/api/v20/glpi/sync', requirePermission('glpi_config'), async (req,res)=>{
  const c=await writeGlpiConfig({ last_sync_at:H.now(), last_sync_status:'manual_csv_required' });
  res.json({ok:true, config:c, result:{message:'Configuração salva. No backend Node atual, use Importar CSV/XLSX para alimentar o GLPI mantendo o mesmo banco.'}});
});
function normalizeImportedTicket(row, idx) {
  const keys=Object.keys(row); const get=(names)=>{ for(const n of names){ const k=keys.find(x=>H.normalizeText(x)===H.normalizeText(n)); if(k) return row[k]; } return ''; };
  const id=String(get(['ID','Chamado','ticket_id','Número']) || idx+1);
  const title=String(get(['Título','Titulo','title','Descrição']) || 'Chamado importado');
  const status=get(['Status','Situação','status_bucket']) || 'Novo';
  const opened=get(['Data de abertura','Abertura','opened_at','opening_date','Criado em']) || H.now();
  const tech=get(['Técnico','Tecnico','Atribuído para','technician']) || '';
  const req=get(['Requerente','Solicitante','requester']) || '';
  const module=get(['Módulo','Modulo','Categoria','module_name','Sistema']) || '';
  return { ticket_id:id, title, title_short:title.slice(0,120), status, status_bucket:H.statusBucket(status), opened_at:opened, opening_date:opened, updated_at:get(['Última atualização','last_update'])||'', technician:tech, requester:req, priority:get(['Prioridade','priority'])||'', category:get(['Categoria','category'])||'', module_name:module, system_name:get(['Sistema','system_name'])||module, sla_state:get(['SLA','sla_state'])||'', sla_progress:Number(get(['Progresso SLA','sla_progress'])||0), imported_at:H.now(), snapshot_source:'node_import' };
}
app.post('/api/v19/glpi/import', requirePermission('glpi_config'), upload.single('file'), async (req,res)=>{
  if(!req.file) return res.status(400).json({error:'Envie um arquivo CSV ou XLSX'});
  let rows=[];
  const name=req.file.originalname.toLowerCase();
  if (name.endsWith('.csv')) {
    const text=req.file.buffer.toString('utf8');
    const wb=XLSX.read(text,{type:'string', raw:false}); rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''});
  } else {
    const wb=XLSX.read(req.file.buffer,{type:'buffer', cellDates:false}); rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''});
  }
  const imported=[];
  for (let i=0;i<rows.length;i++) {
    const t=normalizeImportedTicket(rows[i],i); imported.push(t);
    await db.run('glpi', `INSERT OR REPLACE INTO tickets(ticket_id,title,title_short,status,status_bucket,opened_at,opening_date,updated_at,technician,requester,priority,category,module_name,system_name,sla_state,sla_progress,imported_at,snapshot_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [t.ticket_id,t.title,t.title_short,t.status,t.status_bucket,t.opened_at,t.opening_date,t.updated_at,t.technician,t.requester,t.priority,t.category,t.module_name,t.system_name,t.sla_state,t.sla_progress,t.imported_at,t.snapshot_source]);
  }
  await db.run('glpi','INSERT INTO snapshots(source_name,row_count,imported_at) VALUES(?,?,?)',[req.file.originalname, imported.length, H.now()]).catch(()=>{});
  ok(res,{imported:imported.length, mode:'SQLite mantido'});
});

// Planner simples
async function ensureWeightTables(){
  await db.run('main','CREATE TABLE IF NOT EXISTS config_projeto (projeto TEXT PRIMARY KEY, peso REAL DEFAULT 0, critico INTEGER DEFAULT 0)').catch(()=>{});
  await db.run('main','CREATE TABLE IF NOT EXISTS config_status (status TEXT PRIMARY KEY, peso REAL DEFAULT 0)').catch(()=>{});
}
async function projectWeightRows(){
  await ensureWeightTables();
  const configured=await db.all('main','SELECT projeto,peso,critico FROM config_projeto').catch(()=>[]);
  const map=new Map(configured.map(r=>[r.projeto,{projeto:r.projeto,peso:Number(r.peso||0),critico:Number(r.critico||0)}]));
  const planner=await db.all('main','SELECT demanda AS projeto FROM projetos WHERE coalesce(demanda,\'\')<>\'\' UNION SELECT Projeto_Demanda AS projeto FROM planner_portfolio WHERE coalesce(Projeto_Demanda,\'\')<>\'\'').catch(()=>[]);
  for(const p of planner) if(p.projeto && !map.has(p.projeto)) map.set(p.projeto,{projeto:p.projeto,peso:0,critico:0});
  return Array.from(map.values()).sort((a,b)=>a.projeto.localeCompare(b.projeto,'pt-BR'));
}
app.get('/config/pesos/status', requireLogin, async (req,res)=>{ await ensureWeightTables(); res.json(await db.all('main','SELECT status,peso FROM config_status ORDER BY status').catch(()=>[])); });
app.post('/config/pesos/status', requirePermission('planner'), async (req,res)=>{ await ensureWeightTables(); for(const item of (Array.isArray(req.body)?req.body:[])) await db.run('main','INSERT INTO config_status(status,peso) VALUES(?,?) ON CONFLICT(status) DO UPDATE SET peso=excluded.peso',[item.status,Number(item.peso||0)]); ok(res); });
app.get('/config/pesos/projeto', requireLogin, async (req,res)=>res.json(await projectWeightRows()));
app.post('/config/pesos/projeto/update', requirePermission('planner'), async (req,res)=>{ await ensureWeightTables(); const b=req.body||{}; if(!b.projeto) return res.status(400).json({error:'Projeto obrigatório'}); await db.run('main','INSERT INTO config_projeto(projeto,peso,critico) VALUES(?,?,?) ON CONFLICT(projeto) DO UPDATE SET peso=excluded.peso, critico=excluded.critico',[b.projeto,Number(b.peso||0),b.critico?1:0]); ok(res); });
function mapProjeto(r){ return Object.assign({}, r, { demanda:r.demanda || r.projeto || r.Projeto_Demanda, projeto:r.projeto || r.demanda || r.Projeto_Demanda, status:r.status || r.etapa, responsavel:r.responsavel || r.recursos || r.Recurso_Ativo || '' }); }
app.get('/api/planner', requirePermission('planner'), async (req,res)=>rows(res,(await db.all('main','SELECT * FROM projetos ORDER BY id DESC')).map(mapProjeto)));
app.post('/api/planner/create', requirePermission('planner'), async (req,res)=>{ const b=req.body||{}; const r=await db.insert('main','projetos',{demanda:b.demanda||b.projeto||b.titulo, responsavel:b.responsavel, status:b.status||'Backlog', observacoes:b.observacoes||b.descricao, horas:b.horas, dias:b.dias, tipo:b.tipo, data_inicial:b.data_inicial, data_final:b.data_final}); ok(res,{id:r.lastID}); });
app.post('/api/planner/update', requirePermission('planner'), async (req,res)=>{ const b=req.body||{}; await db.updateById('main','projetos', b.id, {demanda:b.demanda, responsavel:b.responsavel, status:b.status, observacoes:b.observacoes, horas:b.horas, dias:b.dias, tipo:b.tipo, data_inicial:b.data_inicial, data_final:b.data_final}); ok(res); });
app.post('/api/planner/delete', requirePermission('planner'), async (req,res)=>{ await db.run('main','DELETE FROM projetos WHERE id=?',[req.body.id]); ok(res); });
app.post('/api/planner/move', requirePermission('planner'), async (req,res)=>{ await db.run('main','UPDATE projetos SET status=? WHERE id=?',[req.body.status||req.body.etapa, req.body.id]); ok(res); });
app.get('/api/planner/historico/:id', requirePermission('planner'), async (req,res)=>rows(res,await db.all('main','SELECT * FROM historico_planner WHERE card_id=? ORDER BY id DESC',[req.params.id])));
app.post('/api/planner/historico/:id', requirePermission('planner'), async (req,res)=>{ await db.insert('main','historico_planner',{card_id:req.params.id,status:req.body.status,data:H.now(),responsavel:req.user.username}); ok(res); });
app.get('/api/alocacao', requirePermission('alocacao'), async (req,res)=>{
  const weights=Object.fromEntries((await projectWeightRows()).map(p=>[p.projeto,p]));
  const items=(await db.all('main','SELECT * FROM projetos ORDER BY id DESC')).map(mapProjeto).filter(p=>['mapeamento','execucao','implementacao'].includes(H.normalizeText(p.status || '')));
  const by={};
  for(const p of items){
    const resp=p.responsavel || 'Não definido';
    const w=weights[p.demanda] || {peso:0,critico:0};
    const horasDia=(Number(p.horas||0)/100)*8.8*(1+Number(w.peso||0)/100)*(w.critico?2:1);
    const dias=Math.max(1, Math.min(5, Number(p.dias||5)));
    const horas=horasDia*dias;
    by[resp]=by[resp]||{responsavel:resp,total_horas:0,demandas:0,projetos:[]};
    by[resp].total_horas+=horas; by[resp].demandas++; by[resp].projetos.push(Object.assign({},p,{horas_semana:horas}));
  }
  res.json({ok:true,items:Object.values(by).sort((a,b)=>b.total_horas-a.total_horas),capacidade_semanal:36.5});
});
app.get('/api/alocacao/v2', requirePermission('alocacao'), async (req,res)=>res.redirect(307,'/api/alocacao'));

// Planner Portfolio
async function portfolioRows(extraWhere='') { return (await db.all('main',`SELECT * FROM planner_portfolio ${extraWhere} ORDER BY id DESC`)).map(mapPortfolioRow); }
app.get('/api/planner_portfolio', requirePermission('planner_projetos'), async (req,res)=>rows(res,await portfolioRows()));
app.get('/api/planner_portfolio/congelados', requirePermission('planner_projetos'), async (req,res)=>rows(res,await portfolioRows("WHERE lower(coalesce(Status,'')) LIKE '%congel%'")));
app.get('/api/planner_portfolio/cancelados', requirePermission('planner_projetos'), async (req,res)=>rows(res,await portfolioRows("WHERE lower(coalesce(Status,'')) LIKE '%cancel%'")));
app.get('/api/planner_portfolio/concluidos_todos', requirePermission('planner_projetos'), async (req,res)=>rows(res,await portfolioRows("WHERE lower(coalesce(Status,'')) LIKE '%concl%' OR Etapa='Concluído'")));
app.get('/api/planner_portfolio/historico/:id', requirePermission('planner_projetos'), async (req,res)=>rows(res,await db.all('main','SELECT * FROM planner_portfolio_historico WHERE id_projeto=? ORDER BY id DESC',[req.params.id])));
app.post('/api/planner_portfolio/novo', requirePermission('planner_projetos'), async (req,res)=>{ const b=req.body||{}; const r=await db.insert('main','planner_portfolio', {'Projeto_Demanda':b.Projeto_Demanda||b.projeto, 'Módulo':b['Módulo']||b.modulo, 'Área_solicitante':b['Área_solicitante']||b.area_solicitante, 'Gestor_de_Projetos':b.Gestor_de_Projetos||b.gp, 'Recurso_Ativo':b.Recurso_Ativo||b.responsavel, Status:b.Status||'Em andamento', Etapa:b.Etapa||'Backlog'}); ok(res,{id:r.lastID}); });
app.post('/api/planner_portfolio/editar', requirePermission('planner_projetos'), async (req,res)=>{ const b=req.body||{}; await db.updateById('main','planner_portfolio', b.id, {'Projeto_Demanda':b.Projeto_Demanda, 'Módulo':b['Módulo'], 'Área_solicitante':b['Área_solicitante'], 'Gestor_de_Projetos':b.Gestor_de_Projetos, 'Recurso_Ativo':b.Recurso_Ativo, Status:b.Status, Etapa:b.Etapa}); ok(res); });
app.post('/api/planner_portfolio/deletar', requirePermission('planner_projetos'), async (req,res)=>{ await db.run('main','DELETE FROM planner_portfolio WHERE id=?',[req.body.id]); ok(res); });
app.post('/api/planner_portfolio/move', requirePermission('planner_projetos'), async (req,res)=>{ const old=await db.get('main','SELECT Etapa, Recurso_Ativo FROM planner_portfolio WHERE id=?',[req.body.id]); await db.run('main','UPDATE planner_portfolio SET Etapa=?, Recurso_Ativo=coalesce(?,Recurso_Ativo), "Data_Conclusão_Etapa"=coalesce(?,"Data_Conclusão_Etapa") WHERE id=?',[req.body.etapa,req.body.responsavel,req.body.data_fim,req.body.id]); await db.insert('main','planner_portfolio_historico',{id_projeto:req.body.id, etapa_antiga:old&&old.Etapa, etapa_nova:req.body.etapa, data_inicio:req.body.data_inicio, data_fim:req.body.data_fim, data:H.now(), responsavel:req.body.responsavel || (old&&old.Recurso_Ativo)}).catch(()=>{}); ok(res); });

// Planner clássico
async function plannerClassicoConfig(){ const rows=await db.all('main','SELECT key,value FROM planner_classico_config'); return Object.fromEntries(rows.map(r=>[r.key,r.value])); }
async function plannerClassicoPayload(){
  const items=await db.all('main','SELECT * FROM planner_classico_items ORDER BY coalesce(ordem,999999), id DESC');
  const config=await plannerClassicoConfig();
  const total=items.length, atrasados=items.filter(x=>H.isPast(x.data_fim) && H.normalizeText(x.status)!=='concluido').length;
  const metrics={ total, andamento:items.filter(x=>H.normalizeText(x.status).includes('andamento')).length, atrasados, bloqueados:items.filter(x=>H.normalizeText(x.status).includes('bloque')).length, progresso:Math.round(items.reduce((a,b)=>a+H.n(b.percentual),0)/Math.max(1,total)), por_etapa:H.groupObj(items,'etapa'), por_responsavel:H.groupCount(items,x=>x.responsavel||'Sem responsável','nome').map(x=>[x.nome,x.total]) };
  return { ok:true, items, config, metrics };
}
app.get('/api/planner_classico', requirePermission('planner_classico'), async (req,res)=>res.json(await plannerClassicoPayload()));
app.get('/api/planner_classico/config', requirePermission('planner_classico'), async (req,res)=>res.json({ok:true, config:await plannerClassicoConfig()}));
app.post('/api/planner_classico/config', requirePermission('planner_classico'), async (req,res)=>{ for(const [k,v] of Object.entries(req.body||{})){ await db.run('main','INSERT INTO planner_classico_config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',[k,v]); } ok(res,{config:await plannerClassicoConfig()}); });
app.post('/api/planner_classico/novo', requirePermission('planner_classico'), async (req,res)=>{ const b=Object.assign({}, req.body||{}); delete b.id; const r=await db.insert('main','planner_classico_items', Object.assign({created_at:H.now(), updated_at:H.now(), created_by:req.user.username, status:'Não iniciado', etapa:'Iniciação'}, b)); ok(res,{id:r.lastID}); });
app.post('/api/planner_classico/editar', requirePermission('planner_classico'), async (req,res)=>{ const b=req.body||{}; await db.updateById('main','planner_classico_items', b.id, Object.assign({}, b, {updated_at:H.now()})); ok(res); });
app.post('/api/planner_classico/move', requirePermission('planner_classico'), async (req,res)=>{ await db.run('main','UPDATE planner_classico_items SET etapa=?, updated_at=? WHERE id=?',[req.body.etapa,H.now(),req.body.id]); ok(res); });
app.post('/api/planner_classico/deletar', requirePermission('planner_classico'), async (req,res)=>{ await db.run('main','DELETE FROM planner_classico_items WHERE id=?',[req.body.id]); ok(res); });
app.post('/api/planner_classico/importar_portfolio', requirePermission('planner_classico'), async (req,res)=>{ const rows=await db.all('main','SELECT * FROM planner_portfolio'); let imp=0, upd=0; for(const r of rows){ const existing=await db.get('main','SELECT id FROM planner_classico_items WHERE source=? AND source_id=?',['portfolio',String(r.id)]); const data={source:'portfolio',source_id:String(r.id),projeto:r.Projeto_Demanda,titulo:r.Projeto_Demanda,modulo:r['Módulo'],area:r['Área_solicitante'],gp:r.Gestor_de_Projetos,responsavel:r.Recurso_Ativo,status:r.Status,etapa:r.Etapa||'Iniciação',data_fim:r['Conclusão_projeto']||r['Data_Conclusão_Etapa'],updated_at:H.now()}; if(existing){await db.updateById('main','planner_classico_items',existing.id,data); upd++;} else {await db.insert('main','planner_classico_items',Object.assign(data,{created_at:H.now(),created_by:req.user.username})); imp++;} } ok(res,{importados:imp, atualizados:upd}); });
app.get('/api/planner_classico/historico/:id', requirePermission('planner_classico'), async (req,res)=>rows(res,await db.all('main','SELECT * FROM planner_classico_historico WHERE item_id=? ORDER BY id DESC',[req.params.id])));

// QA Center legacy-compatible API used by the converted Flask templates.
function asItems(res, items, extra={}) { res.json(Object.assign({ ok:true, items:items || [] }, extra)); }
function parseSteps(value) { try { const v=JSON.parse(value || '[]'); return Array.isArray(v) ? v : []; } catch(e) { return []; } }
function safeUploadName(name) { return String(name || 'arquivo').replace(/[^\w.\-]+/g, '_').slice(0, 180); }
function qaProjectName(row) { return (row && (row.nome || row.projeto || row.Projeto_Demanda || row.projeto_nome || row.name) || '').trim(); }
function csvCell(value) { return `"${String(value ?? '').replace(/"/g, '""')}"`; }
async function ensureQaCenterMetaTables() {
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_ref TEXT,
    projeto_nome TEXT NOT NULL UNIQUE,
    description TEXT,
    owner_name TEXT,
    mode TEXT DEFAULT 'multiple_suites',
    source TEXT DEFAULT 'manual',
    is_active INTEGER DEFAULT 1,
    created_at TEXT,
    updated_at TEXT,
    last_opened_at TEXT
  )`).catch(()=>{});
  for (const [col, ddl] of [
    ['description', 'ALTER TABLE qa_projects ADD COLUMN description TEXT'],
    ['owner_name', 'ALTER TABLE qa_projects ADD COLUMN owner_name TEXT'],
    ['mode', "ALTER TABLE qa_projects ADD COLUMN mode TEXT DEFAULT 'multiple_suites'"],
    ['source', "ALTER TABLE qa_projects ADD COLUMN source TEXT DEFAULT 'manual'"],
    ['is_active', 'ALTER TABLE qa_projects ADD COLUMN is_active INTEGER DEFAULT 1'],
    ['updated_at', 'ALTER TABLE qa_projects ADD COLUMN updated_at TEXT'],
    ['last_opened_at', 'ALTER TABLE qa_projects ADD COLUMN last_opened_at TEXT']
  ]) {
    const cols = await db.columns('main', 'qa_projects').catch(()=>[]);
    if (!cols.some(c => c.name === col)) await db.run('main', ddl).catch(()=>{});
  }
  await db.run('main','CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_projects_nome ON qa_projects(projeto_nome)').catch(()=>{});
}
async function allProjectCatalog(options={}) {
  const map = new Map();
  const add = (nome, ref='', extra={}) => { if (nome && !map.has(nome)) map.set(nome, Object.assign({ id:ref || nome, ref:String(ref || ''), nome, name:nome }, extra)); };
  for (const r of await db.all('main','SELECT id, Projeto_Demanda, Gestor_de_Projetos, Recurso_Ativo, Status, Etapa FROM planner_portfolio ORDER BY Projeto_Demanda').catch(()=>[])) add(qaProjectName(r), r.id, {responsavel:r.Recurso_Ativo || r.Gestor_de_Projetos || '', status:r.Status, etapa:r.Etapa});
  for (const table of ['qa_milestones','qa_suites','qa_cases','qa_runs','qa_plans']) {
    for (const r of await db.all('main',`SELECT DISTINCT projeto_ref, projeto_nome FROM ${table} WHERE coalesce(projeto_nome,'')<>''`).catch(()=>[])) add(r.projeto_nome, r.projeto_ref);
  }
  const q = H.normalizeText(options.q || '');
  let items = Array.from(map.values()).filter(p => !q || H.normalizeText([p.nome,p.responsavel,p.status,p.etapa].join(' ')).includes(q));
  items = items.sort((a,b)=>a.nome.localeCompare(b.nome));
  return options.limit ? items.slice(0, Number(options.limit)) : items;
}
async function upsertQaProject(projeto, data={}) {
  const nome = qaProjectName({ nome:projeto });
  if (!nome) return null;
  await ensureQaCenterMetaTables();
  const existing = await db.get('main','SELECT * FROM qa_projects WHERE projeto_nome=?',[nome]).catch(()=>null);
  const ref = data.projeto_ref !== undefined ? String(data.projeto_ref || '') : (existing && existing.projeto_ref) || '';
  const owner = data.owner_name !== undefined ? data.owner_name : (existing && existing.owner_name) || data.responsavel || '';
  const description = data.description !== undefined ? data.description : (existing && existing.description) || '';
  const mode = data.mode || (existing && existing.mode) || 'multiple_suites';
  const source = data.source || (existing && existing.source) || 'manual';
  const isActive = data.is_active === undefined ? (existing ? (Number(existing.is_active) === 0 ? 0 : 1) : 1) : (data.is_active ? 1 : 0);
  await db.run('main', `INSERT INTO qa_projects(projeto_ref,projeto_nome,description,owner_name,mode,source,is_active,created_at,updated_at,last_opened_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(projeto_nome) DO UPDATE SET
      projeto_ref=CASE WHEN excluded.projeto_ref<>'' THEN excluded.projeto_ref ELSE qa_projects.projeto_ref END,
      description=CASE WHEN excluded.description<>'' THEN excluded.description ELSE qa_projects.description END,
      owner_name=CASE WHEN excluded.owner_name<>'' THEN excluded.owner_name ELSE qa_projects.owner_name END,
      mode=excluded.mode,
      source=CASE WHEN excluded.source<>'' THEN excluded.source ELSE qa_projects.source END,
      is_active=excluded.is_active,
      updated_at=excluded.updated_at,
      last_opened_at=excluded.last_opened_at`,
    [ref,nome,description,owner,mode,source,isActive,H.now(),H.now(),data.last_opened_at || H.now()]).catch(()=>{});
  await ensureQaProductForProject(nome, ref, {description}).catch(()=>{});
  return db.get('main','SELECT * FROM qa_projects WHERE projeto_nome=?',[nome]).catch(()=>null);
}
async function syncQaProjectIndex() {
  await ensureQaCenterMetaTables();
  for (const table of ['qa_milestones','qa_suites','qa_cases','qa_runs','qa_plans']) {
    const rows = await db.all('main',`SELECT DISTINCT projeto_ref, projeto_nome FROM ${table} WHERE coalesce(projeto_nome,'')<>''`).catch(()=>[]);
    for (const row of rows) await upsertQaProject(row.projeto_nome, { projeto_ref:row.projeto_ref || '', source:'qa_data' });
  }
}
async function qaProjectCatalog(options={}) {
  await syncQaProjectIndex();
  const all = await allProjectCatalog();
  const details = new Map(all.map(p => [p.nome, p]));
  const includeArchived = options.includeArchived || options.mode === 'archived';
  const q = H.normalizeText(options.q || '');
  const rows = await db.all('main',`SELECT * FROM qa_projects ${includeArchived ? '' : 'WHERE is_active=1'} ORDER BY coalesce(last_opened_at,updated_at,created_at) DESC, projeto_nome COLLATE NOCASE`).catch(()=>[]);
  let items = rows.map(r => {
    const p = details.get(r.projeto_nome) || {};
    return {
      id:r.id,
      ref:r.projeto_ref || p.ref || '',
      nome:r.projeto_nome,
      name:r.projeto_nome,
      description:r.description || '',
      responsavel:r.owner_name || p.responsavel || '',
      owner_name:r.owner_name || p.responsavel || '',
      status:p.status || '',
      etapa:p.etapa || '',
      mode:r.mode || 'multiple_suites',
      source:r.source || '',
      is_active:Number(r.is_active) === 1,
      last_opened_at:r.last_opened_at || r.updated_at || r.created_at || ''
    };
  });
  if (options.mode === 'archived') items = items.filter(p => !p.is_active);
  if (q) items = items.filter(p => H.normalizeText([p.nome,p.responsavel,p.status,p.etapa,p.description].join(' ')).includes(q));
  return options.limit ? items.slice(0, Number(options.limit)) : items;
}
async function nextCaseCode(projeto) {
  const count = await db.scalar('main','SELECT COUNT(*) FROM qa_cases WHERE projeto_nome=?',[projeto]).catch(()=>0);
  return `CT-${String(count + 1).padStart(4, '0')}`;
}
async function saveQaFiles(files, prefix, insertSql, insertParams) {
  const dir = path.join(db.DATA_DIR, 'qa_uploads');
  fs.mkdirSync(dir, { recursive:true });
  const saved = [];
  for (const file of files || []) {
    if (!file || !file.originalname) continue;
    const finalName = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2,8)}_${safeUploadName(file.originalname)}`;
    fs.writeFileSync(path.join(dir, finalName), file.buffer);
    await db.run('main', insertSql, [...insertParams, finalName, file.originalname, H.now()]);
    saved.push({ file_name:finalName, original_name:file.originalname });
  }
  return saved;
}
async function ensureQaKiwiTables() {
  await ensureQaCenterMetaTables();
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_ref TEXT,
    projeto_nome TEXT NOT NULL,
    nome TEXT NOT NULL,
    descricao TEXT,
    data_inicio TEXT,
    data_fim TEXT,
    status TEXT DEFAULT 'Aberto',
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_suites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_ref TEXT,
    projeto_nome TEXT NOT NULL,
    nome TEXT NOT NULL,
    descricao TEXT,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_ref TEXT,
    projeto_nome TEXT NOT NULL,
    suite_id INTEGER,
    case_code TEXT,
    titulo TEXT NOT NULL,
    tipo TEXT,
    prioridade TEXT,
    pre_condicoes TEXT,
    passos_json TEXT,
    resultado_esperado TEXT,
    automacao_status TEXT,
    tags TEXT,
    estimativa_minutos INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_case_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    original_name TEXT,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_ref TEXT,
    projeto_nome TEXT NOT NULL,
    milestone_id INTEGER,
    nome TEXT NOT NULL,
    descricao TEXT,
    status TEXT DEFAULT 'Rascunho',
    responsavel TEXT,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_run_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    case_id INTEGER NOT NULL,
    status TEXT DEFAULT 'Not Run',
    executor TEXT,
    comentario TEXT,
    defeito TEXT,
    executed_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_run_case_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_case_id INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    original_name TEXT,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_classifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL UNIQUE,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL UNIQUE,
    classification_id INTEGER,
    projeto_ref TEXT,
    descricao TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1,
    created_at TEXT,
    updated_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    value TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main','CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_versions_unique ON qa_versions(product_id,value)').catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_builds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main','CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_builds_unique ON qa_builds(version_id,name)').catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_components (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    initial_owner TEXT DEFAULT '',
    initial_qa_contact TEXT DEFAULT '',
    descricao TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main','CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_components_unique ON qa_components(product_id,nome)').catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    descricao TEXT DEFAULT '',
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main','CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_categories_unique ON qa_categories(product_id,nome)').catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_priorities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    value TEXT NOT NULL UNIQUE,
    is_active INTEGER DEFAULT 1,
    sort_order INTEGER DEFAULT 0
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_case_statuses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT DEFAULT '',
    is_confirmed INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_execution_statuses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    weight INTEGER DEFAULT 0,
    color TEXT DEFAULT '#64748b',
    icon TEXT DEFAULT 'circle',
    sort_order INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_case_tags (
    case_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    PRIMARY KEY(case_id, tag_id)
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_plan_tags (
    plan_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    PRIMARY KEY(plan_id, tag_id)
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_run_tags (
    run_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    PRIMARY KEY(run_id, tag_id)
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_case_components (
    case_id INTEGER NOT NULL,
    component_id INTEGER NOT NULL,
    PRIMARY KEY(case_id, component_id)
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_properties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    value TEXT DEFAULT '',
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    comment TEXT NOT NULL,
    created_by TEXT,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_execution_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_case_id INTEGER NOT NULL,
    title TEXT DEFAULT '',
    url TEXT NOT NULL,
    is_defect INTEGER DEFAULT 1,
    created_by TEXT,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER,
    version_id INTEGER,
    projeto_ref TEXT,
    projeto_nome TEXT NOT NULL,
    parent_id INTEGER,
    nome TEXT NOT NULL,
    tipo TEXT DEFAULT 'Regression',
    product_version TEXT DEFAULT 'unspecified',
    build TEXT DEFAULT 'unspecified',
    build_id INTEGER,
    ambiente TEXT DEFAULT '',
    manager TEXT DEFAULT '',
    descricao TEXT DEFAULT '',
    tags TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1,
    created_by TEXT,
    created_at TEXT,
    updated_at TEXT
  )`).catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_plan_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id INTEGER NOT NULL,
    case_id INTEGER NOT NULL,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main','CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_plan_cases_unique ON qa_plan_cases(plan_id,case_id)').catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_environments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_nome TEXT,
    nome TEXT NOT NULL,
    descricao TEXT DEFAULT '',
    is_active INTEGER DEFAULT 1,
    created_at TEXT
  )`).catch(()=>{});
  await db.run('main', "CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_env_unique ON qa_environments(coalesce(projeto_nome,''),nome)").catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_nome TEXT,
    entity_type TEXT,
    entity_id INTEGER,
    action TEXT,
    summary TEXT,
    by_user TEXT,
    created_at TEXT
  )`).catch(()=>{});
  for (const [col, ddl] of [
    ['product_id', 'ALTER TABLE qa_plans ADD COLUMN product_id INTEGER'],
    ['version_id', 'ALTER TABLE qa_plans ADD COLUMN version_id INTEGER'],
    ['parent_id', 'ALTER TABLE qa_plans ADD COLUMN parent_id INTEGER'],
    ['product_version', "ALTER TABLE qa_plans ADD COLUMN product_version TEXT DEFAULT 'unspecified'"],
    ['build', "ALTER TABLE qa_plans ADD COLUMN build TEXT DEFAULT 'unspecified'"],
    ['build_id', 'ALTER TABLE qa_plans ADD COLUMN build_id INTEGER'],
    ['ambiente', "ALTER TABLE qa_plans ADD COLUMN ambiente TEXT DEFAULT ''"],
    ['manager', "ALTER TABLE qa_plans ADD COLUMN manager TEXT DEFAULT ''"],
    ['tags', "ALTER TABLE qa_plans ADD COLUMN tags TEXT DEFAULT ''"],
    ['is_active', 'ALTER TABLE qa_plans ADD COLUMN is_active INTEGER DEFAULT 1'],
    ['created_by', 'ALTER TABLE qa_plans ADD COLUMN created_by TEXT'],
    ['updated_at', 'ALTER TABLE qa_plans ADD COLUMN updated_at TEXT']
  ]) {
    const cols = await db.columns('main','qa_plans').catch(()=>[]);
    if (!cols.some(c => c.name === col)) await db.run('main', ddl).catch(()=>{});
  }
  for (const [col, ddl] of [
    ['product_id', 'ALTER TABLE qa_runs ADD COLUMN product_id INTEGER'],
    ['version_id', 'ALTER TABLE qa_runs ADD COLUMN version_id INTEGER'],
    ['plan_id', 'ALTER TABLE qa_runs ADD COLUMN plan_id INTEGER'],
    ['build_id', 'ALTER TABLE qa_runs ADD COLUMN build_id INTEGER'],
    ['build', "ALTER TABLE qa_runs ADD COLUMN build TEXT DEFAULT ''"],
    ['ambiente', "ALTER TABLE qa_runs ADD COLUMN ambiente TEXT DEFAULT ''"],
    ['planned_start', 'ALTER TABLE qa_runs ADD COLUMN planned_start TEXT'],
    ['planned_stop', 'ALTER TABLE qa_runs ADD COLUMN planned_stop TEXT'],
    ['default_tester', "ALTER TABLE qa_runs ADD COLUMN default_tester TEXT DEFAULT ''"]
  ]) {
    const cols = await db.columns('main','qa_runs').catch(()=>[]);
    if (!cols.some(c => c.name === col)) await db.run('main', ddl).catch(()=>{});
  }
  for (const [col, ddl] of [
    ['assignee', "ALTER TABLE qa_run_cases ADD COLUMN assignee TEXT DEFAULT ''"],
    ['tested_by', "ALTER TABLE qa_run_cases ADD COLUMN tested_by TEXT DEFAULT ''"],
    ['actual_duration', "ALTER TABLE qa_run_cases ADD COLUMN actual_duration TEXT DEFAULT ''"],
    ['sort_order', 'ALTER TABLE qa_run_cases ADD COLUMN sort_order INTEGER DEFAULT 0'],
    ['notes', "ALTER TABLE qa_run_cases ADD COLUMN notes TEXT DEFAULT ''"]
  ]) {
    const cols = await db.columns('main','qa_run_cases').catch(()=>[]);
    if (!cols.some(c => c.name === col)) await db.run('main', ddl).catch(()=>{});
  }
  for (const [col, ddl] of [
    ['product_id', 'ALTER TABLE qa_cases ADD COLUMN product_id INTEGER'],
    ['category_id', 'ALTER TABLE qa_cases ADD COLUMN category_id INTEGER'],
    ['case_status', "ALTER TABLE qa_cases ADD COLUMN case_status TEXT DEFAULT 'CONFIRMED'"],
    ['requirement', "ALTER TABLE qa_cases ADD COLUMN requirement TEXT DEFAULT ''"],
    ['notes', "ALTER TABLE qa_cases ADD COLUMN notes TEXT DEFAULT ''"],
    ['text', "ALTER TABLE qa_cases ADD COLUMN text TEXT DEFAULT ''"],
    ['default_tester', "ALTER TABLE qa_cases ADD COLUMN default_tester TEXT DEFAULT ''"],
    ['reviewer', "ALTER TABLE qa_cases ADD COLUMN reviewer TEXT DEFAULT ''"],
    ['setup_duration', "ALTER TABLE qa_cases ADD COLUMN setup_duration TEXT DEFAULT ''"],
    ['testing_duration', "ALTER TABLE qa_cases ADD COLUMN testing_duration TEXT DEFAULT ''"],
    ['is_automated', 'ALTER TABLE qa_cases ADD COLUMN is_automated INTEGER DEFAULT 0'],
    ['script', "ALTER TABLE qa_cases ADD COLUMN script TEXT DEFAULT ''"],
    ['arguments', "ALTER TABLE qa_cases ADD COLUMN arguments TEXT DEFAULT ''"],
    ['extra_link', "ALTER TABLE qa_cases ADD COLUMN extra_link TEXT DEFAULT ''"]
  ]) {
    const cols = await db.columns('main','qa_cases').catch(()=>[]);
    if (!cols.some(c => c.name === col)) await db.run('main', ddl).catch(()=>{});
  }
  await seedQaKiwiDefaults();
}
async function seedQaKiwiDefaults() {
  await db.run('main','INSERT OR IGNORE INTO qa_classifications(nome,created_at) VALUES(?,?)',['General',H.now()]).catch(()=>{});
  for (const [value, sort] of [['Critica',1],['Alta',2],['Media',3],['Baixa',4]]) {
    await db.run('main','INSERT OR IGNORE INTO qa_priorities(value,is_active,sort_order) VALUES(?,?,?)',[value,1,sort]).catch(()=>{});
  }
  for (const [name, confirmed, sort] of [['PROPOSED',0,1],['CONFIRMED',1,2],['DISABLED',0,3],['NEEDS_UPDATE',0,4]]) {
    await db.run('main','INSERT OR IGNORE INTO qa_case_statuses(name,is_confirmed,sort_order) VALUES(?,?,?)',[name,confirmed,sort]).catch(()=>{});
  }
  for (const [name, weight, color, icon, sort] of [
    ['Not Run',0,'#64748b','circle',1],
    ['Passed',1,'#22c55e','check',2],
    ['Failed',-1,'#ef4444','x',3],
    ['Blocked',-1,'#f59e0b','ban',4],
    ['Retest',0,'#38bdf8','refresh',5],
    ['Waived',1,'#a78bfa','minus',6]
  ]) {
    await db.run('main','INSERT OR IGNORE INTO qa_execution_statuses(name,weight,color,icon,sort_order,is_active) VALUES(?,?,?,?,?,?)',[name,weight,color,icon,sort,1]).catch(()=>{});
  }
}
async function ensureQaProductForProject(projeto, ref='', extra={}) {
  await ensureQaKiwiTables();
  const nome=qaProjectName({nome:projeto});
  if(!nome) return null;
  const classification=await db.get('main','SELECT id FROM qa_classifications ORDER BY id LIMIT 1').catch(()=>null);
  await db.run('main',`INSERT INTO qa_products(nome,classification_id,projeto_ref,descricao,is_active,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(nome) DO UPDATE SET projeto_ref=CASE WHEN excluded.projeto_ref<>'' THEN excluded.projeto_ref ELSE qa_products.projeto_ref END, descricao=CASE WHEN excluded.descricao<>'' THEN excluded.descricao ELSE qa_products.descricao END, is_active=1, updated_at=excluded.updated_at`,
    [nome,extra.classification_id || (classification&&classification.id) || null,ref||'',extra.descricao||extra.description||'',1,H.now(),H.now()]).catch(()=>{});
  const product=await db.get('main','SELECT * FROM qa_products WHERE nome=?',[nome]).catch(()=>null);
  if(product){
    await db.run('main','INSERT OR IGNORE INTO qa_versions(product_id,value,is_active,created_at) VALUES(?,?,?,?)',[product.id,'unspecified',1,H.now()]).catch(()=>{});
    const version=await db.get('main','SELECT id FROM qa_versions WHERE product_id=? AND value=?',[product.id,'unspecified']).catch(()=>null);
    if(version) await db.run('main','INSERT OR IGNORE INTO qa_builds(version_id,name,is_active,created_at) VALUES(?,?,?,?)',[version.id,'unspecified',1,H.now()]).catch(()=>{});
    await db.run('main','INSERT OR IGNORE INTO qa_categories(product_id,nome,descricao,created_at) VALUES(?,?,?,?)',[product.id,'--default--','Categoria padrao',H.now()]).catch(()=>{});
  }
  return product;
}
async function ensureQaVersionBuild(productId, versionValue='unspecified', buildName='unspecified') {
  await ensureQaKiwiTables();
  if(!productId) return {version:null, build:null};
  const vv=String(versionValue || 'unspecified').trim() || 'unspecified';
  const bb=String(buildName || 'unspecified').trim() || 'unspecified';
  await db.run('main','INSERT OR IGNORE INTO qa_versions(product_id,value,is_active,created_at) VALUES(?,?,?,?)',[productId,vv,1,H.now()]).catch(()=>{});
  const version=await db.get('main','SELECT * FROM qa_versions WHERE product_id=? AND value=?',[productId,vv]).catch(()=>null);
  if(version) await db.run('main','INSERT OR IGNORE INTO qa_builds(version_id,name,is_active,created_at) VALUES(?,?,?,?)',[version.id,bb,1,H.now()]).catch(()=>{});
  const build=version ? await db.get('main','SELECT * FROM qa_builds WHERE version_id=? AND name=?',[version.id,bb]).catch(()=>null) : null;
  return {version, build};
}
function splitTags(tags) {
  if (Array.isArray(tags)) return tags.map(t=>String(t||'').trim()).filter(Boolean);
  return String(tags || '').split(/[,\n;]+/).map(t=>t.trim()).filter(Boolean);
}
async function tagIdsFromText(tags) {
  await ensureQaKiwiTables();
  const ids=[];
  for(const name of splitTags(tags)) {
    await db.run('main','INSERT OR IGNORE INTO qa_tags(name,created_at) VALUES(?,?)',[name,H.now()]).catch(()=>{});
    const row=await db.get('main','SELECT id FROM qa_tags WHERE name=?',[name]).catch(()=>null);
    if(row) ids.push(row.id);
  }
  return ids;
}
async function syncEntityTags(table, idColumn, entityId, tags) {
  const ids=await tagIdsFromText(tags);
  await db.run('main',`DELETE FROM ${table} WHERE ${idColumn}=?`,[entityId]).catch(()=>{});
  for(const tagId of ids) await db.run('main',`INSERT OR IGNORE INTO ${table}(${idColumn},tag_id) VALUES(?,?)`,[entityId,tagId]).catch(()=>{});
  return ids.length;
}
async function syncCaseComponents(caseId, componentIds=[]) {
  await ensureQaKiwiTables();
  await db.run('main','DELETE FROM qa_case_components WHERE case_id=?',[caseId]).catch(()=>{});
  for(const cid of componentIds || []) {
    const id=Number(cid);
    if(id) await db.run('main','INSERT OR IGNORE INTO qa_case_components(case_id,component_id) VALUES(?,?)',[caseId,id]).catch(()=>{});
  }
}
async function tagsFor(table, idColumn, entityId) {
  return db.all('main',`SELECT t.* FROM ${table} et JOIN qa_tags t ON t.id=et.tag_id WHERE et.${idColumn}=? ORDER BY t.name`,[entityId]).catch(()=>[]);
}
async function qaActivity(projeto, entityType, entityId, action, summary, user) {
  await ensureQaKiwiTables();
  await db.insert('main','qa_activity',{projeto_nome:projeto,entity_type:entityType,entity_id:entityId,action,summary,by_user:user||'',created_at:H.now()}).catch(()=>{});
}
async function commentsFor(entityType, entityId) {
  await ensureQaKiwiTables();
  return db.all('main','SELECT * FROM qa_comments WHERE entity_type=? AND entity_id=? ORDER BY id DESC',[entityType,entityId]).catch(()=>[]);
}
async function linksForRunCase(runCaseId) {
  await ensureQaKiwiTables();
  return db.all('main','SELECT * FROM qa_execution_links WHERE run_case_id=? ORDER BY id DESC',[runCaseId]).catch(()=>[]);
}
async function updateQaRunRollup(runId) {
  const sts=(await db.all('main',"SELECT coalesce(status,'Not Run') AS status FROM qa_run_cases WHERE run_id=?",[runId]).catch(()=>[])).map(x=>x.status);
  const finalStatus=sts.length && sts.every(s=>s==='Passed') ? 'Concluido' : sts.some(s=>s==='Failed') ? 'Com falhas' : sts.some(s=>s==='Blocked') ? 'Bloqueado' : sts.length && sts.every(s=>s!=='Not Run') ? 'Executado' : 'Ativo';
  await db.run('main','UPDATE qa_runs SET status=? WHERE id=?',[finalStatus,runId]).catch(()=>{});
  return finalStatus;
}
function hasBodyValue(body, key) {
  return Object.prototype.hasOwnProperty.call(body || {}, key);
}
async function qaPlanRows(projeto='', q='') {
  await ensureQaKiwiTables();
  const search = H.normalizeText(q || '');
  const rows = await db.all('main', `SELECT p.*,
      parent.nome AS parent_nome,
      COUNT(DISTINCT pc.case_id) AS total_cases,
      COUNT(DISTINCT r.id) AS total_runs,
      MAX(r.created_at) AS last_run_at
    FROM qa_plans p
    LEFT JOIN qa_plans parent ON parent.id=p.parent_id
    LEFT JOIN qa_plan_cases pc ON pc.plan_id=p.id
    LEFT JOIN qa_runs r ON r.plan_id=p.id
    WHERE (?='' OR p.projeto_nome=?)
    GROUP BY p.id
    ORDER BY coalesce(p.updated_at,p.created_at) DESC, p.id DESC`, [projeto,projeto]).catch(()=>[]);
  return rows.filter(p => !search || H.normalizeText([p.nome,p.projeto_nome,p.tipo,p.product_version,p.build,p.ambiente,p.manager,p.tags].join(' ')).includes(search));
}
async function qaCasesForPlan(planId) {
  await ensureQaKiwiTables();
  return db.all('main', `SELECT c.*, s.nome AS suite_nome, pc.sort_order
    FROM qa_plan_cases pc
    JOIN qa_cases c ON c.id=pc.case_id
    LEFT JOIN qa_suites s ON s.id=c.suite_id
    WHERE pc.plan_id=?
    ORDER BY pc.sort_order, c.case_code`, [planId]).catch(()=>[]);
}
async function linkCasesToPlan(planId, caseIds=[]) {
  await ensureQaKiwiTables();
  let added=0;
  for (const [idx, caseId] of caseIds.entries()) {
    const id=Number(caseId);
    if(!id) continue;
    const r=await db.run('main','INSERT OR IGNORE INTO qa_plan_cases(plan_id,case_id,sort_order,created_at) VALUES(?,?,?,?)',[planId,id,idx*10,H.now()]).catch(()=>({changes:0}));
    added += Number(r.changes || 0);
  }
  return added;
}
app.get('/api/qa_center/projects', requirePermission('qa_center'), async (req,res)=>{
  const mode = String(req.query.mode || 'active');
  const q = req.query.q || '';
  const items = mode === 'all'
    ? await allProjectCatalog({ q, limit:req.query.limit || 120 })
    : await qaProjectCatalog({ q, mode, includeArchived:req.query.include_archived === '1' });
  asItems(res, items, { all_count:(await allProjectCatalog()).length, enabled_count:(await qaProjectCatalog()).filter(p=>p.is_active).length });
});
app.get('/api/qa_center/projects/search', requirePermission('qa_center'), async (req,res)=>{
  const items = await allProjectCatalog({ q:req.query.q || '', limit:req.query.limit || 50 });
  const active = new Set((await qaProjectCatalog({ includeArchived:true })).filter(p=>p.is_active).map(p=>p.nome));
  asItems(res, items.map(p => Object.assign({}, p, { is_active:active.has(p.nome) })), { all_count:(await allProjectCatalog()).length });
});
app.post('/api/qa_center/projects/enable', requirePermission('qa_center'), async (req,res)=>{
  const b=req.body||{};
  const nome=(b.projeto_nome||b.nome||b.name||b.projeto||'').trim();
  if(!nome) return res.status(400).json({ok:false,error:'Nome do projeto obrigatorio'});
  const project=await upsertQaProject(nome,{projeto_ref:b.projeto_ref||b.ref||'',owner_name:b.owner_name||b.responsavel||'',description:b.description||b.descricao||'',mode:b.mode||'multiple_suites',source:b.source||'planner',is_active:1,last_opened_at:H.now()});
  await log('QA Center', `Projeto habilitado no QA Center: ${nome}`, 'qa_center', req.user.username);
  ok(res,{project});
});
app.post('/api/qa_center/projects/:id/archive', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaCenterMetaTables();
  await db.run('main','UPDATE qa_projects SET is_active=0, updated_at=? WHERE id=?',[H.now(),req.params.id]);
  ok(res);
});
app.post('/api/qa_center/projects/:id/restore', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaCenterMetaTables();
  await db.run('main','UPDATE qa_projects SET is_active=1, updated_at=?, last_opened_at=? WHERE id=?',[H.now(),H.now(),req.params.id]);
  ok(res);
});
app.get('/api/qa_center/catalog', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const productId=Number(req.query.product_id || 0);
  const products=await db.all('main',`SELECT p.*, c.nome AS classification_nome,
      (SELECT COUNT(*) FROM qa_cases qc WHERE qc.product_id=p.id OR qc.projeto_nome=p.nome) AS total_cases,
      (SELECT COUNT(*) FROM qa_plans qp WHERE qp.product_id=p.id OR qp.projeto_nome=p.nome) AS total_plans
    FROM qa_products p LEFT JOIN qa_classifications c ON c.id=p.classification_id
    ORDER BY p.nome COLLATE NOCASE`).catch(()=>[]);
  const chosen=productId || (products[0]&&products[0].id) || 0;
  const [classifications,versions,builds,components,categories,priorities,case_statuses,execution_statuses,environments,tags] = await Promise.all([
    db.all('main','SELECT * FROM qa_classifications ORDER BY nome').catch(()=>[]),
    db.all('main','SELECT * FROM qa_versions WHERE (?=0 OR product_id=?) ORDER BY value',[chosen,chosen]).catch(()=>[]),
    db.all('main',`SELECT b.*, v.value AS version_value, v.product_id FROM qa_builds b JOIN qa_versions v ON v.id=b.version_id WHERE (?=0 OR v.product_id=?) ORDER BY b.name`,[chosen,chosen]).catch(()=>[]),
    db.all('main','SELECT * FROM qa_components WHERE (?=0 OR product_id=?) ORDER BY nome',[chosen,chosen]).catch(()=>[]),
    db.all('main','SELECT * FROM qa_categories WHERE (?=0 OR product_id=?) ORDER BY nome',[chosen,chosen]).catch(()=>[]),
    db.all('main','SELECT * FROM qa_priorities WHERE is_active=1 ORDER BY sort_order,value').catch(()=>[]),
    db.all('main','SELECT * FROM qa_case_statuses ORDER BY sort_order,name').catch(()=>[]),
    db.all('main','SELECT * FROM qa_execution_statuses WHERE is_active=1 ORDER BY sort_order,name').catch(()=>[]),
    db.all('main','SELECT * FROM qa_environments WHERE is_active=1 ORDER BY nome').catch(()=>[]),
    db.all('main','SELECT * FROM qa_tags ORDER BY name').catch(()=>[])
  ]);
  res.json({ok:true,products,classifications,versions,builds,components,categories,priorities,case_statuses,execution_statuses,environments,tags,selected_product_id:chosen});
});
app.post('/api/qa_center/catalog/products', requirePermission('qa_center'), async (req,res)=>{
  const nome=String(req.body.nome || req.body.name || '').trim();
  if(!nome) return res.status(400).json({ok:false,error:'Nome do produto obrigatorio'});
  const product=await ensureQaProductForProject(nome, req.body.projeto_ref || '', {description:req.body.descricao || req.body.description || '', classification_id:req.body.classification_id || null});
  ok(res,{product});
});
app.post('/api/qa_center/catalog/versions', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const productId=Number(req.body.product_id || 0), value=String(req.body.value || req.body.nome || '').trim();
  if(!productId || !value) return res.status(400).json({ok:false,error:'Produto e versao sao obrigatorios'});
  await db.run('main','INSERT OR IGNORE INTO qa_versions(product_id,value,is_active,created_at) VALUES(?,?,?,?)',[productId,value,1,H.now()]).catch(()=>{});
  ok(res,{version:await db.get('main','SELECT * FROM qa_versions WHERE product_id=? AND value=?',[productId,value]).catch(()=>null)});
});
app.post('/api/qa_center/catalog/builds', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const versionId=Number(req.body.version_id || 0), name=String(req.body.name || req.body.nome || '').trim();
  if(!versionId || !name) return res.status(400).json({ok:false,error:'Versao e build sao obrigatorios'});
  await db.run('main','INSERT OR IGNORE INTO qa_builds(version_id,name,is_active,created_at) VALUES(?,?,?,?)',[versionId,name,1,H.now()]).catch(()=>{});
  ok(res,{build:await db.get('main','SELECT * FROM qa_builds WHERE version_id=? AND name=?',[versionId,name]).catch(()=>null)});
});
app.post('/api/qa_center/catalog/components', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const productId=Number(req.body.product_id || 0), nome=String(req.body.nome || req.body.name || '').trim();
  if(!productId || !nome) return res.status(400).json({ok:false,error:'Produto e componente sao obrigatorios'});
  await db.run('main','INSERT OR IGNORE INTO qa_components(product_id,nome,initial_owner,initial_qa_contact,descricao,is_active,created_at) VALUES(?,?,?,?,?,?,?)',[productId,nome,req.body.initial_owner||req.body.owner||'',req.body.initial_qa_contact||'',req.body.descricao||'',1,H.now()]).catch(()=>{});
  ok(res);
});
app.post('/api/qa_center/catalog/categories', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const productId=Number(req.body.product_id || 0), nome=String(req.body.nome || req.body.name || '').trim();
  if(!productId || !nome) return res.status(400).json({ok:false,error:'Produto e categoria sao obrigatorios'});
  await db.run('main','INSERT OR IGNORE INTO qa_categories(product_id,nome,descricao,created_at) VALUES(?,?,?,?)',[productId,nome,req.body.descricao||'',H.now()]).catch(()=>{});
  ok(res);
});
app.post('/api/qa_center/catalog/tags', requirePermission('qa_center'), async (req,res)=>{
  const ids=await tagIdsFromText(req.body.name || req.body.nome || req.body.tags || '');
  ok(res,{ids});
});
app.get('/api/qa_center/environments', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=(req.query.projeto || '').trim();
  const items=await db.all('main',"SELECT * FROM qa_environments WHERE is_active=1 AND (?='' OR coalesce(projeto_nome,'')='' OR projeto_nome=?) ORDER BY nome COLLATE NOCASE",[projeto,projeto]).catch(()=>[]);
  asItems(res, items);
});
app.post('/api/qa_center/environments', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const nome=String(req.body.nome || req.body.name || '').trim();
  const projeto=String(req.body.projeto_nome || '').trim();
  if(!nome) return res.status(400).json({ok:false,error:'Nome do ambiente obrigatorio'});
  const r=await db.run('main','INSERT OR IGNORE INTO qa_environments(projeto_nome,nome,descricao,is_active,created_at) VALUES(?,?,?,?,?)',[projeto,nome,req.body.descricao||'',1,H.now()]).catch(()=>({lastID:0}));
  ok(res,{id:r.lastID});
});
app.get('/api/qa_center/plans', requirePermission('qa_center'), async (req,res)=>{
  const projeto=(req.query.projeto || '').trim();
  const items=await qaPlanRows(projeto, req.query.q || '');
  asItems(res, items);
});
app.post('/api/qa_center/plans', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const b=req.body||{}, projeto=(b.projeto_nome||'').trim(), nome=(b.nome||b.name||'').trim();
  if(!projeto || !nome) return res.status(400).json({ok:false,error:'Projeto e nome do plano sao obrigatorios'});
  await upsertQaProject(projeto,{projeto_ref:b.projeto_ref||'',source:'qa_center',is_active:1,last_opened_at:H.now()});
  const product=await ensureQaProductForProject(projeto,b.projeto_ref||'');
  const vb=await ensureQaVersionBuild(product&&product.id,b.product_version||b.version||'unspecified',b.build||'unspecified');
  if(b.ambiente) await db.run('main','INSERT OR IGNORE INTO qa_environments(projeto_nome,nome,descricao,is_active,created_at) VALUES(?,?,?,?,?)',[projeto,b.ambiente,'',1,H.now()]).catch(()=>{});
  const r=await db.insert('main','qa_plans',{product_id:product&&product.id,version_id:vb.version&&vb.version.id,build_id:vb.build&&vb.build.id,projeto_ref:b.projeto_ref||'',projeto_nome:projeto,parent_id:b.parent_id||null,nome,tipo:b.tipo||b.type||'Regression',product_version:b.product_version||b.version||'unspecified',build:b.build||'unspecified',ambiente:b.ambiente||'',manager:b.manager||b.responsavel||req.user.username,descricao:b.descricao||b.text||'',tags:b.tags||'',is_active:b.is_active===false?0:1,created_by:req.user.username,created_at:H.now(),updated_at:H.now()});
  const added=await linkCasesToPlan(r.lastID, Array.isArray(b.case_ids)?b.case_ids:[]);
  await syncEntityTags('qa_plan_tags','plan_id',r.lastID,b.tags||'');
  await qaActivity(projeto,'plan',r.lastID,'create',`Plano criado: ${nome}`,req.user.username);
  ok(res,{id:r.lastID,added_cases:added});
});
app.get('/api/qa_center/plans/:id', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const plan=await db.get('main',`SELECT p.*, parent.nome AS parent_nome, prod.nome AS product_nome, v.value AS version_value, b.name AS build_nome
    FROM qa_plans p
    LEFT JOIN qa_plans parent ON parent.id=p.parent_id
    LEFT JOIN qa_products prod ON prod.id=p.product_id
    LEFT JOIN qa_versions v ON v.id=p.version_id
    LEFT JOIN qa_builds b ON b.id=p.build_id
    WHERE p.id=?`,[req.params.id]).catch(()=>null);
  if(!plan) return res.status(404).json({ok:false,error:'Plano nao encontrado'});
  const cases=await qaCasesForPlan(req.params.id);
  const runs=await db.all('main','SELECT * FROM qa_runs WHERE plan_id=? ORDER BY id DESC',[req.params.id]).catch(()=>[]);
  const tags=await tagsFor('qa_plan_tags','plan_id',req.params.id);
  const comments=await commentsFor('plan',req.params.id);
  const children=await db.all('main','SELECT id,nome,product_version,build,ambiente,is_active FROM qa_plans WHERE parent_id=? ORDER BY id DESC',[req.params.id]).catch(()=>[]);
  res.json({ok:true,plan,cases,runs,tags,comments,children});
});
app.post('/api/qa_center/plans/:id/cases', requirePermission('qa_center'), async (req,res)=>{
  const plan=await db.get('main','SELECT * FROM qa_plans WHERE id=?',[req.params.id]).catch(()=>null);
  if(!plan) return res.status(404).json({ok:false,error:'Plano nao encontrado'});
  const added=await linkCasesToPlan(req.params.id, Array.isArray(req.body.case_ids)?req.body.case_ids:[]);
  await db.run('main','UPDATE qa_plans SET updated_at=? WHERE id=?',[H.now(),req.params.id]).catch(()=>{});
  await qaActivity(plan.projeto_nome,'plan',req.params.id,'add_cases',`${added} caso(s) ligados ao plano`,req.user.username);
  ok(res,{added});
});
app.post('/api/qa_center/plans/:id/cases/remove', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const plan=await db.get('main','SELECT * FROM qa_plans WHERE id=?',[req.params.id]).catch(()=>null);
  if(!plan) return res.status(404).json({ok:false,error:'Plano nao encontrado'});
  const ids=Array.isArray(req.body.case_ids)?req.body.case_ids.map(Number).filter(Boolean):[];
  for(const caseId of ids) await db.run('main','DELETE FROM qa_plan_cases WHERE plan_id=? AND case_id=?',[req.params.id,caseId]).catch(()=>{});
  await db.run('main','UPDATE qa_plans SET updated_at=? WHERE id=?',[H.now(),req.params.id]).catch(()=>{});
  await qaActivity(plan.projeto_nome,'plan',req.params.id,'remove_cases',`${ids.length} caso(s) removidos do plano`,req.user.username);
  ok(res,{removed:ids.length});
});
app.post('/api/qa_center/plans/:id/comments', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const comment=String(req.body.comment || req.body.comentario || '').trim();
  if(!comment) return res.status(400).json({ok:false,error:'Comentario obrigatorio'});
  await db.insert('main','qa_comments',{entity_type:'plan',entity_id:req.params.id,comment,created_by:req.user.username,created_at:H.now()});
  ok(res,{comments:await commentsFor('plan',req.params.id)});
});
app.post('/api/qa_center/plans/:id/archive', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  await db.run('main','UPDATE qa_plans SET is_active=0, updated_at=? WHERE id=?',[H.now(),req.params.id]);
  ok(res);
});
app.post('/api/qa_center/plans/:id/restore', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  await db.run('main','UPDATE qa_plans SET is_active=1, updated_at=? WHERE id=?',[H.now(),req.params.id]);
  ok(res);
});
app.post('/api/qa_center/plans/:id/clone', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const plan=await db.get('main','SELECT * FROM qa_plans WHERE id=?',[req.params.id]).catch(()=>null);
  if(!plan) return res.status(404).json({ok:false,error:'Plano nao encontrado'});
  const name=(req.body.nome || req.body.name || `Copia de ${plan.nome}`).trim();
  const vb=await ensureQaVersionBuild(plan.product_id,req.body.product_version||plan.product_version,req.body.build||plan.build);
  const r=await db.insert('main','qa_plans',{product_id:plan.product_id,version_id:vb.version&&vb.version.id,build_id:vb.build&&vb.build.id,projeto_ref:plan.projeto_ref,projeto_nome:plan.projeto_nome,parent_id:req.body.set_parent?plan.id:plan.parent_id,nome:name,tipo:plan.tipo,product_version:req.body.product_version||plan.product_version,build:req.body.build||plan.build,ambiente:req.body.ambiente||plan.ambiente,manager:req.body.manager||req.user.username,descricao:plan.descricao,tags:plan.tags,is_active:1,created_by:req.user.username,created_at:H.now(),updated_at:H.now()});
  const cases=await qaCasesForPlan(plan.id);
  const added=await linkCasesToPlan(r.lastID, cases.map(c=>c.id));
  await syncEntityTags('qa_plan_tags','plan_id',r.lastID,plan.tags||'');
  await qaActivity(plan.projeto_nome,'plan',r.lastID,'clone',`Plano clonado de ${plan.nome}`,req.user.username);
  ok(res,{id:r.lastID,added_cases:added});
});
app.get('/api/qa_center/overview', requirePermission('qa_center'), async (req,res)=>{
  const projeto=(req.query.projeto || req.query.project || '').trim();
  const clause=projeto?' WHERE projeto_nome=?':'';
  const params=projeto?[projeto]:[];
  await ensureQaKiwiTables();
  const [milestones,plans,suites,cases,runs] = await Promise.all([
    db.scalar('main',`SELECT COUNT(*) FROM qa_milestones${clause}`,params).catch(()=>0),
    db.scalar('main',`SELECT COUNT(*) FROM qa_plans${clause}`,params).catch(()=>0),
    db.scalar('main',`SELECT COUNT(*) FROM qa_suites${clause}`,params).catch(()=>0),
    db.scalar('main',`SELECT COUNT(*) FROM qa_cases${clause}`,params).catch(()=>0),
    db.scalar('main',`SELECT COUNT(*) FROM qa_runs${clause}`,params).catch(()=>0)
  ]);
  const recent_runs = await db.all('main',`SELECT r.*, m.nome AS milestone_nome, COUNT(rc.id) AS total_cases FROM qa_runs r LEFT JOIN qa_milestones m ON m.id=r.milestone_id LEFT JOIN qa_run_cases rc ON rc.run_id=r.id ${projeto?'WHERE r.projeto_nome=?':''} GROUP BY r.id ORDER BY r.id DESC LIMIT 8`,params).catch(()=>[]);
  const recent_milestones = await db.all('main',`SELECT m.*, COUNT(r.id) AS total_runs FROM qa_milestones m LEFT JOIN qa_runs r ON r.milestone_id=m.id ${projeto?'WHERE m.projeto_nome=?':''} GROUP BY m.id ORDER BY m.id DESC LIMIT 8`,params).catch(()=>[]);
  const status = await db.all('main',`SELECT coalesce(rc.status,'Not Run') AS status, COUNT(*) AS total FROM qa_run_cases rc JOIN qa_runs r ON r.id=rc.run_id ${projeto?'WHERE r.projeto_nome=?':''} GROUP BY coalesce(rc.status,'Not Run') ORDER BY total DESC`,params).catch(()=>[]);
  const planner_snapshot=(await portfolioRows()).filter(p=>!projeto || p.nome===projeto).slice(0,8).map(p=>({projeto_nome:p.nome,responsavel:p.responsavel||p.gp,status:p.status_texto||p.status,etapa:p.etapa}));
  const cards={milestones,plans,suites,cases,runs};
  res.json({ok:true,cards,status,planner_snapshot,milestones,plans,suites,cases,runs,total_milestones:milestones,total_plans:plans,total_suites:suites,total_cases:cases,total_runs:runs,recent_runs,recent_milestones,projects:await qaProjectCatalog()});
});
app.get('/api/qa_center/milestones', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=(req.query.projeto || '').trim();
  const items=await db.all('main',`SELECT m.*, COUNT(r.id) AS total_runs FROM qa_milestones m LEFT JOIN qa_runs r ON r.milestone_id=m.id WHERE (?='' OR m.projeto_nome=?) GROUP BY m.id ORDER BY m.id DESC`,[projeto,projeto]);
  asItems(res, items);
});
app.post('/api/qa_center/milestones', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const b=req.body||{}, projeto=(b.projeto_nome||'').trim(), nome=(b.nome||b.name||'').trim();
  if(!projeto || !nome) return res.status(400).json({ok:false,error:'Projeto e nome sao obrigatorios'});
  await upsertQaProject(projeto,{projeto_ref:b.projeto_ref||'',source:'qa_center',is_active:1,last_opened_at:H.now()});
  const r=await db.insert('main','qa_milestones',{projeto_ref:b.projeto_ref||'',projeto_nome:projeto,nome,descricao:b.descricao||b.description||'',data_inicio:b.data_inicio||b.start_date||'',data_fim:b.data_fim||b.due_date||'',status:b.status||'Aberto',created_at:H.now()});
  await log('QA Center', `Milestone criado: ${nome}`, 'qa_center', req.user.username);
  ok(res,{id:r.lastID});
});
app.get('/api/qa_center/suites', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=(req.query.projeto || '').trim();
  const items=await db.all('main',`SELECT s.*, COUNT(c.id) AS total_cases FROM qa_suites s LEFT JOIN qa_cases c ON c.suite_id=s.id WHERE (?='' OR s.projeto_nome=?) GROUP BY s.id ORDER BY s.nome COLLATE NOCASE`,[projeto,projeto]);
  asItems(res, items);
});
app.post('/api/qa_center/suites', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const b=req.body||{}, projeto=(b.projeto_nome||'').trim(), nome=(b.nome||b.name||'').trim();
  if(!projeto || !nome) return res.status(400).json({ok:false,error:'Projeto e nome da suite sao obrigatorios'});
  await upsertQaProject(projeto,{projeto_ref:b.projeto_ref||'',source:'qa_center',is_active:1,last_opened_at:H.now()});
  const r=await db.insert('main','qa_suites',{projeto_ref:b.projeto_ref||'',projeto_nome:projeto,nome,descricao:b.descricao||b.description||'',created_at:H.now()});
  await log('QA Center', `Suite criada: ${nome}`, 'qa_center', req.user.username);
  ok(res,{id:r.lastID});
});
app.get('/api/qa_center/cases', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=(req.query.projeto || '').trim(), suiteId=(req.query.suite_id || '').trim(), busca=H.normalizeText(req.query.q || '');
  const rows=await db.all('main',`SELECT c.*, s.nome AS suite_nome, cat.nome AS category_nome, p.nome AS product_nome FROM qa_cases c LEFT JOIN qa_suites s ON s.id=c.suite_id LEFT JOIN qa_categories cat ON cat.id=c.category_id LEFT JOIN qa_products p ON p.id=c.product_id WHERE (?='' OR c.projeto_nome=?) AND (?='' OR c.suite_id=?) ORDER BY c.id DESC`,[projeto,projeto,suiteId,suiteId]);
  const items=[];
  for (const row of rows) {
    const item=Object.assign({}, row, { passos:parseSteps(row.passos_json), attachments:await db.all('main','SELECT id,file_name,original_name FROM qa_case_attachments WHERE case_id=? ORDER BY id DESC',[row.id]).catch(()=>[]) });
    item.tags_list=await tagsFor('qa_case_tags','case_id',row.id);
    item.components=await db.all('main','SELECT comp.* FROM qa_case_components cc JOIN qa_components comp ON comp.id=cc.component_id WHERE cc.case_id=? ORDER BY comp.nome',[row.id]).catch(()=>[]);
    const hay=H.normalizeText([item.case_code,item.titulo,item.suite_nome,item.category_nome,item.product_nome,item.case_status,item.tags,item.prioridade,item.requirement,item.default_tester,item.reviewer].join(' '));
    if (!busca || hay.includes(busca)) items.push(item);
  }
  asItems(res, items);
});
app.post('/api/qa_center/cases', requirePermission('qa_center'), async (req,res)=>{
  const b=req.body||{}, projeto=(b.projeto_nome||'').trim(), titulo=(b.titulo||b.title||'').trim();
  if(!projeto || !titulo) return res.status(400).json({ok:false,error:'Projeto e titulo sao obrigatorios'});
  await upsertQaProject(projeto,{projeto_ref:b.projeto_ref||'',source:'qa_center',is_active:1,last_opened_at:H.now()});
  const product=await ensureQaProductForProject(projeto,b.projeto_ref||'');
  let categoryId=Number(b.category_id || 0) || null;
  if(!categoryId && product) {
    const catName=b.category || b.categoria || '--default--';
    await db.run('main','INSERT OR IGNORE INTO qa_categories(product_id,nome,descricao,created_at) VALUES(?,?,?,?)',[product.id,catName,'',H.now()]).catch(()=>{});
    const cat=await db.get('main','SELECT id FROM qa_categories WHERE product_id=? AND nome=?',[product.id,catName]).catch(()=>null);
    categoryId=cat&&cat.id;
  }
  const case_code=await nextCaseCode(projeto);
  const r=await db.insert('main','qa_cases',{product_id:product&&product.id,category_id:categoryId,projeto_ref:b.projeto_ref||'',projeto_nome:projeto,suite_id:b.suite_id||null,case_code,titulo,tipo:b.tipo||b.case_type||'Funcional',prioridade:b.prioridade||b.priority||'Media',case_status:b.case_status||'CONFIRMED',requirement:b.requirement||'',notes:b.notes||'',text:b.text||'',default_tester:b.default_tester||'',reviewer:b.reviewer||'',setup_duration:b.setup_duration||'',testing_duration:b.testing_duration||'',is_automated:(b.is_automated || b.automacao_status==='Automatizado')?1:0,script:b.script||'',arguments:b.arguments||'',extra_link:b.extra_link||'',pre_condicoes:b.pre_condicoes||b.preconditions_html||'',passos_json:JSON.stringify(Array.isArray(b.passos)?b.passos:[]),resultado_esperado:b.resultado_esperado||b.expected_result_html||'',automacao_status:b.automacao_status||'Nao automatizado',tags:b.tags||'',estimativa_minutos:Number(b.estimativa_minutos||b.estimate||0),created_at:H.now(),updated_at:H.now()});
  await syncEntityTags('qa_case_tags','case_id',r.lastID,b.tags||'');
  await syncCaseComponents(r.lastID, b.component_ids || []);
  await log('QA Center', `Caso criado: ${titulo}`, 'qa_center', req.user.username);
  ok(res,{id:r.lastID,case_code});
});
app.post('/api/qa_center/cases/import-pipeline', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=(req.body.projeto_nome||req.body.projeto||'').trim();
  if(!projeto) return res.status(400).json({ok:false,error:'Selecione um projeto para importar do Pipeline'});
  await upsertQaProject(projeto,{projeto_ref:req.body.projeto_ref||'',source:'pipeline',is_active:1,last_opened_at:H.now()});
  const product=await ensureQaProductForProject(projeto,req.body.projeto_ref||'');
  const category=product ? await db.get('main','SELECT id FROM qa_categories WHERE product_id=? ORDER BY id LIMIT 1',[product.id]).catch(()=>null) : null;
  let suite=await db.get('main','SELECT id FROM qa_suites WHERE projeto_nome=? AND nome=?',[projeto,'Importado do Pipeline']).catch(()=>null);
  if(!suite){
    const sr=await db.insert('main','qa_suites',{projeto_ref:req.body.projeto_ref||'',projeto_nome:projeto,nome:'Importado do Pipeline',descricao:'Casos criados a partir dos indicadores/importacoes do Pipeline QA.',created_at:H.now()});
    suite={id:sr.lastID};
  }
  const source=(await db.all('main','SELECT * FROM qa_execucoes ORDER BY id DESC LIMIT 5000').catch(()=>[]))
    .filter(row => {
      const p=H.normalizeText(projectOf(row));
      const target=H.normalizeText(projeto);
      return !!p && (p===target || p.includes(target) || target.includes(p));
    })
    .slice(0,300);
  let created=0, skipped=0;
  for(const row of source){
    const rawTitle=(row.titulo||row.id_ct||'Caso importado').trim();
    if(!rawTitle){ skipped++; continue; }
    const exists=await db.get('main','SELECT id FROM qa_cases WHERE projeto_nome=? AND (titulo=? OR tags LIKE ?)',[projeto,rawTitle,`%pipeline:${row.id}%`]).catch(()=>null);
    if(exists){ skipped++; continue; }
    const steps=[{acao:`Executar validação importada do Pipeline${row.id_ct?` (${row.id_ct})`:''}.`,resultado:'Registrar o resultado real e anexar evidência quando aplicável.'}];
    try {
      const tags=`pipeline pipeline:${row.id} ${row.id_ct||''}`.trim();
      const inserted=await db.insert('main','qa_cases',{product_id:product&&product.id,category_id:category&&category.id,projeto_ref:req.body.projeto_ref||'',projeto_nome:projeto,suite_id:suite.id,case_code:await nextCaseCode(projeto),titulo:rawTitle,tipo:'Funcional',prioridade:H.qaStatusKey(row.status)==='fail'?'Alta':'Media',case_status:'CONFIRMED',pre_condicoes:row.modulo?`Modulo/area: ${row.modulo}`:'',passos_json:JSON.stringify(steps),resultado_esperado:'Resultado conforme requisito ou comportamento aprovado pelo projeto.',automacao_status:'Nao automatizado',tags,estimativa_minutos:10,created_at:H.now(),updated_at:H.now()});
      await syncEntityTags('qa_case_tags','case_id',inserted.lastID,tags);
      created++;
    } catch(e) {
      skipped++;
    }
  }
  await log('QA Center', `Importação Pipeline para casos: ${projeto} (${created})`, 'qa_center', req.user.username);
  ok(res,{created,skipped,suite_id:suite.id});
});
app.get('/api/qa_center/cases/export', requirePermission('qa_center'), async (req,res)=>{
  const projeto=(req.query.projeto || '').trim(), suiteId=(req.query.suite_id || '').trim();
  const data=await db.all('main',`SELECT c.*, s.nome AS suite_nome FROM qa_cases c LEFT JOIN qa_suites s ON s.id=c.suite_id WHERE (?='' OR c.projeto_nome=?) AND (?='' OR c.suite_id=?) ORDER BY c.projeto_nome, s.nome, c.case_code`,[projeto,projeto,suiteId,suiteId]).catch(()=>[]);
  const header=['case_code','projeto','suite','titulo','tipo','prioridade','pre_condicoes','passos','resultado_esperado','automacao_status','tags','estimativa_minutos'];
  const lines=[header.join(',')];
  for(const c of data){
    const passos=parseSteps(c.passos_json).map((s,i)=>`${i+1}. ${s.acao || ''} => ${s.resultado || ''}`).join('\n');
    lines.push([c.case_code,c.projeto_nome,c.suite_nome,c.titulo,c.tipo,c.prioridade,c.pre_condicoes,passos,c.resultado_esperado,c.automacao_status,c.tags,c.estimativa_minutos].map(csvCell).join(','));
  }
  res.setHeader('content-type','text/csv; charset=utf-8');
  res.setHeader('content-disposition',`attachment; filename=qa_cases${projeto?'_'+safeUploadName(projeto):''}.csv`);
  res.end(lines.join('\n'));
});
app.get('/api/qa_center/cases/:id', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const item=await db.get('main',`SELECT c.*, s.nome AS suite_nome, cat.nome AS category_nome, p.nome AS product_nome
    FROM qa_cases c
    LEFT JOIN qa_suites s ON s.id=c.suite_id
    LEFT JOIN qa_categories cat ON cat.id=c.category_id
    LEFT JOIN qa_products p ON p.id=c.product_id
    WHERE c.id=?`,[req.params.id]);
  if(!item) return res.status(404).json({ok:false,error:'Caso nao encontrado'});
  item.passos=parseSteps(item.passos_json);
  item.attachments=await db.all('main','SELECT id,file_name,original_name FROM qa_case_attachments WHERE case_id=? ORDER BY id DESC',[req.params.id]).catch(()=>[]);
  item.tags_list=await tagsFor('qa_case_tags','case_id',req.params.id);
  item.components=await db.all('main','SELECT comp.* FROM qa_case_components cc JOIN qa_components comp ON comp.id=cc.component_id WHERE cc.case_id=? ORDER BY comp.nome',[req.params.id]).catch(()=>[]);
  item.comments=await commentsFor('case',req.params.id);
  item.plans=await db.all('main',`SELECT p.id,p.nome,p.projeto_nome,p.product_version,p.build,p.ambiente
    FROM qa_plan_cases pc JOIN qa_plans p ON p.id=pc.plan_id WHERE pc.case_id=? ORDER BY p.id DESC`,[req.params.id]).catch(()=>[]);
  item.executions=await db.all('main',`SELECT rc.id,rc.run_id,rc.status,rc.executor,rc.tested_by,rc.executed_at,r.nome AS run_nome,r.status AS run_status
    FROM qa_run_cases rc JOIN qa_runs r ON r.id=rc.run_id WHERE rc.case_id=? ORDER BY rc.id DESC LIMIT 50`,[req.params.id]).catch(()=>[]);
  res.json(Object.assign({ok:true}, item));
});
app.post('/api/qa_center/cases/:id', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const b=req.body||{};
  const current=await db.get('main','SELECT * FROM qa_cases WHERE id=?',[req.params.id]).catch(()=>null);
  if(!current) return res.status(404).json({ok:false,error:'Caso nao encontrado'});
  const pick=(...values)=>values.find(v=>v!==undefined);
  let categoryId=hasBodyValue(b,'category_id') ? (Number(b.category_id || 0) || null) : current.category_id;
  const product=current.product_id ? await db.get('main','SELECT * FROM qa_products WHERE id=?',[current.product_id]).catch(()=>null) : await ensureQaProductForProject(current.projeto_nome,current.projeto_ref||'');
  if((b.category || b.categoria) && product) {
    const catName=String(b.category || b.categoria).trim();
    await db.run('main','INSERT OR IGNORE INTO qa_categories(product_id,nome,descricao,created_at) VALUES(?,?,?,?)',[product.id,catName,'',H.now()]).catch(()=>{});
    const cat=await db.get('main','SELECT id FROM qa_categories WHERE product_id=? AND nome=?',[product.id,catName]).catch(()=>null);
    categoryId=cat&&cat.id;
  }
  const patch={
    product_id:product&&product.id,
    category_id:categoryId,
    suite_id:hasBodyValue(b,'suite_id') ? (b.suite_id||null) : current.suite_id,
    titulo:pick(b.titulo,b.title,current.titulo),
    tipo:pick(b.tipo,b.case_type,current.tipo),
    prioridade:pick(b.prioridade,b.priority,current.prioridade),
    case_status:pick(b.case_status,current.case_status),
    requirement:pick(b.requirement,current.requirement),
    notes:pick(b.notes,current.notes),
    text:pick(b.text,current.text),
    default_tester:pick(b.default_tester,current.default_tester),
    reviewer:pick(b.reviewer,current.reviewer),
    setup_duration:pick(b.setup_duration,current.setup_duration),
    testing_duration:pick(b.testing_duration,current.testing_duration),
    is_automated:hasBodyValue(b,'is_automated') ? (b.is_automated?1:0) : (b.automacao_status==='Automatizado'?1:current.is_automated),
    script:pick(b.script,current.script),
    arguments:pick(b.arguments,current.arguments),
    extra_link:pick(b.extra_link,current.extra_link),
    pre_condicoes:pick(b.pre_condicoes,b.preconditions_html,current.pre_condicoes),
    passos_json:Array.isArray(b.passos)?JSON.stringify(b.passos):current.passos_json,
    resultado_esperado:pick(b.resultado_esperado,b.expected_result_html,current.resultado_esperado),
    automacao_status:pick(b.automacao_status,current.automacao_status),
    tags:pick(b.tags,current.tags),
    estimativa_minutos:hasBodyValue(b,'estimativa_minutos') ? Number(b.estimativa_minutos||0) : current.estimativa_minutos,
    updated_at:H.now()
  };
  await db.updateById('main','qa_cases',req.params.id,patch);
  if(hasBodyValue(b,'tags')) await syncEntityTags('qa_case_tags','case_id',req.params.id,b.tags||'');
  if(Array.isArray(b.component_ids)) await syncCaseComponents(req.params.id,b.component_ids);
  await qaActivity(current.projeto_nome,'case',req.params.id,'update',`Caso atualizado: ${patch.titulo}`,req.user.username);
  ok(res);
});
app.post('/api/qa_center/cases/:id/clone', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const c=await db.get('main','SELECT * FROM qa_cases WHERE id=?',[req.params.id]).catch(()=>null);
  if(!c) return res.status(404).json({ok:false,error:'Caso nao encontrado'});
  const title=String(req.body.titulo || req.body.title || `Copia de ${c.titulo}`).trim();
  const data=Object.assign({}, c, {id:undefined, case_code:await nextCaseCode(c.projeto_nome), titulo:title, created_at:H.now(), updated_at:H.now()});
  delete data.id;
  const r=await db.insert('main','qa_cases',data);
  await syncEntityTags('qa_case_tags','case_id',r.lastID,c.tags||'');
  const comps=await db.all('main','SELECT component_id FROM qa_case_components WHERE case_id=?',[c.id]).catch(()=>[]);
  await syncCaseComponents(r.lastID, comps.map(x=>x.component_id));
  await qaActivity(c.projeto_nome,'case',r.lastID,'clone',`Caso clonado de ${c.case_code || c.id}`,req.user.username);
  ok(res,{id:r.lastID,case_code:data.case_code});
});
app.post('/api/qa_center/cases/:id/comments', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const comment=String(req.body.comment || req.body.comentario || '').trim();
  if(!comment) return res.status(400).json({ok:false,error:'Comentario obrigatorio'});
  await db.insert('main','qa_comments',{entity_type:'case',entity_id:req.params.id,comment,created_by:req.user.username,created_at:H.now()});
  ok(res,{comments:await commentsFor('case',req.params.id)});
});
app.post('/api/qa_center/cases/:id/attachments', requirePermission('qa_center'), upload.array('files'), async (req,res)=>{
  const saved=await saveQaFiles(req.files, `case_${req.params.id}`, 'INSERT INTO qa_case_attachments(case_id,file_name,original_name,created_at) VALUES(?,?,?,?)', [req.params.id]);
  asItems(res, saved);
});
app.get('/api/qa_center/runs', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=(req.query.projeto || '').trim();
  const items=await db.all('main',`SELECT r.*, m.nome AS milestone_nome, p.nome AS plan_nome, prod.nome AS product_nome, v.value AS version_value, b.name AS build_nome,
      COUNT(rc.id) AS total_cases,
      SUM(CASE WHEN rc.status='Passed' THEN 1 ELSE 0 END) AS passed,
      SUM(CASE WHEN rc.status='Failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN rc.status='Blocked' THEN 1 ELSE 0 END) AS blocked,
      SUM(CASE WHEN rc.status='Not Run' OR rc.status IS NULL THEN 1 ELSE 0 END) AS not_run
    FROM qa_runs r
    LEFT JOIN qa_milestones m ON m.id=r.milestone_id
    LEFT JOIN qa_plans p ON p.id=r.plan_id
    LEFT JOIN qa_products prod ON prod.id=r.product_id
    LEFT JOIN qa_versions v ON v.id=r.version_id
    LEFT JOIN qa_builds b ON b.id=r.build_id
    LEFT JOIN qa_run_cases rc ON rc.run_id=r.id
    WHERE (?='' OR r.projeto_nome=?)
    GROUP BY r.id
    ORDER BY r.id DESC`,[projeto,projeto]);
  asItems(res, items);
});
app.post('/api/qa_center/runs', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const b=req.body||{};
  const plan=b.plan_id ? await db.get('main','SELECT * FROM qa_plans WHERE id=?',[b.plan_id]).catch(()=>null) : null;
  const projeto=(b.projeto_nome||plan?.projeto_nome||'').trim(), nome=(b.nome||b.name||'').trim();
  let caseIds=Array.isArray(b.case_ids)?b.case_ids:[];
  if(!caseIds.length && b.plan_id) caseIds=(await qaCasesForPlan(b.plan_id)).map(c=>c.id);
  if(!projeto || !nome || !caseIds.length) return res.status(400).json({ok:false,error:'Projeto, nome e casos do run sao obrigatorios'});
  const projetoRef=b.projeto_ref||plan?.projeto_ref||'';
  await upsertQaProject(projeto,{projeto_ref:projetoRef,source:'qa_center',is_active:1,last_opened_at:H.now()});
  let product=plan?.product_id ? await db.get('main','SELECT * FROM qa_products WHERE id=?',[plan.product_id]).catch(()=>null) : null;
  if(!product) product=await ensureQaProductForProject(projeto,projetoRef);
  const versionValue=b.product_version||b.version||plan?.product_version||'unspecified';
  const buildValue=b.build||plan?.build||'unspecified';
  const vb=await ensureQaVersionBuild(product&&product.id,versionValue,buildValue);
  const ambiente=b.ambiente||plan?.ambiente||'';
  if(ambiente) await db.run('main','INSERT OR IGNORE INTO qa_environments(projeto_nome,nome,descricao,is_active,created_at) VALUES(?,?,?,?,?)',[projeto,ambiente,'',1,H.now()]).catch(()=>{});
  const r=await db.insert('main','qa_runs',{product_id:product&&product.id,version_id:vb.version&&vb.version.id,build_id:vb.build&&vb.build.id,projeto_ref:projetoRef,projeto_nome:projeto,plan_id:b.plan_id||null,milestone_id:b.milestone_id||null,nome,descricao:b.descricao||b.description||'',status:b.status||'Ativo',responsavel:b.responsavel||b.owner_name||plan?.manager||'',build:buildValue,ambiente,planned_start:b.planned_start||'',planned_stop:b.planned_stop||'',default_tester:b.default_tester||'',created_at:H.now()});
  let idx=0;
  for (const caseId of caseIds) {
    await db.insert('main','qa_run_cases',{run_id:r.lastID,case_id:caseId,status:'Not Run',assignee:b.default_tester||'',sort_order:idx*10}).catch(()=>{});
    idx++;
  }
  await syncEntityTags('qa_run_tags','run_id',r.lastID,b.tags||plan?.tags||'');
  await qaActivity(projeto,'run',r.lastID,'create',`Run criado: ${nome}`,req.user.username);
  await log('QA Center', `Run criado: ${nome}`, 'qa_center', req.user.username);
  ok(res,{id:r.lastID});
});
app.get('/api/qa_center/runs/:id', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const run=await db.get('main',`SELECT r.*, m.nome AS milestone_nome, p.nome AS plan_nome, prod.nome AS product_nome, v.value AS version_value, b.name AS build_nome
    FROM qa_runs r
    LEFT JOIN qa_milestones m ON m.id=r.milestone_id
    LEFT JOIN qa_plans p ON p.id=r.plan_id
    LEFT JOIN qa_products prod ON prod.id=r.product_id
    LEFT JOIN qa_versions v ON v.id=r.version_id
    LEFT JOIN qa_builds b ON b.id=r.build_id
    WHERE r.id=?`,[req.params.id]);
  if(!run) return res.status(404).json({ok:false,error:'Run nao encontrado'});
  const rows=await db.all('main',`SELECT rc.*, c.case_code, c.titulo, c.tipo, c.prioridade, c.case_status, c.passos_json, c.resultado_esperado, c.requirement, c.notes, c.text, c.default_tester, c.extra_link, s.nome AS suite_nome, cat.nome AS category_nome
    FROM qa_run_cases rc
    JOIN qa_cases c ON c.id=rc.case_id
    LEFT JOIN qa_suites s ON s.id=c.suite_id
    LEFT JOIN qa_categories cat ON cat.id=c.category_id
    WHERE rc.run_id=?
    ORDER BY rc.sort_order, c.id`,[req.params.id]);
  const items=[];
  for (const row of rows) {
    items.push(Object.assign({}, row, {
      passos:parseSteps(row.passos_json),
      attachments:await db.all('main','SELECT id,file_name,original_name FROM qa_run_case_attachments WHERE run_case_id=? ORDER BY id DESC',[row.id]).catch(()=>[]),
      links:await linksForRunCase(row.id),
      comments:await commentsFor('execution',row.id)
    }));
  }
  const tags=await tagsFor('qa_run_tags','run_id',req.params.id);
  res.json({ok:true,run,items,tags});
});
app.get('/api/qa_center/runs/:id/evidence', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const run=await db.get('main','SELECT r.*, m.nome AS milestone_nome, p.nome AS plan_nome FROM qa_runs r LEFT JOIN qa_milestones m ON m.id=r.milestone_id LEFT JOIN qa_plans p ON p.id=r.plan_id WHERE r.id=?',[req.params.id]);
  if(!run) return res.status(404).send('Run nao encontrado');
  const rows=await db.all('main',`SELECT rc.*, c.case_code, c.titulo, c.tipo, c.prioridade, c.resultado_esperado, s.nome AS suite_nome FROM qa_run_cases rc JOIN qa_cases c ON c.id=rc.case_id LEFT JOIN qa_suites s ON s.id=c.suite_id WHERE rc.run_id=? ORDER BY c.id`,[req.params.id]).catch(()=>[]);
  const counts=rows.reduce((acc,r)=>{ const s=r.status||'Not Run'; acc[s]=(acc[s]||0)+1; return acc; },{});
  const lines=[`# Evidencias do Test Run: ${run.nome}`,'',`Projeto: ${run.projeto_nome || '-'}`,`Test Plan: ${run.plan_nome || '-'}`,`Milestone: ${run.milestone_nome || '-'}`,`Build: ${run.build || '-'}`,`Ambiente: ${run.ambiente || '-'}`,`Status: ${run.status || '-'}`,`Responsavel: ${run.responsavel || '-'}`,`Gerado em: ${H.now()}`,'','## Resumo',...Object.entries(counts).map(([k,v])=>`- ${k}: ${v}`),'','## Casos executados'];
  for(const item of rows){
    const files=await db.all('main','SELECT file_name,original_name FROM qa_run_case_attachments WHERE run_case_id=? ORDER BY id',[item.id]).catch(()=>[]);
    lines.push('',`### ${item.case_code || item.id} - ${item.titulo || ''}`,`- Suite: ${item.suite_nome || 'Sem suite'}`,`- Prioridade: ${item.prioridade || '-'}`,`- Status: ${item.status || 'Not Run'}`,`- Executor: ${item.executor || '-'}`,`- Defeito/evidencia: ${item.defeito || '-'}`,`- Comentario: ${item.comentario || '-'}`,`- Resultado esperado: ${item.resultado_esperado || '-'}`);
    if(files.length) lines.push('- Anexos:', ...files.map(f=>`  - ${f.original_name || f.file_name} (/qa/uploads/${f.file_name})`));
  }
  res.setHeader('content-type','text/markdown; charset=utf-8');
  res.setHeader('content-disposition',`attachment; filename=qa_run_${req.params.id}_evidencias.md`);
  res.end(lines.join('\n'));
});
app.post('/api/qa_center/run_cases/:id', requirePermission('qa_center'), upload.array('files'), async (req,res)=>{
  await ensureQaKiwiTables();
  const b=req.body||{};
  const current=await db.get('main','SELECT * FROM qa_run_cases WHERE id=?',[req.params.id]).catch(()=>null);
  if(!current) return res.status(404).json({ok:false,error:'Execucao nao encontrada'});
  await db.updateById('main','qa_run_cases',req.params.id,{status:b.status||'Not Run',executor:b.executor||b.tested_by||'',tested_by:b.tested_by||b.executor||'',comentario:b.comentario||b.comment||'',defeito:b.defeito||b.defect||'',actual_duration:b.actual_duration||'',notes:b.notes||'',executed_at:H.now()});
  const saved=await saveQaFiles(req.files, `run_${req.params.id}`, 'INSERT INTO qa_run_case_attachments(run_case_id,file_name,original_name,created_at) VALUES(?,?,?,?)', [req.params.id]);
  const defectUrl=String(b.defeito || b.defect || '').trim();
  if(/^https?:\/\//i.test(defectUrl)) {
    await db.run('main','INSERT INTO qa_execution_links(run_case_id,title,url,is_defect,created_by,created_at) VALUES(?,?,?,?,?,?)',[req.params.id,b.link_title||'Defeito',defectUrl,1,req.user.username,H.now()]).catch(()=>{});
  }
  if(String(b.comentario || b.comment || '').trim()) {
    await db.insert('main','qa_comments',{entity_type:'execution',entity_id:req.params.id,comment:String(b.comentario || b.comment).trim(),created_by:req.user.username,created_at:H.now()}).catch(()=>{});
  }
  const row=await db.get('main','SELECT run_id FROM qa_run_cases WHERE id=?',[req.params.id]);
  if(row){
    await updateQaRunRollup(row.run_id);
  }
  ok(res,{files:saved});
});
app.post('/api/qa_center/run_cases/:id/links', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const url=String(req.body.url || '').trim();
  if(!url) return res.status(400).json({ok:false,error:'URL obrigatoria'});
  await db.insert('main','qa_execution_links',{run_case_id:req.params.id,title:req.body.title||req.body.titulo||'Link',url,is_defect:req.body.is_defect===false?0:1,created_by:req.user.username,created_at:H.now()});
  ok(res,{links:await linksForRunCase(req.params.id)});
});
app.post('/api/qa_center/run_cases/:id/comments', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const comment=String(req.body.comment || req.body.comentario || '').trim();
  if(!comment) return res.status(400).json({ok:false,error:'Comentario obrigatorio'});
  await db.insert('main','qa_comments',{entity_type:'execution',entity_id:req.params.id,comment,created_by:req.user.username,created_at:H.now()});
  ok(res,{comments:await commentsFor('execution',req.params.id)});
});
app.get('/api/qa_center/executions', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=String(req.query.projeto || '').trim();
  const status=String(req.query.status || '').trim();
  const runId=String(req.query.run_id || '').trim();
  const q=H.normalizeText(req.query.q || '');
  const rows=await db.all('main',`SELECT rc.*, r.nome AS run_nome, r.projeto_nome, r.status AS run_status, r.build, r.ambiente,
      p.nome AS plan_nome, c.case_code, c.titulo, c.tipo, c.prioridade, s.nome AS suite_nome
    FROM qa_run_cases rc
    JOIN qa_runs r ON r.id=rc.run_id
    LEFT JOIN qa_plans p ON p.id=r.plan_id
    JOIN qa_cases c ON c.id=rc.case_id
    LEFT JOIN qa_suites s ON s.id=c.suite_id
    WHERE (?='' OR r.projeto_nome=?) AND (?='' OR rc.status=?) AND (?='' OR rc.run_id=?)
    ORDER BY coalesce(rc.executed_at,'' ) DESC, rc.id DESC`,[projeto,projeto,status,status,runId,runId]).catch(()=>[]);
  const items=[];
  for(const row of rows) {
    const hay=H.normalizeText([row.run_nome,row.plan_nome,row.case_code,row.titulo,row.suite_nome,row.executor,row.defeito,row.comentario].join(' '));
    if(!q || hay.includes(q)) items.push(Object.assign({}, row, {links:await linksForRunCase(row.id), attachments:await db.all('main','SELECT id,file_name,original_name FROM qa_run_case_attachments WHERE run_case_id=? ORDER BY id DESC',[row.id]).catch(()=>[])}));
  }
  asItems(res, items);
});
app.get('/api/qa_center/reports/summary', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=String(req.query.projeto || '').trim();
  const params=projeto?[projeto]:[];
  const where=projeto?'WHERE projeto_nome=?':'';
  const runWhere=projeto?'WHERE r.projeto_nome=?':'';
  const planWhere=projeto?'WHERE p.projeto_nome=?':'';
  const [cards,status,priority,automation,plans,runs,activity] = await Promise.all([
    Promise.all([
      db.scalar('main',`SELECT COUNT(*) FROM qa_products`).catch(()=>0),
      db.scalar('main',`SELECT COUNT(*) FROM qa_plans ${where}`,params).catch(()=>0),
      db.scalar('main',`SELECT COUNT(*) FROM qa_cases ${where}`,params).catch(()=>0),
      db.scalar('main',`SELECT COUNT(*) FROM qa_runs ${where}`,params).catch(()=>0)
    ]),
    db.all('main',`SELECT coalesce(rc.status,'Not Run') AS name, COUNT(*) AS total FROM qa_run_cases rc JOIN qa_runs r ON r.id=rc.run_id ${runWhere} GROUP BY coalesce(rc.status,'Not Run') ORDER BY total DESC`,params).catch(()=>[]),
    db.all('main',`SELECT coalesce(prioridade,'Sem prioridade') AS name, COUNT(*) AS total FROM qa_cases ${where} GROUP BY coalesce(prioridade,'Sem prioridade') ORDER BY total DESC`,params).catch(()=>[]),
    db.all('main',`SELECT coalesce(automacao_status,'Nao informado') AS name, COUNT(*) AS total FROM qa_cases ${where} GROUP BY coalesce(automacao_status,'Nao informado') ORDER BY total DESC`,params).catch(()=>[]),
    db.all('main',`SELECT p.id,p.nome,p.projeto_nome,p.product_version,p.build,COUNT(DISTINCT pc.case_id) AS total_cases,COUNT(DISTINCT r.id) AS total_runs FROM qa_plans p LEFT JOIN qa_plan_cases pc ON pc.plan_id=p.id LEFT JOIN qa_runs r ON r.plan_id=p.id ${planWhere} GROUP BY p.id ORDER BY p.id DESC LIMIT 20`,params).catch(()=>[]),
    db.all('main',`SELECT r.id,r.nome,r.projeto_nome,r.status,r.build,r.ambiente,COUNT(rc.id) AS total_cases,SUM(CASE WHEN rc.status='Passed' THEN 1 ELSE 0 END) AS passed,SUM(CASE WHEN rc.status='Failed' THEN 1 ELSE 0 END) AS failed,SUM(CASE WHEN rc.status='Blocked' THEN 1 ELSE 0 END) AS blocked FROM qa_runs r LEFT JOIN qa_run_cases rc ON rc.run_id=r.id ${runWhere} GROUP BY r.id ORDER BY r.id DESC LIMIT 20`,params).catch(()=>[]),
    db.all('main',`SELECT * FROM qa_activity ${where} ORDER BY id DESC LIMIT 20`,params).catch(()=>[])
  ]);
  res.json({ok:true,cards:{products:cards[0],plans:cards[1],cases:cards[2],runs:cards[3]},status,priority,automation,plans,runs,activity});
});
app.get('/api/qa_center/reports/matrix', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=String(req.query.projeto || '').trim();
  const rows=await db.all('main',`SELECT r.id AS run_id, r.nome AS run_nome, r.projeto_nome, r.build, r.ambiente,
      c.id AS case_id, c.case_code, c.titulo, c.prioridade, s.nome AS suite_nome, coalesce(rc.status,'Not Run') AS status
    FROM qa_run_cases rc
    JOIN qa_runs r ON r.id=rc.run_id
    JOIN qa_cases c ON c.id=rc.case_id
    LEFT JOIN qa_suites s ON s.id=c.suite_id
    WHERE (?='' OR r.projeto_nome=?)
    ORDER BY r.id DESC, c.case_code`,[projeto,projeto]).catch(()=>[]);
  const runs=[];
  const cases=new Map();
  const matrix={};
  for(const row of rows) {
    if(!runs.some(r=>r.id===row.run_id)) runs.push({id:row.run_id,nome:row.run_nome,build:row.build,ambiente:row.ambiente,projeto_nome:row.projeto_nome});
    if(!cases.has(row.case_id)) cases.set(row.case_id,{id:row.case_id,case_code:row.case_code,titulo:row.titulo,prioridade:row.prioridade,suite_nome:row.suite_nome});
    matrix[`${row.case_id}:${row.run_id}`]=row.status;
  }
  res.json({ok:true,runs,cases:Array.from(cases.values()),matrix});
});
app.get('/api/qa_center/activity', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=String(req.query.projeto || '').trim();
  const items=await db.all('main',`SELECT * FROM qa_activity WHERE (?='' OR projeto_nome=?) ORDER BY id DESC LIMIT 100`,[projeto,projeto]).catch(()=>[]);
  asItems(res,items);
});

// Pipeline / QA Import basic
function projectOf(row){ return row.projeto_nome || row.projeto || row.Projeto_Demanda || row.demanda || ''; }
function moduleOf(row){ return row.modulo || row.section || row['Módulo'] || row.Modulo || ''; }
async function qaRowsWithBucket() {
  const list = await db.all('main','SELECT * FROM qa_execucoes ORDER BY id DESC').catch(()=>[]);
  return list.map(r => Object.assign({}, r, { bucket:H.qaStatusKey(r.status), projeto_nome:projectOf(r), data_execucao:r.data_execucao || r.data_exec || r.data || '' }));
}
function qaOverviewFromRows(allRows, query={}) {
  const projeto=String(query.projeto||'').trim().toLowerCase(), status=String(query.status||'').trim(), modulo=String(query.modulo||'').trim().toLowerCase(), q=String(query.q||'').trim().toLowerCase();
  const rows=allRows.filter(r => (!projeto || projectOf(r).toLowerCase().includes(projeto)) && (!status || r.bucket===status) && (!modulo || moduleOf(r).toLowerCase().includes(modulo)) && (!q || [r.id_ct,r.titulo,r.executor,projectOf(r),moduleOf(r),r.status].join(' ').toLowerCase().includes(q)));
  const status_counts={pass:0,fail:0,blocked:0,retest:0,exec:0,untested:0};
  for(const r of rows) status_counts[r.bucket]=(status_counts[r.bucket]||0)+1;
  const moduleMap=new Map();
  for(const r of rows){ const name=moduleOf(r)||'Sem modulo'; const item=moduleMap.get(name)||{modulo:name,total:0,fail:0,pass:0,done:0}; item.total++; if(r.bucket==='fail') item.fail++; if(r.bucket==='pass') item.pass++; if(['pass','exec'].includes(r.bucket)) item.done++; moduleMap.set(name,item); }
  const module_progress=Array.from(moduleMap.values()).map(m=>Object.assign(m,{concluded_pct:H.pct(m.done,m.total),failure_rate:H.pct(m.fail,m.total)})).sort((a,b)=>b.total-a.total || a.modulo.localeCompare(b.modulo)).slice(0,30);
  const total=rows.length, executed=total-(status_counts.untested||0);
  return {ok:true,rows,status_counts,module_progress,totals:{total,pass:status_counts.pass||0,fail:status_counts.fail||0,blocked:status_counts.blocked||0,retest:status_counts.retest||0,exec:status_counts.exec||0,untested:status_counts.untested||0,quality:H.pct(status_counts.pass||0,Math.max(1,executed)),execution_progress:H.pct(executed,total)}};
}
async function projectCatalogPayload(){ const projects=await allProjectCatalog(); return {ok:true,projetos:projects.map(p=>({id:p.id,nome:p.nome,demanda:p.nome,responsavel:p.responsavel||'',status:p.status||'',etapa:p.etapa||''}))}; }
app.post('/api/qa/reset', requirePermission('pipeline'), async (req,res)=>{ await db.run('main','DELETE FROM qa_execucoes'); ok(res); });
app.get('/api/qa/indicadores', requirePermission('pipeline'), async (req,res)=>res.json(await qaRowsWithBucket()));
app.get('/api/qa/overview', requirePermission('pipeline'), async (req,res)=>res.json(qaOverviewFromRows(await qaRowsWithBucket(), req.query)));
app.post('/api/qa/importar', requirePermission('pipeline'), upload.fields([{name:'file',maxCount:1},{name:'arquivo',maxCount:1}]), async (req,res)=>{ const file=(req.files&&((req.files.file||[])[0]||(req.files.arquivo||[])[0]))||null; if(!file) return res.status(400).json({error:'Envie uma planilha'}); const wb=XLSX.read(file.buffer,{type:'buffer'}); const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''}); let c=0; for(const r of rows){ await db.insert('main','qa_execucoes',{id_ct:r.ID||r.id_ct||r.Caso||r['ID CT']||'',titulo:r.Título||r.Titulo||r.titulo||r.Title||'',projeto:r.Projeto||r.projeto||req.body.projeto_nome||'',projeto_id:req.body.projeto_id||'',projeto_nome:r.Projeto||r.projeto_nome||req.body.projeto_nome||'',executor:r.Executor||r.executor||req.user.username,status:r.Status||r.status||'Não iniciado',data_exec:H.now(),data_execucao:r.Data||r.data_execucao||H.now(),modulo:r.Módulo||r.Modulo||r.modulo||r.Section||''}).catch(()=>{}); c++; } ok(res,{imported:c}); });
app.get('/api/projetos/catalogo', requireLogin, async (req,res)=>res.json(await projectCatalogPayload()));
app.get('/api/projetos/rapido', requireLogin, async (req,res)=>res.json(await projectCatalogPayload()));
app.post('/api/projetos/rapido', requireLogin, async (req,res)=>{ const nome=(req.body.nome||req.body.projeto||'').trim(); if(!nome) return res.status(400).json({ok:false,error:'Nome do projeto obrigatorio'}); const existing=await db.get('main','SELECT id FROM planner_portfolio WHERE Projeto_Demanda=?',[nome]).catch(()=>null); if(existing) return ok(res,{id:existing.id}); const r=await db.insert('main','planner_portfolio',{Projeto_Demanda:nome,Status:'Em andamento',Etapa:'Backlog'}).catch(()=>({lastID:''})); ok(res,{id:r.lastID}); });

// Logs / Reports / ROI / Config
app.get('/api/logs', requirePermission('logs'), async (req,res)=>{ const q=[]; const where=[]; if(req.query.tipo){where.push('tipo=?');q.push(req.query.tipo)} if(req.query.modulo){where.push('modulo=?');q.push(req.query.modulo)} if(req.query.q){where.push('(mensagem LIKE ? OR acao LIKE ?)');q.push('%'+req.query.q+'%','%'+req.query.q+'%')} rows(res,await db.all('main',`SELECT * FROM logs ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY id DESC LIMIT 300`,q)); });
app.post('/api/logs/clear', requirePermission('logs'), async (req,res)=>{ await db.run('main','DELETE FROM logs'); ok(res); });
app.get('/api/v8/logs/summary', requirePermission('logs'), async (req,res)=>{ const logs=await db.all('main','SELECT * FROM logs ORDER BY id DESC LIMIT 1000'); res.json({by_type:H.groupCount(logs,'tipo','tipo'), by_module:H.groupCount(logs,'modulo','modulo'), last_errors:logs.filter(l=>H.normalizeText(l.tipo).includes('erro')||H.normalizeText(l.mensagem).includes('erro')).slice(0,10)}); });
app.get('/api/roi', requirePermission('roi'), async (req,res)=>rows(res,await db.all('main','SELECT * FROM roi ORDER BY id DESC')));
app.post('/api/roi', requirePermission('roi'), async (req,res)=>{ const b=req.body||{}; const economia=H.n(b.custo_erros)-H.n(b.custo_testes); const roi=H.n(b.custo_testes)?Math.round((economia/H.n(b.custo_testes))*100):0; const r=await db.insert('main','roi',{projeto:b.projeto,custo_testes:b.custo_testes,custo_erros:b.custo_erros,economia,roi,criado_em:H.now()}); ok(res,{id:r.lastID,economia,roi}); });
app.get('/api/roi/exportar', requirePermission('roi'), async (req,res)=>{ const rows=await db.all('main','SELECT * FROM roi ORDER BY id DESC'); res.setHeader('content-type','text/csv; charset=utf-8'); res.setHeader('content-disposition','attachment; filename=roi.csv'); res.end(['id,projeto,custo_testes,custo_erros,economia,roi,criado_em', ...rows.map(r=>[r.id,r.projeto,r.custo_testes,r.custo_erros,r.economia,r.roi,r.criado_em].map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(','))].join('\n')); });
// IA Center providers
async function readIaConfig(overrides={}) {
  const saved = await db.get('ia','SELECT * FROM config ORDER BY id LIMIT 1').catch(()=>({}));
  return Object.assign({
    provider:'pollinations',
    model:'openai-fast',
    temp:0.35,
    max_tokens:2000,
    system_prompt:'Voce e um assistente especialista em QA, testes funcionais, bugs, evidencias e relatorios. Responda em portugues do Brasil.'
  }, saved || {}, overrides || {});
}
function iaProviderKey(cfg) { return H.normalizeText(cfg.provider || cfg.modo_ia || 'pollinations').replace(/-/g,'_'); }
function iaApiKey(cfg) { return String(cfg.api_key || cfg.chave_api || cfg.hf_key || process.env.OPENAI_API_KEY || '').trim(); }
function chatCompletionsUrl(base) {
  const clean = String(base || '').trim().replace(/\/+$/,'');
  if (!clean) return '';
  if (clean.endsWith('/chat/completions')) return clean;
  if (clean.endsWith('/v1')) return `${clean}/chat/completions`;
  return `${clean}/v1/chat/completions`;
}
async function postJson(url, body, headers={}, timeoutMs=45000) {
  if (typeof fetch !== 'function') throw new Error('fetch indisponivel neste Node.js');
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method:'POST', headers:Object.assign({'Content-Type':'application/json'}, headers), body:JSON.stringify(body), signal:controller.signal });
    const text = await r.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch(e) { data = { text }; }
    if (!r.ok) throw new Error((data.error && (data.error.message || data.error)) || data.message || text.slice(0,180) || `HTTP ${r.status}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}
async function iaPlatformSummary(user) {
  const [planner, qaExec, cases, runs, activeProjects] = await Promise.all([
    db.scalar('main','SELECT COUNT(*) FROM planner_portfolio').catch(()=>0),
    db.scalar('main','SELECT COUNT(*) FROM qa_execucoes').catch(()=>0),
    db.scalar('main','SELECT COUNT(*) FROM qa_cases').catch(()=>0),
    db.scalar('main','SELECT COUNT(*) FROM qa_runs').catch(()=>0),
    qaProjectCatalog().then(x=>x.filter(p=>p.is_active).length).catch(()=>0)
  ]);
  return `Central QA Node. Usuario: ${user && user.username || 'local'}. Projetos no Planner: ${planner}. Projetos ativos no QA Center: ${activeProjects}. Execucoes no Pipeline QA: ${qaExec}. Casos no QA Center: ${cases}. Test runs: ${runs}.`;
}
function localQaAssistant(message, context='') {
  const text = String(message || '').trim();
  const n = H.normalizeText(text);
  const prefix = `Estou em modo local da IA, mas consigo ajudar com a estrutura de QA.\n\nContexto: ${context || 'Central QA sem contexto carregado.'}\n\n`;
  if (n.includes('caso') || n.includes('test rail') || n.includes('testrail') || n.includes('qmeter')) {
    return prefix + [
      'Sugestao no padrao TestRail:',
      '',
      'Suite: Fluxo principal / Regressao critica',
      'Caso 1 - Validar caminho feliz do requisito',
      '- Prioridade: Alta',
      '- Pre-condicoes: usuario com permissao, massa de dados valida e ambiente atualizado.',
      '- Passos: acessar o modulo, executar a acao principal, confirmar os dados, salvar/concluir.',
      '- Resultado esperado: o sistema conclui sem erro, grava auditoria e exibe feedback claro.',
      '',
      'Caso 2 - Validar obrigatoriedade e mensagens',
      '- Prioridade: Media',
      '- Passos: remover campos obrigatorios, tentar salvar, corrigir e reenviar.',
      '- Resultado esperado: mensagens objetivas, sem perda indevida de dados.',
      '',
      'Caso 3 - Validar evidencia e rastreabilidade',
      '- Prioridade: Alta',
      '- Passos: executar o fluxo, anexar evidencia, registrar resultado e revisar no run.',
      '- Resultado esperado: evidencia fica ligada ao caso/run e pode ser exportada.'
    ].join('\n');
  }
  if (n.includes('bug') || n.includes('erro') || n.includes('falha')) {
    return prefix + [
      'Analise inicial do bug:',
      '',
      '- Severidade: defina pelo impacto no usuario/processo, nao so pela mensagem tecnica.',
      '- Prioridade: alta se bloquear producao, fechamento fiscal, integracao ou operacao critica.',
      '- Evidencias minimas: print ou video, usuario/perfil, horario, ambiente, massa usada, resultado esperado e resultado atual.',
      '- Reproducao: transformar o relato em passos objetivos e criar pelo menos 1 caso de regressao no QA Center.',
      '- Risco: verificar se o mesmo componente aparece em outros projetos/modulos.'
    ].join('\n');
  }
  if (n.includes('regress')) {
    return prefix + [
      'Plano de regressao sugerido:',
      '',
      '1. Smoke: login, permissao, navegacao, salvar/editar/excluir do fluxo principal.',
      '2. Regressao critica: regras de negocio, integracoes, filtros, relatorios e auditoria.',
      '3. Dados negativos: campos obrigatorios, limites, duplicidade e permissao insuficiente.',
      '4. Evidencias: anexar falhas/bloqueios no run e exportar o markdown de evidencias.',
      '5. Saida: run 100% executado, falhas classificadas e riscos comunicados.'
    ].join('\n');
  }
  if (n.includes('memorial') || n.includes('relatorio') || n.includes('status')) {
    return prefix + [
      'Modelo de memorial:',
      '',
      '# Memorial de Testes',
      '- Escopo validado:',
      '- Ambiente e massa:',
      '- Total executado:',
      '- Aprovados / falhas / bloqueios:',
      '- Evidencias anexadas:',
      '- Riscos e pendencias:',
      '- Recomendacao de aceite: aprovado, aprovado com ressalvas ou reprovado.'
    ].join('\n');
  }
  return prefix + [
    'Me mande o fluxo, requisito, bug ou tela que voce quer validar. Eu posso devolver em um destes formatos:',
    '',
    '- Casos de teste no padrao TestRail',
    '- Plano de regressao por risco',
    '- Analise de bug com severidade/prioridade/evidencias',
    '- Memorial de testes para aceite',
    '- Checklist rapido para homologacao'
  ].join('\n');
}
async function callIaProvider(cfg, messages) {
  let provider = iaProviderKey(cfg);
  if (provider === 'auto') provider = (cfg.api_base || iaApiKey(cfg)) ? 'openai' : 'pollinations';
  const model = cfg.model || cfg.fallback_model || (provider === 'ollama' ? 'llama3.1' : 'openai-fast');
  const temperature = Number(cfg.temp ?? 0.35);
  const maxTokens = Number(cfg.max_tokens || 2000);
  if (provider === 'local' || provider === 'fallback') return { text:localQaAssistant((messages[messages.length-1]||{}).content || '', (messages[0]||{}).content || ''), provider:'local', model:'local-qa', local_fallback:true };
  if (provider === 'ollama') {
    const base = String(cfg.api_base || 'http://127.0.0.1:11434').replace(/\/+$/,'');
    const data = await postJson(`${base}/api/chat`, { model, messages, stream:false, options:{ temperature } }, {}, 60000);
    return { text:(data.message && data.message.content) || data.response || '', provider:'ollama', model };
  }
  if (provider === 'gemini') {
    const key = iaApiKey(cfg);
    if (!key) throw new Error('API key obrigatoria para Gemini');
    const prompt = messages.map(m=>`${m.role}: ${m.content}`).join('\n\n');
    const data = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || 'gemini-1.5-flash')}:generateContent?key=${encodeURIComponent(key)}`, { contents:[{ parts:[{ text:prompt }] }], generationConfig:{ temperature, maxOutputTokens:maxTokens } });
    return { text:(((data.candidates||[])[0]||{}).content||{}).parts?.map(p=>p.text).join('\n') || '', provider:'gemini', model };
  }
  if (provider === 'huggingface') {
    const key = iaApiKey(cfg);
    if (!key) throw new Error('API key obrigatoria para HuggingFace');
    const prompt = messages.map(m=>`${m.role}: ${m.content}`).join('\n\n');
    const data = await postJson(`https://api-inference.huggingface.co/models/${encodeURIComponent(model)}`, { inputs:prompt, parameters:{ temperature, max_new_tokens:maxTokens } }, { Authorization:`Bearer ${key}` }, 60000);
    const first = Array.isArray(data) ? data[0] : data;
    return { text:first.generated_text || first.summary_text || JSON.stringify(data).slice(0,2000), provider:'huggingface', model };
  }
  const defaults = {
    openai:'https://api.openai.com/v1',
    openrouter:'https://openrouter.ai/api/v1',
    groq:'https://api.groq.com/openai/v1',
    together:'https://api.together.xyz/v1',
    pollinations:'https://text.pollinations.ai'
  };
  const base = cfg.api_base || defaults[provider] || defaults.pollinations;
  const url = provider === 'pollinations' ? `${String(base).replace(/\/+$/,'')}/openai` : chatCompletionsUrl(base);
  const key = iaApiKey(cfg);
  if (provider !== 'pollinations' && !key) throw new Error(`API key obrigatoria para ${cfg.provider || provider}`);
  const headers = key ? { Authorization:`Bearer ${key}` } : {};
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = 'http://localhost';
    headers['X-Title'] = 'Central QA';
  }
  const data = await postJson(url, { model, messages, temperature, max_tokens:maxTokens, stream:false }, headers, 60000);
  const answer = (((data.choices||[])[0]||{}).message||{}).content || ((data.choices||[])[0]||{}).text || data.output || '';
  return { text:answer, provider, model };
}
async function generateIaReply({ chat_id, message, user, overrides={} }) {
  const cfg = await readIaConfig(overrides);
  const context = await iaPlatformSummary(user);
  const system = `${cfg.system_prompt || ''}\n\n${context}`.trim();
  let history = [];
  if (chat_id) history = await db.all('ia','SELECT role,text FROM messages WHERE chat_id=? ORDER BY id DESC LIMIT 12',[chat_id]).catch(()=>[]);
  history = history.reverse().filter(m => ['user','assistant','system'].includes(String(m.role)));
  const messages = [{ role:'system', content:system }, ...history.map(m=>({ role:m.role, content:String(m.text || '') }))];
  if (!messages.some(m => m.role === 'user' && m.content === message)) messages.push({ role:'user', content:message });
  try {
    const result = await callIaProvider(cfg, messages);
    if (!result.text) throw new Error('Resposta vazia do provider');
    return Object.assign({ text:result.text }, result);
  } catch(e) {
    return { text:localQaAssistant(message, context) + `\n\nObservacao tecnica: provider externo indisponivel (${e.message}).`, provider:cfg.provider || 'local', model:'local-qa', local_fallback:true, error:e.message };
  }
}
app.get('/api/config/get', requireLogin, async (req,res)=>{ const c=await db.get('ia','SELECT * FROM config ORDER BY id LIMIT 1').catch(()=>null); res.json(c || {}); });
app.post('/api/config/save', requirePermission('ia_center'), async (req,res)=>{ const c=await db.get('ia','SELECT id FROM config ORDER BY id LIMIT 1').catch(()=>null); if(c) await db.updateById('ia','config',c.id,req.body); else await db.insert('ia','config',Object.assign({id:1},req.body)); ok(res); });
app.post('/api/config/test', requirePermission('ia_center'), async (req,res)=>{
  const result = await generateIaReply({ message:req.body.prompt || 'Responda somente: conexao ok', user:req.user, overrides:req.body || {} });
  res.json({ok:true, preview:String(result.text || '').slice(0,220), provider:result.provider, model:result.model, local_fallback:!!result.local_fallback, error:result.error || null});
});
app.get('/api/config', requireLogin, async (req,res)=>res.json(await db.get('main','SELECT * FROM config ORDER BY id LIMIT 1').catch(()=>({}))));

// IA Center local storage
app.post('/api/ia/chats/create', requirePermission('ia_center'), async (req,res)=>{ const r=await db.insert('ia','chats',{title:(req.body&&req.body.title)||'Nova conversa',created_at:H.now()}); ok(res,{chat_id:r.lastID,id:r.lastID}); });
app.get('/api/ia/chats', requirePermission('ia_center'), async (req,res)=>rows(res,await db.all('ia','SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.chat_id=c.id) message_count FROM chats c ORDER BY c.id DESC')));
app.post('/api/ia/chats/rename', requirePermission('ia_center'), async (req,res)=>{ await db.run('ia','UPDATE chats SET title=? WHERE id=?',[req.body.title,req.body.id]); ok(res); });
app.post('/api/ia/chats/delete', requirePermission('ia_center'), async (req,res)=>{ await db.run('ia','DELETE FROM messages WHERE chat_id=?',[req.body.id]); await db.run('ia','DELETE FROM chats WHERE id=?',[req.body.id]); ok(res); });
app.post('/api/ia/chats/delete_empty', requirePermission('ia_center'), async (req,res)=>{ const r=await db.run('ia','DELETE FROM chats WHERE id NOT IN (SELECT DISTINCT chat_id FROM messages)'); ok(res,{deleted:r.changes}); });
app.post('/api/ia/chats/delete_all', requirePermission('ia_center'), async (req,res)=>{ const c=await db.scalar('ia','SELECT COUNT(*) FROM chats'); await db.run('ia','DELETE FROM messages'); await db.run('ia','DELETE FROM chats'); ok(res,{deleted_chats:c}); });
app.get('/api/ia/messages/:chat_id', requirePermission('ia_center'), async (req,res)=>rows(res,await db.all('ia','SELECT * FROM messages WHERE chat_id=? ORDER BY id',[req.params.chat_id])));
app.post('/api/ia/send', requirePermission('ia_center'), async (req,res)=>{
  let {chat_id,message}=req.body||{};
  message=String(message || '').trim();
  if(!message) return res.status(400).json({ok:false,error:'Mensagem obrigatoria'});
  let created=false;
  if(!chat_id){ const r=await db.insert('ia','chats',{title:message.slice(0,60)||'Nova conversa',created_at:H.now()}); chat_id=r.lastID; created=true; }
  await db.insert('ia','messages',{chat_id,role:'user',text:message,created_at:H.now()});
  if(!created){
    const count=await db.scalar('ia','SELECT COUNT(*) FROM messages WHERE chat_id=?',[chat_id]).catch(()=>0);
    if(count <= 1) await db.run('ia','UPDATE chats SET title=? WHERE id=?',[message.slice(0,60)||'Nova conversa',chat_id]).catch(()=>{});
  }
  const result=await generateIaReply({chat_id,message,user:req.user});
  const reply=result.text;
  await db.insert('ia','messages',{chat_id,role:'assistant',text:reply,created_at:H.now()});
  ok(res,{chat_id,reply,response:reply,provider:result.provider,model:`${result.provider || 'local'} · ${result.model || 'local-qa'}`,local_fallback:!!result.local_fallback,error:result.error||null});
});
app.post('/api/ia/chat', requirePermission('ia_center'), async (req,res)=>res.redirect(307,'/api/ia/send'));
app.get('/api/ia/prompts', requirePermission('ia_center'), async (req,res)=>rows(res,await db.all('ia','SELECT * FROM prompts ORDER BY id DESC').catch(()=>[])));
app.post('/api/ia/prompts/salvar', requirePermission('ia_center'), async (req,res)=>{ const r=await db.insert('ia','prompts',{titulo:req.body.titulo,categoria:req.body.categoria,conteudo:req.body.conteudo,created_at:H.now()}); ok(res,{id:r.lastID}); });
app.post('/api/ia/upload', requirePermission('ia_center'), upload.single('file'), async (req,res)=>{ if(!req.file) return res.status(400).json({error:'Arquivo obrigatório'}); const r=await db.insert('ia','anexos',{chat_id:req.body.chat_id,filename:req.file.originalname,mime:req.file.mimetype,content_base64:req.file.buffer.toString('base64'),created_at:H.now(),size:req.file.size}); ok(res,{id:r.lastID}); });
app.get('/api/ia/anexos/:chat_id', requirePermission('ia_center'), async (req,res)=>rows(res,await db.all('ia','SELECT id,chat_id,filename,mime,created_at,size FROM anexos WHERE chat_id=? ORDER BY id DESC',[req.params.chat_id])));
app.get('/api/ia/download/:id', requirePermission('ia_center'), async (req,res)=>{ const a=await db.get('ia','SELECT * FROM anexos WHERE id=?',[req.params.id]); if(!a) return res.status(404).end(); res.setHeader('content-type',a.mime||'application/octet-stream'); res.setHeader('content-disposition',`attachment; filename="${encodeURIComponent(a.filename)}"`); res.end(Buffer.from(a.content_base64||'', 'base64')); });
app.get('/api/ia/exportar/:chat_id', requirePermission('ia_center'), async (req,res)=>{ const msgs=await db.all('ia','SELECT role,text,created_at FROM messages WHERE chat_id=? ORDER BY id',[req.params.chat_id]); res.setHeader('content-type','text/plain; charset=utf-8'); res.setHeader('content-disposition',`attachment; filename=chat_${req.params.chat_id}.txt`); res.end(msgs.map(m=>`[${m.created_at}] ${m.role}:\n${m.text}\n`).join('\n')); });
app.get('/api/ia/platform-context', requirePermission('ia_center'), async (req,res)=>res.json({ok:true, context:await iaPlatformSummary(req.user)}));
app.get('/api/ia/estatisticas', requirePermission('ia_center'), async (req,res)=>{
  const total_chats=await db.scalar('ia','SELECT COUNT(*) FROM chats').catch(()=>0);
  const total_messages=await db.scalar('ia','SELECT COUNT(*) FROM messages').catch(()=>0);
  const total_anexos=await db.scalar('ia','SELECT COUNT(*) FROM anexos').catch(()=>0);
  res.json({chats:total_chats,messages:total_messages,anexos:total_anexos,total_chats,total_messages,total_anexos});
});
app.post('/api/ia/gerar_imagem', requirePermission('ia_center'), async (req,res)=>{
  const prompt=String(req.body.prompt || '').trim();
  if(!prompt) return res.status(400).json({ok:false,error:'Descricao da imagem obrigatoria'});
  const width=Math.max(256, Math.min(2048, Number(req.body.width || 1024)));
  const height=Math.max(256, Math.min(2048, Number(req.body.height || 1024)));
  const model=String(req.body.model || 'flux').replace(/[^\w.-]+/g,'');
  const image=`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&model=${encodeURIComponent(model)}&nologo=true`;
  res.json({ok:true,image,provider:'pollinations',model});
});
app.post('/api/ia/modulo', requirePermission('ia_center'), async (req,res)=>res.json({ok:true,reply:'Módulo IA Node ativo em modo local.'}));
app.get('/api/v16/ia/provider_status', requirePermission('ia_center'), async (req,res)=>{ const c=await readIaConfig(); const provider=c.provider||'pollinations'; res.json({ok:true,configured_provider:provider,model:c.model||'',has_api_key:!!iaApiKey(c),api_base:c.api_base||'',providers:[{provider,model:c.model||'',configured:provider==='pollinations'||provider==='local'||!!iaApiKey(c)||!!c.api_base,last_error:'Sem erro recente',cooldown_seconds:0}]}); });
app.get('/api/v8/ia/prompts', requireLogin, (req,res)=>res.json({prompts:{Dashboard:[{id:'resumo',label:'Resumo',prompt:'Resuma os dados visiveis desta tela.'}], 'QA Center':[{id:'casos',label:'Gerar casos',prompt:'Sugira casos de teste para este contexto.'}], Relatorios:[{id:'memorial',label:'Memorial',prompt:'Monte um memorial executivo com os dados atuais.'}]}}));
app.get('/api/v9/ia/prompts', requireLogin, (req,res)=>res.json({prompts:{Dashboard:[{id:'resumo',label:'Resumo',prompt:'Resuma os dados visiveis desta tela.'}], 'QA Center':[{id:'casos',label:'Gerar casos',prompt:'Sugira casos de teste para este contexto.'}], Relatorios:[{id:'memorial',label:'Memorial',prompt:'Monte um memorial executivo com os dados atuais.'}]}}));

// Compatibility dashboard endpoints
app.get('/api/dashboard', requirePermission('dashboard'), async (req,res)=>res.json({ok:true, qa:await db.scalar('main','SELECT COUNT(*) FROM qa_execucoes').catch(()=>0), projetos:await db.scalar('main','SELECT COUNT(*) FROM planner_portfolio').catch(()=>0)}));
app.get('/api/dashboard/overview', requirePermission('dashboard'), async (req,res)=>res.redirect(307,'/api/dashboard'));
app.get('/api/v8/dashboard/strong', requirePermission('dashboard'), async (req,res)=>res.redirect(307,'/api/v19/dashboard/qa'));
app.get('/api/v9/dashboard/action-center', requirePermission('dashboard'), async (req,res)=>{
  const qa=qaOverviewFromRows(await qaRowsWithBucket(), {});
  res.json({ok:true,cards:qa.totals,status_counts:qa.status_counts,actions:[{title:'Revisar falhas',total:(qa.status_counts.fail||0)+(qa.status_counts.blocked||0)+(qa.status_counts.retest||0)},{title:'Atualizar execucao',total:qa.status_counts.untested||0}],generated_at:H.now()});
});
app.get('/api/v10/dashboard/executive', requirePermission('dashboard'), async (req,res)=>{
  const readiness={score:100,status:'Pronto'};
  const qa=qaOverviewFromRows(await qaRowsWithBucket(), {});
  const projetos=await projectCatalogPayload();
  res.json({ok:true,readiness,executive_text:`Central QA Node ativo.\nProjetos no portfolio: ${projetos.projetos.length}\nRegistros QA: ${qa.totals.total}\nQualidade: ${qa.totals.quality}%\nExecucao: ${qa.totals.execution_progress}%`,qa,projetos:projetos.projetos});
});
app.get('/api/v11/dashboard/pulse', requirePermission('dashboard'), async (req,res)=>res.redirect(307,'/api/v19/dashboard/projetos'));
app.get('/api/v13/dashboard/executivo', requirePermission('dashboard'), async (req,res)=>res.redirect(307,'/api/v19/dashboard/projetos'));
app.get('/api/v16/dashboard/final', requirePermission('dashboard'), async (req,res)=>res.redirect(307,'/api/v19/dashboard/qa'));
app.get('/api/issues/summary', requirePermission('pipeline'), async (req,res)=>res.json({ok:true,total:await db.scalar('main','SELECT COUNT(*) FROM qa_issues').catch(()=>0)}));
app.get('/api/issues/list', requirePermission('pipeline'), async (req,res)=>rows(res,await db.all('main','SELECT * FROM qa_issues ORDER BY id DESC LIMIT 300').catch(()=>[])));
app.get('/api/issues/imports', requirePermission('pipeline'), async (req,res)=>rows(res,await db.all('main','SELECT * FROM qa_issue_imports ORDER BY id DESC').catch(()=>[])));
app.get('/api/issues/projects', requireLogin, async (req,res)=>rows(res,await portfolioRows()));
app.post('/api/issues/importar', requirePermission('pipeline'), upload.single('file'), async (req,res)=>ok(res,{imported:0,message:'Importador de issues não detalhado nesta conversão; use QA import ou ajuste o mapeamento no Node.'}));
app.get('/api/relatorios/projetos', requirePermission('relatorios'), async (req,res)=>{
  const payload=await projectCatalogPayload();
  res.json(Object.assign(payload,{catalogo:payload.projetos, projetos:payload.projetos.map(p=>p.nome)}));
});
app.post('/api/relatorios/memorial', requirePermission('relatorios'), async (req,res)=>{
  const projeto=(req.body.projeto||'').trim();
  if(!projeto) return res.status(400).json({ok:false,error:'Projeto obrigatorio'});
  const overview=qaOverviewFromRows(await qaRowsWithBucket(), {projeto});
  const planner=(await portfolioRows()).filter(p=>String(p.nome||p.projeto||'').toLowerCase().includes(projeto.toLowerCase()));
  const por_responsavel={};
  const riscos=[];
  for(const p of planner){ const resp=p.responsavel||p.gp||'Sem responsavel'; por_responsavel[resp]=(por_responsavel[resp]||0)+1; if(H.normalizeText([p.status,p.etapa,p.status_texto].join(' ')).match(/atras|bug|falh|erro|bloq/)) riscos.push(p); }
  const t=overview.totals, sc=overview.status_counts;
  const status_report=[
    `# Status report - ${projeto}`,
    '',
    `Total de registros QA: ${t.total}`,
    `Aprovados: ${sc.pass||0}`,
    `Falhas: ${sc.fail||0}`,
    `Bloqueados: ${sc.blocked||0}`,
    `Reteste: ${sc.retest||0}`,
    `Execucao: ${t.execution_progress}%`,
    `Qualidade: ${t.quality}%`,
    '',
    '## Modulos',
    ...(overview.module_progress.length ? overview.module_progress.map(m=>`- ${m.modulo}: ${m.total} registros, ${m.fail} falhas, ${m.concluded_pct}% concluido`) : ['- Sem registros por modulo.'])
  ].join('\n');
  res.json({ok:true,projeto,planner_total:planner.length,qa_total:t.total,status_counts:sc,por_responsavel,riscos:riscos.slice(0,20),module_progress:overview.module_progress,status_report,memorial:status_report,memorial_ai:''});
});
app.post('/api/relatorios/memorial/export', requirePermission('relatorios'), async (req,res)=>{ res.setHeader('content-type','text/markdown; charset=utf-8'); res.setHeader('content-disposition','attachment; filename=memorial.md'); res.end(req.body.memorial || req.body.texto || 'Memorial de testes'); });
app.get('/api/v10/report/executive-template', requirePermission('relatorios'), async (req,res)=>{
  const projeto=req.query.projeto||'Projeto';
  const mode=req.query.mode||'executivo';
  const qa=qaOverviewFromRows(await qaRowsWithBucket(), {projeto});
  res.json({ok:true,markdown:[`# ${mode} - ${projeto}`,'',`Total QA: ${qa.totals.total}`,`Qualidade: ${qa.totals.quality}%`,`Execucao: ${qa.totals.execution_progress}%`,'','## Proximas acoes','- Revisar falhas, bloqueios e retestes.','- Atualizar evidencias dos casos executados.'].join('\n')});
});
app.get('/api/v10/qacenter/testops', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projects=await db.scalar('main','SELECT COUNT(*) FROM qa_projects WHERE is_active=1').catch(()=>0);
  const plans=await db.scalar('main','SELECT COUNT(*) FROM qa_plans WHERE is_active=1').catch(()=>0);
  const cases=await db.scalar('main','SELECT COUNT(*) FROM qa_cases').catch(()=>0);
  const runs=await db.scalar('main','SELECT COUNT(*) FROM qa_runs').catch(()=>0);
  const risks=await db.all('main',"SELECT * FROM qa_run_cases WHERE status IN ('Failed','Blocked') ORDER BY id DESC LIMIT 20").catch(()=>[]);
  const score=Math.min(100, Math.round((projects?15:0)+(plans?25:0)+(cases?30:0)+(runs?20:0)+(risks.length?0:10)));
  res.json({ok:true,summary:{projects,plans,cases,runs},maturity:{score,level:score>=80?'Operacional':'Em implantacao'},risks,recommendations:['Habilite apenas os projetos usados pelo QA Center.','Crie Test Plans por release, sprint ou regressao.','Gere runs a partir dos planos e registre evidencias nas falhas/bloqueios.']});
});
app.get('/api/v10/platform/readiness', requireLogin, async (req,res)=>{
  const checks=[
    {area:'Servidor',item:'Node Express',ok:true,detalhe:`Rodando em Node ${process.version}`},
    {area:'Banco',item:'SQLite principal',ok:fs.existsSync(db.paths.main),detalhe:db.paths.main},
    {area:'Banco',item:'IA Center',ok:fs.existsSync(db.paths.ia),detalhe:db.paths.ia},
    {area:'Banco',item:'QA Center legado',ok:await db.tableExists('main','qa_cases'),detalhe:'Tabelas compativeis com Flask'}
  ];
  const score=Math.round((checks.filter(c=>c.ok).length/checks.length)*100);
  res.json({ok:true,score,status:score===100?'Pronto':'Atenção',generated_at:H.now(),checks,critical_failures:checks.filter(c=>!c.ok),backups:[],db:'SQLite',modules:ALL_PERMISSIONS.length});
});
app.get('/api/v8/admin/health', requireLogin, async (req,res)=>res.json({ok:true, server:'node', data_dir:db.DATA_DIR}));
app.get('/api/v9/support/snapshot', requireLogin, async (req,res)=>res.json({ok:true,node:process.version,uptime:process.uptime(),generated_at:H.now(),tables:{projetos:await db.scalar('main','SELECT COUNT(*) FROM planner_portfolio').catch(()=>0),logs:await db.scalar('main','SELECT COUNT(*) FROM logs').catch(()=>0),qa_execucoes:await db.scalar('main','SELECT COUNT(*) FROM qa_execucoes').catch(()=>0)},qacenter:{tr_cases:await db.scalar('main','SELECT COUNT(*) FROM qa_cases').catch(()=>0),tr_runs:await db.scalar('main','SELECT COUNT(*) FROM qa_runs').catch(()=>0)},logs:await db.all('main','SELECT * FROM logs ORDER BY id DESC LIMIT 150').catch(()=>[])}));
app.get('/api/v9/support/export', requireLogin, async (req,res)=>{ res.setHeader('content-type','application/json'); res.setHeader('content-disposition','attachment; filename=support_snapshot_v9.json'); res.end(JSON.stringify({generated_at:H.now(),node:process.version,data_dir:db.DATA_DIR},null,2)); });
app.get('/api/v10/support/export', requireLogin, async (req,res)=>{ res.setHeader('content-type','application/json'); res.setHeader('content-disposition','attachment; filename=support_snapshot.json'); res.end(JSON.stringify({node:process.version, uptime:process.uptime(), date:H.now()},null,2)); });

// 404/error
app.use((req,res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ok:false,error:'Endpoint não encontrado no backend Node', path:req.path});
  res.status(404).send('Página não encontrada');
});
app.use((err, req, res, next) => {
  console.error(err);
  if (req.path.startsWith('/api/')) return res.status(500).json({ok:false,error:err.message});
  res.status(500).send(`<h1>Erro</h1><pre>${String(err.stack||err.message)}</pre>`);
});

app.listen(PORT, HOST, () => {
  console.log(`Central QA Node rodando em http://${HOST}:${PORT}`);
  console.log(`Data dir: ${db.DATA_DIR}`);
});
