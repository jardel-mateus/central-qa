require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const { spawn } = require('child_process');
const nunjucks = require('nunjucks');
const multer = require('multer');
const XLSX = require('xlsx');

for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', err => {
    if (err) return;
  });
}
const safeConsoleLog = console.log.bind(console);
const safeConsoleError = console.error.bind(console);
console.log = (...args) => { try { safeConsoleLog(...args); } catch (e) {} };
console.error = (...args) => { try { safeConsoleError(...args); } catch (e) {} };

const db = require('./src/db');
const { ALL_PERMISSIONS, hashPassword, verifyPassword, getUserByUsername, permissionsForUser, logLogin, attachUser, requireLogin, requirePermission } = require('./src/auth');
const H = require('./src/helpers');
const { installCentralQa, ensureCentralQaSchema } = require('./src/centralqa_module');
const { installWorkManagement, ensureWorkSchema } = require('./src/work_management');
const { installSupportKnowledge, loadKnowledge, knowledgeContext } = require('./src/support_knowledge');
const SQLiteSessionStore = require('./src/session_store');
const { persistentSecret, securityHeaders, sameOriginWriteGuard, safeUploadPath } = require('./src/platform_security');

const app = express();
const PORT = Number(process.env.PORT || 5080);
const HOST = process.env.HOST || '0.0.0.0';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
const isProduction = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
const sessionMaxAge = 8 * 60 * 60 * 1000;

app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
app.use(securityHeaders);
const urlencodedParser = express.urlencoded({ extended: true, limit: '50mb' });
const jsonParser = express.json({ limit: '50mb' });
const QA_CENTER_ENGINE_ROOT_PATHS = [
  '/json-rpc', '/xml-rpc', '/jsi18n', '/init-db', '/translation-mode',
  '/captcha', '/grappelli', '/admin', '/attachments', '/accounts',
  '/projects', '/plan', '/case', '/cases', '/runs', '/telemetry', '/bugs'
];
function isQaCenterEnginePath(reqPath='') {
  return reqPath.startsWith('/qa_center/_engine')
    || reqPath.startsWith('/qa_center/kiwi')
    || QA_CENTER_ENGINE_ROOT_PATHS.some(rootPath => reqPath === rootPath || reqPath.startsWith(`${rootPath}/`));
}
app.use((req, res, next) => isQaCenterEnginePath(req.path) ? next() : urlencodedParser(req, res, next));
app.use((req, res, next) => isQaCenterEnginePath(req.path) ? next() : jsonParser(req, res, next));
app.use(session({
  name: 'centralqa.sid',
  secret: persistentSecret(db.DATA_DIR),
  store: new SQLiteSessionStore(db, { defaultTtl:sessionMaxAge }),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly:true, sameSite:'lax', secure:isProduction, maxAge:sessionMaxAge }
}));
app.use(sameOriginWriteGuard);
app.use('/static', express.static(path.join(__dirname, 'static')));
app.use('/img', express.static(path.join(__dirname, 'img')));
app.use('/qa/uploads', express.static(path.join(__dirname, 'data', 'qa_uploads')));
app.use('/qacenter_v2_static', express.static(path.join(__dirname, 'qacenter_v2_static')));

const env = nunjucks.configure(path.join(__dirname, 'views'), { autoescape: true, express: app, noCache: true, watch: false });
env.addFilter('tojson', v => JSON.stringify(v || {}));
env.addGlobal('range', function(start, stop, step=1){ const out=[]; if(stop===undefined){stop=start; start=0;} for(let i=start; step>0?i<stop:i>stop; i+=step) out.push(i); return out; });
env.addGlobal('nav_icon', function(endpoint, tab='') {
  const icons = {
    inicio:'house', trabalho:'square-kanban', dashboard:'layout-dashboard',
    planner:'columns-3', planner_projetos:'folder-kanban', planner_classico:'calendar-range',
    pipeline:'git-merge', qa_center:'flask-conical', ia_center:'sparkles', manuais:'book-open',
    relatorios:'chart-no-axes-combined', roi:'badge-dollar-sign',
    alocacao:'users', logs:'scroll-text', usuarios:'shield-check', config:'settings'
  };
  if (endpoint === 'dashboard' && tab === 'qa') return 'flask-conical';
  if (endpoint === 'dashboard' && tab === 'projetos') return 'folder-kanban';
  if (endpoint === 'dashboard' && tab === 'glpi') return 'headphones';
  return icons[endpoint] || 'box';
});

const MENU = [
  { endpoint:'inicio', label:'Resumo operacional', icon:'⌂' },
  { endpoint:'trabalho', label:'Demandas', icon:'▦', permission:'planner' },
  { endpoint:'dashboard', label:'Dashboard QA', icon:'🧪', permission:'dashboard_qa', group:'dashboard', tab:'qa' },
  { endpoint:'dashboard', label:'Dashboard Projetos', icon:'📁', permission:'dashboard_projetos', group:'dashboard', tab:'projetos' },
  { endpoint:'dashboard', label:'Dashboard GLPI', icon:'🎧', permission:'dashboard_glpi', group:'dashboard', tab:'glpi' },
  { endpoint:'planner', label:'Planner Kanban', icon:'🗂️', permission:'planner', group:'planner' },
  { endpoint:'planner_projetos', label:'Planner Projetos', icon:'📁', permission:'planner_projetos', group:'planner' },
  { endpoint:'planner_classico', label:'Planner Tradicional', icon:'🧭', permission:'planner_classico', group:'planner' },
  { endpoint:'pipeline', label:'Automação e Pipeline', icon:'🔁', permission:'pipeline' },
  { endpoint:'qa_center', label:'Qualidade', icon:'✅', permission:'qa_center' },
  { endpoint:'manuais', label:'Base de Conhecimento', icon:'📚' },
  { endpoint:'ia_center', label:'Assistente IA', icon:'🤖', permission:'ia_center' },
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
  { key:'qa_center', label:'Central QA', icon:'✅', group:'qa' },
  { key:'relatorios', label:'Relatórios', icon:'📄', group:'outros' },
  { key:'roi', label:'ROI', icon:'💰', group:'planner' },
  { key:'ia_center', label:'IA Center', icon:'🤖', group:'ia' },
  { key:'logs', label:'Logs', icon:'🧾', group:'admin' },
  { key:'config', label:'Configurações', icon:'⚙️', group:'admin' },
  { key:'users', label:'Perfis e usuários', icon:'🔐', group:'admin' }
];
const FEATURE_FLAGS = [
  { key:'qa_evidence_required', label:'Exigir evidência em falhas/bloqueios', group:'Central QA' },
  { key:'advanced_reports', label:'Relatórios avançados', group:'Relatórios' }
];

// Modo demonstração: quem chega sem sessão entra direto com a conta indicada em DEMO_AUTOLOGIN.
const DEMO_AUTOLOGIN = String(process.env.DEMO_AUTOLOGIN || '').trim();
if (DEMO_AUTOLOGIN) {
  app.use(async (req, res, next) => {
    if (req.session.userId || req.path === '/login' || req.path === '/logout' || req.path.startsWith('/static/')) return next();
    const demo = await getUserByUsername(DEMO_AUTOLOGIN).catch(() => null);
    if (demo && Number(demo.is_active) === 1) req.session.userId = demo.id;
    next();
  });
}

