
const crypto = require('crypto');
const db = require('./db');
const { now } = require('./helpers');
const ALL_PERMISSIONS = ['dashboard','dashboard_qa','dashboard_projetos','dashboard_glpi','glpi_config','planner','planner_projetos','planner_classico','pipeline','alocacao','qa_center','relatorios','roi','ia_center','logs','config','users'];

function hashPassword(password) {
  const salt = crypto.randomBytes(12).toString('base64url');
  const N=32768, r=8, p=1, keyLen=64;
  const derived = crypto.scryptSync(String(password||''), salt, keyLen, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt:${N}:${r}:${p}$${salt}$${derived.toString('hex')}`;
}
function verifyPassword(password, stored) {
  if (!stored) return false;
  if (String(stored).startsWith('scrypt:')) {
    const parts = String(stored).split('$');
    if (parts.length !== 3) return false;
    const [, N, r, p] = parts[0].split(':').map((x,i)=>i?Number(x):x);
    const salt = parts[1], expectedHex = parts[2];
    const keyLen = expectedHex.length / 2;
    const got = crypto.scryptSync(String(password||''), salt, keyLen, { N, r, p, maxmem: 64 * 1024 * 1024 }).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(got,'hex'), Buffer.from(expectedHex,'hex'));
  }
  // fallback legacy/simple
  return crypto.createHash('sha256').update(String(password||'')).digest('hex') === stored || String(password||'') === stored;
}
async function getUserByUsername(username) {
  return db.get('main', 'SELECT * FROM users WHERE lower(username)=lower(?) LIMIT 1', [username]);
}
async function getUserById(id) {
  return db.get('main', 'SELECT * FROM users WHERE id=? LIMIT 1', [id]);
}
async function permissionsForUser(user) {
  if (!user) return [];
  if (['admin','gestor'].includes(String(user.role||'').toLowerCase())) return [...ALL_PERMISSIONS];
  let rows = await db.all('main', 'SELECT permission, allowed FROM role_module_permissions WHERE role=?', [user.role || 'viewer']);
  const map = new Map(rows.map(r => [r.permission, Number(r.allowed) === 1]));
  const overrides = await db.all('main', 'SELECT permission, allowed FROM user_module_permissions WHERE user_id=?', [user.id]);
  for (const r of overrides) map.set(r.permission, Number(r.allowed) === 1);
  return ALL_PERMISSIONS.filter(p => map.get(p) === true);
}
async function logLogin(username, ok, req, reason='') {
  try { await db.run('main', 'INSERT INTO login_audit(username, success, ip, user_agent, reason, created_at) VALUES(?,?,?,?,?,?)', [username, ok?1:0, req.ip, req.get('user-agent')||'', reason, now()]); } catch(e) {}
}
async function attachUser(req, res, next) {
  try {
    if (req.session && req.session.userId) {
      req.user = await getUserById(req.session.userId);
      if (req.user) req.userPermissions = await permissionsForUser(req.user);
    }
  } catch(e) { console.error(e); }
  next();
}
function wantsJson(req) { return req.path.startsWith('/api/') || (req.get('accept')||'').includes('application/json'); }
function requireLogin(req, res, next) {
  if (req.user) return next();
  if (wantsJson(req)) return res.status(401).json({ ok:false, error:'Sessão expirada. Faça login novamente.' });
  return res.redirect('/login');
}
function requirePermission(permission) {
  return async (req, res, next) => {
    requireLogin(req,res,() => {
      if (!permission || (req.userPermissions||[]).includes(permission) || ['admin','gestor'].includes(String(req.user.role).toLowerCase())) return next();
      if (wantsJson(req)) return res.status(403).json({ ok:false, error:'Acesso negado', permission });
      return res.status(403).render('acesso_negado.html', res.locals.viewData({ endpoint:'acesso_negado', permission }));
    });
  };
}
module.exports = { ALL_PERMISSIONS, hashPassword, verifyPassword, getUserByUsername, getUserById, permissionsForUser, logLogin, attachUser, requireLogin, requirePermission };