app.use(attachUser);
app.get('/uploads/centralqa/*', requirePermission('qa_center'), (req, res) => {
  const target = safeUploadPath(path.join(__dirname, 'uploads', 'centralqa'), req.params[0]);
  if (!target || !fs.existsSync(target) || !fs.statSync(target).isFile()) return res.status(404).send('Arquivo nao encontrado.');
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(target);
});
app.use((req, res, next) => {
  res.locals.viewData = (extra={}) => {
    const permissions = req.userPermissions || [];
    const allowed = item => !item.permission || permissions.includes(item.permission) || (req.user && String(req.user.role).toLowerCase()==='admin');
    const menu_items = MENU.filter(allowed);
    const planner_items = menu_items.filter(i => i.group === 'planner');
    const dashboard_items = menu_items.filter(i => i.group === 'dashboard');
    const main_menu_items = menu_items.filter(i => !i.group);
    const primary_menu_items = main_menu_items.filter(i => ['inicio','trabalho','qa_center','pipeline','manuais'].includes(i.endpoint));
    const operations_menu_items = main_menu_items.filter(i => ['alocacao','relatorios','roi','ia_center'].includes(i.endpoint));
    const admin_menu_items = main_menu_items.filter(i => ['logs','usuarios','config'].includes(i.endpoint));
    const current_user = req.user || { username:'', name:'Usuário', role:'viewer' };
    return Object.assign({
      current_user,
      roles: ROLES,
      avatar: String(current_user.name || current_user.username || 'U').slice(0,1).toUpperCase(),
      menu_items, planner_items, dashboard_items, main_menu_items,
      primary_menu_items, operations_menu_items, admin_menu_items,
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

const loginAttemptWindow = 15 * 60 * 1000;
const loginAttemptLimit = 8;
const loginAttempts = new Map();

function loginAttemptKey(req, username) {
  return `${req.ip || 'local'}:${String(username || '').toLowerCase()}`;
}

function loginAttemptState(req, username) {
  const key = loginAttemptKey(req, username);
  const current = loginAttempts.get(key);
  if (!current || current.resetAt <= Date.now()) {
    const fresh = { count:0, resetAt:Date.now() + loginAttemptWindow };
    loginAttempts.set(key, fresh);
    return fresh;
  }
  return current;
}

function registerLoginFailure(req, username) {
  const state = loginAttemptState(req, username);
  state.count += 1;
  return state;
}

function clearLoginFailures(req, username) {
  loginAttempts.delete(loginAttemptKey(req, username));
}

const KIWI_PORT = Number(process.env.KIWI_PORT || 5091);
const KIWI_HOST = '127.0.0.1';
const KIWI_PREFIX = '/qa_center/_engine';
const KIWI_LEGACY_PREFIX = '/qa_center/kiwi';
const KIWI_DIR = path.join(__dirname, 'Kiwi-master');
const KIWI_TCMS_DIR = path.join(KIWI_DIR, 'tcms');
const KIWI_PYTHON = process.env.KIWI_PYTHON || path.join(__dirname, '.kiwi_venv', 'Scripts', 'python.exe');
const KIWI_SSO_SECRET = process.env.KIWI_SSO_SECRET || 'centralqa-local-kiwi-sso';
const KIWI_STATIC_DIRS = [
  path.join(KIWI_TCMS_DIR, 'static'),
  path.join(KIWI_TCMS_DIR, 'node_modules'),
  path.join(KIWI_TCMS_DIR, 'management', 'static'),
  path.join(KIWI_TCMS_DIR, 'testplans', 'static'),
  path.join(KIWI_TCMS_DIR, 'testcases', 'static'),
  path.join(KIWI_TCMS_DIR, 'testruns', 'static'),
  path.join(KIWI_TCMS_DIR, 'bugs', 'static'),
  path.join(KIWI_TCMS_DIR, 'telemetry', 'static'),
  path.join(__dirname, '.kiwi_venv', 'Lib', 'site-packages', 'grappelli', 'static'),
  path.join(__dirname, '.kiwi_venv', 'Lib', 'site-packages', 'django', 'contrib', 'admin', 'static')
];
let kiwiProcess = null;
let kiwiStarting = null;
function kiwiReady() {
  return new Promise(resolve => {
    const req = http.request({ host:KIWI_HOST, port:KIWI_PORT, path:'/centralqa-health/', method:'GET', timeout:1000 }, res => {
      res.resume();
      resolve(true);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.end();
  });
}
async function ensureKiwiServer() {
  if (await kiwiReady()) return true;
  if (kiwiStarting) return kiwiStarting;
  kiwiStarting = new Promise((resolve, reject) => {
    if (!fs.existsSync(KIWI_PYTHON)) return reject(new Error(`Ambiente da Central QA nao encontrado: ${KIWI_PYTHON}`));
    const envVars = Object.assign({}, process.env, {
      DJANGO_SETTINGS_MODULE:'tcms.settings.centralqa',
      PYTHONUNBUFFERED:'1',
      CENTRALQA_SSO_SECRET:KIWI_SSO_SECRET
    });
    kiwiProcess = spawn(KIWI_PYTHON, ['manage.py', 'runserver', `${KIWI_HOST}:${KIWI_PORT}`, '--noreload'], {
      cwd:KIWI_DIR,
      env:envVars,
      windowsHide:true,
      stdio:['ignore','pipe','pipe']
    });
    kiwiProcess.stdout.on('data', chunk => console.log(`[qa-center] ${String(chunk).trim()}`));
    kiwiProcess.stderr.on('data', chunk => console.error(`[qa-center] ${String(chunk).trim()}`));
    kiwiProcess.on('exit', code => {
      console.error(`[qa-center] encerrado (${code})`);
      kiwiProcess = null;
      kiwiStarting = null;
    });
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      if (await kiwiReady()) {
        clearInterval(timer);
        kiwiStarting = null;
        resolve(true);
      } else if (tries >= 60) {
        clearInterval(timer);
        kiwiStarting = null;
        reject(new Error('Central QA nao iniciou a tempo'));
      }
    }, 500);
  });
  return kiwiStarting;
}
function rewriteKiwiLocation(location, prefix=KIWI_PREFIX) {
  if (!location) return location;
  const local = `http://${KIWI_HOST}:${KIWI_PORT}`;
  if (location.startsWith(local)) return prefix + location.slice(local.length);
  if (location.startsWith(KIWI_PREFIX)) return prefix + location.slice(KIWI_PREFIX.length);
  if (location.startsWith(KIWI_LEGACY_PREFIX)) return prefix + location.slice(KIWI_LEGACY_PREFIX.length);
  if (location.startsWith('/')) return prefix + location;
  return location;
}
function qaCenterEnginePrefixFor(url='') {
  return url.startsWith(KIWI_LEGACY_PREFIX) ? KIWI_LEGACY_PREFIX : KIWI_PREFIX;
}
function rewriteQaCenterHtml(html, prefix=KIWI_PREFIX) {
  return String(html || '')
    .replace(/\/qa_center\/kiwi/g, prefix)
    .replace(/\/qa_center\/_engine/g, prefix)
    .replace(/Kiwi TCMS/g, 'Central QA')
    .replace(/\bKiwi\b/g, 'Central QA')
    .replace(/Welcome Guest/g, 'Central QA')
    .replace(/Test Plans/g, 'Planos de teste')
    .replace(/Test Plan/g, 'Plano de teste')
    .replace(/Test Cases/g, 'Casos de teste')
    .replace(/Test Case/g, 'Caso de teste')
    .replace(/Test Runs/g, 'Runs & Results')
    .replace(/Test Run/g, 'Run de teste')
    .replace(/Test Executions/g, 'Resultados de execucao')
    .replace(/Test Execution/g, 'Resultado de execucao')
    .replace(/New Bug/g, 'Novo defeito')
    .replace(/Search Bugs/g, 'Buscar defeitos')
    .replace(/\bBugs\b/g, 'Defeitos')
    .replace(/\bBug\b/g, 'Defeito')
    .replace(/Change language/g, 'Idioma')
    .replace(/Supported languages/g, 'Idiomas suportados')
    .replace(/Request new language/g, 'Solicitar idioma')
    .replace(/Donate[^<]*/g, '')
    .replace(/StackOverflow/g, 'Suporte');
}
async function proxyKiwi(req, res) {
  try {
    await ensureKiwiServer();
  } catch(e) {
    return res.status(503).send(`Central QA nao iniciou: ${e.message}`);
  }
  const originalUrl = req.originalUrl || req.url;
  const requestPrefix = qaCenterEnginePrefixFor(originalUrl);
  let targetPath = originalUrl.startsWith(requestPrefix) ? originalUrl.slice(requestPrefix.length) : originalUrl;
  targetPath = targetPath || '/';
  if (originalUrl.startsWith(`${requestPrefix}/static/`) || originalUrl.startsWith(`${requestPrefix}/uploads/`)) {
    targetPath = originalUrl;
  }
  const centralUser = Buffer.from(JSON.stringify({
    id:req.user.id,
    username:req.user.username || `user_${req.user.id}`,
    name:req.user.name || req.user.username || '',
    email:req.user.email || '',
    role:req.user.role || 'viewer'
  })).toString('base64url');
  const headers = Object.assign({}, req.headers, {
    host:`${KIWI_HOST}:${KIWI_PORT}`,
    'x-forwarded-host':req.headers.host || '',
    'x-forwarded-prefix':requestPrefix,
    'x-forwarded-proto':req.protocol || 'http',
    'x-centralqa-auth':KIWI_SSO_SECRET,
    'x-centralqa-user':centralUser
  });
  const proxyReq = http.request({
    host:KIWI_HOST,
    port:KIWI_PORT,
    method:req.method,
    path:targetPath,
    headers
  }, proxyRes => {
    const outHeaders = Object.assign({}, proxyRes.headers);
    if (outHeaders.location) outHeaders.location = rewriteKiwiLocation(outHeaders.location, requestPrefix);
    if (outHeaders['set-cookie']) {
      outHeaders['set-cookie'] = outHeaders['set-cookie'].map(c => c.replace(/Path=\/(;|$)/i, `Path=${requestPrefix}$1`));
    }
    const contentType = String(outHeaders['content-type'] || '');
    if (contentType.includes('text/html')) {
      delete outHeaders['content-length'];
      const chunks = [];
      proxyRes.on('data', chunk => chunks.push(chunk));
      proxyRes.on('end', () => {
        res.writeHead(proxyRes.statusCode || 200, outHeaders);
        res.end(rewriteQaCenterHtml(Buffer.concat(chunks).toString('utf8'), requestPrefix));
      });
      return;
    }
    res.writeHead(proxyRes.statusCode || 200, outHeaders);
    proxyRes.pipe(res);
  });
  proxyReq.on('error', err => res.status(502).send(`Falha no modulo Central QA: ${err.message}`));
  req.pipe(proxyReq);
}

// Auth
app.get('/login', (req, res) => res.render('login.html', { erro:null, aviso:null, usuario:'' }));
app.post('/login', async (req, res) => {
  const username = (req.body.usuario || req.body.username || '').trim();
  const senha = req.body.senha || req.body.password || '';
  const attemptState = loginAttemptState(req, username);
  if (attemptState.count >= loginAttemptLimit) {
    await logLogin(username, false, req, 'Limite temporário de tentativas');
    return res.status(429).render('login.html', { erro:'Muitas tentativas. Aguarde alguns minutos e tente novamente.', aviso:null, usuario:username });
  }
  const user = await getUserByUsername(username);
  if (!user || Number(user.is_active) === 0) {
    registerLoginFailure(req, username);
    await logLogin(username, false, req, 'Usuário inexistente/inativo');
    return res.status(401).render('login.html', { erro:'Usuário ou senha inválidos.', aviso:null, usuario:username });
  }
  const lockedUntil = user.locked_until ? new Date(user.locked_until).getTime() : 0;
  if (lockedUntil && lockedUntil > Date.now()) {
    await logLogin(username, false, req, 'Conta temporariamente bloqueada');
    return res.status(423).render('login.html', { erro:'Conta temporariamente bloqueada. Aguarde ou procure um administrador.', aviso:null, usuario:username });
  }
  let valid = false;
  let passwordBypass = false;
  try { valid = verifyPassword(senha, user.password_hash); } catch(e) { console.error('hash verify:', e.message); }
  if (!valid && !isProduction && process.env.ALLOW_PASSWORD_BYPASS === 'true') {
    valid = true;
    passwordBypass = true;
  }
  if (!valid) {
    const failures = Number(user.failed_login_count || 0) + 1;
    const shouldLock = failures >= 5;
    const lockUntil = shouldLock ? new Date(Date.now() + loginAttemptWindow).toISOString() : null;
    await db.run('main', 'UPDATE users SET failed_login_count=?, locked_until=? WHERE id=?', [failures, lockUntil, user.id]).catch(()=>{});
    registerLoginFailure(req, username);
    await logLogin(username, false, req, 'Senha inválida');
    return res.status(401).render('login.html', { erro:shouldLock ? 'Conta bloqueada temporariamente por tentativas incorretas.' : 'Usuário ou senha inválidos.', aviso:null, usuario:username });
  }
  clearLoginFailures(req, username);
  if (!String(user.password_hash || '').startsWith('scrypt:')) {
    await db.run('main', 'UPDATE users SET password_hash=?, updated_at=? WHERE id=?', [hashPassword(senha), H.now(), user.id]).catch(()=>{});
  }
  await new Promise((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
  req.session.userId = user.id;
  req.session.passwordBypass = passwordBypass;
  if (req.body.lembrar === '1') req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
  await db.run('main', 'UPDATE users SET last_login_at=?, last_login_ip=?, failed_login_count=0 WHERE id=?', [H.now(), req.ip, user.id]).catch(()=>{});
  await logLogin(username, true, req, 'OK');
  res.redirect(!passwordBypass && Number(user.must_change_password) === 1 ? '/alterar-senha' : '/inicio');
});
app.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/login')));
app.get('/alterar-senha', requireLogin, (req, res) => res.render('change_password.html', res.locals.viewData({ endpoint:'alterar_senha', erro:null })));
app.post('/alterar-senha', requireLogin, async (req, res) => {
  const currentPassword = String(req.body.senha_atual || '');
  const newPassword = String(req.body.nova_senha || '');
  const confirmation = String(req.body.confirmar_senha || '');
  if (!verifyPassword(currentPassword, req.user.password_hash)) {
    return res.status(400).render('change_password.html', res.locals.viewData({ endpoint:'alterar_senha', erro:'A senha atual não confere.' }));
  }
  if (newPassword.length < 10) {
    return res.status(400).render('change_password.html', res.locals.viewData({ endpoint:'alterar_senha', erro:'A nova senha deve ter pelo menos 10 caracteres.' }));
  }
  if (newPassword !== confirmation) {
    return res.status(400).render('change_password.html', res.locals.viewData({ endpoint:'alterar_senha', erro:'A confirmação da senha não confere.' }));
  }
  await db.run('main', 'UPDATE users SET password_hash=?, must_change_password=0, last_password_reset_at=?, updated_at=? WHERE id=?', [hashPassword(newPassword), H.now(), H.now(), req.user.id]);
  await auditAccess(req.user.username, req.user.username, 'alterar_senha', 'senha alterada pelo usuário');
  req.session.security_notice = 'Senha atualizada com sucesso.';
  res.redirect('/inicio');
});
app.use((req, res, next) => {
  if (!req.user || req.session.passwordBypass || Number(req.user.must_change_password) !== 1) return next();
  if (req.path === '/alterar-senha' || req.path === '/logout' || req.path.startsWith('/static/') || req.path.startsWith('/img/')) return next();
  if (req.path.startsWith('/api/')) return res.status(428).json({ ok:false, error:'Troque sua senha temporária antes de continuar.' });
  res.redirect('/alterar-senha');
});
app.get('/', requireLogin, (req, res) => res.redirect('/inicio'));

// Pages
page('/inicio', 'inicio.html', null, 'inicio');
page('/dashboard', 'dashboard.html', 'dashboard', 'dashboard');
page('/pipeline', 'pipeline.html', 'pipeline', 'pipeline');
page('/alocacao', 'alocacao.html', 'alocacao', 'alocacao');
page('/roi', 'roi.html', 'roi', 'roi');
page('/relatorios', 'relatorios.html', 'relatorios', 'relatorios');
page('/ia_center', 'ia_center.html', 'ia_center', 'ia_center');
app.get('/ia_casos', requirePermission('ia_center'), (req,res) => res.redirect('/ia_center?prompt=' + encodeURIComponent('Crie casos de teste completos para o fluxo que vou descrever, incluindo pré-condições, passos, resultados esperados, prioridade, tipo e riscos cobertos.')));
page('/logs', 'logs.html', 'logs', 'logs');
page('/system_logs', 'logs.html', 'logs', 'logs');
page('/config', 'config.html', 'config', 'config');
page('/usuarios', 'usuarios.html', 'users', 'usuarios');
page('/planner', 'planner.html', 'planner', 'planner');
page('/planner_projetos', 'planner_projetos.html', 'planner_projetos', 'planner_projetos');
page('/planner_portfolio', 'planner_projetos.html', 'planner_projetos', 'planner_projetos');
page('/planner_portfolio/cronograma', 'cronograma.html', 'planner_projetos', 'planner_projetos');
page('/planner_classico', 'planner_classico.html', 'planner_classico', 'planner_classico');
page('/trabalho', 'trabalho.html', 'planner', 'trabalho');
installWorkManagement(app, { db, H, requirePermission, ensureCentralQaSchema });
installSupportKnowledge(app, { requireLogin, requirePermission });
installCentralQa(app, { db, H, requirePermission, ensureWorkSchema });
for (const staticDir of KIWI_STATIC_DIRS.filter(p => fs.existsSync(p))) {
  app.use(`${KIWI_PREFIX}/static`, requirePermission('qa_center'), express.static(staticDir));
  app.use(`${KIWI_LEGACY_PREFIX}/static`, requirePermission('qa_center'), express.static(staticDir));
}
app.use(`${KIWI_PREFIX}/uploads`, requirePermission('qa_center'), express.static(path.join(KIWI_DIR, '.centralqa_runtime', 'uploads')));
app.use(`${KIWI_LEGACY_PREFIX}/uploads`, requirePermission('qa_center'), express.static(path.join(KIWI_DIR, '.centralqa_runtime', 'uploads')));
app.use(KIWI_PREFIX, requirePermission('qa_center'), proxyKiwi);
app.use(KIWI_LEGACY_PREFIX, requirePermission('qa_center'), proxyKiwi);
for (const rootPath of QA_CENTER_ENGINE_ROOT_PATHS) {
  app.use(rootPath, requirePermission('qa_center'), proxyKiwi);
}
function qaCenterShell(endpoint, startPath=`${KIWI_PREFIX}/`) {
  return (req, res) => res.render('qa_center_kiwi.html', res.locals.viewData({ endpoint, engine_prefix:KIWI_PREFIX, start_path:startPath }));
}
function qaNativeCenter(endpoint='qa_center') {
  return (req, res) => res.render('qa_test_management_center.html', res.locals.viewData({ endpoint }));
}
function qaEnginePath(pathname='/') {
  return `${KIWI_PREFIX}${pathname}`;
}
function qaEngineRedirect(pathname='/', status=302) {
  return (req, res) => res.redirect(status, qaEnginePath(pathname));
}
app.get('/qa_center/native', requirePermission('qa_center'), qaNativeCenter('qa_center_native'));
app.get('/qa_center/legacy', requirePermission('qa_center'), qaCenterShell('qa_center_legacy'));
app.get('/qa_center', requirePermission('qa_center'), qaEngineRedirect('/'));
app.get('/qa_center/repository', requirePermission('qa_center'), qaEngineRedirect('/cases/search/'));
app.get('/qa_center/projects', requirePermission('qa_center'), qaEngineRedirect('/'));
app.get('/qa_center/projects/:product_id', requirePermission('qa_center'), (req, res) => {
  res.redirect(qaEnginePath(`/projects/${req.params.product_id}/`));
});
app.get('/qa_center/project/:product_id', requirePermission('qa_center'), (req, res) => res.redirect(`/qa_center/projects/${req.params.product_id}`));
app.get('/qa_center/catalog', requirePermission('qa_center'), qaEngineRedirect('/admin/management/product/'));
app.get('/qa_center/plans', requirePermission('qa_center'), qaEngineRedirect('/plan/search/'));
app.get('/qa_center/milestones', requirePermission('qa_center'), qaEngineRedirect('/plan/search/'));
app.get('/qa_center/cases', requirePermission('qa_center'), qaEngineRedirect('/cases/search/'));
app.get('/qa_center/runs', requirePermission('qa_center'), qaEngineRedirect('/runs/search/'));
app.get('/qa_center/runs/:run_id', requirePermission('qa_center'), (req, res) => {
  res.redirect(qaEnginePath(`/runs/${req.params.run_id}/`));
});
app.get('/qa_center/executions', requirePermission('qa_center'), qaEngineRedirect('/runs/search/'));
app.get('/qa_center/bugs', requirePermission('qa_center'), qaEngineRedirect('/bugs/search/'));
app.get('/qa_center/reports', requirePermission('qa_center'), qaEngineRedirect('/telemetry/testing/execution/dashboard/'));
app.get('/qa_center/requirements', requirePermission('qa_center'), qaEngineRedirect('/cases/search/'));
app.get('/qa_center/automation', requirePermission('qa_center'), qaEngineRedirect('/json-rpc/'));
app.get('/qa_center/import-export', requirePermission('qa_center'), qaEngineRedirect('/cases/search/'));
app.get('/qa_center/integrations', requirePermission('qa_center'), qaEngineRedirect('/admin/testcases/bugsystem/'));
app.get('/qa_center/admin', requirePermission('qa_center'), qaEngineRedirect('/admin/'));
app.get('/qa_center/settings', requirePermission('qa_center'), qaEngineRedirect('/admin/'));
app.get('/qa_center/help', requirePermission('qa_center'), qaEngineRedirect('/'));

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
app.get('/api/platform/projects', requireLogin, async (req, res) => {
  await ensureWorkSchema(db).catch(() => {});
  const rows = await db.all('main', `SELECT p.id,p.name,p.project_key,p.description,p.type,p.announcement,
      (SELECT COUNT(*) FROM projetos w WHERE w.project_id=p.id AND coalesce(w.is_archived,0)=0) AS work_items,
      (SELECT COUNT(*) FROM cqa_test_cases c WHERE c.project_id=p.id AND c.is_deleted=0) AS cases_count,
      (SELECT COUNT(*) FROM cqa_runs r WHERE r.project_id=p.id AND r.status<>'Closed') AS open_runs
    FROM cqa_projects p WHERE p.is_active=1 ORDER BY p.updated_at DESC,p.name COLLATE NOCASE`).catch(() => []);
  res.json({ ok:true, rows });
});
app.get('/api/platform/health', requireLogin, async (req, res) => {
  const permissions = req.userPermissions || [];
  const role = String(req.user && req.user.role || '').toLowerCase();
  const isAdmin = ['admin', 'gestor'].includes(role);
  const canSee = item => !item.permission || isAdmin || permissions.includes(item.permission);
  const modules = MENU.filter(canSee).map(item => ({
    endpoint:item.endpoint,
    label:item.label,
    permission:item.permission || '',
    group:item.group || 'principal',
    tab:item.tab || '',
    url:item.endpoint === 'dashboard' && item.tab ? `/dashboard#${item.tab}` : `/${item.endpoint}`
  }));
  const counts = {
    planner:await db.scalar('main', 'SELECT COUNT(*) FROM projetos').catch(() => 0),
    portfolio:await db.scalar('main', 'SELECT COUNT(*) FROM planner_portfolio').catch(() => 0),
    planner_classico:await db.scalar('main', 'SELECT COUNT(*) FROM planner_classico_items').catch(() => 0),
    qa_projects:await db.scalar('main', 'SELECT COUNT(*) FROM cqa_projects WHERE is_active=1').catch(() => 0),
    qa_cases:await db.scalar('main', 'SELECT COUNT(*) FROM cqa_test_cases WHERE is_deleted=0').catch(() => 0),
    qa_runs_open:await db.scalar('main', "SELECT COUNT(*) FROM cqa_runs WHERE status<>'Closed'").catch(() => 0),
    defects_open:await db.scalar('main', "SELECT COUNT(*) FROM cqa_defects WHERE status NOT IN ('Closed','Cancelled')").catch(() => 0),
    users:await db.scalar('main', 'SELECT COUNT(*) FROM users WHERE is_active=1').catch(() => 0),
    logs:await db.scalar('main', 'SELECT COUNT(*) FROM logs').catch(() => 0),
    ia_chats:await db.scalar('ia', 'SELECT COUNT(*) FROM chats').catch(() => 0)
  };
  const warnings = [];
  if (!counts.qa_cases) warnings.push('Central QA sem casos cadastrados.');
  if (counts.defects_open) warnings.push(`${counts.defects_open} defeito(s) aberto(s).`);
  if (!counts.users) warnings.push('Nenhum usuário ativo encontrado.');
  const healthScore = Math.max(0, 100 - warnings.length * 15);
  const healthBasis = [
    { label:'Pontuação inicial', value:'100%', detail:'Base padrão da plataforma quando não há alerta crítico.' },
    { label:'Alertas críticos', value:`-${warnings.length * 15}%`, detail:'Cada alerta crítico reduz 15 pontos do indicador.' },
    { label:'Resultado final', value:`${healthScore}%`, detail:'O valor final fica limitado entre 0% e 100%.' }
  ];
  res.json({
    ok:true,
    generated_at:H.now(),
    user:{ username:req.user.username, name:req.user.name, role:req.user.role },
    modules,
    counts,
    warnings,
    health:{
      score:healthScore,
      status:healthScore >= 90 ? 'OK' : healthScore >= 70 ? 'Atenção' : 'Crítico',
      formula:'100% - 15 pontos por alerta crítico.',
      basis:healthBasis
    }
  });
});
app.get('/api/home/overview', requireLogin, async (req, res) => {
  const permissions = req.userPermissions || [];
  const role = String(req.user && req.user.role || '').toLowerCase();
  const isAdmin = ['admin', 'gestor'].includes(role);
  const can = permission => !permission || isAdmin || permissions.includes(permission);
  const visibleModules = MENU.filter(item => item.endpoint !== 'inicio' && can(item.permission));
  const modules = visibleModules
    .filter(item => item.group !== 'planner' && item.endpoint !== 'dashboard')
    .map(item => ({
      endpoint:item.endpoint,
      label:item.label,
      group:item.group || 'principal',
      tab:item.tab || '',
      url:`/${item.endpoint}`
    }));
  if (visibleModules.some(item => item.endpoint === 'dashboard')) {
    modules.splice(1, 0, { endpoint:'dashboard', label:'Dashboards', group:'principal', tab:'', url:'/dashboard' });
  }

  const [
    plannerTotal, plannerBacklog, portfolioTotal, portfolioActive,
    qaProjects, qaCases, qaRunsOpen, qaUntested, qaFailed, defectsOpen,
    milestonesOverdue, activeUsers, recentQa, recentLogs
  ] = await Promise.all([
    db.scalar('main', 'SELECT COUNT(*) FROM projetos').catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM projetos WHERE lower(coalesce(status,'')) LIKE '%backlog%'").catch(() => 0),
    db.scalar('main', 'SELECT COUNT(*) FROM planner_portfolio').catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM planner_portfolio WHERE lower(coalesce(Status,'')) NOT LIKE '%conclu%' AND lower(coalesce(Status,'')) NOT LIKE '%cancel%'").catch(() => 0),
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_projects WHERE is_active=1').catch(() => 0),
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_test_cases WHERE is_deleted=0').catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_runs WHERE status<>'Closed'").catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE status='Untested'").catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE status IN ('Failed','Blocked','Retest')").catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_defects WHERE status NOT IN ('Closed','Cancelled')").catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_milestones WHERE is_completed=0 AND trim(coalesce(due_on,''))<>'' AND date(due_on)<date('now')").catch(() => 0),
    db.scalar('main', 'SELECT COUNT(*) FROM users WHERE is_active=1').catch(() => 0),
    db.all('main', `SELECT created_at,summary AS title,action AS kind,'/qa_center' AS url
      FROM cqa_activity ORDER BY id DESC LIMIT 8`).catch(() => []),
    db.all('main', `SELECT coalesce(data_hora,data) AS created_at, mensagem AS title, modulo AS kind,
      CASE
        WHEN lower(coalesce(modulo,'')) LIKE '%planner%' THEN '/planner'
        WHEN lower(coalesce(modulo,'')) LIKE '%qa%' THEN '/qa_center'
        ELSE '/logs'
      END AS url
      FROM logs ORDER BY id DESC LIMIT 8`).catch(() => [])
  ]);

  const attention = [];
  if (plannerBacklog) attention.push({ severity:'medium', title:`${plannerBacklog} demanda(s) no backlog`, detail:'Itens aguardam priorização, sprint ou responsável.', url:'/trabalho' });

  const recent = [...recentQa, ...recentLogs]
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    .slice(0, 10);
  const [
    qaImportedTotal, qaImportedPassed, qaImportedRisks, qaImportedUntested,
    glpiOpen, glpiSlaRisk, glpiUnassigned, glpiLastImport, priorityProjects
  ] = await Promise.all([
    db.scalar('main', 'SELECT COUNT(*) FROM qa_execucoes').catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM qa_execucoes WHERE lower(trim(coalesce(status,''))) IN ('passed','pass','aprovado','aprovada','ok')").catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM qa_execucoes WHERE lower(trim(coalesce(status,''))) IN ('failed','blocked','retest','falhou','bloqueado','bloqueada')").catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM qa_execucoes WHERE lower(trim(coalesce(status,''))) IN ('untested','not run','não executado','nao executado','novo')").catch(() => 0),
    db.scalar('glpi', "SELECT COUNT(*) FROM tickets WHERE status_bucket<>'fechado'").catch(() => 0),
    db.scalar('glpi', "SELECT COUNT(*) FROM tickets WHERE status_bucket<>'fechado' AND coalesce(is_sla_risk,0)=1").catch(() => 0),
    db.scalar('glpi', "SELECT COUNT(*) FROM tickets WHERE status_bucket<>'fechado' AND coalesce(is_unassigned,0)=1").catch(() => 0),
    db.get('glpi', 'SELECT max(imported_at) AS imported_at FROM tickets').catch(() => null),
    db.all('main', `SELECT id,Projeto_Demanda AS name,Status AS status,Etapa AS stage,
        Gestor_de_Projetos AS manager,Criticidade_Demanda AS criticality,
        coalesce(perc_Realizado,0) AS progress
      FROM planner_portfolio
      WHERE lower(trim(coalesce(Status,''))) NOT IN ('concluído','concluido','cancelado','congelado')
      ORDER BY coalesce(Pontuação,0) DESC,id DESC LIMIT 8`).catch(() => [])
  ]);
  const qaImportedExecuted = Math.max(0, Number(qaImportedTotal) - Number(qaImportedUntested));
  const qaImportedQuality = qaImportedExecuted ? Math.round((Number(qaImportedPassed) / qaImportedExecuted) * 100) : 0;
  const qaImportedExecution = qaImportedTotal ? Math.round((qaImportedExecuted / Number(qaImportedTotal)) * 100) : 0;
  if (glpiSlaRisk) attention.unshift({ severity:'high', title:`${glpiSlaRisk} chamado(s) em risco de SLA`, detail:'Priorize os chamados abertos próximos ou acima do prazo.', url:'/dashboard#glpi' });
  if (!attention.length) attention.push({ severity:'ok', title:'Operação sem alertas críticos', detail:'Os indicadores principais não apontam pendências urgentes.', url:'/dashboard' });
  const readinessChecks = [
    { label:'Projetos de QA', ok:qaProjects > 0 },
    { label:'Biblioteca de casos', ok:qaCases > 0 },
    { label:'Usuários ativos', ok:activeUsers > 0 },
    { label:'Execuções sem risco crítico', ok:qaFailed === 0 },
    { label:'Entregas dentro do prazo', ok:milestonesOverdue === 0 }
  ];
  const readiness = Math.round((readinessChecks.filter(item => item.ok).length / readinessChecks.length) * 100);

  res.json({
    ok:true,
    generated_at:H.now(),
    greeting:{ name:req.user.name || req.user.username, role:req.user.role },
    modules,
    stats:{ plannerTotal, plannerBacklog, portfolioTotal, portfolioActive, qaProjects, qaCases, qaRunsOpen, qaUntested, qaFailed, defectsOpen, milestonesOverdue, activeUsers },
    operation:{
      portfolio:{ total:portfolioTotal, active:portfolioActive, priority:priorityProjects },
      qa:{ total:qaImportedTotal, passed:qaImportedPassed, risks:qaImportedRisks, untested:qaImportedUntested, execution:qaImportedExecution, quality:qaImportedQuality },
      glpi:{ open:glpiOpen, slaRisk:glpiSlaRisk, unassigned:glpiUnassigned, lastImport:glpiLastImport && glpiLastImport.imported_at || '' }
    },
    attention,
    recent,
    readiness:{ score:readiness, checks:readinessChecks }
  });
});
app.get('/api/home/project', requireLogin, async (req, res) => {
  await ensureWorkSchema(db).catch(() => {});
  const projects = await db.all('main', `SELECT id,name,project_key,description,type,announcement
    FROM cqa_projects WHERE is_active=1 ORDER BY updated_at DESC,name COLLATE NOCASE`).catch(() => []);
  const requestedId = Number(req.query.project_id || 0);
  const project = projects.find(item => Number(item.id) === requestedId) || projects[0] || null;
  if (!project) return res.json({ ok:true, projects:[], project:null });
  const projectId = Number(project.id);

  const [
    workTotal, workBacklog, workProgress, workBlocked, workDone,
    cases, casesApproved, runsOpen, runCases, qaPassed, untested, qaRisks, defectsOpen,
    milestones, runs, recentWork
  ] = await Promise.all([
    db.scalar('main', 'SELECT COUNT(*) FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0', [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0 AND lower(coalesce(status,'')) LIKE '%backlog%'", [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0 AND (lower(coalesce(status,'')) LIKE '%andamento%' OR lower(coalesce(status,'')) LIKE '%análise%' OR lower(coalesce(status,'')) LIKE '%analise%')", [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0 AND lower(coalesce(status,'')) LIKE '%bloq%'", [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0 AND lower(coalesce(status,'')) LIKE '%concl%'", [projectId]).catch(() => 0),
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_test_cases WHERE project_id=? AND is_deleted=0', [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_test_cases WHERE project_id=? AND is_deleted=0 AND status='Approved'", [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_runs WHERE project_id=? AND status<>'Closed'", [projectId]).catch(() => 0),
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_run_cases WHERE project_id=?', [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE project_id=? AND status='Passed'", [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE project_id=? AND status='Untested'", [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE project_id=? AND status IN ('Failed','Blocked','Retest')", [projectId]).catch(() => 0),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_defects WHERE project_id=? AND status NOT IN ('Closed','Cancelled')", [projectId]).catch(() => 0),
    db.all('main', `SELECT m.id,m.name,m.description,m.start_on,m.due_on,m.is_completed,
        COUNT(DISTINCT p.id) AS plans_count,COUNT(DISTINCT r.id) AS runs_count,COUNT(rc.id) AS total_tests,
        SUM(CASE WHEN rc.status='Passed' THEN 1 ELSE 0 END) AS passed,
        SUM(CASE WHEN rc.status IN ('Failed','Blocked','Retest') THEN 1 ELSE 0 END) AS risks,
        SUM(CASE WHEN rc.status='Untested' THEN 1 ELSE 0 END) AS untested
      FROM cqa_milestones m
      LEFT JOIN cqa_plans p ON p.milestone_id=m.id
      LEFT JOIN cqa_runs r ON r.milestone_id=m.id
      LEFT JOIN cqa_run_cases rc ON rc.run_id=r.id
      WHERE m.project_id=?
      GROUP BY m.id ORDER BY m.is_completed,m.due_on DESC,m.id DESC LIMIT 6`, [projectId]).catch(() => []),
    db.all('main', `SELECT r.id,r.name,r.status,r.config,r.updated_at,m.name AS milestone_name,
        COUNT(rc.id) AS total_tests,SUM(CASE WHEN rc.status='Passed' THEN 1 ELSE 0 END) AS passed,
        SUM(CASE WHEN rc.status IN ('Failed','Blocked','Retest') THEN 1 ELSE 0 END) AS risks,
        SUM(CASE WHEN rc.status='Untested' THEN 1 ELSE 0 END) AS untested
      FROM cqa_runs r
      LEFT JOIN cqa_milestones m ON m.id=r.milestone_id
      LEFT JOIN cqa_run_cases rc ON rc.run_id=r.id
      WHERE r.project_id=? GROUP BY r.id ORDER BY CASE WHEN r.status='Closed' THEN 1 ELSE 0 END,r.updated_at DESC LIMIT 6`, [projectId]).catch(() => []),
    db.all('main', `SELECT id,issue_key,demanda AS title,status,prioridade AS priority,responsavel AS assignee,updated_at
      FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0 ORDER BY updated_at DESC,id DESC LIMIT 6`, [projectId]).catch(() => [])
  ]);

  const executed = Math.max(0, Number(runCases || 0) - Number(untested || 0));
  const approval = executed ? Math.round((Number(qaPassed || 0) / executed) * 100) : 0;
  const coverage = cases ? Math.round(((Number(casesApproved || 0)) / Number(cases)) * 100) : 0;
  const releaseRows = milestones.map(item => {
    const total = Number(item.total_tests || 0);
    const complete = total ? Math.round(((total - Number(item.untested || 0)) / total) * 100) : 0;
    return Object.assign({}, item, { progress:complete });
  });
  const runRows = runs.map(item => {
    const total = Number(item.total_tests || 0);
    const progress = total ? Math.round(((total - Number(item.untested || 0)) / total) * 100) : 0;
    return Object.assign({}, item, { progress });
  });
  const actions = [];
  if (!workTotal) actions.push({ tone:'info', title:'Estruture o backlog', detail:'Cadastre épicos, histórias ou bugs para este projeto.', url:'/trabalho' });
  else if (workBacklog) actions.push({ tone:'warning', title:`Priorize ${workBacklog} item(ns) do backlog`, detail:'Defina sprint, responsável e prioridade.', url:'/trabalho' });
  if (!milestones.length) actions.push({ tone:'info', title:'Crie a primeira entrega', detail:'A entrega reúne planos e execuções do projeto.', url:'/qa_center/milestones' });
  if (!cases) actions.push({ tone:'info', title:'Monte a biblioteca de testes', detail:'Cadastre os cenários reutilizáveis do produto.', url:'/qa_center/cases' });
  if (qaRisks) actions.push({ tone:'critical', title:`Trate ${qaRisks} resultado(s) com risco`, detail:'Existem falhas, bloqueios ou retestes pendentes.', url:'/qa_center/runs' });
  if (defectsOpen) actions.push({ tone:'critical', title:`Revise ${defectsOpen} defeito(s) aberto(s)`, detail:'Conecte impacto, prioridade e responsável.', url:'/qa_center/defects' });
  if (untested) actions.push({ tone:'warning', title:`Execute ${untested} teste(s) pendente(s)`, detail:'Continue as execuções abertas da entrega.', url:'/qa_center/runs' });
  if (!actions.length) actions.push({ tone:'success', title:'Projeto sob controle', detail:'Não há bloqueios críticos nos fluxos acompanhados.', url:'/qa_center' });

  res.json({
    ok:true,
    projects,
    project,
    work:{ total:workTotal, backlog:workBacklog, inProgress:workProgress, blocked:workBlocked, done:workDone, recent:recentWork },
    quality:{ cases, casesApproved, coverage, runsOpen, runCases, untested, risks:qaRisks, defectsOpen, approval },
    releases:releaseRows,
    runs:runRows,
    actions:actions.slice(0, 6),
    gate:{
      status:qaRisks || defectsOpen ? 'Risco' : untested ? 'Em validação' : runCases ? 'Aprovado' : 'Não iniciado',
      tone:qaRisks || defectsOpen ? 'critical' : untested ? 'warning' : runCases ? 'success' : 'neutral'
    }
  });
});
app.get('/api/access/catalog', requirePermission('users'), async (req,res)=>res.json({ roles:ROLES, modules:PERMISSION_CATALOG, feature_flags:FEATURE_FLAGS, role_permissions:await rolePermissionMatrix() }));
app.get('/api/users', requirePermission('users'), async (req,res)=>{
  const users = await db.all('main', 'SELECT id,name,username,email,role,is_active,last_login_at,failed_login_count,locked_until,must_change_password,access_notes FROM users ORDER BY name, username');
  for(const u of users) u.overrides_count=await db.scalar('main','SELECT COUNT(*) FROM user_module_permissions WHERE user_id=?',[u.id]).catch(()=>0);
  res.json(users);
});
app.post('/api/users', requirePermission('users'), async (req,res)=>{
  const b=req.body||{};
  const username=String(b.username||'').trim();
  const password=String(b.password||'');
  const role=String(b.role||'viewer').toLowerCase();
  if(!username) return res.status(400).json({error:'username obrigatório'});
  if(password.length<10) return res.status(400).json({error:'a senha deve ter pelo menos 10 caracteres'});
  if(!ROLES.includes(role)) return res.status(400).json({error:'perfil inválido'});
  const duplicate=await db.get('main','SELECT id FROM users WHERE lower(username)=lower(?)',[username]).catch(()=>null);
  if(duplicate) return res.status(409).json({error:'já existe um usuário com esse login'});
  const result = await db.insert('main','users',{ name:String(b.name||username).trim(), username, email:String(b.email||'').trim(), password_hash:hashPassword(password), role, is_active:b.is_active===false||b.is_active===0?0:1, created_at:H.now(), updated_at:H.now(), must_change_password:b.must_change_password?1:0, access_notes:String(b.access_notes||'').trim() });
  await auditAccess(req.user.username,username,'criar_usuario',{role});
  ok(res,{id:result.lastID});
});
app.put('/api/users/:id', requirePermission('users'), async (req,res)=>{
  const b=req.body||{};
  const current=await db.get('main','SELECT id,username,role,is_active FROM users WHERE id=?',[req.params.id]).catch(()=>null);
  if(!current) return res.status(404).json({error:'usuário não encontrado'});
  const nextUsername=b.username===undefined?current.username:String(b.username||'').trim();
  const nextRole=b.role===undefined?current.role:String(b.role||'').toLowerCase();
  if(!nextUsername) return res.status(400).json({error:'username obrigatório'});
  if(!ROLES.includes(nextRole)) return res.status(400).json({error:'perfil inválido'});
  if(Number(req.params.id)===Number(req.user.id) && b.is_active===false) return res.status(400).json({error:'você não pode desativar o próprio usuário'});
  if(Number(req.params.id)===Number(req.user.id) && nextRole!==String(req.user.role||'').toLowerCase()) return res.status(400).json({error:'você não pode alterar o próprio perfil'});
  const duplicate=await db.get('main','SELECT id FROM users WHERE lower(username)=lower(?) AND id<>?',[nextUsername,req.params.id]).catch(()=>null);
  if(duplicate) return res.status(409).json({error:'já existe um usuário com esse login'});
  await db.updateById('main','users', req.params.id, { name:b.name, username:nextUsername, email:b.email, role:nextRole, is_active:b.is_active===false?0:b.is_active, must_change_password:b.must_change_password===undefined?undefined:(b.must_change_password?1:0), access_notes:b.access_notes, updated_at:H.now(), updated_by:req.user.username });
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
  if(pass.length<10) return res.status(400).json({error:'a senha deve ter pelo menos 10 caracteres'});
  await db.run('main','UPDATE users SET password_hash=?, failed_login_count=0, locked_until=NULL, must_change_password=?, last_password_reset_at=?, updated_at=? WHERE id=?',[hashPassword(pass),req.body&&req.body.must_change_password===false?0:1,H.now(),H.now(),req.params.id]);
  await auditAccess(req.user.username,current.username,'resetar_senha',generated?'senha gerada automaticamente':'senha definida pelo administrador');
  ok(res,{temporary_password:generated?pass:null});
});
app.post('/api/users/:id/unlock', requirePermission('users'), async (req,res)=>{ const target=await db.get('main','SELECT username FROM users WHERE id=?',[req.params.id]).catch(()=>null); await db.run('main','UPDATE users SET failed_login_count=0, locked_until=NULL WHERE id=?',[req.params.id]); await auditAccess(req.user.username,target&&target.username,'desbloquear_usuario',{}); ok(res); });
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
  const allQaRows = await db.all('main','SELECT * FROM qa_execucoes');
  const selectedProject = String(req.query.projeto || '').trim();
  const qaRows = selectedProject ? allQaRows.filter(r => H.normalizeText(projectOf(r)) === H.normalizeText(selectedProject)) : allQaRows;
  const cases = await db.scalar('main','SELECT COUNT(*) FROM qa_cases').catch(()=>0);
  const runs = await db.scalar('main','SELECT COUNT(*) FROM qa_runs').catch(()=>0);
  const issues = await db.all('main','SELECT * FROM qa_issues WHERE coalesce(status,\'\') NOT IN (\'Fechado\',\'Concluído\',\'Concluido\')').catch(()=>[]);
  const status_counts = {};
  for (const r of qaRows) status_counts[H.qaStatusKey(r.status)] = (status_counts[H.qaStatusKey(r.status)]||0)+1;
  const total = qaRows.length;
  const pass = status_counts.pass || 0;
  const fail = status_counts.fail || 0;
  const blocked = status_counts.blocked || 0;
  const retest = status_counts.retest || 0;
  const executed = pass + fail + blocked + retest + (status_counts.exec||0);
  const moduleMap = new Map(); let semModulo=0;
  for (const r of qaRows) { const mod = H.cleanName(r.modulo || r.section, ''); if(!mod){semModulo++; continue;} const o=moduleMap.get(mod)||{modulo:mod,total:0,pass:0}; o.total++; if(H.qaStatusKey(r.status)==='pass') o.pass++; moduleMap.set(mod,o); }
  const module_progress = Array.from(moduleMap.values()).sort((a,b)=>b.total-a.total).slice(0,20);
  const critical = qaRows.filter(r => ['fail','blocked','retest'].includes(H.qaStatusKey(r.status))).slice(0,30).map(r=>({titulo:r.titulo, status:r.status, projeto:r.projeto_nome||r.projeto, modulo:r.modulo||r.section}));
  const projectMap = new Map();
  for (const row of allQaRows) {
    const name=H.cleanName(projectOf(row),'Sem projeto');
    const item=projectMap.get(name)||{projeto:name,total:0,executed:0,pass:0,risks:0};
    const bucket=H.qaStatusKey(row.status);
    item.total++;
    if(bucket!=='untested') item.executed++;
    if(bucket==='pass') item.pass++;
    if(['fail','blocked','retest'].includes(bucket)) item.risks++;
    projectMap.set(name,item);
  }
  const project_summary=Array.from(projectMap.values()).map(item=>Object.assign(item,{
    execution:H.pct(item.executed,item.total),
    quality:H.pct(item.pass,Math.max(1,item.executed))
  })).sort((a,b)=>b.total-a.total);
  res.json({
    ok:true,
    selected_project:selectedProject,
    available_projects:project_summary.map(item=>item.projeto),
    project_summary,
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
  const qaRows = await db.all('main','SELECT * FROM qa_execucoes').catch(()=>[]);
  const qaMap = new Map();
  for (const qa of qaRows) {
    const name=H.cleanName(projectOf(qa),'');
    if(!name) continue;
    const key=H.normalizeText(name);
    const item=qaMap.get(key)||{projeto:name,total:0,executed:0,pass:0,risks:0};
    const bucket=H.qaStatusKey(qa.status);
    item.total++;
    if(bucket!=='untested') item.executed++;
    if(bucket==='pass') item.pass++;
    if(['fail','blocked','retest'].includes(bucket)) item.risks++;
    qaMap.set(key,item);
  }
  function qaForProject(name) {
    const key=H.normalizeText(name);
    let item=qaMap.get(key);
    if(!item && key.length>=6) {
      const matches=Array.from(qaMap.entries()).filter(([qaKey])=>qaKey.includes(key)||key.includes(qaKey));
      if(matches.length===1) item=matches[0][1];
    }
    return item ? Object.assign({},item,{execution:H.pct(item.executed,item.total),quality:H.pct(item.pass,Math.max(1,item.executed))}) : null;
  }
  for (const row of rows) row.qa=qaForProject(row.nome);
  const active = rows.filter(r => !['concluido','cancelado','congelado'].includes(H.normalizeText(r.status_texto)) && H.normalizeText(r.etapa)!=='concluido');
  const atrasados = rows.filter(r => H.isPast(r.data_final) && !H.normalizeText(r.status_texto).includes('concl'));
  const sem = rows.filter(r => !r.responsavel);
  const status_counts = H.groupCount(rows, r => r.status_texto || r.etapa, 'status');
  const responsaveis = H.groupCount(rows, r => r.responsavel || 'Sem responsável', 'nome');
  const tree = status_counts.map(st => ({ status: st.status, total: st.total, responsaveis: responsaveis.map(o => ({ responsavel:o.nome, total:o.total, projetos: rows.filter(r => (r.status_texto||r.etapa||'Sem valor')===st.status && (r.responsavel||'Sem responsável')===o.nome).slice(0,20) })).filter(o=>o.projetos.length) }));
  const qaProjects=rows.filter(r=>r.qa);
  const qaRiskProjects=qaProjects.filter(r=>r.qa.risks>0);
  const testingWithoutQa=active.filter(r=>H.normalizeText(r.etapa).includes('test')&&!r.qa);
  res.json({ ok:true, cards:{ total:rows.length, ativos:active.length, atrasados:atrasados.length, sem_responsavel:sem.length, responsaveis:responsaveis.filter(x=>x.nome!=='Sem responsável').length, qa_projects:qaProjects.length, qa_risk_projects:qaRiskProjects.length, testing_without_qa:testingWithoutQa.length }, status_counts, responsaveis, tree, projects:rows, qa_alerts:{risk_projects:qaRiskProjects.slice(0,20),testing_without_qa:testingWithoutQa.slice(0,20)} });
});

function dateFieldExpr(field){ return `date(substr(${field},7,4)||'-'||substr(${field},4,2)||'-'||substr(${field},1,2))`; }
function ticketIsOpenWhere(alias='') { const p = alias ? alias + '.' : ''; return `coalesce(${p}status_bucket,'') NOT IN ('fechado','resolvido','finalizado') AND lower(coalesce(${p}status,'')) NOT LIKE '%fech%' AND lower(coalesce(${p}status,'')) NOT LIKE '%soluc%'`; }
function isoWeekInfo(date) {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = local.getDay() || 7;
  local.setDate(local.getDate() + 4 - day);
  const year = local.getFullYear();
  const yearStart = new Date(year, 0, 1);
  const number = Math.ceil((((local - yearStart) / 86400000) + 1) / 7);
  const start = new Date(local); start.setDate(local.getDate() - 3); start.setHours(0,0,0,0);
  const end = new Date(start); end.setDate(start.getDate() + 6); end.setHours(23,59,59,999);
  return { value:`${year}-W${String(number).padStart(2,'0')}`, year, number, start, end };
}
function parseIsoWeek(value) {
  const match = String(value || '').match(/^(\d{4})-W(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]), number = Number(match[2]);
  const jan4 = new Date(year, 0, 4);
  const day = jan4.getDay() || 7;
  const start = new Date(jan4); start.setDate(jan4.getDate() - day + 1 + ((number - 1) * 7)); start.setHours(0,0,0,0);
  const end = new Date(start); end.setDate(start.getDate() + 6); end.setHours(23,59,59,999);
  return { value, year, number, start, end };
}
function brDate(date) {
  return new Intl.DateTimeFormat('pt-BR').format(date);
}
function glpiScore(value) {
  const n = Number(value);
  return Math.max(0, Math.min(100, Number.isFinite(n) ? Math.round(n) : 0));
}
function glpiIcsStatus(score, hasData=true) {
  if (!hasData) return { label:'Sem base', status:'sem_base', className:'muted' };
  if (score >= 90) return { label:'Excelente', status:'excelente', className:'ok' };
  if (score >= 80) return { label:'Atenção', status:'atencao', className:'warn' };
  return { label:'Crítico', status:'critico', className:'danger' };
}
async function glpiData(days='today', week='') {
  const all = await db.all('glpi','SELECT * FROM tickets ORDER BY imported_at DESC, opened_at DESC LIMIT 10000').catch(()=>[]);
  const latest = await db.get('glpi','SELECT * FROM snapshots ORDER BY id DESC LIMIT 1').catch(()=>null);
  let filtered = all;
  const now = new Date();
  const selectedWeek = parseIsoWeek(week);
  let periodDays = 1;
  if (selectedWeek) {
    filtered = all.filter(t => {
      const d = H.toDate(t.opened_at || t.opening_date || t.imported_at);
      return d && d >= selectedWeek.start && d <= selectedWeek.end;
    });
    periodDays = 7;
  } else if (days && days !== 'all') {
    const n = days === 'today' ? 1 : Number(days || 7);
    const start = H.addDays(now, -(n-1)); start.setHours(0,0,0,0);
    filtered = all.filter(t => { const d = H.toDate(t.opened_at || t.opening_date || t.imported_at); return d && d >= start; });
    periodDays = n;
  } else {
    const dates = all.map(t => H.toDate(t.opened_at || t.opening_date)).filter(Boolean);
    if (dates.length) periodDays = Math.max(1, Math.round((Math.max(...dates)-Math.min(...dates))/86400000)+1);
  }
  const open = all.filter(t => ticketOpen(t));
  const filteredOpen = filtered.filter(t => ticketOpen(t));
  const closed = filtered.filter(t => !ticketOpen(t));
  const by = (arr, fn, label) => H.groupCount(arr, fn, label);
  const totalAtual = open.length;
  const currentSlaVenc = open.filter(t => H.normalizeText(t.sla_state).includes('venc') || Number(t.is_overdue)===1).length;
  const currentSlaRisk = open.filter(t => H.normalizeText(t.sla_state).includes('risco') || Number(t.is_sla_risk)===1).length;
  const currentSemTec = open.filter(t => !t.technician || H.normalizeText(t.technician).includes('sem')).length;
  const currentNovos = open.filter(t=>H.statusBucket(t.status_bucket||t.status)==='novo').length;
  const currentPendentes = open.filter(t=>H.statusBucket(t.status_bucket||t.status)==='pendente').length;
  const slaVenc = filteredOpen.filter(t => H.normalizeText(t.sla_state).includes('venc') || Number(t.is_overdue)===1).length;
  const slaRisk = filteredOpen.filter(t => H.normalizeText(t.sla_state).includes('risco') || Number(t.is_sla_risk)===1).length;
  const semTec = filteredOpen.filter(t => !t.technician || H.normalizeText(t.technician).includes('sem')).length;
  const critical = filteredOpen.filter(t => Number(t.is_overdue)||Number(t.is_sla_risk)||!t.technician||H.normalizeText(t.priority).includes('alta')).slice(0,30);
  const monthlyMap = new Map();
  for (const t of filtered) {
    const d = H.toDate(t.opened_at || t.opening_date || t.imported_at); const k = d ? `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` : 'Sem mês';
    const o = monthlyMap.get(k) || { month:k, opened:0, closed:0 }; o.opened++; if(!ticketOpen(t)) o.closed++; monthlyMap.set(k,o);
  }
  const weeklyMap = new Map();
  for (const t of all) {
    const d = H.toDate(t.opened_at || t.opening_date || t.imported_at);
    if (!d) continue;
    const info = isoWeekInfo(d);
    const item = weeklyMap.get(info.value) || { week:info.value, week_number:info.number, year:info.year, start:brDate(info.start), end:brDate(info.end), opened:0, closed:0, open_now:0 };
    item.opened++;
    if (ticketOpen(t)) item.open_now++; else item.closed++;
    weeklyMap.set(info.value,item);
  }
  const weeklyFlow = Array.from(weeklyMap.values()).sort((a,b)=>a.week.localeCompare(b.week));
  const hasIcsData = all.length > 0;
  const closureScore = filtered.length ? glpiScore(H.pct(closed.length, filtered.length)) : (totalAtual ? 70 : 100);
  const currentBase = Math.max(1, totalAtual);
  const slaPenalty = (H.pct(currentSlaVenc, currentBase) * 1.25) + (H.pct(currentSlaRisk, currentBase) * 0.65);
  const slaScore = totalAtual ? glpiScore(100 - slaPenalty) : 100;
  const assignedScore = totalAtual ? glpiScore(100 - H.pct(currentSemTec, currentBase)) : 100;
  const stabilityPenalty = totalAtual ? H.pct(currentNovos + currentPendentes, currentBase) * 0.65 : 0;
  const stabilityScore = totalAtual ? glpiScore(100 - stabilityPenalty) : 100;
  const icsScore = hasIcsData ? glpiScore((closureScore * 0.35) + (slaScore * 0.30) + (assignedScore * 0.20) + (stabilityScore * 0.15)) : 0;
  const icsState = glpiIcsStatus(icsScore, hasIcsData);
  return {
    ok:true,
    criterio: selectedWeek ? `Semana ${selectedWeek.number}/${selectedWeek.year}: ${brDate(selectedWeek.start)} a ${brDate(selectedWeek.end)}` : (days==='today' ? `Abertos em ${brDate(now)}` : (days==='all' ? 'Todo o período da última importação' : `Últimos ${days} dias`)),
    selected_week:selectedWeek?.value || '',
    cards:{ total_atual_glpi:totalAtual, total_carteira_aberta:totalAtual, total_periodo:filtered.length, abertos:filteredOpen.length, finalizados:closed.length, media_finalizados_dia:Math.round((closed.length/Math.max(1,periodDays))*10)/10, dias_base_media:periodDays, taxa_resolucao:H.pct(closed.length, filtered.length), sem_tecnico:semTec, sla_vencido:slaVenc, sla_risco:slaRisk, em_atendimento_abertos:filteredOpen.filter(t=>H.statusBucket(t.status)==='andamento').length, novos_abertos:filteredOpen.filter(t=>H.statusBucket(t.status)==='novo').length, pendentes_abertos:filteredOpen.filter(t=>H.statusBucket(t.status)==='pendente').length, current_sla_vencido:currentSlaVenc, current_sla_risco:currentSlaRisk, current_sem_tecnico:currentSemTec, current_novos:currentNovos, current_pendentes:currentPendentes, ics:{ score:icsScore, label:icsState.label, status:icsState.status, class_name:icsState.className, formula:'35% fechamento do período + 30% SLA da carteira atual + 20% chamados atribuídos + 15% estabilidade da fila', components:{ fechamento:closureScore, sla:slaScore, atribuicao:assignedScore, estabilidade:stabilityScore }, weights:{ fechamento:35, sla:30, atribuicao:20, estabilidade:15 }, basis:{ periodo_total:filtered.length, periodo_finalizados:closed.length, carteira_aberta:totalAtual, carteira_sla_vencido:currentSlaVenc, carteira_sla_risco:currentSlaRisk, carteira_sem_tecnico:currentSemTec, carteira_novos:currentNovos, carteira_pendentes:currentPendentes } } },
    status_current_open: by(filteredOpen, t=>H.statusBucket(t.status_bucket||t.status), 'status_bucket'),
    modules_open: by(filteredOpen, t=>t.module_name||t.system_name||t.category_short||'Outros', 'module_name'),
    top_open_technicians: by(filteredOpen, t=>H.cleanName(t.technician,'Sem técnico'), 'technician_clean'),
    top_closed_technicians: by(closed, t=>H.cleanName(t.technician,'Sem técnico'), 'technician_clean'),
    top_requesters: by(filtered, t=>H.cleanName(t.requester,'Sem requerente'), 'requester'),
    monthly_flow: Array.from(monthlyMap.values()).sort((a,b)=>String(a.month).localeCompare(String(b.month))),
    weekly_flow: weeklyFlow,
    available_weeks: weeklyFlow.slice().reverse(),
    critical_current: critical,
    snapshots: latest ? [latest] : [],
    recent: filtered.slice(0,150)
  };
}
function ticketOpen(t) { return !['fechado','resolvido','finalizado'].includes(H.statusBucket(t.status_bucket||t.status)); }
app.get('/api/v19/dashboard/glpi', requirePermission('dashboard_glpi'), async (req,res)=>res.json(await glpiData(req.query.days || 'today', req.query.week || '')));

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
function normalizeImportedDate(value) {
  const text = String(value || '').trim();
  const match = text.match(/^(\d{2})-(\d{2})-(\d{4})(.*)$/);
  return match ? `${match[1]}/${match[2]}/${match[3]}${match[4]}` : text;
}
function normalizeImportedTicket(row, idx, importStamp=H.now()) {
  const keys=Object.keys(row); const get=(names)=>{ for(const n of names){ const k=keys.find(x=>H.normalizeText(x)===H.normalizeText(n)); if(k) return row[k]; } return ''; };
  const id=String(get(['ID','Chamado','ticket_id','Número']) || idx+1);
  const title=String(get(['Título','Titulo','title','Descrição']) || 'Chamado importado');
  const status=get(['Status','Situação','status_bucket']) || 'Novo';
  const opened=normalizeImportedDate(get(['Data de abertura','Abertura','opened_at','opening_date','Criado em']) || H.now());
  const tech=get(['Técnico','Tecnico','Atribuído para','Atribuído - Técnico','technician']) || '';
  const req=get(['Requerente','Solicitante','Requerente - Requerente','requester']) || '';
  const module=get(['Módulo','Modulo','Categoria','module_name','Sistema']) || '';
  return { ticket_id:id, title, title_short:title.slice(0,120), status, status_bucket:H.statusBucket(status), opened_at:opened, opening_date:opened, updated_at:get(['Última atualização','last_update'])||'', technician:tech, requester:req, priority:get(['Prioridade','priority'])||'', category:get(['Categoria','category'])||'', module_name:module, system_name:get(['Sistema','system_name'])||module, sla_state:get(['SLA','sla_state'])||'', sla_progress:Number(get(['Progresso SLA','sla_progress'])||0), imported_at:importStamp, snapshot_source:'node_import' };
}
app.post('/api/v19/glpi/import', requirePermission('glpi_config'), upload.fields([{name:'file',maxCount:1},{name:'arquivo',maxCount:1}]), async (req,res)=>{
  const file=req.files?.file?.[0] || req.files?.arquivo?.[0];
  if(!file) return res.status(400).json({error:'Envie um arquivo CSV ou XLSX'});
  let rows=[];
  const name=file.originalname.toLowerCase();
  if (name.endsWith('.csv')) {
    const text=file.buffer.toString('utf8').replace(/^\uFEFF/,'');
    const wb=XLSX.read(text,{type:'string', raw:true}); rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:'',raw:true});
  } else {
    const wb=XLSX.read(file.buffer,{type:'buffer', cellDates:false}); rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''});
  }
  if (!rows.length) return res.status(400).json({error:'O arquivo não possui chamados para importar'});
  const imported=[];
  const importStamp=H.now();
  for (let i=0;i<rows.length;i++) {
    imported.push(normalizeImportedTicket(rows[i],i,importStamp));
  }
  await db.transaction('glpi', async tx => {
    await tx.run('DELETE FROM tickets');
    for (const t of imported) {
      await tx.run(`INSERT INTO tickets(ticket_id,title,title_short,status,status_bucket,opened_at,opening_date,updated_at,technician,requester,priority,category,module_name,system_name,sla_state,sla_progress,imported_at,snapshot_source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [t.ticket_id,t.title,t.title_short,t.status,t.status_bucket,t.opened_at,t.opening_date,t.updated_at,t.technician,t.requester,t.priority,t.category,t.module_name,t.system_name,t.sla_state,t.sla_progress,t.imported_at,t.snapshot_source]);
    }
    await tx.run('INSERT INTO snapshots(source_name,row_count,imported_at) VALUES(?,?,?)',[file.originalname, imported.length, importStamp]);
    await tx.run('DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT 50)');
  });
  ok(res,{imported:imported.length, open:imported.filter(ticketOpen).length, mode:'Base atual substituída'});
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

// QA Center native API used by the Central QA test management screens.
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
  for (const table of ['qa_milestones','qa_suites','qa_sections','qa_cases','qa_runs','qa_plans']) {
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
  for (const table of ['qa_milestones','qa_suites','qa_sections','qa_cases','qa_runs','qa_plans']) {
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
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_ref TEXT,
    projeto_nome TEXT NOT NULL,
    suite_id INTEGER NOT NULL,
    parent_id INTEGER,
    nome TEXT NOT NULL,
    descricao TEXT DEFAULT '',
    sort_order INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1,
    created_by TEXT,
    created_at TEXT,
    updated_at TEXT
  )`).catch(()=>{});
  await db.run('main','CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_sections_unique ON qa_sections(projeto_nome,suite_id,nome)').catch(()=>{});
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_ref TEXT,
    projeto_nome TEXT NOT NULL,
    suite_id INTEGER,
    section_id INTEGER,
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
  await db.run('main', `CREATE TABLE IF NOT EXISTS qa_bugs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto_ref TEXT,
    projeto_nome TEXT NOT NULL,
    run_id INTEGER,
    run_case_id INTEGER,
    case_id INTEGER,
    title TEXT NOT NULL,
    status TEXT DEFAULT 'Aberto',
    severity TEXT DEFAULT 'Media',
    priority TEXT DEFAULT 'Media',
    assigned_to TEXT DEFAULT '',
    external_ref TEXT DEFAULT '',
    external_url TEXT DEFAULT '',
    description TEXT DEFAULT '',
    created_by TEXT,
    created_at TEXT,
    updated_at TEXT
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
    ['parent_id', 'ALTER TABLE qa_sections ADD COLUMN parent_id INTEGER'],
    ['descricao', "ALTER TABLE qa_sections ADD COLUMN descricao TEXT DEFAULT ''"],
    ['sort_order', 'ALTER TABLE qa_sections ADD COLUMN sort_order INTEGER DEFAULT 0'],
    ['is_active', 'ALTER TABLE qa_sections ADD COLUMN is_active INTEGER DEFAULT 1'],
    ['created_by', 'ALTER TABLE qa_sections ADD COLUMN created_by TEXT'],
    ['updated_at', 'ALTER TABLE qa_sections ADD COLUMN updated_at TEXT']
  ]) {
    const cols = await db.columns('main','qa_sections').catch(()=>[]);
    if (!cols.some(c => c.name === col)) await db.run('main', ddl).catch(()=>{});
  }
  await db.run('main','CREATE INDEX IF NOT EXISTS idx_qa_sections_tree ON qa_sections(projeto_nome,suite_id,parent_id,sort_order,nome)').catch(()=>{});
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
    ['section_id', 'ALTER TABLE qa_cases ADD COLUMN section_id INTEGER'],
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
  await seedQaCenterDemoData();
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
async function seedQaCenterDemoData() {
  const existingCases = await db.scalar('main','SELECT COUNT(*) FROM qa_cases').catch(()=>0);
  if (existingCases > 0) return;
  const now = H.now();
  const projeto = 'Projeto Exemplo QA Center';
  const ref = 'QA-DEMO';
  const classification = await db.get('main','SELECT id FROM qa_classifications ORDER BY id LIMIT 1').catch(()=>null);
  await db.run('main',`INSERT INTO qa_projects(projeto_ref,projeto_nome,description,owner_name,mode,source,is_active,created_at,updated_at,last_opened_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(projeto_nome) DO UPDATE SET is_active=1, updated_at=excluded.updated_at, last_opened_at=excluded.last_opened_at`,
    [ref,projeto,'Projeto de exemplo para validar o fluxo do QA Center.','Central QA','multiple_suites','demo',1,now,now,now]).catch(()=>{});
  await db.run('main',`INSERT INTO qa_products(nome,classification_id,projeto_ref,descricao,is_active,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(nome) DO UPDATE SET is_active=1, updated_at=excluded.updated_at`,
    [projeto,(classification&&classification.id)||null,ref,'Produto de exemplo do QA Center.',1,now,now]).catch(()=>{});
  const product = await db.get('main','SELECT * FROM qa_products WHERE nome=?',[projeto]).catch(()=>null);
  if (!product) return;
  await db.run('main','INSERT OR IGNORE INTO qa_versions(product_id,value,is_active,created_at) VALUES(?,?,?,?)',[product.id,'1.0.0',1,now]).catch(()=>{});
  const version = await db.get('main','SELECT * FROM qa_versions WHERE product_id=? AND value=?',[product.id,'1.0.0']).catch(()=>null);
  if (version) await db.run('main','INSERT OR IGNORE INTO qa_builds(version_id,name,is_active,created_at) VALUES(?,?,?,?)',[version.id,'2026.05-demo',1,now]).catch(()=>{});
  const build = version ? await db.get('main','SELECT * FROM qa_builds WHERE version_id=? AND name=?',[version.id,'2026.05-demo']).catch(()=>null) : null;
  await db.run('main','INSERT OR IGNORE INTO qa_categories(product_id,nome,descricao,created_at) VALUES(?,?,?,?)',[product.id,'Login','Validacoes de autenticacao.',now]).catch(()=>{});
  await db.run('main','INSERT OR IGNORE INTO qa_components(product_id,nome,initial_owner,initial_qa_contact,descricao,is_active,created_at) VALUES(?,?,?,?,?,?,?)',[product.id,'Autenticacao','TI','QA','Fluxo de entrada e permissao.',1,now]).catch(()=>{});
  const category = await db.get('main','SELECT id FROM qa_categories WHERE product_id=? AND nome=?',[product.id,'Login']).catch(()=>null);
  const component = await db.get('main','SELECT id FROM qa_components WHERE product_id=? AND nome=?',[product.id,'Autenticacao']).catch(()=>null);
  let suite = await db.get('main','SELECT * FROM qa_suites WHERE projeto_nome=? AND nome=?',[projeto,'Smoke']).catch(()=>null);
  if (!suite) {
    const suiteRow = await db.insert('main','qa_suites',{projeto_ref:ref,projeto_nome:projeto,nome:'Smoke',descricao:'Suite exemplo para validacao rapida.',created_at:now});
    suite = { id:suiteRow.lastID };
  }
  const steps = [
    { acao:'Acessar a tela de login com usuario valido.', resultado:'A plataforma permite a entrada e exibe o painel principal.' },
    { acao:'Abrir o QA Center pelo menu lateral.', resultado:'O modulo carrega sem pedir novo login e apresenta os dados do projeto.' }
  ];
  const caseRow = await db.insert('main','qa_cases',{
    product_id:product.id, category_id:category&&category.id, projeto_ref:ref, projeto_nome:projeto, suite_id:suite.id,
    case_code:await nextCaseCode(projeto), titulo:'Validar acesso ao QA Center com usuario autorizado',
    tipo:'Funcional', prioridade:'Alta', case_status:'CONFIRMED', requirement:'Usuario com permissao qa_center',
    notes:'Caso de exemplo criado automaticamente.', text:'Validacao ponta a ponta do acesso ao modulo.',
    default_tester:'QA', reviewer:'Gestor QA', setup_duration:'00:05', testing_duration:'00:10',
    is_automated:0, script:'', arguments:'', extra_link:'', pre_condicoes:'Usuario ativo na plataforma.',
    passos_json:JSON.stringify(steps), resultado_esperado:'QA Center aberto com menu, dados e permissoes corretas.',
    automacao_status:'Planejado', tags:'smoke login qa-center', estimativa_minutos:15, created_at:now, updated_at:now
  });
  if (component) await db.run('main','INSERT OR IGNORE INTO qa_case_components(case_id,component_id) VALUES(?,?)',[caseRow.lastID,component.id]).catch(()=>{});
  for (const tag of ['smoke','login','qa-center']) {
    await db.run('main','INSERT OR IGNORE INTO qa_tags(name,created_at) VALUES(?,?)',[tag,now]).catch(()=>{});
    const tagRow = await db.get('main','SELECT id FROM qa_tags WHERE name=?',[tag]).catch(()=>null);
    if (tagRow) await db.run('main','INSERT OR IGNORE INTO qa_case_tags(case_id,tag_id) VALUES(?,?)',[caseRow.lastID,tagRow.id]).catch(()=>{});
  }
  const planRow = await db.insert('main','qa_plans',{
    product_id:product.id, version_id:version&&version.id, projeto_ref:ref, projeto_nome:projeto, parent_id:null,
    nome:'Plano smoke - QA Center', tipo:'Smoke', product_version:'1.0.0', build:'2026.05-demo', build_id:build&&build.id,
    ambiente:'HML', manager:'Gestor QA', descricao:'Plano exemplo para demonstrar cadastros, casos, runs e evidencias.',
    tags:'smoke qa-center', is_active:1, created_by:'system', created_at:now, updated_at:now
  });
  await db.run('main','INSERT OR IGNORE INTO qa_plan_cases(plan_id,case_id,sort_order,created_at) VALUES(?,?,?,?)',[planRow.lastID,caseRow.lastID,10,now]).catch(()=>{});
  await db.run('main','INSERT OR IGNORE INTO qa_environments(projeto_nome,nome,descricao,is_active,created_at) VALUES(?,?,?,?,?)',[projeto,'HML','Ambiente de homologacao.',1,now]).catch(()=>{});
  const runRow = await db.insert('main','qa_runs',{
    product_id:product.id, version_id:version&&version.id, plan_id:planRow.lastID, build_id:build&&build.id,
    projeto_ref:ref, projeto_nome:projeto, milestone_id:null, nome:'Run smoke - QA Center',
    descricao:'Run exemplo pronta para registrar resultado e evidencias.', status:'Com falhas', responsavel:'QA',
    build:'2026.05-demo', ambiente:'HML', planned_start:'2026-05-10', planned_stop:'2026-05-10',
    default_tester:'QA', created_at:now
  });
  const runCaseRow = await db.insert('main','qa_run_cases',{
    run_id:runRow.lastID, case_id:caseRow.lastID, status:'Failed', executor:'QA', tested_by:'QA',
    comentario:'Exemplo: evidenciar comportamento divergente antes da correcao.', defeito:'BUG-QA-DEMO-001',
    actual_duration:'00:08', sort_order:10, notes:'Registro de exemplo.', executed_at:now
  });
  await db.insert('main','qa_bugs',{
    projeto_ref:ref, projeto_nome:projeto, run_id:runRow.lastID, run_case_id:runCaseRow.lastID, case_id:caseRow.lastID,
    title:'Mensagem de acesso nao exibida apos login',
    status:'Aberto', severity:'Media', priority:'Alta', assigned_to:'Time Plataforma',
    external_ref:'BUG-QA-DEMO-001', external_url:'', description:'Defeito exemplo vinculado a run smoke.',
    created_by:'system', created_at:now, updated_at:now
  }).catch(()=>{});
  for (const [entityType, entityId, action, summary] of [
    ['case', caseRow.lastID, 'created', 'Caso exemplo criado'],
    ['plan', planRow.lastID, 'created', 'Plano exemplo criado'],
    ['run', runRow.lastID, 'created', 'Run exemplo criada'],
    ['bug', runCaseRow.lastID, 'created', 'Defeito exemplo criado']
  ]) {
    await db.insert('main','qa_activity',{projeto_nome:projeto,entity_type:entityType,entity_id:entityId,action,summary,by_user:'system',created_at:now}).catch(()=>{});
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
  return db.all('main', `SELECT c.*, s.nome AS suite_nome, sec.nome AS section_nome, pc.sort_order
    FROM qa_plan_cases pc
    JOIN qa_cases c ON c.id=pc.case_id
    LEFT JOIN qa_suites s ON s.id=c.suite_id
    LEFT JOIN qa_sections sec ON sec.id=c.section_id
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
  await ensureQaKiwiTables();
  const mode = String(req.query.mode || 'active');
  const q = req.query.q || '';
  const items = mode === 'all'
    ? await allProjectCatalog({ q, limit:req.query.limit || 120 })
    : await qaProjectCatalog({ q, mode, includeArchived:req.query.include_archived === '1' });
  asItems(res, items, { all_count:(await allProjectCatalog()).length, enabled_count:(await qaProjectCatalog()).filter(p=>p.is_active).length });
});
app.get('/api/qa_center/projects/search', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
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
app.get('/api/qa_center/sections', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=String(req.query.projeto || '').trim();
  const suiteId=String(req.query.suite_id || '').trim();
  const items=await db.all('main',`SELECT sec.*, s.nome AS suite_nome, COUNT(c.id) AS total_cases
    FROM qa_sections sec
    JOIN qa_suites s ON s.id=sec.suite_id
    LEFT JOIN qa_cases c ON c.section_id=sec.id
    WHERE (?='' OR sec.projeto_nome=?) AND (?='' OR sec.suite_id=?)
    GROUP BY sec.id
    ORDER BY sec.suite_id, coalesce(sec.parent_id,0), sec.sort_order, sec.nome COLLATE NOCASE`,[projeto,projeto,suiteId,suiteId]).catch(()=>[]);
  asItems(res, items);
});
app.post('/api/qa_center/sections', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const b=req.body||{};
  const projeto=String(b.projeto_nome || '').trim();
  const suiteId=Number(b.suite_id || 0);
  const nome=String(b.nome || b.name || '').trim();
  if(!projeto || !suiteId || !nome) return res.status(400).json({ok:false,error:'Projeto, suite e nome da secao sao obrigatorios'});
  const suite=await db.get('main','SELECT * FROM qa_suites WHERE id=? AND projeto_nome=?',[suiteId,projeto]).catch(()=>null);
  if(!suite) return res.status(400).json({ok:false,error:'Suite nao encontrada para este projeto'});
  const r=await db.insert('main','qa_sections',{projeto_ref:b.projeto_ref||suite.projeto_ref||'',projeto_nome:projeto,suite_id:suiteId,parent_id:Number(b.parent_id||0)||null,nome,descricao:b.descricao||b.description||'',sort_order:Number(b.sort_order||0),is_active:b.is_active===false?0:1,created_by:req.user.username,created_at:H.now(),updated_at:H.now()});
  await qaActivity(projeto,'section',r.lastID,'create',`Secao criada: ${nome}`,req.user.username);
  ok(res,{id:r.lastID});
});
app.put('/api/qa_center/sections/:id', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const current=await db.get('main','SELECT * FROM qa_sections WHERE id=?',[req.params.id]).catch(()=>null);
  if(!current) return res.status(404).json({ok:false,error:'Secao nao encontrada'});
  const b=req.body||{};
  const patch={nome:b.nome||b.name||current.nome,descricao:b.descricao||b.description||current.descricao,parent_id:hasBodyValue(b,'parent_id')?(Number(b.parent_id||0)||null):current.parent_id,sort_order:hasBodyValue(b,'sort_order')?Number(b.sort_order||0):current.sort_order,is_active:hasBodyValue(b,'is_active')?(b.is_active?1:0):current.is_active,updated_at:H.now()};
  await db.updateById('main','qa_sections',req.params.id,patch);
  await qaActivity(current.projeto_nome,'section',req.params.id,'update',`Secao atualizada: ${patch.nome}`,req.user.username);
  ok(res);
});
app.get('/api/qa_center/cases', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=(req.query.projeto || '').trim(), suiteId=(req.query.suite_id || '').trim(), sectionId=(req.query.section_id || '').trim(), busca=H.normalizeText(req.query.q || '');
  const rows=await db.all('main',`SELECT c.*, s.nome AS suite_nome, sec.nome AS section_nome, cat.nome AS category_nome, p.nome AS product_nome FROM qa_cases c LEFT JOIN qa_suites s ON s.id=c.suite_id LEFT JOIN qa_sections sec ON sec.id=c.section_id LEFT JOIN qa_categories cat ON cat.id=c.category_id LEFT JOIN qa_products p ON p.id=c.product_id WHERE (?='' OR c.projeto_nome=?) AND (?='' OR c.suite_id=?) AND (?='' OR c.section_id=?) ORDER BY c.id DESC`,[projeto,projeto,suiteId,suiteId,sectionId,sectionId]);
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
  let suiteId=Number(b.suite_id || 0) || null;
  if(!suiteId) {
    let suite=await db.get('main','SELECT id FROM qa_suites WHERE projeto_nome=? AND nome=?',[projeto,'Repositorio']).catch(()=>null);
    if(!suite) {
      const sr=await db.insert('main','qa_suites',{projeto_ref:b.projeto_ref||'',projeto_nome:projeto,nome:'Repositorio',descricao:'Suite padrao do projeto.',created_at:H.now()}).catch(()=>({lastID:0}));
      suite={id:sr.lastID};
    }
    suiteId=suite&&suite.id;
  }
  let sectionId=Number(b.section_id || b.secao_id || 0) || null;
  if(sectionId) {
    const sec=await db.get('main','SELECT * FROM qa_sections WHERE id=?',[sectionId]).catch(()=>null);
    if(sec && sec.suite_id) suiteId=sec.suite_id;
  }
  if(!sectionId && suiteId) {
    await db.run('main','INSERT OR IGNORE INTO qa_sections(projeto_ref,projeto_nome,suite_id,nome,descricao,sort_order,is_active,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',[b.projeto_ref||'',projeto,suiteId,'Geral','Secao padrao da suite.',0,1,req.user.username,H.now(),H.now()]).catch(()=>{});
    const sec=await db.get('main','SELECT id FROM qa_sections WHERE projeto_nome=? AND suite_id=? AND nome=?',[projeto,suiteId,'Geral']).catch(()=>null);
    sectionId=sec&&sec.id;
  }
  const r=await db.insert('main','qa_cases',{product_id:product&&product.id,category_id:categoryId,projeto_ref:b.projeto_ref||'',projeto_nome:projeto,suite_id:suiteId,section_id:sectionId,case_code,titulo,tipo:b.tipo||b.case_type||'Funcional',prioridade:b.prioridade||b.priority||'Media',case_status:b.case_status||'CONFIRMED',requirement:b.requirement||'',notes:b.notes||'',text:b.text||'',default_tester:b.default_tester||'',reviewer:b.reviewer||'',setup_duration:b.setup_duration||'',testing_duration:b.testing_duration||'',is_automated:(b.is_automated || b.automacao_status==='Automatizado')?1:0,script:b.script||'',arguments:b.arguments||'',extra_link:b.extra_link||'',pre_condicoes:b.pre_condicoes||b.preconditions_html||'',passos_json:JSON.stringify(Array.isArray(b.passos)?b.passos:[]),resultado_esperado:b.resultado_esperado||b.expected_result_html||'',automacao_status:b.automacao_status||'Nao automatizado',tags:b.tags||'',estimativa_minutos:Number(b.estimativa_minutos||b.estimate||0),created_at:H.now(),updated_at:H.now()});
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
  const item=await db.get('main',`SELECT c.*, s.nome AS suite_nome, sec.nome AS section_nome, cat.nome AS category_nome, p.nome AS product_nome
    FROM qa_cases c
    LEFT JOIN qa_suites s ON s.id=c.suite_id
    LEFT JOIN qa_sections sec ON sec.id=c.section_id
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
    section_id:hasBodyValue(b,'section_id') ? (b.section_id||null) : current.section_id,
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
  const targetProject=String(req.body.projeto_nome || req.body.projeto || c.projeto_nome || '').trim();
  if(!targetProject) return res.status(400).json({ok:false,error:'Projeto destino obrigatorio'});
  const targetRef=String(req.body.projeto_ref || (targetProject===c.projeto_nome ? c.projeto_ref : '') || '').trim();
  await upsertQaProject(targetProject,{projeto_ref:targetRef,source:'qa_center',is_active:1,last_opened_at:H.now()});
  const targetProduct=await ensureQaProductForProject(targetProject,targetRef);
  let targetCategoryId=null;
  if(targetProduct && c.category_id) {
    const oldCat=await db.get('main','SELECT * FROM qa_categories WHERE id=?',[c.category_id]).catch(()=>null);
    if(oldCat && oldCat.nome) {
      await db.run('main','INSERT OR IGNORE INTO qa_categories(product_id,nome,descricao,created_at) VALUES(?,?,?,?)',[targetProduct.id,oldCat.nome,oldCat.descricao||'',H.now()]).catch(()=>{});
      const newCat=await db.get('main','SELECT id FROM qa_categories WHERE product_id=? AND nome=?',[targetProduct.id,oldCat.nome]).catch(()=>null);
      targetCategoryId=newCat&&newCat.id;
    }
  }
  const suiteId=hasBodyValue(req.body,'suite_id') ? (Number(req.body.suite_id || 0) || null) : (targetProject===c.projeto_nome ? c.suite_id : null);
  const sectionId=hasBodyValue(req.body,'section_id') ? (Number(req.body.section_id || 0) || null) : (targetProject===c.projeto_nome ? c.section_id : null);
  const data=Object.assign({}, c, {id:undefined, product_id:targetProduct&&targetProduct.id, category_id:targetCategoryId, projeto_ref:targetRef, projeto_nome:targetProject, suite_id:suiteId, section_id:sectionId, case_code:await nextCaseCode(targetProject), titulo:title, created_at:H.now(), updated_at:H.now()});
  delete data.id;
  const r=await db.insert('main','qa_cases',data);
  await syncEntityTags('qa_case_tags','case_id',r.lastID,c.tags||'');
  const comps=await db.all('main',`SELECT comp.* FROM qa_case_components cc JOIN qa_components comp ON comp.id=cc.component_id WHERE cc.case_id=?`,[c.id]).catch(()=>[]);
  const targetComponentIds=[];
  for(const comp of comps) {
    if(targetProduct && comp.nome) {
      await db.run('main','INSERT OR IGNORE INTO qa_components(product_id,nome,initial_owner,initial_qa_contact,descricao,is_active,created_at) VALUES(?,?,?,?,?,?,?)',[targetProduct.id,comp.nome,comp.initial_owner||'',comp.initial_qa_contact||'',comp.descricao||'',1,H.now()]).catch(()=>{});
      const targetComp=await db.get('main','SELECT id FROM qa_components WHERE product_id=? AND nome=?',[targetProduct.id,comp.nome]).catch(()=>null);
      if(targetComp&&targetComp.id) targetComponentIds.push(targetComp.id);
    } else if(targetProject===c.projeto_nome && comp.id) {
      targetComponentIds.push(comp.id);
    }
  }
  await syncCaseComponents(r.lastID, targetComponentIds);
  await qaActivity(targetProject,'case',r.lastID,'clone',`Caso reaproveitado de ${c.projeto_nome} / ${c.case_code || c.id}`,req.user.username);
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
  const rows=await db.all('main',`SELECT rc.*, c.case_code, c.titulo, c.tipo, c.prioridade, c.case_status, c.passos_json, c.resultado_esperado, c.requirement, c.notes, c.text, c.default_tester, c.extra_link, s.nome AS suite_nome, sec.nome AS section_nome, cat.nome AS category_nome
    FROM qa_run_cases rc
    JOIN qa_cases c ON c.id=rc.case_id
    LEFT JOIN qa_suites s ON s.id=c.suite_id
    LEFT JOIN qa_sections sec ON sec.id=c.section_id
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
app.post('/api/qa_center/runs/:id/start', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const run=await db.get('main','SELECT * FROM qa_runs WHERE id=?',[req.params.id]).catch(()=>null);
  if(!run) return res.status(404).json({ok:false,error:'Run nao encontrado'});
  if(String(run.status || '').toLowerCase()==='finalizada') return res.status(400).json({ok:false,error:'Execucao finalizada nao pode ser reiniciada'});
  await db.updateById('main','qa_runs',req.params.id,{status:'Em execucao',planned_start:run.planned_start || H.now()}).catch(()=>{});
  await qaActivity(run.projeto_nome,'run',req.params.id,'start',`Execucao iniciada: ${run.nome}`,req.user.username);
  ok(res);
});
app.post('/api/qa_center/runs/:id/finish', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const run=await db.get('main','SELECT * FROM qa_runs WHERE id=?',[req.params.id]).catch(()=>null);
  if(!run) return res.status(404).json({ok:false,error:'Run nao encontrado'});
  const pending=await db.scalar('main',"SELECT COUNT(*) FROM qa_run_cases WHERE run_id=? AND (status IS NULL OR status='Not Run')",[req.params.id]).catch(()=>0);
  const justification=String(req.body.justification || req.body.justificativa || '').trim();
  if(Number(pending || 0)>0 && !justification) return res.status(400).json({ok:false,error:'Informe uma justificativa para finalizar com casos pendentes'});
  await db.updateById('main','qa_runs',req.params.id,{status:'Finalizada',planned_stop:H.now()}).catch(()=>{});
  if(justification) await db.insert('main','qa_comments',{entity_type:'run',entity_id:req.params.id,comment:`Justificativa de finalizacao: ${justification}`,created_by:req.user.username,created_at:H.now()}).catch(()=>{});
  await qaActivity(run.projeto_nome,'run',req.params.id,'finish',`Execucao finalizada: ${run.nome}`,req.user.username);
  ok(res);
});
app.post('/api/qa_center/runs/:id/clone', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const run=await db.get('main','SELECT * FROM qa_runs WHERE id=?',[req.params.id]).catch(()=>null);
  if(!run) return res.status(404).json({ok:false,error:'Run nao encontrado'});
  const name=String(req.body.nome || req.body.name || `Copia de ${run.nome}`).trim();
  const data=Object.assign({}, run, {
    id:undefined,
    nome:name,
    status:req.body.status || 'Nao iniciada',
    build:req.body.build || run.build,
    ambiente:req.body.ambiente || run.ambiente,
    planned_start:req.body.planned_start || '',
    planned_stop:'',
    created_at:H.now()
  });
  delete data.id;
  const inserted=await db.insert('main','qa_runs',data);
  const cases=await db.all('main','SELECT case_id,assignee,sort_order FROM qa_run_cases WHERE run_id=? ORDER BY sort_order,id',[req.params.id]).catch(()=>[]);
  for(const item of cases) {
    await db.insert('main','qa_run_cases',{run_id:inserted.lastID,case_id:item.case_id,status:'Not Run',assignee:req.body.default_tester || item.assignee || run.default_tester || '',sort_order:item.sort_order || 0}).catch(()=>{});
  }
  const tags=await tagsFor('qa_run_tags','run_id',req.params.id);
  await syncEntityTags('qa_run_tags','run_id',inserted.lastID,tags.map(t=>t.name).join(' '));
  await qaActivity(run.projeto_nome,'run',inserted.lastID,'clone',`Execucao clonada de ${run.nome}`,req.user.username);
  ok(res,{id:inserted.lastID});
});
app.get('/api/qa_center/runs/:id/evidence', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const run=await db.get('main','SELECT r.*, m.nome AS milestone_nome, p.nome AS plan_nome FROM qa_runs r LEFT JOIN qa_milestones m ON m.id=r.milestone_id LEFT JOIN qa_plans p ON p.id=r.plan_id WHERE r.id=?',[req.params.id]);
  if(!run) return res.status(404).send('Run nao encontrado');
  const rows=await db.all('main',`SELECT rc.*, c.case_code, c.titulo, c.tipo, c.prioridade, c.resultado_esperado, s.nome AS suite_nome FROM qa_run_cases rc JOIN qa_cases c ON c.id=rc.case_id LEFT JOIN qa_suites s ON s.id=c.suite_id WHERE rc.run_id=? ORDER BY c.id`,[req.params.id]).catch(()=>[]);
  const counts=rows.reduce((acc,r)=>{ const s=r.status||'Not Run'; acc[s]=(acc[s]||0)+1; return acc; },{});
  const lines=[`# Evidencias da run: ${run.nome}`,'',`Projeto: ${run.projeto_nome || '-'}`,`Plano: ${run.plan_nome || '-'}`,`Marco: ${run.milestone_nome || '-'}`,`Build: ${run.build || '-'}`,`Ambiente: ${run.ambiente || '-'}`,`Status: ${run.status || '-'}`,`Responsavel: ${run.responsavel || '-'}`,`Gerado em: ${H.now()}`,'','## Resumo',...Object.entries(counts).map(([k,v])=>`- ${k}: ${v}`),'','## Casos executados'];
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
  const current=await db.get('main',`SELECT rc.*, r.status AS run_status
    FROM qa_run_cases rc
    JOIN qa_runs r ON r.id=rc.run_id
    WHERE rc.id=?`,[req.params.id]).catch(()=>null);
  if(!current) return res.status(404).json({ok:false,error:'Execucao nao encontrada'});
  if(String(current.run_status || '').toLowerCase()==='finalizada') return res.status(400).json({ok:false,error:'Execucao finalizada nao permite alterar resultados'});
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
      p.nome AS plan_nome, c.case_code, c.titulo, c.tipo, c.prioridade, s.nome AS suite_nome, sec.nome AS section_nome
    FROM qa_run_cases rc
    JOIN qa_runs r ON r.id=rc.run_id
    LEFT JOIN qa_plans p ON p.id=r.plan_id
    JOIN qa_cases c ON c.id=rc.case_id
    LEFT JOIN qa_suites s ON s.id=c.suite_id
    LEFT JOIN qa_sections sec ON sec.id=c.section_id
    WHERE (?='' OR r.projeto_nome=?) AND (?='' OR rc.status=?) AND (?='' OR rc.run_id=?)
    ORDER BY coalesce(rc.executed_at,'' ) DESC, rc.id DESC`,[projeto,projeto,status,status,runId,runId]).catch(()=>[]);
  const items=[];
  for(const row of rows) {
    const hay=H.normalizeText([row.run_nome,row.plan_nome,row.case_code,row.titulo,row.suite_nome,row.executor,row.defeito,row.comentario].join(' '));
    if(!q || hay.includes(q)) items.push(Object.assign({}, row, {links:await linksForRunCase(row.id), attachments:await db.all('main','SELECT id,file_name,original_name FROM qa_run_case_attachments WHERE run_case_id=? ORDER BY id DESC',[row.id]).catch(()=>[])}));
  }
  asItems(res, items);
});
app.get('/api/qa_center/bugs', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const projeto=String(req.query.projeto || '').trim();
  const status=String(req.query.status || '').trim();
  const q=H.normalizeText(req.query.q || '');
  const explicit=await db.all('main',`SELECT b.*, r.nome AS run_nome, c.case_code, c.titulo AS case_title
    FROM qa_bugs b
    LEFT JOIN qa_runs r ON r.id=b.run_id
    LEFT JOIN qa_cases c ON c.id=b.case_id
    WHERE (?='' OR b.projeto_nome=?) AND (?='' OR b.status=?)
    ORDER BY coalesce(b.updated_at,b.created_at) DESC, b.id DESC`,[projeto,projeto,status,status]).catch(()=>[]);
  const executionDefects=await db.all('main',`SELECT rc.id AS run_case_id, rc.run_id, rc.case_id, rc.status AS execution_status, rc.defeito, rc.executor,
      r.nome AS run_nome, r.projeto_ref, r.projeto_nome, c.case_code, c.titulo AS case_title
    FROM qa_run_cases rc
    JOIN qa_runs r ON r.id=rc.run_id
    JOIN qa_cases c ON c.id=rc.case_id
    LEFT JOIN qa_bugs b ON b.run_case_id=rc.id
    WHERE coalesce(rc.defeito,'')<>'' AND b.id IS NULL AND (?='' OR r.projeto_nome=?)
    ORDER BY coalesce(rc.executed_at,'') DESC, rc.id DESC`,[projeto,projeto]).catch(()=>[]);
  const derived=executionDefects.map(row => {
    const defect=String(row.defeito || '').trim();
    return {
      id:`exec-${row.run_case_id}`,
      source:'execution',
      projeto_ref:row.projeto_ref,
      projeto_nome:row.projeto_nome,
      run_id:row.run_id,
      run_case_id:row.run_case_id,
      case_id:row.case_id,
      run_nome:row.run_nome,
      case_code:row.case_code,
      case_title:row.case_title,
      title:`${row.case_code || 'Caso'} - ${row.case_title || 'Falha registrada'}`,
      status:row.execution_status === 'Passed' ? 'Fechado' : 'Aberto',
      severity:row.execution_status === 'Blocked' ? 'Alta' : 'Media',
      priority:row.execution_status === 'Blocked' ? 'Alta' : 'Media',
      assigned_to:row.executor || '',
      external_ref:/^https?:\/\//i.test(defect) ? '' : defect,
      external_url:/^https?:\/\//i.test(defect) ? defect : '',
      description:'Defeito registrado durante a execucao do caso.'
    };
  }).filter(item => !status || item.status === status);
  const items=explicit.concat(derived).filter(item => {
    const hay=H.normalizeText([item.title,item.projeto_nome,item.run_nome,item.case_code,item.case_title,item.status,item.severity,item.priority,item.assigned_to,item.external_ref,item.external_url,item.description].join(' '));
    return !q || hay.includes(q);
  });
  asItems(res, items);
});
app.post('/api/qa_center/bugs', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const b=req.body||{};
  const projeto=String(b.projeto_nome || b.projeto || '').trim();
  const title=String(b.title || b.titulo || '').trim();
  if(!projeto || !title) return res.status(400).json({ok:false,error:'Projeto e titulo sao obrigatorios'});
  await upsertQaProject(projeto,{projeto_ref:b.projeto_ref||'',source:'qa_center',is_active:1,last_opened_at:H.now()});
  const data={
    projeto_ref:b.projeto_ref||'',
    projeto_nome:projeto,
    run_id:Number(b.run_id || 0) || null,
    run_case_id:Number(b.run_case_id || 0) || null,
    case_id:Number(b.case_id || 0) || null,
    title,
    status:b.status||'Aberto',
    severity:b.severity||'Media',
    priority:b.priority||'Media',
    assigned_to:b.assigned_to||'',
    external_ref:b.external_ref||'',
    external_url:b.external_url||'',
    description:b.description||b.descricao||'',
    created_by:req.user.username,
    created_at:H.now(),
    updated_at:H.now()
  };
  const r=await db.insert('main','qa_bugs',data);
  if(data.run_case_id && (data.external_url || data.external_ref)) {
    await db.updateById('main','qa_run_cases',data.run_case_id,{defeito:data.external_url || data.external_ref}).catch(()=>{});
  }
  await qaActivity(projeto,'bug',r.lastID,'created',`Defeito criado: ${title}`,req.user.username);
  ok(res,{id:r.lastID});
});
app.put('/api/qa_center/bugs/:id', requirePermission('qa_center'), async (req,res)=>{
  await ensureQaKiwiTables();
  const current=await db.get('main','SELECT * FROM qa_bugs WHERE id=?',[req.params.id]).catch(()=>null);
  if(!current) return res.status(404).json({ok:false,error:'Bug nao encontrado'});
  const b=req.body||{};
  const patch={
    title:b.title || b.titulo || current.title,
    status:b.status || current.status,
    severity:b.severity || current.severity,
    priority:b.priority || current.priority,
    assigned_to:b.assigned_to || current.assigned_to,
    external_ref:b.external_ref || current.external_ref,
    external_url:b.external_url || current.external_url,
    description:b.description || b.descricao || current.description,
    updated_at:H.now()
  };
  await db.updateById('main','qa_bugs',req.params.id,patch);
  await qaActivity(current.projeto_nome,'bug',req.params.id,'update',`Defeito atualizado: ${patch.title}`,req.user.username);
  ok(res);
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
function qaImportValue(row, aliases) {
  const keys=Object.keys(row||{});
  for (const alias of aliases) {
    const key=keys.find(item=>H.normalizeText(item)===H.normalizeText(alias));
    if(key!==undefined && row[key]!==null && row[key]!==undefined) return String(row[key]).trim();
  }
  return '';
}
async function ensureQaImportHistory() {
  await db.run('main',`CREATE TABLE IF NOT EXISTS qa_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_name TEXT,
    projeto_nome TEXT,
    imported_rows INTEGER DEFAULT 0,
    skipped_rows INTEGER DEFAULT 0,
    imported_by TEXT,
    imported_at TEXT
  )`).catch(()=>{});
}
app.post('/api/qa/importar', requirePermission('pipeline'), upload.fields([{name:'file',maxCount:1},{name:'arquivo',maxCount:1}]), async (req,res)=>{
  const file=(req.files&&((req.files.file||[])[0]||(req.files.arquivo||[])[0]))||null;
  if(!file) return res.status(400).json({error:'Envie um arquivo CSV ou XLSX'});
  let workbook;
  if(file.originalname.toLowerCase().endsWith('.csv')) {
    const text=file.buffer.toString('utf8').replace(/^\uFEFF/,'');
    workbook=XLSX.read(text,{type:'string',raw:true});
  } else {
    workbook=XLSX.read(file.buffer,{type:'buffer',cellDates:false});
  }
  const sourceRows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]],{defval:'',raw:true});
  const selectedProject=String(req.body.projeto_nome||'').trim();
  const importStamp=H.now();
  const normalized=[]; let skipped=0;
  for(const row of sourceRows) {
    const id=qaImportValue(row,['ID','ID CT','Test Case ID','Case ID','Caso','Test ID']);
    const title=qaImportValue(row,['Título','Titulo','Title','Test Case','Test Case Title','Caso de teste']);
    if(!id&&!title){skipped++;continue;}
    const project=selectedProject||qaImportValue(row,['Projeto','Project','Project Name','Suite Project'])||'Sem Projeto';
    normalized.push({
      id_ct:id,
      titulo:title||`Caso ${id}`,
      projeto:project,
      projeto_id:String(req.body.projeto_id||''),
      projeto_nome:project,
      executor:qaImportValue(row,['Executor','Assigned To','AssignedTo','Tested By','Executed By','Responsável','Responsavel']),
      status:qaImportValue(row,['Status','Resultado','Result'])||'Untested',
      data_exec:importStamp,
      data_execucao:qaImportValue(row,['Data','Executed On','Tested On','Execution Date','Data de execução','Data de execucao'])||importStamp,
      section:qaImportValue(row,['Section','Section Hierarchy','Suite','Test Suite']),
      modulo:qaImportValue(row,['Módulo','Modulo','Module','Section','Section Hierarchy','Suite','Test Suite'])
    });
  }
  if(!normalized.length) return res.status(400).json({error:'Nenhum caso válido encontrado. Verifique as colunas ID/Title do arquivo.'});
  const projects=[...new Set(normalized.map(row=>row.projeto_nome).filter(Boolean))];
  await ensureQaImportHistory();
  await db.transaction('main',async tx=>{
    for(const project of projects) await tx.run('DELETE FROM qa_execucoes WHERE lower(trim(coalesce(projeto_nome,projeto)))=lower(trim(?))',[project]);
    for(const row of normalized) await tx.insert('qa_execucoes',row);
    await tx.insert('qa_imports',{source_name:file.originalname,projeto_nome:projects.join(', '),imported_rows:normalized.length,skipped_rows:skipped,imported_by:req.user.username,imported_at:importStamp});
  });
  ok(res,{imported:normalized.length,inseridos:normalized.length,skipped,projects,mode:'Dados do projeto substituídos'});
});
app.get('/api/qa/imports', requirePermission('pipeline'), async (req,res)=>{ await ensureQaImportHistory(); rows(res,await db.all('main','SELECT * FROM qa_imports ORDER BY id DESC LIMIT 30')); });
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
async function ensureIaConfigSchema() {
  const columns = await db.columns('ia','config').catch(()=>[]);
  for (const [column, definition] of [
    ['credential_provider','TEXT'],
    ['openrouter_key','TEXT'],
    ['gemini_key','TEXT'],
    ['groq_key','TEXT']
  ]) {
    if (columns.length && !columns.some(item => item.name === column)) {
      await db.run('ia',`ALTER TABLE config ADD COLUMN ${column} ${definition}`).catch(()=>{});
    }
  }
}
async function readIaConfig(overrides={}) {
  await ensureIaConfigSchema();
  const saved = await db.get('ia','SELECT * FROM config ORDER BY id LIMIT 1').catch(()=>({}));
  const config = Object.assign({
    provider:'auto',
    model:'openai',
    temp:0.35,
    max_tokens:2000,
    system_prompt:'Voce e a assistente da Central QA/Sistemas de Manufatura. Entenda todos os modulos da plataforma: Inicio, Trabalho, Dashboard QA, Dashboard Projetos, Dashboard GLPI, Planner, Pipeline, QA Center, Base de Conhecimento, Relatorios, ROI, Alocacao, Usuarios, Logs e Configuracoes. Use os dados fornecidos no contexto, consulte mentalmente os manuais retornados na Base de Conhecimento, nao invente numeros e responda em portugues do Brasil com proximas acoes praticas.'
  }, saved || {}, overrides || {});
  const configured = iaProviderKey(config);
  const meta = IA_PROVIDER_CATALOG.find(item => item.key === configured);
  const missingRequiredKey = meta && meta.requires_key && !iaApiKey(config, configured);
  if (!Object.keys(overrides || {}).length && missingRequiredKey) {
    const healed = { provider:'auto', model:'openai-fast' };
    if (!isLocalEndpoint(config.api_base || config.endpoint || '')) healed.api_base = '';
    if (saved && saved.id) await db.updateById('ia','config',saved.id,healed).catch(()=>{});
    Object.assign(config, healed);
  }
  if (!Object.keys(overrides || {}).length && iaProviderKey(config) === 'pollinations' && /gen\.pollinations\.ai/i.test(String(config.api_base || config.endpoint || '')) && !iaApiKey(config, 'pollinations')) {
    const healed = { api_base:'', endpoint:'', model:'openai' };
    if (saved && saved.id) await db.updateById('ia','config',saved.id,healed).catch(()=>{});
    Object.assign(config, healed);
  }
  return config;
}
const IA_PROVIDER_CATALOG = [
  { key:'auto', label:'Grátis automático', type:'roteador', default_model:'free-router', requires_key:false, note:'Tenta Pollinations publico, IAs locais e mantém fallback interno.' },
  { key:'pollinations', label:'Pollinations público', type:'online sem chave', default_model:'openai', default_base:'https://text.pollinations.ai', requires_key:false, note:'Endpoint publico sem token; pode ter limite/instabilidade e cair no assistente interno.' },
  { key:'ollama', label:'Ollama local', type:'local', default_model:'llama3.1', default_base:'http://127.0.0.1:11434', requires_key:false, note:'Roda na sua maquina quando o Ollama estiver instalado.' },
  { key:'lmstudio', label:'LM Studio local', type:'local', default_model:'local-model', default_base:'http://127.0.0.1:1234/v1', requires_key:false, note:'Usa endpoint local OpenAI-compatible.' },
  { key:'openai_compatible', label:'OpenAI-compatible', type:'custom', default_model:'local-model', default_base:'', requires_key:false, note:'Para qualquer endpoint /v1/chat/completions.' },
  { key:'openai', label:'OpenAI', type:'online com chave', default_model:'gpt-4o-mini', default_base:'https://api.openai.com/v1', requires_key:true, note:'Usa API key quando configurada.' },
  { key:'openrouter', label:'OpenRouter Free', type:'gratuito com chave', default_model:'openrouter/free', default_base:'https://openrouter.ai/api/v1', requires_key:true, note:'Roteia automaticamente entre modelos gratuitos disponíveis.' },
  { key:'groq', label:'Groq Free', type:'gratuito com chave', default_model:'llama-3.3-70b-versatile', default_base:'https://api.groq.com/openai/v1', requires_key:true, note:'Plano gratuito sujeito aos limites da conta.' },
  { key:'together', label:'Together', type:'online com chave', default_model:'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo', default_base:'https://api.together.xyz/v1', requires_key:true, note:'OpenAI-compatible com chave.' },
  { key:'deepinfra', label:'DeepInfra', type:'online com chave', default_model:'meta-llama/Meta-Llama-3.1-8B-Instruct', default_base:'https://api.deepinfra.com/v1/openai', requires_key:true, note:'OpenAI-compatible com chave.' },
  { key:'gemini', label:'Gemini Free', type:'gratuito com chave', default_model:'gemini-2.5-flash-lite', default_base:'', requires_key:true, note:'Usa a cota gratuita do Google AI Studio.' },
  { key:'huggingface', label:'HuggingFace', type:'online com chave', default_model:'mistralai/Mistral-7B-Instruct-v0.3', default_base:'', requires_key:true, note:'Usa Inference API com token.' },
  { key:'local', label:'Local seguro', type:'fallback', default_model:'centralqa-local', default_base:'', requires_key:false, note:'Assistente interno de QA sem internet.' }
];
const IA_PROVIDER_STATE = new Map();
const IA_PROVIDER_COOLDOWN_MS = 60 * 1000;
function iaProviderMeta(provider) {
  const key = iaProviderKey({ provider });
  return IA_PROVIDER_CATALOG.find(p => p.key === key) || IA_PROVIDER_CATALOG.find(p => p.key === 'openai_compatible');
}
function iaProviderKey(cfg) { return H.normalizeText(cfg.provider || cfg.modo_ia || 'pollinations').replace(/-/g,'_'); }
function iaOptionalProviderKey(value) { return value ? H.normalizeText(value).replace(/-/g,'_') : ''; }
function iaApiKey(cfg, provider='') {
  const key = iaProviderKey({ provider:provider || cfg.provider });
  const configured = iaProviderKey({ provider:cfg._configured_provider || cfg.provider });
  const credentialProvider = iaOptionalProviderKey(cfg.credential_provider);
  const envByProvider = {
    openai:process.env.OPENAI_API_KEY,
    openrouter:process.env.OPENROUTER_API_KEY,
    groq:process.env.GROQ_API_KEY,
    together:process.env.TOGETHER_API_KEY,
    deepinfra:process.env.DEEPINFRA_API_KEY,
    gemini:process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
    huggingface:process.env.HUGGINGFACE_API_KEY || process.env.HF_TOKEN
  };
  const savedByProvider = {
    openrouter:cfg.openrouter_key,
    gemini:cfg.gemini_key,
    groq:cfg.groq_key
  };
  const saved = String(cfg.api_key || cfg.chave_api || cfg.hf_key || '').trim();
  const canUseSaved = (configured === key && configured !== 'auto') || (configured === 'auto' && credentialProvider === key);
  return String(savedByProvider[key] || (canUseSaved ? saved : '') || envByProvider[key] || '').trim();
}
function iaProviderState(provider) {
  return IA_PROVIDER_STATE.get(iaProviderKey({ provider })) || {};
}
function markIaProviderSuccess(provider) {
  IA_PROVIDER_STATE.set(iaProviderKey({ provider }), { last_error:'', failed_at:0, last_success:H.now() });
}
function markIaProviderFailure(provider, error) {
  IA_PROVIDER_STATE.set(iaProviderKey({ provider }), { last_error:String(error && error.message || error || 'falha'), failed_at:Date.now(), last_success:'' });
}
function iaProviderCooldownSeconds(provider) {
  const state = iaProviderState(provider);
  if (!state.failed_at) return 0;
  const remaining = IA_PROVIDER_COOLDOWN_MS - (Date.now() - state.failed_at);
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}
function isLocalEndpoint(base='') {
  return /(^|\/\/)(127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])/i.test(String(base || ''));
}
function iaProviderBase(provider, cfg) {
  const meta = iaProviderMeta(provider);
  const configured = iaProviderKey({ provider:cfg._configured_provider || cfg.provider });
  const credentialProvider = iaOptionalProviderKey(cfg.credential_provider);
  const custom = String(cfg.api_base || cfg.endpoint || '').trim();
  const canUseCustom = configured === meta.key || (configured === 'auto' && (meta.key === 'openai_compatible' || meta.key === credentialProvider));
  return String((canUseCustom ? custom : '') || meta.default_base || '').trim();
}
function iaProviderModel(provider, cfg) {
  const meta = iaProviderMeta(provider);
  const configured = iaProviderKey({ provider:cfg._configured_provider || cfg.provider });
  const credentialProvider = iaOptionalProviderKey(cfg.credential_provider);
  const saved = String(cfg.model || '').trim();
  if (!cfg._auto_router && configured === meta.key && saved) return saved;
  if (configured === 'auto' && credentialProvider === meta.key && saved) return saved;
  if (!cfg._auto_router && configured === 'auto' && meta.key === 'openai_compatible' && saved && (cfg.api_base || cfg.endpoint)) return saved;
  return String(meta.default_model || cfg.fallback_model || 'openai-fast').trim();
}
function iaProviderRequiresKey(provider, cfg) {
  const meta = iaProviderMeta(provider);
  if (!meta.requires_key) return false;
  const base = iaProviderBase(provider, cfg);
  return !isLocalEndpoint(base);
}
function iaProviderReady(meta, cfg, base, requiresKey) {
  if (meta.key === 'auto' || meta.key === 'local' || meta.key === 'pollinations' || meta.key === 'ollama' || meta.key === 'lmstudio') return true;
  if (meta.key === 'openai_compatible') return !!base;
  return !requiresKey || !!iaApiKey(cfg, meta.key);
}
function iaProviderRows(cfg) {
  const configured = iaProviderKey(cfg);
  return IA_PROVIDER_CATALOG.map(meta => {
    const base = iaProviderBase(meta.key, cfg);
    const requiresKey = iaProviderRequiresKey(meta.key, cfg);
    const state = iaProviderState(meta.key);
    const cooldown = iaProviderCooldownSeconds(meta.key);
    const ready = iaProviderReady(meta, cfg, base, requiresKey);
    return {
      provider:meta.key,
      label:meta.label,
      type:meta.type,
      model:iaProviderModel(meta.key, cfg),
      api_base:base,
      configured:meta.key === configured,
      ready,
      available:ready && cooldown === 0,
      requires_key:requiresKey,
      has_api_key:!!iaApiKey(cfg, meta.key),
      note:meta.note,
      last_error:state.last_error || 'Sem erro recente',
      last_success:state.last_success || '',
      cooldown_seconds:cooldown
    };
  });
}
function iaHasAnyApiKey(cfg) {
  return IA_PROVIDER_CATALOG.some(meta => !!iaApiKey(cfg, meta.key));
}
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
async function quickGet(url, headers={}, timeoutMs=1800) {
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method:'GET', headers, signal:controller.signal });
    const text = await r.text().catch(()=>'');
    if (!r.ok) throw new Error(text.slice(0,120) || `HTTP ${r.status}`);
    return true;
  } finally {
    clearTimeout(timer);
  }
}
function modelsUrlForOpenAiCompatible(base='') {
  const clean = String(base || '').trim().replace(/\/+$/,'');
  if (!clean) return '';
  if (clean.endsWith('/chat/completions')) return clean.replace(/\/chat\/completions$/,'/models');
  if (clean.endsWith('/v1')) return `${clean}/models`;
  return `${clean}/v1/models`;
}
function iaListTop(rows, labelKey='nome', valueKey='total', limit=5) {
  return (rows || []).slice(0, limit).map(item => `${item[labelKey] || item.name || item.status || item.modulo || 'Sem nome'} (${item[valueKey] ?? item.total ?? 0})`).join(', ') || 'sem dados';
}
function iaModuleMapSummary() {
  return [
    'Mapa dos modulos da plataforma:',
    '- Inicio: resumo operacional e leitura rapida do que precisa de atencao.',
    '- Trabalho/Demandas: kanban operacional, backlog, bloqueios, responsaveis e proximas acoes.',
    '- Dashboard QA: indicadores de execucao, qualidade, falhas, bloqueios, reteste e progresso por modulo.',
    '- Dashboard Projetos: portfolio, atrasos, responsaveis, etapas, projetos em teste sem QA e riscos cruzados.',
    '- Dashboard GLPI: carteira atual aberta, chamados por periodo/semana, SLA, tecnico, categoria e recorrencia.',
    '- Planner/Projetos: planejamento legado e portfolio de demandas.',
    '- Automacao e Pipeline: importacao CSV/TestRail, indicadores de casos importados e saude da massa QA.',
    '- Qualidade/QA Center: projetos, milestones, planos, suites, casos, runs, evidencias, bugs e relatorios.',
    '- Base de Conhecimento: manuais, procedimentos, queries curadas e midias de suporte.',
    '- Relatorios/ROI/Alocacao: memorial de testes, capacidade, custo/beneficio e distribuicao de trabalho.',
    '- Configuracoes/Usuarios/Logs: acessos, permissoes, auditoria e diagnostico de ambiente.'
  ].join('\n');
}
async function iaKnowledgeSummary() {
  const data = await loadKnowledge().catch(() => ({ articles:[] }));
  const byType = {};
  const bySource = {};
  for (const item of data.articles || []) {
    byType[item.contentType || 'Conteudo'] = (byType[item.contentType || 'Conteudo'] || 0) + 1;
    bySource[item.source || 'Fonte'] = (bySource[item.source || 'Fonte'] || 0) + 1;
  }
  const types = Object.entries(byType).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}: ${v}`).slice(0,5).join('; ') || 'sem itens';
  const sources = Object.entries(bySource).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}: ${v}`).slice(0,5).join('; ') || 'sem fontes';
  return `Base de Conhecimento: ${(data.articles || []).length} item(ns) pesquisaveis. Tipos: ${types}. Fontes principais: ${sources}.`;
}
async function iaGlpiSummary() {
  const payload = await glpiData('all', '').catch(() => null);
  if (!payload || !payload.cards) return 'Dashboard GLPI: sem importacao disponivel.';
  const c = payload.cards;
  const ics = c.ics || {};
  return [
    `Dashboard GLPI: ICS ${ics.score || 0}% (${ics.label || 'sem base'}), carteira atual ${c.total_atual_glpi || 0} aberto(s), periodo ${c.total_periodo || 0} chamado(s), ${c.finalizados || 0} finalizado(s), resolucao ${c.taxa_resolucao || 0}%.`,
    `GLPI risco: ${c.sla_vencido || 0} SLA vencido(s), ${c.sla_risco || 0} em risco, ${c.sem_tecnico || 0} sem tecnico, ${c.novos_abertos || 0} novo(s), ${c.pendentes_abertos || 0} pendente(s).`,
    `GLPI modulos impactados: ${iaListTop(payload.modules_open, 'module_name', 'total', 5)}.`,
    `GLPI tecnicos abertos: ${iaListTop(payload.top_open_technicians, 'technician_clean', 'total', 5)}.`,
    `GLPI semanas disponiveis: ${(payload.available_weeks || []).slice(0,4).map(w => `${w.week} ${w.opened || 0} aberto(s), ${w.closed || 0} fechado(s)`).join('; ') || 'sem semanas'}.`
  ].join('\n');
}
async function iaPipelineSummary() {
  const qa = qaOverviewFromRows(await qaRowsWithBucket(), {});
  const t = qa.totals || {};
  return [
    `Pipeline/QA importado: ${t.total || 0} registro(s), execucao ${t.execution_progress || 0}%, qualidade ${t.quality || 0}%.`,
    `Status QA: aprovados ${t.pass || 0}, falhas ${t.fail || 0}, bloqueados ${t.blocked || 0}, reteste ${t.retest || 0}, nao executados ${t.untested || 0}.`,
    `Modulos com mais testes: ${iaListTop(qa.module_progress, 'modulo', 'total', 6)}.`
  ].join('\n');
}
async function iaPortfolioSummary() {
  const rows = (await db.all('main','SELECT * FROM planner_portfolio ORDER BY id DESC').catch(()=>[])).map(mapPortfolioRow);
  const active = rows.filter(r => !['concluido','cancelado','congelado'].includes(H.normalizeText(r.status_texto)) && H.normalizeText(r.etapa)!=='concluido');
  const atrasados = rows.filter(r => H.isPast(r.data_final) && !H.normalizeText(r.status_texto).includes('concl'));
  const sem = rows.filter(r => !r.responsavel);
  const status = H.groupCount(rows, r => r.status_texto || r.etapa || 'Sem status', 'status');
  const resp = H.groupCount(rows, r => r.responsavel || 'Sem responsavel', 'nome');
  return [
    `Dashboard Projetos: ${rows.length} projeto(s), ${active.length} ativo(s), ${atrasados.length} atrasado(s), ${sem.length} sem responsavel.`,
    `Projetos por status: ${iaListTop(status, 'status', 'total', 6)}.`,
    `Carga por responsavel: ${iaListTop(resp, 'nome', 'total', 6)}.`
  ].join('\n');
}
async function iaWorkSummary(projectId=0) {
  const params = [];
  let where = 'WHERE coalesce(is_archived,0)=0';
  if (Number(projectId || 0)) {
    where += ' AND project_id=?';
    params.push(Number(projectId));
  }
  const rows = await db.all('main', `SELECT status,responsavel,prioridade,demanda,projeto,observacoes FROM projetos ${where} ORDER BY id DESC LIMIT 500`, params).catch(()=>[]);
  const byStatus = H.groupCount(rows, r => r.status || 'Sem status', 'status');
  const byResp = H.groupCount(rows, r => r.responsavel || 'Sem responsavel', 'nome');
  const blocked = rows.filter(r => /bloq|imped|aguard/i.test(H.normalizeText([r.status,r.observacoes].join(' ')))).length;
  return [
    `Trabalho/Demandas: ${rows.length} item(ns) aberto(s), ${blocked} com indicio de bloqueio/aguardo.`,
    `Trabalho por status: ${iaListTop(byStatus, 'status', 'total', 6)}.`,
    `Trabalho por responsavel: ${iaListTop(byResp, 'nome', 'total', 6)}.`
  ].join('\n');
}
async function iaQaCenterSummary(projectId=0) {
  const projectClause = Number(projectId || 0) ? ' AND project_id=?' : '';
  const params = Number(projectId || 0) ? [Number(projectId)] : [];
  const [cases, plans, runs, defects, runStatus] = await Promise.all([
    db.scalar('main', `SELECT COUNT(*) FROM cqa_test_cases WHERE is_deleted=0${projectClause}`, params).catch(()=>0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_test_plans WHERE coalesce(is_archived,0)=0${projectClause}`, params).catch(()=>0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_runs WHERE status<>'Closed'${projectClause}`, params).catch(()=>0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_defects WHERE status NOT IN ('Closed','Cancelled')${projectClause}`, params).catch(()=>0),
    db.all('main', `SELECT status,COUNT(*) AS total FROM cqa_run_cases WHERE 1=1${projectClause} GROUP BY status ORDER BY total DESC`, params).catch(()=>[])
  ]);
  return [
    `QA Center: ${cases} caso(s), ${plans} plano(s) ativo(s), ${runs} run(s) aberto(s), ${defects} defeito(s) aberto(s).`,
    `QA Center status de execucao: ${iaListTop(runStatus, 'status', 'total', 6)}.`
  ].join('\n');
}
async function iaOperationalContext(user, projectId=0) {
  const parts = await Promise.all([
    iaKnowledgeSummary(),
    iaGlpiSummary(),
    iaPipelineSummary(),
    iaPortfolioSummary(),
    iaWorkSummary(projectId),
    iaQaCenterSummary(projectId)
  ]);
  return [iaModuleMapSummary(), '', ...parts].join('\n');
}
async function iaPlatformSummary(user, projectId=0) {
  await ensureWorkSchema(db).catch(()=>{});
  const selectedProject = Number(projectId || 0)
    ? await db.get('main', 'SELECT id,name,project_key,description FROM cqa_projects WHERE id=? AND is_active=1', [Number(projectId)]).catch(()=>null)
    : null;
  const [planner, portfolioOpen, qaExec, cases, runs, activeProjects, defectsOpen, users, logs] = await Promise.all([
    db.scalar('main','SELECT COUNT(*) FROM planner_portfolio').catch(()=>0),
    db.scalar('main',"SELECT COUNT(*) FROM planner_portfolio WHERE lower(coalesce(Status,'')) NOT LIKE '%conclu%' AND lower(coalesce(Status,'')) NOT LIKE '%cancel%'").catch(()=>0),
    db.scalar('main','SELECT COUNT(*) FROM qa_execucoes').catch(()=>0),
    db.scalar('main','SELECT COUNT(*) FROM cqa_test_cases WHERE is_deleted=0').catch(()=>0),
    db.scalar('main',"SELECT COUNT(*) FROM cqa_runs WHERE status<>'Closed'").catch(()=>0),
    db.scalar('main','SELECT COUNT(*) FROM cqa_projects WHERE is_active=1').catch(()=>0),
    db.scalar('main',"SELECT COUNT(*) FROM cqa_defects WHERE status NOT IN ('Closed','Cancelled')").catch(()=>0),
    db.scalar('main','SELECT COUNT(*) FROM users WHERE is_active=1').catch(()=>0),
    db.scalar('main','SELECT COUNT(*) FROM logs').catch(()=>0)
  ]);
  const lines = [
    'Central QA Node.',
    `Usuario: ${user && user.username || 'local'} (${user && user.role || 'sem perfil'}).`,
    `Planner/portfolio: ${planner} demanda(s), ${portfolioOpen} aberta(s).`,
    `Central QA: ${activeProjects} projeto(s) ativo(s), ${cases} caso(s), ${runs} run(s) aberta(s), ${defectsOpen} defeito(s) aberto(s).`,
    `Pipeline QA legado: ${qaExec} execucao(oes).`,
    `Usuarios ativos: ${users}. Logs registrados: ${logs}.`
  ];
  if (selectedProject) {
    const [workTotal, workBacklog, workBlocked, projectCases, projectRuns, untested, risks, projectDefects, releases] = await Promise.all([
      db.scalar('main', 'SELECT COUNT(*) FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0', [selectedProject.id]).catch(()=>0),
      db.scalar('main', "SELECT COUNT(*) FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0 AND lower(coalesce(status,'')) LIKE '%backlog%'", [selectedProject.id]).catch(()=>0),
      db.scalar('main', "SELECT COUNT(*) FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0 AND lower(coalesce(status,'')) LIKE '%bloq%'", [selectedProject.id]).catch(()=>0),
      db.scalar('main', 'SELECT COUNT(*) FROM cqa_test_cases WHERE project_id=? AND is_deleted=0', [selectedProject.id]).catch(()=>0),
      db.scalar('main', "SELECT COUNT(*) FROM cqa_runs WHERE project_id=? AND status<>'Closed'", [selectedProject.id]).catch(()=>0),
      db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE project_id=? AND status='Untested'", [selectedProject.id]).catch(()=>0),
      db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE project_id=? AND status IN ('Failed','Blocked','Retest')", [selectedProject.id]).catch(()=>0),
      db.scalar('main', "SELECT COUNT(*) FROM cqa_defects WHERE project_id=? AND status NOT IN ('Closed','Cancelled')", [selectedProject.id]).catch(()=>0),
      db.all('main', `SELECT m.name,m.due_on,m.is_completed,COUNT(DISTINCT r.id) AS runs
        FROM cqa_milestones m LEFT JOIN cqa_runs r ON r.milestone_id=m.id
        WHERE m.project_id=? GROUP BY m.id ORDER BY m.is_completed,m.due_on DESC LIMIT 4`, [selectedProject.id]).catch(()=>[])
    ]);
    lines.push(
      '',
      `Projeto ativo: ${selectedProject.project_key ? `${selectedProject.project_key} - ` : ''}${selectedProject.name}.`,
      `Trabalho do projeto: ${workTotal} item(ns), ${workBacklog} no backlog, ${workBlocked} bloqueado(s).`,
      `Qualidade do projeto: ${projectCases} caso(s), ${projectRuns} execucao(oes) aberta(s), ${untested} teste(s) pendente(s), ${risks} risco(s), ${projectDefects} defeito(s) aberto(s).`,
      releases.length ? `Entregas recentes: ${releases.map(item => `${item.name} (${item.is_completed ? 'concluida' : 'aberta'}, ${item.runs || 0} execucao(oes), prazo ${item.due_on || 'nao definido'})`).join('; ')}.` : 'Entregas recentes: nenhuma cadastrada.'
    );
  }
  const operationalContext = await iaOperationalContext(user, projectId).catch(error => `Contexto operacional ampliado indisponivel: ${error.message}`);
  lines.push('', operationalContext);
  return lines.join('\n');
}
function contextMetric(context, pattern, fallback='0') {
  const match = String(context || '').match(pattern);
  return match ? match[1] : fallback;
}
function localQaAssistant(message, context='') {
  const text = String(message || '').trim();
  const currentModule = contextMetric(text, /Modulo atual:\s*([^\n]+)/i, '');
  const moduleKey = H.normalizeText(currentModule);
  const userRequest = contextMetric(text, /Pedido do usuario:\s*([^\n]+)/i, text);
  const requestKey = H.normalizeText(userRequest);
  const intentKey = H.normalizeText([currentModule, userRequest].filter(Boolean).join(' '));
  const explicitKnowledgeIntent = (
    requestKey.includes('manual') || requestKey.includes('manuais') ||
    requestKey.includes('base de conhecimento') || requestKey.includes('conhecimento') ||
    requestKey.includes('procedimento') || requestKey.includes('documentacao') ||
    requestKey.includes('documentação') || requestKey.includes('query') ||
    requestKey.includes('consulta') || requestKey.includes('sql') ||
    moduleKey.includes('base de conhecimento') || moduleKey.includes('suporte')
  );
  const manualMatches = [...String(context || '').matchAll(
    /Manual \d+:\s*([^\n]+)\nCategoria:\s*([^\n]+)\nConteudo:\s*([\s\S]*?)(?:\nCodigo\/consulta principal:\n[\s\S]*?)?\nReferencia:\s*([^\n]+)/g
  )].slice(0, 3);
  const portfolio = contextMetric(context, /Planner\/portfolio:\s*(\d+)/i);
  const portfolioOpen = contextMetric(context, /Planner\/portfolio:\s*\d+\s+demanda\(s\),\s*(\d+)/i);
  const qaImported = contextMetric(context, /Pipeline QA legado:\s*(\d+)/i);
  const cases = contextMetric(context, /Central QA:.*?(\d+)\s+caso/i);
  const runs = contextMetric(context, /Central QA:.*?\d+\s+caso\(s\),\s*(\d+)\s+run/i);
  const defects = contextMetric(context, /Central QA:.*?(\d+)\s+defeito/i);
  const project = contextMetric(context, /Projeto ativo:\s*([^\n.]+)/i, '');
  const snapshot = [
    `Portfólio: ${portfolio} item(ns), ${portfolioOpen} aberto(s).`,
    `QA importado: ${qaImported} resultado(s).`,
    `QA Center: ${cases} caso(s), ${runs} execução(ões) aberta(s), ${defects} defeito(s) aberto(s).`,
    project ? `Projeto em contexto: ${project}.` : ''
  ].filter(Boolean).join('\n');
  const prefix = `Leitura atual da plataforma:\n${snapshot}\n\n`;
  if (moduleKey.includes('dashboard glpi') || requestKey.includes('glpi') || requestKey.includes('chamado') || requestKey.includes('sla')) {
    return prefix + [
      'Triagem recomendada para chamados:',
      '1. Atacar primeiro chamados vencidos ou em risco de SLA.',
      '2. Distribuir itens sem técnico ou concentrados em uma só pessoa.',
      '3. Separar incidentes recorrentes por sistema, módulo e categoria.',
      '4. Comparar a semana/último import com a carteira atual para não confundir histórico com pendência aberta.',
      '5. Transformar recorrências críticas em demanda de projeto e caso de regressão.'
    ].join('\n');
  }
  if (moduleKey.includes('dashboard projetos') || moduleKey.includes('planner projetos') || requestKey.includes('portfolio') || requestKey.includes('projeto') || requestKey.includes('projetos')) {
    return prefix + [
      'Leitura para Projetos:',
      '1. Separar projetos atrasados, sem responsável e em teste sem vínculo QA.',
      '2. Para cada projeto ativo, manter etapa, responsável, prazo, risco e próxima ação.',
      '3. Projetos em teste precisam ter casos/runs ou evidência de validação no QA Center.',
      '4. Se houver falha ou bloqueio, registrar owner e critério claro para destravar.',
      '',
      'Sugestão prática: use o Dashboard Projetos para priorizar atraso/risco e depois abra o QA Center para amarrar casos, execução e evidências.'
    ].join('\n');
  }
  if (moduleKey.includes('indicadores qa') || moduleKey.includes('pipeline') || requestKey.includes('pipeline') || requestKey.includes('test rail') || requestKey.includes('testrail')) {
    return prefix + [
      'Leitura para Automação e Pipeline:',
      '1. Confirme se o CSV importado representa substituição da massa do projeto, não acúmulo histórico.',
      '2. Avalie execução, qualidade, falhas, bloqueios e não executados antes de gerar memorial.',
      '3. Transforme falhas recorrentes em bugs com evidência e caso de regressão.',
      '4. Se o projeto existir no QA Center, vincule a importação aos planos/runs atuais para não perder rastreabilidade.'
    ].join('\n');
  }
  if (moduleKey.includes('ia center') || requestKey.includes('assistente') || /\bia\b/.test(requestKey) || requestKey.includes('inteligencia artificial') || requestKey.includes('inteligência artificial')) {
    return prefix + [
      'Como a IA está operando:',
      '1. O roteador tenta primeiro opções gratuitas sem chave quando disponíveis.',
      '2. Se nenhuma rota externa/local responder, o assistente interno usa os dados da plataforma e a Base de Conhecimento.',
      '3. Para respostas melhores, cite módulo, projeto, erro, chamado, run ou manual desejado.',
      '4. Use o botão IA nas telas para enviar automaticamente o contexto do módulo atual.'
    ].join('\n');
  }
  if (manualMatches.length && explicitKnowledgeIntent) {
    return [
      'Encontrei estas informações na Base de Conhecimento do Suporte:',
      '',
      ...manualMatches.flatMap((match, index) => [
        `${index + 1}. ${match[1]} (${match[2]})`,
        String(match[3]).replace(/\s+/g, ' ').slice(0, 900),
        `Abrir manual: ${match[4]}`,
        ''
      ]),
      'Use o manual completo para conferir imagens, códigos e vídeos antes de executar alterações em produção.'
    ].join('\n');
  }
  if ((intentKey.includes('dashboard') || requestKey.includes('diagnost') || requestKey.includes('decis') || requestKey.includes('prioridade') || requestKey.includes('hoje')) && !moduleKey.includes('dashboard projetos') && !moduleKey.includes('dashboard glpi')) {
    return prefix + [
      'Prioridades recomendadas:',
      '1. Revisar falhas, bloqueios e retestes no Dashboard QA.',
      '2. Conferir projetos em etapa de teste sem evidência QA vinculada.',
      '3. Tratar chamados GLPI em risco de SLA e sem técnico.',
      '4. Manter no Trabalho apenas demandas acionáveis; concluídos ficam disponíveis no filtro.',
      '',
      'Decisão sugerida: não liberar uma entrega com risco QA aberto ou execução incompleta sem registrar a ressalva e o responsável.'
    ].join('\n');
  }
  if (moduleKey.includes('trabalho') || moduleKey.includes('planner qa') || requestKey.includes('trabalho') || requestKey.includes('backlog') || requestKey.includes('sprint') || requestKey.includes('demanda')) {
    return prefix + [
      'Organização sugerida para o Trabalho:',
      '- Backlog: itens ainda não priorizados.',
      '- Em execução: demandas com responsável e próximo passo.',
      '- Bugs: defeitos que exigem correção e regressão.',
      '- Bloqueados: sempre registrar motivo, responsável e data de revisão.',
      '- Concluídos: manter fora da visão inicial para não esconder o trabalho pendente.',
      '',
      'Para cada item aberto, defina responsável, prioridade, prazo e vínculo com entrega ou evidência de teste.'
    ].join('\n');
  }
  if (moduleKey.includes('qa center') || requestKey.includes('caso') || requestKey.includes('test rail') || requestKey.includes('testrail') || requestKey.includes('qmeter')) {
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
  if (requestKey.includes('bug') || requestKey.includes('erro') || requestKey.includes('falha')) {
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
  if (requestKey.includes('regress')) {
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
  if (requestKey.includes('memorial') || requestKey.includes('relatorio') || requestKey.includes('relatório') || requestKey.includes('status')) {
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
    `Pedido recebido: ${text || 'sem descrição detalhada'}.`,
    '',
    'Para uma resposta específica, informe o fluxo, requisito, bug, projeto ou tela. Posso devolver em um destes formatos:',
    '',
    '- Casos de teste no padrao TestRail',
    '- Plano de regressao por risco',
    '- Analise de bug com severidade/prioridade/evidencias',
    '- Memorial de testes para aceite',
    '- Checklist rapido para homologacao'
  ].join('\n');
}
function iaAutoCandidates(cfg) {
  const out = [];
  const base = String(cfg.api_base || cfg.endpoint || '').trim();
  if (base) out.push('openai_compatible');
  out.push('pollinations', 'ollama', 'lmstudio');
  for (const provider of ['openrouter','gemini','groq','openai','together','deepinfra','huggingface']) {
    if (iaApiKey(cfg, provider)) out.push(provider);
  }
  out.push('local');
  return [...new Set(out)];
}
function compactMessagesForProvider(provider, messages=[]) {
  if (provider !== 'pollinations') return messages;
  const system = messages.find(item => item.role === 'system');
  const tail = messages.filter(item => item.role !== 'system').slice(-5);
  const compact = [];
  if (system) {
    compact.push({
      role:'system',
      content:trimForIa(system.content, 5200)
    });
  }
  for (const item of tail) {
    compact.push({
      role:item.role,
      content:trimForIa(item.content, item.role === 'user' ? 3200 : 1200)
    });
  }
  return compact;
}
async function callSingleIaProvider(provider, cfg, messages) {
  const model = iaProviderModel(provider, cfg);
  const temperature = Number(cfg.temp ?? 0.35);
  const maxTokens = Number(cfg.max_tokens || 2000);
  const providerMessages = compactMessagesForProvider(provider, messages);
  if (provider === 'local' || provider === 'fallback') return { text:localQaAssistant((messages[messages.length-1]||{}).content || '', (messages[0]||{}).content || ''), provider:'local', model:'local-qa', local_fallback:true };
  if (provider === 'ollama') {
    const base = iaProviderBase(provider, cfg).replace(/\/+$/,'');
    const data = await postJson(`${base}/api/chat`, { model, messages:providerMessages, stream:false, options:{ temperature } }, {}, 7000);
    return { text:(data.message && data.message.content) || data.response || '', provider:'ollama', model };
  }
  if (provider === 'gemini') {
    const key = iaApiKey(cfg, provider);
    if (!key) throw new Error('API key obrigatoria para Gemini');
    const prompt = providerMessages.map(m=>`${m.role}: ${m.content}`).join('\n\n');
    const data = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || 'gemini-1.5-flash')}:generateContent?key=${encodeURIComponent(key)}`, { contents:[{ parts:[{ text:prompt }] }], generationConfig:{ temperature, maxOutputTokens:maxTokens } });
    return { text:(((data.candidates||[])[0]||{}).content||{}).parts?.map(p=>p.text).join('\n') || '', provider:'gemini', model };
  }
  if (provider === 'huggingface') {
    const key = iaApiKey(cfg, provider);
    if (!key) throw new Error('API key obrigatoria para HuggingFace');
    const prompt = providerMessages.map(m=>`${m.role}: ${m.content}`).join('\n\n');
    const data = await postJson(`https://api-inference.huggingface.co/models/${encodeURIComponent(model)}`, { inputs:prompt, parameters:{ temperature, max_new_tokens:maxTokens } }, { Authorization:`Bearer ${key}` }, 60000);
    const first = Array.isArray(data) ? data[0] : data;
    return { text:first.generated_text || first.summary_text || JSON.stringify(data).slice(0,2000), provider:'huggingface', model };
  }
  const normalizedProvider = provider === 'lmstudio' ? 'openai_compatible' : provider;
  const base = iaProviderBase(provider, cfg);
  const url = provider === 'pollinations' ? `${String(base).replace(/\/+$/,'')}/openai` : chatCompletionsUrl(base);
  const key = iaApiKey(cfg, provider);
  if (!url) throw new Error(`Endpoint obrigatorio para ${provider}`);
  if (iaProviderRequiresKey(provider, cfg) && !key) throw new Error(`API key obrigatoria para ${cfg.provider || provider}`);
  const headers = key ? { Authorization:`Bearer ${key}` } : {};
  if (normalizedProvider === 'openrouter') {
    headers['HTTP-Referer'] = 'http://localhost';
    headers['X-Title'] = 'Central QA';
  }
  const timeout = provider === 'pollinations' ? 30000 : provider === 'lmstudio' ? 8000 : 45000;
  const data = await postJson(url, { model, messages:providerMessages, temperature, max_tokens:maxTokens, stream:false }, headers, timeout);
  const answer = (((data.choices||[])[0]||{}).message||{}).content || ((data.choices||[])[0]||{}).text || data.output || '';
  return { text:answer, provider, model };
}
async function callIaProvider(cfg, messages) {
  const provider = iaProviderKey(cfg);
  if (provider !== 'auto') {
    try {
      const result = await callSingleIaProvider(provider, cfg, messages);
      markIaProviderSuccess(provider);
      return Object.assign({ attempts:[{provider, ok:true}] }, result);
    } catch(e) {
      markIaProviderFailure(provider, e);
      throw e;
    }
  }
  const errors = [];
  const attempts = [];
  for (const candidate of iaAutoCandidates(cfg)) {
    const cooldown = candidate === 'local' ? 0 : iaProviderCooldownSeconds(candidate);
    if (cooldown > 0) {
      errors.push(`${candidate}: pulado por cooldown (${cooldown}s)`);
      attempts.push({ provider:candidate, ok:false, skipped:true, cooldown_seconds:cooldown, error:'cooldown' });
      continue;
    }
    try {
      const candidateCfg = Object.assign({}, cfg, { provider:candidate, _configured_provider:provider, _auto_router:true });
      if (provider === 'auto' && candidate !== 'openai_compatible' && candidate !== iaOptionalProviderKey(cfg.credential_provider)) candidateCfg.api_base = '';
      if (candidate === 'openai_compatible') candidateCfg._auto_router = false;
      const result = await callSingleIaProvider(candidate, candidateCfg, messages);
      if (result && result.text) {
        markIaProviderSuccess(candidate);
        attempts.push({ provider:candidate, ok:true });
        return Object.assign({ router:'auto', attempts, fallback_reason:candidate === 'local' ? errors.join(' | ') : '' }, result);
      }
      errors.push(`${candidate}: resposta vazia`);
      attempts.push({ provider:candidate, ok:false, error:'resposta vazia' });
      markIaProviderFailure(candidate, 'resposta vazia');
    } catch(e) {
      markIaProviderFailure(candidate, e);
      errors.push(`${candidate}: ${e.message}`);
      attempts.push({ provider:candidate, ok:false, error:e.message });
    }
  }
  throw new Error(errors.join(' | ') || 'nenhum provider disponivel');
}
async function probeIaProvider(provider, cfg) {
  const key = iaProviderKey({ provider });
  try {
    if (key === 'auto') return { provider:key, ok:true, status:'router', detail:'Auto ativo.' };
    if (key === 'local') {
      markIaProviderSuccess(key);
      return { provider:key, ok:true, status:'ready', detail:'Fallback local pronto.' };
    }
    const cooldown = iaProviderCooldownSeconds(key);
    if (cooldown > 0) return { provider:key, ok:false, status:'cooldown', detail:`Pulado por ${cooldown}s apos falha recente.`, cooldown_seconds:cooldown };
    if (key === 'ollama') {
      const base = iaProviderBase(key, Object.assign({}, cfg, { provider:key, _configured_provider:iaProviderKey(cfg), _auto_router:iaProviderKey(cfg)==='auto' })).replace(/\/+$/,'');
      await quickGet(`${base}/api/tags`, {}, 1600);
      markIaProviderSuccess(key);
      return { provider:key, ok:true, status:'ready', detail:'Ollama respondeu.' };
    }
    if (key === 'lmstudio') {
      const base = iaProviderBase(key, Object.assign({}, cfg, { provider:key, _configured_provider:iaProviderKey(cfg), _auto_router:iaProviderKey(cfg)==='auto' }));
      await quickGet(modelsUrlForOpenAiCompatible(base), {}, 1600);
      markIaProviderSuccess(key);
      return { provider:key, ok:true, status:'ready', detail:'LM Studio respondeu.' };
    }
    if (key === 'openai_compatible') {
      const base = iaProviderBase(key, cfg);
      if (!base) return { provider:key, ok:false, status:'not_configured', detail:'Endpoint customizado vazio.' };
      await quickGet(modelsUrlForOpenAiCompatible(base), iaApiKey(cfg, key) ? {Authorization:`Bearer ${iaApiKey(cfg, key)}`} : {}, 1800);
      markIaProviderSuccess(key);
      return { provider:key, ok:true, status:'ready', detail:'Endpoint compativel respondeu.' };
    }
    if (key === 'pollinations') {
      await postJson(`${String(iaProviderBase(key, cfg)).replace(/\/+$/,'')}/openai`, {
        model:iaProviderModel(key, cfg),
        messages:[{role:'user',content:'Responda somente: ok'}],
        temperature:0,
        max_tokens:12,
        stream:false
      }, {}, 5000);
      markIaProviderSuccess(key);
      return { provider:key, ok:true, status:'ready', detail:'Pollinations respondeu.' };
    }
    if (iaProviderRequiresKey(key, cfg) && !iaApiKey(cfg, key)) {
      return { provider:key, ok:false, status:'missing_key', detail:'Sem chave configurada; Auto pula este provider.' };
    }
    return { provider:key, ok:true, status:'configured', detail:'Provider com chave configurada; resposta validada no uso.' };
  } catch(e) {
    markIaProviderFailure(key, e);
    return { provider:key, ok:false, status:'unavailable', detail:e.message || 'Indisponivel' };
  }
}
async function autoDiagnoseIa(cfg) {
  const candidates = iaAutoCandidates(cfg);
  const results = [];
  for (const provider of candidates) results.push(await probeIaProvider(provider, cfg));
  return results;
}
async function generateIaReply({ chat_id, message, user, project_id=0, overrides={}, extra_context='' }) {
  const cfg = await readIaConfig(overrides);
  const context = await iaPlatformSummary(user, project_id);
  const manuals = await knowledgeContext(message, 4).catch(() => '');
  const system = `${cfg.system_prompt || ''}\n\n${context}\n\n${manuals ? `Base de Conhecimento do Suporte:\n${manuals}` : ''}\n\n${extra_context || ''}`.trim();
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
    return { text:localQaAssistant(message, manuals ? `${context}\n\n${manuals}` : context), provider:'local', model:'local-qa', local_fallback:true, error:e.message, fallback_reason:e.message, attempts:[] };
  }
}
function trimForIa(value, max=4500) {
  return String(value || '').replace(/\s+/g,' ').trim().slice(0, max);
}
function buildModuleIaPrompt(body={}) {
  const moduleName = trimForIa(body.module || body.modulo || 'Central QA', 120);
  const action = trimForIa(body.action || 'assistir', 120);
  const currentUrl = trimForIa(body.current_url || body.url || '', 220);
  const projectName = trimForIa(body.project_name || body.projeto || '', 220);
  const prompt = trimForIa(body.prompt || body.message || 'Analise a tela atual e indique proximos passos.', 2200);
  const smartContext = trimForIa(body.smart_context || body.insights || '', 2500);
  const page = trimForIa(body.page_text || body.context || '', 5000);
  return [
    `Modulo atual: ${moduleName}`,
    currentUrl ? `URL atual: ${currentUrl}` : '',
    projectName ? `Projeto/titulo detectado: ${projectName}` : '',
    `Acao solicitada: ${action}`,
    '',
    `Pedido do usuario: ${prompt}`,
    '',
    smartContext ? `Contexto inteligente calculado pela plataforma:\n${smartContext}` : '',
    '',
    page ? `Texto visivel/resumo da tela:\n${page}` : 'Texto da tela nao enviado.',
    '',
    'Responda em portugues do Brasil, de forma objetiva e pratica.',
    'Quando fizer sentido, organize em: leitura do cenario, riscos, proximas acoes e sugestoes de QA.',
    'Se a tela indicar cadastro, execucao, relatorio, usuario ou configuracao, recomende a acao correta dentro da Central QA.',
    'Use os dados do contexto da plataforma e nao invente numeros. Quando citar suporte, indique buscar/abrir o manual correspondente na Base de Conhecimento.',
    'Quando a resposta for de projeto ou QA, indique o modulo de destino: Dashboard, Trabalho, QA Center, Pipeline, GLPI, Relatorios ou Base de Conhecimento.'
  ].filter(Boolean).join('\n');
}
function modulePromptCatalog() {
  return {
    Dashboard:[
      {id:'resumo',label:'Resumo executivo',prompt:'Leia o cockpit atual como gestor de qualidade e devolva status, risco principal, decisao e proximas acoes.'},
      {id:'riscos',label:'Riscos do dia',prompt:'Liste os principais riscos do dia com impacto, urgencia, evidencia necessaria e responsavel sugerido.'},
      {id:'prioridades',label:'Prioridades',prompt:'Monte uma lista priorizada do que precisa de atencao agora, separando P0, P1 e P2.'}
    ],
    'Dashboard QA':[
      {id:'qa_status',label:'Saude QA',prompt:'Leia os indicadores QA da tela e entregue execucao, qualidade, riscos, falhas, bloqueios e decisao sugerida.'},
      {id:'qa_risco',label:'Risco por modulo',prompt:'Aponte os modulos de maior risco e diga que evidencias ou retestes preciso priorizar.'},
      {id:'qa_acao',label:'Plano de acao',prompt:'Monte um plano P0/P1/P2 para corrigir falhas, destravar bloqueios e concluir nao executados.'}
    ],
    'Dashboard Projetos':[
      {id:'projetos_status',label:'Status executivo',prompt:'Transforme o portfolio atual em um status executivo para lideranca: saude, atrasos, responsaveis e decisao.'},
      {id:'projetos_risco',label:'Riscos do portfolio',prompt:'Identifique projetos atrasados, sem responsavel, em teste sem QA e com risco de entrega.'},
      {id:'projetos_qa',label:'Amarrar QA',prompt:'Mostre quais projetos precisam de plano, casos, run ou evidencia no QA Center antes de liberar.'}
    ],
    'Dashboard GLPI':[
      {id:'glpi_carteira',label:'Carteira GLPI',prompt:'Leia a carteira GLPI atual e diga o que atacar primeiro por SLA, tecnico, categoria e recorrencia.'},
      {id:'glpi_semana',label:'Semana GLPI',prompt:'Compare o periodo/semana visivel e gere leitura de volume, finalizados, abertos atuais e gargalos.'},
      {id:'glpi_recorrencia',label:'Recorrencias',prompt:'Aponte categorias/modulos recorrentes e diga quando virar demanda de projeto ou caso de regressao.'}
    ],
    'QA Center':[
      {id:'diagnostico',label:'Diagnostico QA',prompt:'Atue como QA Lead senior. Use a saude do projeto, a tela atual e os dados visiveis para diagnosticar maturidade, riscos e proxima acao.'},
      {id:'decisao',label:'Decisao de aceite',prompt:'Com base nos dados atuais, diga se a entrega deve ser liberada, liberada com ressalvas, bloqueada ou exigir nova rodada. Justifique objetivamente.'},
      {id:'run',label:'Roteiro por risco',prompt:'Monte um roteiro de execucao priorizado por risco: smoke, regressao critica, validacao negativa, evidencias e criterios de saida.'},
      {id:'defeitos',label:'Triagem de falhas',prompt:'Analise falhas/defeitos da tela atual e sugira severidade, prioridade, evidencia minima, owner e proximo passo.'},
      {id:'milestone',label:'Plano por entrega',prompt:'Explique como organizar milestone, test plan e test runs para a entrega atual sem misturar estrategia com execucao.'}
    ],
    'Planner Projetos':[
      {id:'status',label:'Status do projeto',prompt:'Transforme os dados da tela em um status report curto para lideranca.'},
      {id:'bloqueios',label:'Bloqueios',prompt:'Identifique bloqueios, riscos e dependencias do projeto atual.'}
    ],
    'Planner QA':[
      {id:'kanban',label:'Organizar kanban',prompt:'Analise o kanban e sugira reorganizacao por prioridade e risco.'},
      {id:'mensagem',label:'Mensagem Teams',prompt:'Crie uma mensagem objetiva para Teams explicando o que precisa ser feito.'}
    ],
    'Indicadores QA':[
      {id:'pipeline_saude',label:'Saude do CSV',prompt:'Analise a massa importada do TestRail/CSV e diga qualidade, execucao, falhas, bloqueios e proximas acoes.'},
      {id:'pipeline_casos',label:'Gerar casos',prompt:'A partir da tela atual, sugira casos de teste complementares para cobrir os riscos que a importacao mostrou.'},
      {id:'pipeline_memorial',label:'Memorial rapido',prompt:'Gere um resumo para memorial de testes com numeros, riscos, evidencias pendentes e recomendacao de aceite.'}
    ],
    'Base de Conhecimento':[
      {id:'kb_achar',label:'Achar manual',prompt:'Use a Base de Conhecimento para localizar o procedimento mais provavel e explique quando usar cada material encontrado.'},
      {id:'kb_resumir',label:'Resumir manual',prompt:'Resuma o manual aberto em objetivo, passos, cuidados, riscos e quando escalar.'},
      {id:'kb_query',label:'Explicar query',prompt:'Se o item for uma query/intervencao, explique objetivo, tabelas, risco, parametros e cuidados antes de executar.'}
    ],
    'IA Center':[
      {id:'ia_rota',label:'Diagnosticar IA',prompt:'Explique qual rota de IA esta ativa, quais opcoes gratuitas/locais existem e como melhorar a resposta sem chave API.'},
      {id:'ia_prompt',label:'Melhorar prompt',prompt:'Reescreva meu pedido para a assistente usar melhor os dados da plataforma e a Base de Conhecimento.'}
    ],
    Relatorios:[
      {id:'memorial',label:'Memorial',prompt:'Monte um memorial executivo com escopo, status, evidencias, riscos e recomendacao.'},
      {id:'csv',label:'Resumo exportavel',prompt:'Resuma os dados para exportacao executiva em topicos claros.'}
    ],
    ROI:[
      {id:'roi_leitura',label:'Leitura ROI',prompt:'Interprete os dados de ROI/custo de qualidade e diga onde o ganho esperado justifica priorizacao.'},
      {id:'roi_argumento',label:'Argumento executivo',prompt:'Crie uma justificativa executiva curta para investir na correcao/teste com base em risco e economia.'}
    ],
    Alocacao:[
      {id:'alocacao_capacidade',label:'Capacidade',prompt:'Analise a alocacao visivel e sugira redistribuicao por capacidade, urgencia e risco.'},
      {id:'alocacao_gargalo',label:'Gargalos',prompt:'Identifique gargalos de pessoas/responsaveis e proponha proxima acao objetiva.'}
    ],
    Suporte:[
      {id:'logs',label:'Analisar logs',prompt:'Analise os logs ou erros visiveis e sugira causa provavel, impacto e correcao.'},
      {id:'acesso',label:'Acesso/permissao',prompt:'Ajude a diagnosticar acesso, perfil e permissao para o usuario ou modulo atual.'}
    ]
  };
}
const IA_CONFIG_FIELDS = ['provider','model','temp','max_tokens','api_base','endpoint','api_key','hf_key','openrouter_key','gemini_key','groq_key','system_prompt','fallback_provider','fallback_model','credential_provider'];
function safeIaConfigPayload(body={}) {
  const payload = {};
  for (const field of IA_CONFIG_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field)) payload[field] = body[field];
  }
  if (payload.provider !== undefined) {
    payload.provider = iaProviderKey({ provider:payload.provider });
    if (!IA_PROVIDER_CATALOG.some(item => item.key === payload.provider)) delete payload.provider;
  }
  if (payload.model !== undefined) payload.model = String(payload.model || '').trim().slice(0, 160);
  if (payload.api_base !== undefined) payload.api_base = String(payload.api_base || '').trim().slice(0, 500);
  if (payload.endpoint !== undefined) payload.endpoint = String(payload.endpoint || '').trim().slice(0, 500);
  if (payload.api_key !== undefined && !String(payload.api_key || '').trim()) delete payload.api_key;
  if (payload.hf_key !== undefined && !String(payload.hf_key || '').trim()) delete payload.hf_key;
  for (const field of ['openrouter_key','gemini_key','groq_key']) {
    if (payload[field] !== undefined && !String(payload[field] || '').trim()) delete payload[field];
  }
  if (payload.temp !== undefined) payload.temp = Math.max(0, Math.min(2, Number(payload.temp) || 0));
  if (payload.max_tokens !== undefined) payload.max_tokens = Math.max(64, Math.min(16000, Number(payload.max_tokens) || 2000));
  if (payload.system_prompt !== undefined) payload.system_prompt = String(payload.system_prompt || '').trim().slice(0, 12000);
  return payload;
}
function publicIaConfig(config={}) {
  const cfg = Object.assign({}, config || {});
  const hasSavedKey = !!String(cfg.api_key || cfg.hf_key || cfg.chave_api || cfg.openrouter_key || cfg.gemini_key || cfg.groq_key || '').trim();
  cfg.has_openrouter_key = !!String(cfg.openrouter_key || '').trim();
  cfg.has_gemini_key = !!String(cfg.gemini_key || '').trim();
  cfg.has_groq_key = !!String(cfg.groq_key || '').trim();
  delete cfg.api_key;
  delete cfg.hf_key;
  delete cfg.chave_api;
  delete cfg.openrouter_key;
  delete cfg.gemini_key;
  delete cfg.groq_key;
  return Object.assign(cfg, { has_api_key:hasSavedKey || iaHasAnyApiKey(config || {}) });
}
app.get('/api/config/get', requireLogin, async (req,res)=>{ const c=await readIaConfig(); res.json(publicIaConfig(c)); });
app.post('/api/config/save', requirePermission('config'), async (req,res)=>{
  await ensureIaConfigSchema();
  const payload=safeIaConfigPayload(req.body||{});
  if (payload.api_key && payload.provider && !['auto','local','ollama','lmstudio','pollinations'].includes(payload.provider)) payload.credential_provider=payload.provider;
  const c=await db.get('ia','SELECT id FROM config ORDER BY id LIMIT 1').catch(()=>null);
  if(c) await db.updateById('ia','config',c.id,payload);
  else await db.insert('ia','config',Object.assign({id:1},payload));
  ok(res,{config:publicIaConfig(await readIaConfig())});
});
app.post('/api/config/test', requirePermission('config'), async (req,res)=>{
  const result = await generateIaReply({ message:req.body.prompt || 'Responda somente: conexao ok', user:req.user, project_id:req.body.project_id, overrides:req.body || {} });
  const requested = iaProviderKey(req.body || {});
  const failedRequestedProvider = !['auto','local','fallback'].includes(requested) && result.local_fallback;
  res.status(failedRequestedProvider ? 502 : 200).json({ok:!failedRequestedProvider, preview:String(result.text || '').slice(0,220), provider:result.provider, model:result.model, local_fallback:!!result.local_fallback, error:failedRequestedProvider ? (result.error || `O provedor ${requested} nao respondeu.`) : null});
});
app.get('/api/ia/providers', requirePermission('ia_center'), async (req,res)=>{
  const cfg = await readIaConfig();
  res.json({
    ok:true,
    configured_provider:iaProviderKey(cfg),
    model:iaProviderModel(iaProviderKey(cfg), cfg),
    api_base:cfg.api_base || cfg.endpoint || '',
    has_api_key:iaHasAnyApiKey(cfg),
    providers:iaProviderRows(cfg)
  });
});
app.post('/api/ia/auto-configure', requirePermission('config'), async (req,res)=>{
  const payload = {
    provider:'auto',
    model:'openai',
    temp:0.35,
    max_tokens:2000,
    fallback_provider:'local',
    fallback_model:'centralqa-local'
  };
  const current = await db.get('ia','SELECT id FROM config ORDER BY id LIMIT 1').catch(()=>null);
  if (current) await db.updateById('ia','config',current.id,payload);
  else await db.insert('ia','config',Object.assign({id:1},payload));
  res.json({ok:true, config:payload, providers:iaProviderRows(payload)});
});
app.get('/api/ia/auto-diagnose', requirePermission('ia_center'), async (req,res)=>{
  const cfg = await readIaConfig();
  const results = await autoDiagnoseIa(cfg);
  res.json({ok:true, configured_provider:iaProviderKey(cfg), auto_order:iaAutoCandidates(cfg), results, providers:iaProviderRows(cfg)});
});
app.get('/api/config', requireLogin, async (req,res)=>res.json(await db.get('main','SELECT * FROM config ORDER BY id LIMIT 1').catch(()=>({}))));

// IA Center local storage
app.post('/api/ia/chats/create', requirePermission('ia_center'), async (req,res)=>{ const r=await db.insert('ia','chats',{title:(req.body&&req.body.title)||'Nova conversa',created_at:H.now()}); ok(res,{chat_id:r.lastID,id:r.lastID}); });
app.get('/api/ia/chats', requirePermission('ia_center'), async (req,res)=>rows(res,await db.all('ia','SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.chat_id=c.id) message_count FROM chats c ORDER BY c.id DESC')));
app.post('/api/ia/chats/rename', requirePermission('ia_center'), async (req,res)=>{ await db.run('ia','UPDATE chats SET title=? WHERE id=?',[req.body.title,req.body.id]); ok(res); });
app.post('/api/ia/chats/delete', requirePermission('ia_center'), async (req,res)=>{
  const id = Number(req.body && req.body.id || 0);
  if (!id) return res.status(400).json({ok:false,error:'Chat inválido.'});
  await db.run('ia','DELETE FROM messages WHERE chat_id=?',[id]);
  await db.run('ia','DELETE FROM anexos WHERE chat_id=?',[id]);
  const r = await db.run('ia','DELETE FROM chats WHERE id=?',[id]);
  ok(res,{deleted:r.changes});
});
app.post('/api/ia/chats/delete_empty', requirePermission('ia_center'), async (req,res)=>{
  await db.run('ia','DELETE FROM anexos WHERE chat_id IN (SELECT id FROM chats WHERE id NOT IN (SELECT DISTINCT chat_id FROM messages))');
  const r=await db.run('ia','DELETE FROM chats WHERE id NOT IN (SELECT DISTINCT chat_id FROM messages)');
  ok(res,{deleted:r.changes});
});
app.post('/api/ia/chats/delete_all', requirePermission('ia_center'), async (req,res)=>{
  const c=await db.scalar('ia','SELECT COUNT(*) FROM chats');
  await db.run('ia','DELETE FROM messages');
  await db.run('ia','DELETE FROM anexos');
  await db.run('ia','DELETE FROM chats');
  ok(res,{deleted_chats:c});
});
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
  const result=await generateIaReply({chat_id,message,user:req.user,project_id:req.body.project_id});
  const reply=result.text;
  await db.insert('ia','messages',{chat_id,role:'assistant',text:reply,created_at:H.now()});
  ok(res,{chat_id,reply,response:reply,provider:result.provider,model:`${result.provider || 'local'} · ${result.model || 'local-qa'}`,local_fallback:!!result.local_fallback,error:result.error||null,fallback_reason:result.fallback_reason||'',attempts:result.attempts||[]});
});
app.post('/api/ia/chat', requirePermission('ia_center'), async (req,res)=>res.redirect(307,'/api/ia/send'));
app.get('/api/ia/prompts', requirePermission('ia_center'), async (req,res)=>rows(res,await db.all('ia','SELECT * FROM prompts ORDER BY id DESC').catch(()=>[])));
app.post('/api/ia/prompts/salvar', requirePermission('ia_center'), async (req,res)=>{ const r=await db.insert('ia','prompts',{titulo:req.body.titulo,categoria:req.body.categoria,conteudo:req.body.conteudo,created_at:H.now()}); ok(res,{id:r.lastID}); });
app.post('/api/ia/upload', requirePermission('ia_center'), upload.single('file'), async (req,res)=>{ if(!req.file) return res.status(400).json({error:'Arquivo obrigatório'}); const r=await db.insert('ia','anexos',{chat_id:req.body.chat_id,filename:req.file.originalname,mime:req.file.mimetype,content_base64:req.file.buffer.toString('base64'),created_at:H.now(),size:req.file.size}); ok(res,{id:r.lastID}); });
app.get('/api/ia/anexos/:chat_id', requirePermission('ia_center'), async (req,res)=>rows(res,await db.all('ia','SELECT id,chat_id,filename,mime,created_at,size FROM anexos WHERE chat_id=? ORDER BY id DESC',[req.params.chat_id])));
app.get('/api/ia/download/:id', requirePermission('ia_center'), async (req,res)=>{ const a=await db.get('ia','SELECT * FROM anexos WHERE id=?',[req.params.id]); if(!a) return res.status(404).end(); res.setHeader('content-type',a.mime||'application/octet-stream'); res.setHeader('content-disposition',`attachment; filename="${encodeURIComponent(a.filename)}"`); res.end(Buffer.from(a.content_base64||'', 'base64')); });
app.get('/api/ia/exportar/:chat_id', requirePermission('ia_center'), async (req,res)=>{ const msgs=await db.all('ia','SELECT role,text,created_at FROM messages WHERE chat_id=? ORDER BY id',[req.params.chat_id]); res.setHeader('content-type','text/plain; charset=utf-8'); res.setHeader('content-disposition',`attachment; filename=chat_${req.params.chat_id}.txt`); res.end(msgs.map(m=>`[${m.created_at}] ${m.role}:\n${m.text}\n`).join('\n')); });
app.get('/api/ia/platform-context', requirePermission('ia_center'), async (req,res)=>res.json({ok:true, context:await iaPlatformSummary(req.user, req.query.project_id)}));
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
app.post('/api/ia/modulo', requirePermission('ia_center'), async (req,res)=>{
  const body = req.body || {};
  const overrides = {};
  if (body.provider) overrides.provider = body.provider;
  if (body.model) overrides.model = body.model;
  if (body.api_base) overrides.api_base = body.api_base;
  if (body.api_key) overrides.api_key = body.api_key;
  const result = await generateIaReply({
    message:buildModuleIaPrompt(body),
    user:req.user,
    project_id:body.project_id,
    overrides,
    extra_context:'Esta resposta sera exibida no painel flutuante de IA do modulo. Seja direto e acionavel.'
  });
  res.json({ok:true,reply:result.text,response:result.text,provider:result.provider,model:result.model,local_fallback:!!result.local_fallback,error:result.error||null,fallback_reason:result.fallback_reason||'',attempts:result.attempts||[]});
});
app.get('/api/v16/ia/provider_status', requirePermission('ia_center'), async (req,res)=>{
  const c=await readIaConfig();
  res.json({ok:true,configured_provider:iaProviderKey(c),model:iaProviderModel(iaProviderKey(c), c),has_api_key:iaHasAnyApiKey(c),api_base:c.api_base||'',providers:iaProviderRows(c),auto_order:iaAutoCandidates(c)});
});
app.get('/api/v8/ia/prompts', requireLogin, (req,res)=>res.json({prompts:modulePromptCatalog()}));
app.get('/api/v9/ia/prompts', requireLogin, (req,res)=>res.json({prompts:modulePromptCatalog()}));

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
  res.json({ok:true,summary:{projects,plans,cases,runs},maturity:{score,level:score>=80?'Operacional':'Em implantacao'},risks,recommendations:['Habilite apenas os projetos usados pelo QA Center.','Crie planos por release, sprint ou regressao.','Gere runs a partir dos planos e registre evidencias nas falhas/bloqueios.']});
});
app.get('/api/v10/platform/readiness', requireLogin, async (req,res)=>{
  const checks=[
    {area:'Servidor',item:'Node Express',ok:true,detalhe:`Rodando em Node ${process.version}`},
    {area:'Banco',item:'SQLite principal',ok:fs.existsSync(db.paths.main),detalhe:db.paths.main},
    {area:'Banco',item:'IA Center',ok:fs.existsSync(db.paths.ia),detalhe:db.paths.ia},
    {area:'Banco',item:'QA Center',ok:await db.tableExists('main','qa_cases'),detalhe:'Tabelas nativas de gestao de testes'}
  ];
  const score=Math.round((checks.filter(c=>c.ok).length/checks.length)*100);
  res.json({ok:true,score,status:score===100?'Pronto':'Atenção',generated_at:H.now(),checks,critical_failures:checks.filter(c=>!c.ok),backups:[],db:'SQLite',modules:ALL_PERMISSIONS.length});
});
const BACKUP_DIR = path.join(db.DATA_DIR, 'backups');
function backupCatalog() {
  fs.mkdirSync(BACKUP_DIR, { recursive:true });
  return fs.readdirSync(BACKUP_DIR)
    .filter(name => name.endsWith('.sqlite3'))
    .map(name => {
      const fullPath = path.join(BACKUP_DIR, name);
      const stat = fs.statSync(fullPath);
      return { arquivo:name, tamanho_mb:Number((stat.size / 1024 / 1024).toFixed(2)), criado_em:stat.mtime.toISOString(), url:`/api/v8/admin/backups/${encodeURIComponent(name)}` };
    })
    .sort((a, b) => b.criado_em.localeCompare(a.criado_em));
}
app.get('/api/v8/admin/health', requirePermission('config'), async (req,res)=>{
  const database = Object.entries(db.paths).map(([nome, caminho]) => {
    const existe = fs.existsSync(caminho);
    const stat = existe ? fs.statSync(caminho) : null;
    return { nome, caminho, existe, tamanho_mb:stat ? Number((stat.size / 1024 / 1024).toFixed(2)) : 0 };
  });
  const tables = {
    usuarios:await db.scalar('main','SELECT COUNT(*) FROM users').catch(()=>0),
    portfolio:await db.scalar('main','SELECT COUNT(*) FROM planner_portfolio').catch(()=>0),
    demandas:await db.scalar('main','SELECT COUNT(*) FROM projetos').catch(()=>0),
    casos_qa:await db.scalar('main','SELECT COUNT(*) FROM cqa_test_cases WHERE is_deleted=0').catch(()=>0),
    runs_abertas:await db.scalar('main',"SELECT COUNT(*) FROM cqa_runs WHERE status<>'Closed'").catch(()=>0),
    defeitos_abertos:await db.scalar('main',"SELECT COUNT(*) FROM cqa_defects WHERE status NOT IN ('Closed','Cancelled')").catch(()=>0)
  };
  const recentErrors = await db.all('main',"SELECT * FROM logs WHERE upper(coalesce(tipo,'')) IN ('ERROR','ERRO','CRITICAL') ORDER BY id DESC LIMIT 20").catch(()=>[]);
  const loginAudit = await db.all('main','SELECT * FROM login_audit ORDER BY id DESC LIMIT 20').catch(()=>[]);
  const users = await db.all('main','SELECT id,name,username,role,is_active,last_login_at FROM users ORDER BY is_active DESC,name').catch(()=>[]);
  res.json({ok:true, server:'node', data_dir:db.DATA_DIR, database, backups:backupCatalog().slice(0,20), tables, recent_errors:recentErrors, login_audit:loginAudit, users});
});
app.post('/api/v8/admin/backup', requirePermission('config'), async (req,res)=>{
  fs.mkdirSync(BACKUP_DIR, { recursive:true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const created = [];
  for (const [name, source] of Object.entries(db.paths)) {
    if (!fs.existsSync(source)) continue;
    const target = path.join(BACKUP_DIR, `${name}-${stamp}.sqlite3`);
    await db.run(name, 'PRAGMA wal_checkpoint(FULL)').catch(() => {});
    await db.run(name, 'VACUUM INTO ?', [target]);
    created.push(path.basename(target));
  }
  const retentionDays = Math.max(7, Number(process.env.BACKUP_RETENTION_DAYS || 30));
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  for (const item of backupCatalog()) {
    const fullPath = path.join(BACKUP_DIR, item.arquivo);
    if (fs.statSync(fullPath).mtimeMs < cutoff) fs.unlinkSync(fullPath);
  }
  await log('backup', `Backup consistente criado: ${created.join(', ')}`, 'INFO', req.user.username);
  res.json({ok:true, created, backups:backupCatalog().slice(0,20)});
});
app.get('/api/v8/admin/backups/:file', requirePermission('config'), (req,res)=>{
  const file = path.basename(String(req.params.file || ''));
  const target = safeUploadPath(BACKUP_DIR, file);
  if (!target || !file.endsWith('.sqlite3') || !fs.existsSync(target)) return res.status(404).json({ok:false,error:'Backup nao encontrado.'});
  res.download(target, file);
});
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
