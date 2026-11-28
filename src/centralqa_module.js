const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const CENTRALQA_UPLOAD_ROOT = path.resolve(__dirname, '..', 'uploads', 'centralqa');
const evidenceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const allowed = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.pdf', '.zip', '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.eml', '.msg', '.mp4']);
    if (!allowed.has(ext)) return cb(new Error('Formato de evidencia nao permitido. Use imagem, PDF, ZIP, documento, planilha, e-mail, texto, CSV ou video MP4.'));
    cb(null, true);
  }
});

const automationUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }
});

const CASE_STATUS_DEFAULTS = ['Passed','Canceled','Blocked','Retest','Waiting','Failed','Untested'];
const RESULT_STATUS_DEFAULTS = ['Passed','Failed','Blocked','Skipped','Untested','Retest'];

function jsonParse(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch (e) { return fallback; }
}

function jsonText(value) {
  return JSON.stringify(value === undefined ? null : value);
}

function nowIso() {
  return new Date().toISOString();
}

function slug(input, fallback='item') {
  const raw = String(input || fallback).trim().toLowerCase();
  const cleaned = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return cleaned || fallback;
}

function toInt(value, fallback=null) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function pick(body, fields) {
  const out = {};
  for (const field of fields) if (body[field] !== undefined) out[field] = body[field];
  return out;
}

function normalizeEstimateHours(value) {
  const raw = String(value || '').trim();
  if (!raw) return { ok:true, value:'' };
  const normalized = raw.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(normalized)) return { ok:false, value:raw };
  return { ok:true, value:normalized };
}

function publicUser(user) {
  if (!user) return null;
  return {
    id:user.id,
    name:user.name || user.username || '',
    username:user.username || '',
    email:user.email || '',
    role:user.role || ''
  };
}

function safeFileName(name) {
  const ext = path.extname(name || '').toLowerCase();
  const base = path.basename(String(name || 'evidencia'), ext)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80) || 'evidencia';
  return `${base}${ext}`;
}

function normalizeText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function localRoleRank(role) {
  const map = { Viewer:1, Tester:2, Lead:3, Admin:4 };
  return map[role] || 1;
}

function normalizeLocalRole(role) {
  const raw = normalizeText(role);
  if (['admin', 'administrador', 'administrator', 'owner', 'super admin'].includes(raw) || raw.includes('admin')) return 'Admin';
  if (['lead', 'lider', 'lider qa', 'qa lead', 'manager', 'gestor', 'test manager', 'gerente'].includes(raw) || raw.includes('gestor') || raw.includes('lead') || raw.includes('manager')) return 'Lead';
  if (['tester', 'testador', 'qa', 'analista qa', 'analyst', 'developer', 'desenvolvedor'].includes(raw) || raw.includes('tester') || raw.includes('testador') || raw.includes('analista')) return 'Tester';
  return 'Viewer';
}

function permissionSetForRole(role) {
  const rank = localRoleRank(role);
  return {
    view:rank >= 1,
    execute:rank >= 2,
    create:rank >= 3,
    edit:rank >= 3,
    delete:rank >= 3,
    close:rank >= 3,
    admin:rank >= 4
  };
}

function strongestRole(...roles) {
  return roles.filter(Boolean).reduce((best, role) => localRoleRank(role) > localRoleRank(best) ? role : best, 'Viewer');
}

function weakestRole(...roles) {
  const normalized = roles.filter(Boolean).map(normalizeLocalRole);
  if (!normalized.length) return 'Viewer';
  return normalized.reduce((weakest, role) => localRoleRank(role) < localRoleRank(weakest) ? role : weakest, normalized[0]);
}

function roleFromPlatformPermissions(req) {
  const permissions = Array.isArray(req.userPermissions) ? req.userPermissions : [];
  if (permissions.includes('users') || permissions.includes('config')) return 'Admin';
  if (permissions.includes('qa_center')) return 'Tester';
  return 'Viewer';
}

async function requestProjectId(db, api, req) {
  const localPath = (req.originalUrl || req.url || '').split('?')[0].replace(api, '') || '/';
  let match = localPath.match(/^\/projects\/(\d+)/);
  if (match) return toInt(match[1]);
  match = localPath.match(/^\/reports\/project\/(\d+)/);
  if (match) return toInt(match[1]);

  const lookups = [
    [/^\/suites\/(\d+)/, 'SELECT project_id FROM cqa_suites WHERE id=?'],
    [/^\/sections\/(\d+)/, 'SELECT project_id FROM cqa_sections WHERE id=?'],
    [/^\/cases\/(\d+)/, 'SELECT project_id FROM cqa_test_cases WHERE id=?'],
    [/^\/plans\/(\d+)/, 'SELECT project_id FROM cqa_plans WHERE id=?'],
    [/^\/runs\/(\d+)/, 'SELECT project_id FROM cqa_runs WHERE id=?'],
    [/^\/reports\/run\/(\d+)/, 'SELECT project_id FROM cqa_runs WHERE id=?'],
    [/^\/tests\/(\d+)/, 'SELECT project_id FROM cqa_run_cases WHERE id=?'],
    [/^\/results\/(\d+)/, 'SELECT r.project_id FROM cqa_results rs JOIN cqa_runs r ON r.id=rs.run_id WHERE rs.id=?'],
    [/^\/milestones\/(\d+)/, 'SELECT project_id FROM cqa_milestones WHERE id=?'],
    [/^\/defects\/(\d+)/, 'SELECT project_id FROM cqa_defects WHERE id=?']
  ];
  for (const [pattern, sql] of lookups) {
    match = localPath.match(pattern);
    if (!match) continue;
    const row = await db.get('main', sql, [match[1]]).catch(() => null);
    return row ? toInt(row.project_id) : null;
  }
  return toInt((req.body && req.body.project_id) || req.query.project_id);
}

async function projectScopedRole(db, req, projectId, globalRole) {
  if (!projectId || normalizeLocalRole(globalRole) === 'Admin') return globalRole;
  const memberCount = await db.scalar('main', 'SELECT COUNT(*) FROM cqa_project_members WHERE project_id=? AND is_active=1', [projectId]).catch(() => 0);
  if (!memberCount) return globalRole;
  const localUserId = req.centralQaUser && req.centralQaUser.id;
  if (!localUserId) return null;
  const member = await db.get('main', 'SELECT role FROM cqa_project_members WHERE project_id=? AND user_id=? AND is_active=1', [projectId, localUserId]).catch(() => null);
  if (!member) return null;
  return weakestRole(globalRole, member.role);
}

function projectVisibilitySql(req, alias='p') {
  if (normalizeLocalRole(req.centralQaRole) === 'Admin') return { clause:'1=1', params:[] };
  const userId = req.centralQaUser && req.centralQaUser.id || 0;
  return {
    clause:`(NOT EXISTS (SELECT 1 FROM cqa_project_members pm0 WHERE pm0.project_id=${alias}.id AND pm0.is_active=1)
      OR EXISTS (SELECT 1 FROM cqa_project_members pm1 WHERE pm1.project_id=${alias}.id AND pm1.user_id=? AND pm1.is_active=1))`,
    params:[userId]
  };
}

async function resolveLocalRole(db, req) {
  const user = req.user || {};
  const email = String(user.email || '').trim();
  const username = String(user.username || user.name || '').trim();
  let local = null;
  if (email) local = await db.get('main', 'SELECT * FROM cqa_users WHERE lower(email)=lower(?) AND is_active=1 LIMIT 1', [email]).catch(() => null);
  if (!local && username) local = await db.get('main', 'SELECT * FROM cqa_users WHERE lower(name)=lower(?) AND is_active=1 LIMIT 1', [username]).catch(() => null);
  const platformRole = strongestRole(normalizeLocalRole(user.role || user.profile || user.perfil || ''), roleFromPlatformPermissions(req));
  let role = strongestRole(local ? normalizeLocalRole(local.role) : 'Viewer', platformRole);
  if (!local && (email || username)) {
    const created = await db.insert('main', 'cqa_users', {
      name:username || email,
      email,
      role,
      avatar:String(username || email || 'U').slice(0, 1).toUpperCase(),
      is_active:1,
      created_at:nowIso(),
      updated_at:nowIso()
    }).catch(() => null);
    if (created && created.lastID) local = await db.get('main', 'SELECT * FROM cqa_users WHERE id=?', [created.lastID]).catch(() => null);
  }
  req.centralQaUser = local || null;
  req.centralQaRole = role;
  req.centralQaCan = permissionSetForRole(role);
  return role;
}

function accessNeededForRequest(api, req) {
  const method = req.method.toUpperCase();
  const localPath = (req.originalUrl || req.url || '').split('?')[0].replace(api, '') || '/';
  if (/^\/projects\/\d+\/members(?:\/\d+)?$/.test(localPath)) return 'Admin';
  if (method === 'GET') return 'Viewer';
  if (/^\/notifications\/\d+\/read$/.test(localPath)) return 'Viewer';
  if (/^\/tests\/\d+\/results$/.test(localPath)) return 'Tester';
  if (/^\/cases\/\d+\/review$/.test(localPath)) return 'Tester';
  if (/^\/results\/\d+\/evidence\/upload$/.test(localPath)) return 'Tester';
  if (/^\/runs\/\d+\/automation\/upload$/.test(localPath)) return 'Tester';
  if (localPath === '/defects' && method === 'POST') return 'Tester';
  if (/^\/runs\/\d+\/close$/.test(localPath)) return 'Lead';
  if (localPath.startsWith('/users') || localPath.startsWith('/settings')) return 'Admin';
  return 'Lead';
}

async function enforceLocalRole(db, api, req, res) {
  const globalRole = await resolveLocalRole(db, req);
  const projectId = await requestProjectId(db, api, req);
  const role = await projectScopedRole(db, req, projectId, globalRole);
  if (!role) {
    res.status(403).json({ ok:false, error:'Voce nao participa deste projeto.' });
    return false;
  }
  req.centralQaProjectId = projectId || null;
  req.centralQaRole = role;
  req.centralQaCan = permissionSetForRole(role);
  const needed = accessNeededForRequest(api, req);
  if (localRoleRank(role) < localRoleRank(needed)) {
    res.status(403).json({ ok:false, error:`Perfil ${role} nao tem permissao para esta acao.` });
    return false;
  }
  return true;
}

function requireLocalRole(db, minRole) {
  return async (req, res, next) => {
    try {
      const role = await resolveLocalRole(db, req);
      if (localRoleRank(role) < localRoleRank(minRole)) return res.status(403).json({ ok:false, error:`Perfil ${role} nao tem permissao para esta acao.` });
      next();
    } catch (err) {
      next(err);
    }
  };
}

function csvEscape(value) {
  const text = String(value ?? '');
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRows(rows, columns) {
  return [
    columns.map(c => csvEscape(c.label)).join(';'),
    ...rows.map(row => columns.map(c => csvEscape(row[c.key])).join(';'))
  ].join('\n');
}

function parseCsv(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = raw.split(/\r?\n/).find(line => line.trim()) || '';
  const delimiter = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    const next = raw[i + 1];
    if (char === '"' && quoted && next === '"') {
      field += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(field.trim());
      field = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && next === '\n') i++;
      row.push(field.trim());
      if (row.some(value => String(value || '').trim())) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  row.push(field.trim());
  if (row.some(value => String(value || '').trim())) rows.push(row);
  return rows;
}

function csvHeaderKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function csvGetter(headers, row) {
  const normalized = headers.map(csvHeaderKey);
  return (...names) => {
    for (const name of names) {
      const index = normalized.indexOf(csvHeaderKey(name));
      if (index >= 0) return row[index] || '';
    }
    return '';
  };
}

function cleanStepLine(value) {
  return String(value || '').replace(/^\s*(?:\d+[\).\-\s]+|[-*]\s+)/, '').trim();
}

function splitStepText(value) {
  return String(value || '').split(/\r?\n|\s*\|\s*/).map(cleanStepLine).filter(Boolean);
}

function csvStepRows(headers, row, get) {
  const normalized = headers.map(csvHeaderKey);
  const numbered = [];
  for (let i = 0; i < normalized.length; i++) {
    const actionMatch = normalized[i].match(/^(?:step|steps|action|acao|passo)\s*(\d+)$/);
    if (!actionMatch) continue;
    const number = actionMatch[1];
    const expectedIndex = normalized.findIndex(key => key === `expected result ${number}` || key === `resultado esperado ${number}` || key === `expected ${number}`);
    numbered.push({ action:cleanStepLine(row[i]), expected_result:cleanStepLine(expectedIndex >= 0 ? row[expectedIndex] : '') });
  }
  const validNumbered = numbered.filter(step => step.action || step.expected_result);
  if (validNumbered.length) return validNumbered;
  const actions = splitStepText(get('Steps', 'Step', 'Action', 'Acoes', 'Acao', 'Passos', 'Passo'));
  const expected = splitStepText(get('Expected Result', 'Expected', 'Expected Results', 'Resultado Esperado', 'Efeito Esperado'));
  const size = Math.max(actions.length, expected.length);
  if (!size) return [{ action:'', expected_result:'' }];
  return Array.from({ length:size }, (_, i) => ({ action:actions[i] || '', expected_result:expected[i] || '' }));
}

function statusMeta(status) {
  const map = {
    Passed: { label:'Passed', tone:'passed', weight:1 },
    Failed: { label:'Failed', tone:'failed', weight:-1 },
    Blocked: { label:'Blocked', tone:'blocked', weight:-1 },
    Skipped: { label:'Skipped', tone:'skipped', weight:0 },
    Untested: { label:'Untested', tone:'untested', weight:0 },
    Retest: { label:'Retest', tone:'retest', weight:0 },
    Waiting: { label:'Waiting', tone:'waiting', weight:0 },
    Canceled: { label:'Canceled', tone:'canceled', weight:0 },
    Cancelled: { label:'Cancelled', tone:'canceled', weight:0 }
  };
  return map[status] || map.Untested;
}

function buildTree(rows) {
  const byId = new Map();
  const roots = [];
  for (const row of rows) byId.set(row.id, Object.assign({}, row, { children: [] }));
  for (const node of byId.values()) {
    if (node.parent_id && byId.has(node.parent_id)) byId.get(node.parent_id).children.push(node);
    else roots.push(node);
  }
  return roots;
}

async function logActivity(db, req, attrs) {
  const user = req.user || {};
  await db.insert('main', 'cqa_activity', {
    project_id: attrs.project_id || null,
    entity_type: attrs.entity_type || '',
    entity_id: attrs.entity_id || null,
    action: attrs.action || '',
    summary: attrs.summary || '',
    user_id: req.centralQaUser && req.centralQaUser.id || user.id || null,
    user_name: req.centralQaUser && req.centralQaUser.name || user.name || user.username || 'system',
    created_at: nowIso()
  }).catch(() => {});
}

async function ensureColumn(db, table, column, definition) {
  const cols = await db.columns('main', table).catch(() => []);
  if (!cols.some(c => c.name === column)) {
    await db.run('main', `ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function customFieldDefinitions(db, entityType, projectId) {
  const params = [entityType];
  let projectClause = 'AND project_id IS NULL';
  if (projectId) {
    projectClause = 'AND (project_id IS NULL OR project_id=?)';
    params.push(projectId);
  }
  const rows = await db.all('main', `SELECT * FROM cqa_custom_fields
    WHERE entity_type=? ${projectClause} ORDER BY project_id,label`, params).catch(() => []);
  return rows.map(row => Object.assign({}, row, { options:jsonParse(row.options, []) }));
}

async function validateCustomFieldValues(db, entityType, projectId, values) {
  const normalized = values && typeof values === 'object' ? values : {};
  const definitions = await customFieldDefinitions(db, entityType, projectId);
  for (const field of definitions) {
    const key = `field_${field.id}`;
    const value = normalized[key];
    if (field.is_required && (value === undefined || value === null || String(value).trim() === '')) {
      return { ok:false, error:`O campo "${field.label}" e obrigatorio.` };
    }
    if (field.type === 'dropdown' && value && field.options.length && !field.options.includes(value)) {
      return { ok:false, error:`Valor invalido para o campo "${field.label}".` };
    }
    if (field.type === 'url' && value) {
      try { new URL(value); } catch (err) { return { ok:false, error:`Informe uma URL valida em "${field.label}".` }; }
    }
  }
  return { ok:true, values:normalized };
}

async function configuredValues(db, key, fallback) {
  const row = await db.get('main', 'SELECT value FROM cqa_settings WHERE key=?', [key]).catch(() => null);
  const values = row ? jsonParse(row.value, fallback) : fallback;
  return Array.isArray(values) && values.length ? values.map(String) : fallback;
}

async function ensureCentralQaQualitySettings(db) {
  const marker = await db.get('main', "SELECT value FROM cqa_settings WHERE key='case_statuses_quality_v2'").catch(() => null);
  if (marker && String(marker.value) === '1') return;
  const now = nowIso();
  await db.run('main', 'INSERT OR REPLACE INTO cqa_settings(key,value,updated_at) VALUES(?,?,?)', ['case_statuses', jsonText(CASE_STATUS_DEFAULTS), now]).catch(() => {});
  await db.run('main', "INSERT OR REPLACE INTO cqa_settings(key,value,updated_at) VALUES('case_statuses_quality_v2','1',?)", [now]).catch(() => {});
}

function auditComparable(value) {
  if (value === undefined) return undefined;
  if (value === null) return '';
  if (typeof value === 'object') return jsonText(value);
  return String(value);
}

async function auditChanges(db, req, entityType, entityId, before, after, fields) {
  const userId = req.centralQaUser && req.centralQaUser.id || (req.user && req.user.id ? req.user.id : null);
  const changedAt = nowIso();
  for (const field of fields) {
    const oldValue = auditComparable(before ? before[field] : undefined);
    const newValue = auditComparable(after ? after[field] : undefined);
    if (newValue === undefined || oldValue === newValue) continue;
    await db.insert('main', 'cqa_audit', {
      entity_type:entityType,
      entity_id:entityId,
      field,
      old_value:oldValue,
      new_value:newValue,
      user_id:userId,
      changed_at:changedAt
    }).catch(() => {});
  }
}

async function addAuditEvent(db, req, entityType, entityId, field, oldValue, newValue) {
  await db.insert('main', 'cqa_audit', {
    entity_type:entityType,
    entity_id:entityId,
    field,
    old_value:auditComparable(oldValue),
    new_value:auditComparable(newValue),
    user_id:req.centralQaUser && req.centralQaUser.id || (req.user && req.user.id ? req.user.id : null),
    changed_at:nowIso()
  }).catch(() => {});
}

async function notifyUser(db, userId, tipo, mensagem) {
  if (!userId) return;
  await db.insert('main', 'cqa_notifications', {
    user_id:userId,
    tipo,
    mensagem,
    lido:0,
    created_at:nowIso()
  }).catch(() => {});
}

async function notifyRoles(db, roles, tipo, mensagem) {
  const marks = roles.map(() => '?').join(',');
  if (!marks) return;
  const users = await db.all('main', `SELECT id FROM cqa_users WHERE is_active=1 AND role IN (${marks})`, roles).catch(() => []);
  for (const user of users) await notifyUser(db, user.id, tipo, mensagem);
}

function parseXmlAttributes(attrs) {
  const out = {};
  String(attrs || '').replace(/([a-zA-Z0-9_:-]+)=["']([^"']*)["']/g, (_, key, value) => {
    out[key] = value;
    return _;
  });
  return out;
}

function parseJUnitXml(text) {
  const items = [];
  const raw = String(text || '');
  const re = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/gi;
  let match;
  while ((match = re.exec(raw))) {
    const attrs = parseXmlAttributes(match[1]);
    const body = match[2] || '';
    const failed = /<(failure|error)\b/i.test(body);
    const skipped = /<skipped\b/i.test(body);
    items.push({
      title:attrs.name || attrs.classname || '',
      className:attrs.classname || '',
      status:failed ? 'Failed' : skipped ? 'Skipped' : 'Passed',
      duration:attrs.time ? `${attrs.time}s` : '',
      error:failed ? body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1000) : ''
    });
  }
  return items;
}

function collectPlaywrightLike(value, out=[]) {
  if (!value) return out;
  if (Array.isArray(value)) {
    value.forEach(item => collectPlaywrightLike(item, out));
    return out;
  }
  if (typeof value !== 'object') return out;
  if (value.title && (value.status || value.state || value.duration !== undefined)) {
    const statusRaw = normalizeText(value.status || value.state);
    out.push({
      title:Array.isArray(value.title) ? value.title.join(' ') : value.title,
      status:statusRaw.includes('pass') || statusRaw === 'passed' ? 'Passed' : statusRaw.includes('skip') ? 'Skipped' : statusRaw.includes('block') ? 'Blocked' : statusRaw.includes('fail') || statusRaw === 'failed' ? 'Failed' : 'Retest',
      duration:value.duration !== undefined ? `${value.duration}ms` : '',
      error:value.error || (value.err && (value.err.message || jsonText(value.err))) || ''
    });
  }
  for (const child of ['tests','specs','suites','results']) collectPlaywrightLike(value[child], out);
  return out;
}

function parseAutomationPayload(fileName, text) {
  const ext = path.extname(fileName || '').toLowerCase();
  if (ext === '.xml' || /^\s*</.test(text)) return parseJUnitXml(text);
  const parsed = JSON.parse(text);
  if (parsed && Array.isArray(parsed.results)) {
    const out = [];
    for (const result of parsed.results) {
      for (const test of result.tests || []) {
        out.push({
          title:Array.isArray(test.title) ? test.title.join(' ') : test.title,
          status:normalizeText(test.state).includes('pass') ? 'Passed' : normalizeText(test.state).includes('skip') ? 'Skipped' : 'Failed',
          duration:test.duration !== undefined ? `${test.duration}ms` : '',
          error:test.err ? (test.err.message || jsonText(test.err)) : ''
        });
      }
    }
    if (out.length) return out;
  }
  return collectPlaywrightLike(parsed);
}

function bestCaseMatch(automationTitle, runCases) {
  const title = normalizeText(automationTitle);
  if (!title) return null;
  let best = null;
  let bestScore = 0;
  for (const row of runCases) {
    const candidate = normalizeText(row.title);
    if (!candidate) continue;
    let score = 0;
    if (candidate === title) score = 100;
    else if (candidate.includes(title) || title.includes(candidate)) score = Math.min(candidate.length, title.length) / Math.max(candidate.length, title.length) * 85;
    else {
      const words = title.split(' ').filter(Boolean);
      const hits = words.filter(word => word.length > 2 && candidate.includes(word)).length;
      score = words.length ? (hits / words.length) * 70 : 0;
    }
    if (score > bestScore) {
      bestScore = score;
      best = row;
    }
  }
  return bestScore >= 55 ? best : null;
}

async function ensureCentralQaSchema(db) {
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT,
    role TEXT NOT NULL DEFAULT 'Tester',
    avatar TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    project_key TEXT,
    description TEXT,
    type TEXT DEFAULT 'Multi Suite',
    announcement TEXT,
    url TEXT,
    is_active INTEGER DEFAULT 1,
    created_by INTEGER,
    created_at TEXT,
    updated_at TEXT,
    archived_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_project_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'Viewer',
    is_active INTEGER DEFAULT 1,
    created_at TEXT,
    updated_at TEXT,
    UNIQUE(project_id,user_id)
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_suites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    suite_id INTEGER NOT NULL,
    project_id INTEGER NOT NULL,
    parent_id INTEGER,
    name TEXT NOT NULL,
    description TEXT,
    depth INTEGER DEFAULT 0,
    order_index INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1,
    created_at TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_test_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    suite_id INTEGER,
    section_id INTEGER,
    title TEXT NOT NULL,
    type TEXT DEFAULT 'Functional',
    priority TEXT DEFAULT 'Medium',
    status TEXT DEFAULT 'Draft',
    preconditions TEXT,
    estimate TEXT,
    refs TEXT,
    is_automated INTEGER DEFAULT 0,
    assigned_to INTEGER,
    milestone_id INTEGER,
    custom_fields TEXT,
    created_by INTEGER,
    updated_by INTEGER,
    created_at TEXT,
    updated_at TEXT,
    is_deleted INTEGER DEFAULT 0
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    order_index INTEGER DEFAULT 0,
    action TEXT,
    expected_result TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    start_on TEXT,
    due_on TEXT,
    is_completed INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_release_decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    milestone_id INTEGER NOT NULL,
    project_id INTEGER NOT NULL,
    decision TEXT NOT NULL,
    rationale TEXT,
    conditions TEXT,
    decided_by INTEGER,
    decided_by_name TEXT,
    created_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    milestone_id INTEGER,
    configurations TEXT,
    status TEXT DEFAULT 'Open',
    created_by INTEGER,
    created_at TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id INTEGER,
    project_id INTEGER NOT NULL,
    suite_id INTEGER,
    milestone_id INTEGER,
    name TEXT NOT NULL,
    description TEXT,
    config TEXT,
    assigned_to INTEGER,
    status TEXT DEFAULT 'Open',
    created_by INTEGER,
    created_at TEXT,
    updated_at TEXT,
    closed_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_run_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    case_id INTEGER NOT NULL,
    project_id INTEGER NOT NULL,
    status TEXT DEFAULT 'Untested',
    assigned_to INTEGER,
    snapshot_json TEXT,
    elapsed TEXT,
    last_comment TEXT,
    defects TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_case_id INTEGER NOT NULL,
    run_id INTEGER NOT NULL,
    case_id INTEGER NOT NULL,
    user_id INTEGER,
    status TEXT NOT NULL,
    comment TEXT,
    elapsed TEXT,
    defects TEXT,
    attachments TEXT,
    created_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_defects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    run_id INTEGER,
    run_case_id INTEGER,
    case_id INTEGER,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'Open',
    severity TEXT DEFAULT 'Medium',
    priority TEXT DEFAULT 'Medium',
    external_system TEXT,
    external_id TEXT,
    external_url TEXT,
    created_by INTEGER,
    assigned_to INTEGER,
    created_at TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_configurations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER,
    name TEXT NOT NULL,
    group_name TEXT NOT NULL,
    created_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_custom_fields (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER,
    entity_type TEXT NOT NULL,
    label TEXT NOT NULL,
    type TEXT NOT NULL,
    options TEXT,
    is_required INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER,
    entity_type TEXT,
    entity_id INTEGER,
    action TEXT,
    summary TEXT,
    user_id INTEGER,
    user_name TEXT,
    created_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT,
    entity_id INTEGER,
    field TEXT,
    old_value TEXT,
    new_value TEXT,
    user_id INTEGER,
    changed_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS cqa_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    tipo TEXT,
    mensagem TEXT,
    lido INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`);

  await ensureColumn(db, 'cqa_results', 'evidence_url', 'TEXT').catch(() => {});
  await ensureColumn(db, 'cqa_results', 'automated_import', 'INTEGER DEFAULT 0').catch(() => {});
  await ensureColumn(db, 'cqa_results', 'custom_fields', 'TEXT').catch(() => {});
  await ensureColumn(db, 'cqa_run_cases', 'evidence_url', 'TEXT').catch(() => {});
  await ensureColumn(db, 'cqa_runs', 'custom_fields', 'TEXT').catch(() => {});
  await ensureColumn(db, 'cqa_plans', 'custom_fields', 'TEXT').catch(() => {});
  await ensureColumn(db, 'cqa_defects', 'custom_fields', 'TEXT').catch(() => {});
  await ensureColumn(db, 'cqa_sections', 'sort_order', 'INTEGER DEFAULT 0').catch(() => {});
  await ensureColumn(db, 'cqa_test_cases', 'sort_order', 'INTEGER DEFAULT 0').catch(() => {});
  await db.run('main', 'UPDATE cqa_sections SET sort_order=order_index WHERE coalesce(sort_order,0)=0 AND coalesce(order_index,0)<>0').catch(() => {});
  await db.run('main', 'UPDATE cqa_test_cases SET sort_order=id WHERE coalesce(sort_order,0)=0').catch(() => {});

  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_cqa_projects_active ON cqa_projects(is_active)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_project_members_project ON cqa_project_members(project_id,is_active)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_project_members_user ON cqa_project_members(user_id,is_active)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_suites_project ON cqa_suites(project_id)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_sections_suite ON cqa_sections(suite_id,parent_id,sort_order,order_index)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_cases_project ON cqa_test_cases(project_id,status,priority)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_cases_section ON cqa_test_cases(section_id,sort_order)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_runs_project ON cqa_runs(project_id,status)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_release_decisions_milestone ON cqa_release_decisions(milestone_id,created_at)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_run_cases_run ON cqa_run_cases(run_id,status)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_results_case ON cqa_results(case_id,created_at)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_activity_project ON cqa_activity(project_id,created_at)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_audit_entity ON cqa_audit(entity_type,entity_id,changed_at)',
    'CREATE INDEX IF NOT EXISTS idx_cqa_notifications_user ON cqa_notifications(user_id,lido,created_at)'
  ];
  for (const sql of indexes) await db.run('main', sql).catch(() => {});
}

async function ensureCentralQaStarter(db) {
  const existing = await db.scalar('main', 'SELECT COUNT(*) FROM cqa_projects').catch(() => 0);
  if (existing) return;
  const now = nowIso();
  const users = [
    { name:'Administrador Central QA', email:'admin@centralqa.local', role:'Admin', avatar:'A' },
    { name:'Lider QA', email:'lead@centralqa.local', role:'Lead', avatar:'L' },
    { name:'Analista QA', email:'tester@centralqa.local', role:'Tester', avatar:'T' }
  ];
  const userIds = [];
  for (const user of users) {
    const row = await db.insert('main', 'cqa_users', Object.assign({}, user, { is_active:1, created_at:now, updated_at:now }));
    userIds.push(row.lastID);
  }
  const project = await db.insert('main', 'cqa_projects', {
    name:'Projeto Principal',
    project_key:'MAIN',
    description:'Workspace inicial para organizar suites, secoes, casos, planos, runs, resultados e defeitos reais.',
    type:'Multi Suite',
    announcement:'Configure este projeto com os produtos, modulos e fluxos reais da sua operacao.',
    url:'',
    is_active:1,
    created_by:userIds[0],
    created_at:now,
    updated_at:now
  });
  const projectId = project.lastID;
  const milestone = await db.insert('main', 'cqa_milestones', {
    project_id:projectId,
    name:'Release 1.0',
    description:'Milestone de validacao da primeira release.',
    start_on:'2026-05-01',
    due_on:'2026-05-31',
    is_completed:0,
    created_at:now,
    updated_at:now
  });
  const suite = await db.insert('main', 'cqa_suites', {
    project_id:projectId,
    name:'Repositorio Principal',
    description:'Suite principal para os casos de teste do projeto.',
    is_active:1,
    created_at:now,
    updated_at:now
  });
  const suiteId = suite.lastID;
  const sectionRows = [
    { name:'Autenticacao', description:'Login, logout e recuperacao de senha.' },
    { name:'Projetos', description:'Criacao e manutencao de projetos.' },
    { name:'Repositorio de Casos', description:'Suites, secoes, casos e passos.' },
    { name:'Runs & Results', description:'Execucao manual e evidencias.' },
    { name:'Relatorios', description:'Dashboards e exportacoes.' }
  ];
  const sectionIds = [];
  for (let i = 0; i < sectionRows.length; i++) {
    const row = await db.insert('main', 'cqa_sections', {
      project_id:projectId,
      suite_id:suiteId,
      parent_id:null,
      name:sectionRows[i].name,
      description:sectionRows[i].description,
      depth:0,
      order_index:i + 1,
      is_active:1,
      created_at:now,
      updated_at:now
    });
    sectionIds.push(row.lastID);
  }
  await db.insert('main', 'cqa_configurations', { project_id:projectId, group_name:'Browser', name:'Chrome', created_at:now });
  await db.insert('main', 'cqa_configurations', { project_id:projectId, group_name:'Browser', name:'Edge', created_at:now });
  await db.insert('main', 'cqa_configurations', { project_id:projectId, group_name:'Environment', name:'QA', created_at:now });
  await db.insert('main', 'cqa_custom_fields', { project_id:projectId, entity_type:'case', label:'Modulo do negocio', type:'text', options:'[]', is_required:0, created_at:now, updated_at:now });
  await db.insert('main', 'cqa_activity', {
    project_id:projectId,
    entity_type:'project',
    entity_id:projectId,
    action:'created',
    summary:'Workspace inicial preparado para uso real.',
    user_id:null,
    user_name:'system',
    created_at:now
  });
  return;
  const caseTitles = [
    'Validar login com usuario valido',
    'Validar login com senha invalida',
    'Validar bloqueio apos tentativas invalidas',
    'Criar novo projeto com campos obrigatorios',
    'Editar anuncio do projeto',
    'Arquivar projeto sem remover historico',
    'Criar suite de regressao',
    'Criar secao e subsecao',
    'Criar caso estruturado com passos',
    'Filtrar casos por prioridade',
    'Importar casos via CSV',
    'Exportar casos para CSV',
    'Criar plano de teste por milestone',
    'Gerar run a partir de casos selecionados',
    'Registrar resultado Passed',
    'Registrar resultado Failed com comentario',
    'Bloquear teste exigindo motivo',
    'Vincular defeito a uma falha',
    'Gerar relatorio de progresso da run',
    'Comparar resultados entre runs'
  ];
  const statuses = ['Approved','Approved','Review','Approved','Draft'];
  const priorities = ['Critical','High','Medium','Low'];
  const types = ['Functional','Regression','Smoke','Acceptance','API'];
  const caseIds = [];
  for (let i = 0; i < caseTitles.length; i++) {
    const sectionId = sectionIds[Math.min(sectionIds.length - 1, Math.floor(i / 4))];
    const c = await db.insert('main', 'cqa_test_cases', {
      project_id:projectId,
      suite_id:suiteId,
      section_id:sectionId,
      title:caseTitles[i],
      type:types[i % types.length],
      priority:priorities[i % priorities.length],
      status:statuses[i % statuses.length],
      preconditions:'Usuario com acesso ao ambiente QA e massa de teste disponivel.',
      estimate:`${5 + (i % 4) * 5}m`,
      refs:`REQ-${String(i + 1).padStart(3, '0')}`,
      is_automated:i % 5 === 0 ? 1 : 0,
      assigned_to:userIds[(i % 2) + 1],
      milestone_id:milestone.lastID,
      custom_fields:jsonText({ modulo: sectionRows[Math.min(sectionRows.length - 1, Math.floor(i / 4))].name }),
      created_by:userIds[1],
      updated_by:userIds[1],
      created_at:now,
      updated_at:now,
      is_deleted:0
    });
    caseIds.push(c.lastID);
    await db.insert('main', 'cqa_steps', {
      case_id:c.lastID,
      order_index:1,
      action:'Acessar o sistema e preparar o cenario do teste.',
      expected_result:'Sistema abre sem erro e dados necessarios estao disponiveis.'
    });
    await db.insert('main', 'cqa_steps', {
      case_id:c.lastID,
      order_index:2,
      action:`Executar: ${caseTitles[i]}.`,
      expected_result:'Resultado observado corresponde ao comportamento esperado.'
    });
  }
  await db.insert('main', 'cqa_configurations', { project_id:projectId, group_name:'Browser', name:'Chrome', created_at:now });
  await db.insert('main', 'cqa_configurations', { project_id:projectId, group_name:'Browser', name:'Edge', created_at:now });
  await db.insert('main', 'cqa_configurations', { project_id:projectId, group_name:'Environment', name:'QA', created_at:now });
  await db.insert('main', 'cqa_custom_fields', { project_id:projectId, entity_type:'case', label:'Modulo do negocio', type:'text', options:'[]', is_required:0, created_at:now, updated_at:now });
  const plan = await db.insert('main', 'cqa_plans', {
    project_id:projectId,
    name:'Plano Regressao Release 1.0',
    description:'Plano base com multiplas configuracoes.',
    milestone_id:milestone.lastID,
    configurations:jsonText(['Chrome / QA', 'Edge / QA']),
    status:'Open',
    created_by:userIds[1],
    created_at:now,
    updated_at:now
  });
  const run = await db.insert('main', 'cqa_runs', {
    plan_id:plan.lastID,
    project_id:projectId,
    suite_id:suiteId,
    milestone_id:milestone.lastID,
    name:'Run Smoke Chrome QA',
    description:'Run base para execucao manual.',
    config:'Chrome / QA',
    assigned_to:userIds[2],
    status:'Open',
    created_by:userIds[1],
    created_at:now,
    updated_at:now
  });
  const resultStatuses = ['Passed','Passed','Failed','Blocked','Retest','Untested','Passed','Untested','Failed','Passed'];
  for (let i = 0; i < 10; i++) {
    const testCase = await db.get('main', 'SELECT * FROM cqa_test_cases WHERE id=?', [caseIds[i]]);
    const steps = await db.all('main', 'SELECT action, expected_result, order_index FROM cqa_steps WHERE case_id=? ORDER BY order_index', [caseIds[i]]);
    const rc = await db.insert('main', 'cqa_run_cases', {
      run_id:run.lastID,
      case_id:caseIds[i],
      project_id:projectId,
      status:resultStatuses[i],
      assigned_to:userIds[2],
      snapshot_json:jsonText(Object.assign({}, testCase, { steps })),
      elapsed:resultStatuses[i] === 'Untested' ? '' : '4m',
      last_comment:resultStatuses[i] === 'Untested' ? '' : 'Resultado registrado.',
      defects:resultStatuses[i] === 'Failed' ? 'CQA-BUG-001' : '',
      updated_at:now
    });
    if (resultStatuses[i] !== 'Untested') {
      await db.insert('main', 'cqa_results', {
        run_case_id:rc.lastID,
        run_id:run.lastID,
        case_id:caseIds[i],
        user_id:userIds[2],
        status:resultStatuses[i],
        comment:'Resultado registrado.',
        elapsed:'4m',
        defects:resultStatuses[i] === 'Failed' ? 'CQA-BUG-001' : '',
        attachments:'[]',
        created_at:now
      });
    }
  }
  await db.insert('main', 'cqa_defects', {
    project_id:projectId,
    run_id:run.lastID,
    run_case_id:null,
    case_id:caseIds[2],
    title:'Falha vinculada a run smoke',
    description:'Defeito criado para rastreabilidade entre caso, run e resultado.',
    status:'Open',
    severity:'High',
    priority:'High',
    external_system:'Manual',
    external_id:'CQA-BUG-001',
    external_url:'',
    created_by:userIds[2],
    assigned_to:userIds[1],
    created_at:now,
    updated_at:now
  });
  await db.insert('main', 'cqa_activity', {
    project_id:projectId,
    entity_type:'project',
    entity_id:projectId,
    action:'ready',
    summary:'Projeto preparado com suites, casos, plan, run e resultados.',
    user_id:null,
    user_name:'system',
    created_at:now
  });
}

async function ensureCentralQaProductionDefaults(db) {
  const done = await db.get('main', "SELECT value FROM cqa_settings WHERE key='production_finalized'").catch(() => null);
  if (done && done.value === '1') {
    const stale = await db.scalar('main', `SELECT COUNT(*) FROM cqa_projects WHERE name='Central QA Demo' OR project_key='CQA'`).catch(() => 0);
    const validationRows = await db.scalar('main', `SELECT COUNT(*) FROM cqa_test_cases WHERE title LIKE 'Validacao automatica%'`).catch(() => 0);
    const starterRows = await db.scalar('main', `SELECT COUNT(*) FROM cqa_test_cases WHERE title IN ('Editar anuncio do projeto','Arquivar projeto sem remover historico')`).catch(() => 0);
    if (!stale && !validationRows && !starterRows) return;
  }
  const now = nowIso();
  const demoProject = await db.get('main', "SELECT * FROM cqa_projects WHERE name IN ('Central QA Demo','Projeto Principal') OR project_key IN ('CQA','MAIN') ORDER BY id LIMIT 1").catch(() => null);
  if (demoProject) {
    const projectId = demoProject.id;
    const demoCaseIds = await db.all('main', `SELECT id FROM cqa_test_cases WHERE project_id=? AND (
      title LIKE 'Validar %' OR title LIKE 'Criar %' OR title LIKE 'Editar %' OR title LIKE 'Arquivar %' OR
      title LIKE 'Filtrar %' OR title LIKE 'Importar %' OR title LIKE 'Exportar %' OR title LIKE 'Gerar %' OR title LIKE 'Registrar %' OR title LIKE 'Bloquear %' OR
      title LIKE 'Vincular %' OR title LIKE 'Comparar %' OR title LIKE 'Validacao automatica%'
    )`, [projectId]).catch(() => []);
    const ids = demoCaseIds.map(r => r.id);
    if (ids.length) {
      const marks = ids.map(() => '?').join(',');
      await db.run('main', `DELETE FROM cqa_steps WHERE case_id IN (${marks})`, ids).catch(() => {});
      await db.run('main', `DELETE FROM cqa_results WHERE case_id IN (${marks})`, ids).catch(() => {});
      await db.run('main', `DELETE FROM cqa_run_cases WHERE case_id IN (${marks})`, ids).catch(() => {});
      await db.run('main', `DELETE FROM cqa_defects WHERE case_id IN (${marks})`, ids).catch(() => {});
      await db.run('main', `DELETE FROM cqa_test_cases WHERE id IN (${marks})`, ids).catch(() => {});
    }
    await db.run('main', "DELETE FROM cqa_runs WHERE project_id=? AND (name LIKE 'Run Smoke%' OR name LIKE 'Run validacao automatica%')", [projectId]).catch(() => {});
    await db.run('main', "DELETE FROM cqa_plans WHERE project_id=? AND name LIKE 'Plano Regressao%'", [projectId]).catch(() => {});
    await db.run('main', "DELETE FROM cqa_defects WHERE project_id=? AND (external_id LIKE '%DEMO%' OR title LIKE '%exemplo%' OR title LIKE '%seed%')", [projectId]).catch(() => {});
    await db.run('main', `UPDATE cqa_projects
      SET name='Projeto Principal',
          project_key='MAIN',
          description='Workspace inicial para organizar suites, secoes, casos, planos, runs, resultados e defeitos reais.',
          announcement='Configure este projeto com os produtos, modulos e fluxos reais da sua operacao.',
          url='',
          updated_at=?
      WHERE id=?`, [now, projectId]).catch(() => {});
    await db.run('main', "UPDATE cqa_suites SET name='Repositorio Principal', description='Suite principal para os casos de teste do projeto.', updated_at=? WHERE project_id=? AND name IN ('Regression Web','Smoke','Master')", [now, projectId]).catch(() => {});
    await db.run('main', "DELETE FROM cqa_activity WHERE project_id=? AND (summary LIKE '%demo%' OR summary LIKE '%seed%' OR summary LIKE '%exemplo%' OR summary LIKE '%validacao automatica%')", [projectId]).catch(() => {});
    const activityCount = await db.scalar('main', 'SELECT COUNT(*) FROM cqa_activity WHERE project_id=?', [projectId]).catch(() => 0);
    if (!activityCount) {
      await db.insert('main', 'cqa_activity', {
        project_id:projectId,
        entity_type:'project',
        entity_id:projectId,
        action:'ready',
        summary:'Central QA preparado para uso real.',
        user_id:null,
        user_name:'system',
        created_at:now
      }).catch(() => {});
    }
  }
  await db.run('main', "INSERT OR REPLACE INTO cqa_settings(key,value,updated_at) VALUES('production_finalized','1',?)", [now]).catch(() => {});
}

async function ensureCentralQaSampleData(db) {
  const done = await db.get('main', "SELECT value FROM cqa_settings WHERE key='sample_data_ready'").catch(() => null);
  const sampleCases = await db.scalar('main', "SELECT COUNT(*) FROM cqa_test_cases WHERE refs LIKE 'CQA-SAMPLE-%' AND is_deleted=0").catch(() => 0);
  const projectCount = await db.scalar('main', 'SELECT COUNT(*) FROM cqa_projects').catch(() => 0);
  if (done && done.value === '1' && sampleCases >= 15 && projectCount >= 2) return;

  const now = nowIso();
  async function ensureUser(user) {
    const existing = await db.get('main', 'SELECT * FROM cqa_users WHERE lower(email)=lower(?) LIMIT 1', [user.email]).catch(() => null);
    if (existing) return existing.id;
    const row = await db.insert('main', 'cqa_users', Object.assign({}, user, { is_active:1, created_at:now, updated_at:now }));
    return row.lastID;
  }
  const adminId = await ensureUser({ name:'Administrador Central QA', email:'admin@centralqa.local', role:'Admin', avatar:'A' });
  const leadId = await ensureUser({ name:'Lider QA', email:'lead@centralqa.local', role:'Lead', avatar:'L' });
  const testerId = await ensureUser({ name:'Analista QA', email:'tester@centralqa.local', role:'Tester', avatar:'T' });
  await ensureUser({ name:'Consulta QA', email:'viewer@centralqa.local', role:'Viewer', avatar:'C' });

  async function ensureProject(attrs) {
    const existing = await db.get('main', 'SELECT * FROM cqa_projects WHERE project_key=? OR lower(name)=lower(?) LIMIT 1', [attrs.project_key, attrs.name]).catch(() => null);
    if (existing) return existing.id;
    const row = await db.insert('main', 'cqa_projects', Object.assign({
      type:'Multi Suite',
      announcement:'',
      url:'',
      is_active:1,
      created_by:adminId,
      created_at:now,
      updated_at:now
    }, attrs));
    return row.lastID;
  }

  const manufaturaId = await ensureProject({
    name:'Sistema de Manufatura',
    project_key:'MAN',
    description:'Produto usado para controlar fluxos de login, producao, coleta e relatorios industriais.',
    announcement:'Release 1.0 em validacao de regressao.'
  });
  const qualidadeId = await ensureProject({
    name:'Plataforma de Qualidade',
    project_key:'QA',
    description:'Portal interno de qualidade com cadastros, dashboards e integracoes operacionais.',
    announcement:'Casos base prontos para reuso entre releases.'
  });

  async function ensureSuite(projectId, name) {
    const existing = await db.get('main', 'SELECT * FROM cqa_suites WHERE project_id=? AND lower(name)=lower(?) LIMIT 1', [projectId, name]).catch(() => null);
    if (existing) return existing.id;
    const row = await db.insert('main', 'cqa_suites', { project_id:projectId, name, description:'Repositorio principal de testes do projeto.', is_active:1, created_at:now, updated_at:now });
    return row.lastID;
  }

  async function ensureSection(projectId, suiteId, name, order) {
    const existing = await db.get('main', 'SELECT * FROM cqa_sections WHERE suite_id=? AND lower(name)=lower(?) AND is_active=1 LIMIT 1', [suiteId, name]).catch(() => null);
    if (existing) return existing.id;
    const row = await db.insert('main', 'cqa_sections', {
      project_id:projectId, suite_id:suiteId, parent_id:null, name,
      description:`Casos de ${name}.`, depth:0, order_index:order, sort_order:order,
      is_active:1, created_at:now, updated_at:now
    });
    return row.lastID;
  }

  const manufaturaSuiteId = await ensureSuite(manufaturaId, 'Regressao Web e Coleta');
  const qualidadeSuiteId = await ensureSuite(qualidadeId, 'Regressao Plataforma');
  const sectionMap = {
    login:await ensureSection(manufaturaId, manufaturaSuiteId, 'Login e Acesso', 1),
    coleta:await ensureSection(manufaturaId, manufaturaSuiteId, 'Coleta Industrial', 2),
    relatorios:await ensureSection(manufaturaId, manufaturaSuiteId, 'Relatorios', 3),
    cadastros:await ensureSection(qualidadeId, qualidadeSuiteId, 'Cadastros', 1),
    execucao:await ensureSection(qualidadeId, qualidadeSuiteId, 'Execucao de Testes', 2)
  };

  const milestone = await db.get('main', 'SELECT * FROM cqa_milestones WHERE project_id=? AND lower(name)=lower(?) LIMIT 1', [manufaturaId, 'Release Maio 2026']).catch(() => null)
    || { id:(await db.insert('main', 'cqa_milestones', { project_id:manufaturaId, name:'Release Maio 2026', description:'Entrega de regressao principal.', start_on:'2026-05-01', due_on:'2026-05-31', is_completed:0, created_at:now, updated_at:now })).lastID };

  const plan = await db.get('main', 'SELECT * FROM cqa_plans WHERE project_id=? AND lower(name)=lower(?) LIMIT 1', [manufaturaId, 'Plano Regressao Release Maio 2026']).catch(() => null)
    || { id:(await db.insert('main', 'cqa_plans', {
      project_id:manufaturaId,
      name:'Plano Regressao Release Maio 2026',
      description:'Plano oficial com execucoes por navegador e ambiente.',
      milestone_id:milestone.id,
      configurations:jsonText(['Chrome / QA', 'Edge / QA']),
      status:'Open',
      created_by:leadId,
      created_at:now,
      updated_at:now
    })).lastID };

  const titles = [
    ['Login - autenticacao com usuario valido', sectionMap.login, manufaturaId, manufaturaSuiteId, 'Critical', 'Functional'],
    ['Login - senha invalida apresenta mensagem clara', sectionMap.login, manufaturaId, manufaturaSuiteId, 'High', 'Negative'],
    ['Login - bloqueio temporario apos tentativas invalidas', sectionMap.login, manufaturaId, manufaturaSuiteId, 'High', 'Security'],
    ['Permissao - usuario sem perfil nao acessa modulo restrito', sectionMap.login, manufaturaId, manufaturaSuiteId, 'Critical', 'Security'],
    ['Coleta - registrar apontamento de producao com sucesso', sectionMap.coleta, manufaturaId, manufaturaSuiteId, 'Critical', 'Functional'],
    ['Coleta - impedir envio sem ordem de producao', sectionMap.coleta, manufaturaId, manufaturaSuiteId, 'High', 'Negative'],
    ['Coleta - sincronizar dados apos queda de rede', sectionMap.coleta, manufaturaId, manufaturaSuiteId, 'High', 'Integration'],
    ['Coleta - validar leitura por dispositivo coletor', sectionMap.coleta, manufaturaId, manufaturaSuiteId, 'Medium', 'Regression'],
    ['Relatorio - filtrar producao por periodo', sectionMap.relatorios, manufaturaId, manufaturaSuiteId, 'Medium', 'Functional'],
    ['Relatorio - exportar resultado para CSV', sectionMap.relatorios, manufaturaId, manufaturaSuiteId, 'Medium', 'Regression'],
    ['Relatorio - consolidar falhas por linha de montagem', sectionMap.relatorios, manufaturaId, manufaturaSuiteId, 'High', 'Analytics'],
    ['Dashboard - exibir indicadores da release', sectionMap.relatorios, manufaturaId, manufaturaSuiteId, 'Medium', 'Smoke'],
    ['Cadastro - criar componente com responsavel tecnico', sectionMap.cadastros, qualidadeId, qualidadeSuiteId, 'Medium', 'Functional'],
    ['Caso de teste - criar roteiro com passos estruturados', sectionMap.execucao, qualidadeId, qualidadeSuiteId, 'High', 'Functional'],
    ['Execucao - registrar falha com comentario e evidencia', sectionMap.execucao, qualidadeId, qualidadeSuiteId, 'Critical', 'Regression']
  ];

  const caseIds = [];
  for (let i = 0; i < titles.length; i++) {
    const ref = `CQA-SAMPLE-${String(i + 1).padStart(3, '0')}`;
    let existingCase = await db.get('main', 'SELECT * FROM cqa_test_cases WHERE refs=? AND is_deleted=0 LIMIT 1', [ref]).catch(() => null);
    if (!existingCase) {
      const [title, sectionId, projectId, suiteId, priority, type] = titles[i];
      const created = await db.insert('main', 'cqa_test_cases', {
        project_id:projectId,
        suite_id:suiteId,
        section_id:sectionId,
        title,
        type,
        priority,
        status:i % 5 === 1 ? 'Review' : 'Approved',
        preconditions:'Usuario autenticado no ambiente QA, massa de teste criada e permissao adequada ao cenario.',
        estimate:i % 3 === 0 ? '8m' : '5m',
        refs:ref,
        is_automated:i % 4 === 0 ? 1 : 0,
        assigned_to:i % 2 === 0 ? testerId : leadId,
        milestone_id:projectId === manufaturaId ? milestone.id : null,
        custom_fields:jsonText({ modulo:titles[i][1], origem:'base-inicial' }),
        created_by:leadId,
        updated_by:leadId,
        created_at:now,
        updated_at:now,
        is_deleted:0,
        sort_order:i + 1
      });
      existingCase = await db.get('main', 'SELECT * FROM cqa_test_cases WHERE id=?', [created.lastID]);
      await db.insert('main', 'cqa_steps', { case_id:existingCase.id, order_index:1, action:'Preparar dados e acessar a tela correspondente ao cenario.', expected_result:'Tela abre corretamente e apresenta os campos esperados.' });
      await db.insert('main', 'cqa_steps', { case_id:existingCase.id, order_index:2, action:`Executar o fluxo: ${title}.`, expected_result:'Sistema processa a acao e retorna o comportamento esperado.' });
      await db.insert('main', 'cqa_steps', { case_id:existingCase.id, order_index:3, action:'Conferir mensagens, registros e auditoria do fluxo.', expected_result:'Informacoes ficam consistentes e rastreaveis.' });
    }
    caseIds.push(existingCase.id);
  }

  async function ensureRun(name, config, selectedCases, statusPlan) {
    const existing = await db.get('main', 'SELECT * FROM cqa_runs WHERE plan_id=? AND lower(name)=lower(?) LIMIT 1', [plan.id, name]).catch(() => null);
    if (existing) return existing.id;
    const run = await db.insert('main', 'cqa_runs', {
      plan_id:plan.id,
      project_id:manufaturaId,
      suite_id:manufaturaSuiteId,
      milestone_id:milestone.id,
      name,
      description:`Execucao de regressao em ${config}.`,
      config,
      assigned_to:testerId,
      status:'Open',
      created_by:leadId,
      created_at:now,
      updated_at:now
    });
    for (let i = 0; i < selectedCases.length; i++) {
      const caseId = selectedCases[i];
      const c = await caseWithSteps(db, caseId);
      if (!c) continue;
      const status = statusPlan[i % statusPlan.length];
      const rc = await db.insert('main', 'cqa_run_cases', {
        run_id:run.lastID,
        case_id:caseId,
        project_id:manufaturaId,
        status,
        assigned_to:testerId,
        snapshot_json:jsonText(c),
        elapsed:status === 'Untested' ? '' : '5m',
        last_comment:status === 'Untested' ? '' : `Resultado ${status} registrado na execucao inicial.`,
        defects:status === 'Failed' ? 'CQA-FALHA-001' : '',
        evidence_url:'',
        updated_at:now
      });
      if (status !== 'Untested') {
        await db.insert('main', 'cqa_results', {
          run_case_id:rc.lastID,
          run_id:run.lastID,
          case_id:caseId,
          user_id:testerId,
          status,
          comment:`Resultado ${status} registrado na execucao inicial.`,
          elapsed:'5m',
          defects:status === 'Failed' ? 'CQA-FALHA-001' : '',
          attachments:'[]',
          evidence_url:'',
          automated_import:0,
          created_at:now
        });
      }
    }
    return run.lastID;
  }

  const run1Id = await ensureRun('Regressao Chrome QA', 'Chrome / QA', caseIds.slice(0, 12), ['Passed','Passed','Failed','Blocked','Untested','Passed']);
  await ensureRun('Regressao Edge QA', 'Edge / QA', caseIds.slice(0, 12), ['Passed','Retest','Untested','Passed','Passed','Failed']);
  const defectExists = await db.get('main', "SELECT id FROM cqa_defects WHERE external_id='CQA-FALHA-001' LIMIT 1").catch(() => null);
  if (!defectExists) {
    await db.insert('main', 'cqa_defects', {
      project_id:manufaturaId,
      run_id:run1Id,
      run_case_id:null,
      case_id:caseIds[2],
      title:'Bloqueio de acesso nao respeita limite configurado',
      description:'Falha criada para demonstrar rastreabilidade entre execucao, resultado e defeito.',
      status:'Open',
      severity:'High',
      priority:'High',
      external_system:'Manual',
      external_id:'CQA-FALHA-001',
      external_url:'',
      created_by:testerId,
      assigned_to:leadId,
      created_at:now,
      updated_at:now
    });
  }
  await db.run('main', "INSERT OR REPLACE INTO cqa_settings(key,value,updated_at) VALUES('sample_data_ready','1',?)", [now]).catch(() => {});
}

async function caseWithSteps(db, id) {
  const row = await db.get('main', `SELECT c.*, s.name AS section_name, su.name AS suite_name
    FROM cqa_test_cases c
    LEFT JOIN cqa_sections s ON s.id=c.section_id
    LEFT JOIN cqa_suites su ON su.id=c.suite_id
    WHERE c.id=? AND c.is_deleted=0`, [id]);
  if (!row) return null;
  row.steps = await db.all('main', 'SELECT id, order_index, action, expected_result FROM cqa_steps WHERE case_id=? ORDER BY order_index,id', [id]);
  row.custom_fields = jsonParse(row.custom_fields, {});
  return row;
}

async function ensureImportSection(db, suite, fallbackSection, sectionPath) {
  const parts = String(sectionPath || '').split(/\s*(?:>|\/|\\)\s*/).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return fallbackSection;
  let parent = null;
  let current = null;
  for (const part of parts) {
    current = await db.get('main', `SELECT * FROM cqa_sections
      WHERE suite_id=? AND coalesce(parent_id,0)=? AND lower(name)=lower(?) AND is_active=1 LIMIT 1`, [suite.id, parent ? parent.id : 0, part]);
    if (!current) {
      const order = await db.scalar('main', 'SELECT coalesce(MAX(order_index),0) + 1 FROM cqa_sections WHERE suite_id=? AND coalesce(parent_id,0)=?', [suite.id, parent ? parent.id : 0]).catch(() => 999);
      const created = await db.insert('main', 'cqa_sections', {
        project_id:suite.project_id,
        suite_id:suite.id,
        parent_id:parent ? parent.id : null,
        name:part,
        description:'',
        depth:parent ? Number(parent.depth || 0) + 1 : 0,
        order_index:order || 999,
        is_active:1,
        created_at:nowIso(),
        updated_at:nowIso()
      });
      current = await db.get('main', 'SELECT * FROM cqa_sections WHERE id=?', [created.lastID]);
    }
    parent = current;
  }
  return current || fallbackSection;
}

async function projectCounts(db, projectId) {
  const params = [projectId];
  const [suites, cases, plans, runs, activeRuns, bugs, milestones, results, workItems, activeWorkItems, sprints] = await Promise.all([
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_suites WHERE project_id=?', params),
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_test_cases WHERE project_id=? AND is_deleted=0', params),
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_plans WHERE project_id=?', params),
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_runs WHERE project_id=?', params),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_runs WHERE project_id=? AND status<>'Closed'", params),
    db.scalar('main', "SELECT COUNT(*) FROM cqa_defects WHERE project_id=? AND status NOT IN ('Closed','Cancelled')", params),
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_milestones WHERE project_id=?', params),
    db.scalar('main', 'SELECT COUNT(*) FROM cqa_results WHERE run_id IN (SELECT id FROM cqa_runs WHERE project_id=?)', params),
    db.scalar('main', 'SELECT COUNT(*) FROM projetos WHERE project_id=?', params).catch(() => 0),
    db.scalar('main', 'SELECT COUNT(*) FROM projetos WHERE project_id=? AND coalesce(is_archived,0)=0', params).catch(() => 0),
    db.scalar('main', 'SELECT COUNT(*) FROM work_sprints WHERE project_id=?', params).catch(() => 0)
  ]);
  const totalTests = await db.scalar('main', 'SELECT COUNT(*) FROM cqa_run_cases WHERE project_id=?', params);
  const passed = await db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE project_id=? AND status='Passed'", params);
  const executed = await db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE project_id=? AND status<>'Untested'", params);
  return {
    suites, cases, plans, runs, activeRuns, bugs, milestones, results, workItems, activeWorkItems, sprints, totalTests,
    approvalRate: executed ? Math.round((passed / executed) * 100) : 0,
    progress: totalTests ? Math.round((executed / totalTests) * 100) : 0
  };
}

async function runSummary(db, runId) {
  const rows = await db.all('main', 'SELECT status, COUNT(*) AS total FROM cqa_run_cases WHERE run_id=? GROUP BY status', [runId]);
  const counts = { Passed:0, Failed:0, Blocked:0, Skipped:0, Untested:0, Retest:0 };
  for (const row of rows) counts[row.status] = row.total;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const executed = total - counts.Untested;
  return {
    counts,
    total,
    executed,
    progress: total ? Math.round((executed / total) * 100) : 0,
    approvalRate: executed ? Math.round((counts.Passed / executed) * 100) : 0
  };
}

function clampScore(value) {
  return Math.max(0, Math.min(100, Math.round(Number(value || 0))));
}

function recommendationAttrs(view, action, extra = {}) {
  return Object.assign({ view:view || '', action:action || '' }, extra);
}

async function projectIntelligence(db, projectId) {
  const scoped = !!projectId;
  const scope = scoped ? 'project_id=?' : '1=1';
  const params = scoped ? [projectId] : [];
  const [totalCases, totalRuns, activeRuns, plans, milestones, bugsOpen, automatedCases, casesWithoutSteps, failedNoDefect, staleRuns, overdueMilestones, emptyRuns] = await Promise.all([
    db.scalar('main', `SELECT COUNT(*) FROM cqa_test_cases WHERE ${scope} AND is_deleted=0`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_runs WHERE ${scope}`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_runs WHERE ${scope} AND status<>'Closed'`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_plans WHERE ${scope}`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_milestones WHERE ${scope}`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_defects WHERE ${scope} AND status NOT IN ('Closed','Cancelled')`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_test_cases WHERE ${scope} AND is_deleted=0 AND is_automated=1`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_test_cases c WHERE ${scoped ? 'c.project_id=?' : '1=1'} AND c.is_deleted=0 AND NOT EXISTS (SELECT 1 FROM cqa_steps s WHERE s.case_id=c.id AND trim(coalesce(s.action,''))<>'')`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_run_cases rc WHERE ${scoped ? 'rc.project_id=? AND ' : ''} rc.status='Failed' AND trim(coalesce(rc.defects,''))=''`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_runs WHERE ${scope} AND status<>'Closed' AND coalesce(updated_at,created_at) < datetime('now','-7 days')`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_milestones WHERE ${scope} AND is_completed=0 AND trim(coalesce(due_on,''))<>'' AND date(due_on) < date('now')`, params).catch(() => 0),
    db.scalar('main', `SELECT COUNT(*) FROM cqa_runs r WHERE ${scoped ? 'r.project_id=? AND ' : ''} NOT EXISTS (SELECT 1 FROM cqa_run_cases rc WHERE rc.run_id=r.id)`, params).catch(() => 0)
  ]);
  const statusRows = await db.all('main', `SELECT status, COUNT(*) AS total FROM cqa_run_cases WHERE ${scope} GROUP BY status`, params).catch(() => []);
  const count = name => Number((statusRows.find(row => row.status === name) || {}).total || 0);
  const passed = count('Passed');
  const failed = count('Failed');
  const blocked = count('Blocked');
  const skipped = count('Skipped');
  const untested = count('Untested');
  const retest = count('Retest');
  const totalTests = passed + failed + blocked + skipped + untested + retest;
  const executed = totalTests - untested;
  const executionProgress = totalTests ? Math.round((executed / totalTests) * 100) : 0;
  const approvalRate = executed ? Math.round((passed / executed) * 100) : 0;
  const automationRate = totalCases ? Math.round((automatedCases / totalCases) * 100) : 0;

  const runRows = await db.all('main', `SELECT r.id, r.name, r.status, r.updated_at, r.created_at,
      COUNT(rc.id) AS total_cases,
      SUM(CASE WHEN rc.status='Passed' THEN 1 ELSE 0 END) AS passed,
      SUM(CASE WHEN rc.status='Failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN rc.status='Blocked' THEN 1 ELSE 0 END) AS blocked,
      SUM(CASE WHEN rc.status='Untested' THEN 1 ELSE 0 END) AS untested
    FROM cqa_runs r
    LEFT JOIN cqa_run_cases rc ON rc.run_id=r.id
    WHERE ${scoped ? 'r.project_id=? AND ' : ''} r.status<>'Closed'
    GROUP BY r.id
    ORDER BY failed DESC, blocked DESC, untested DESC, r.id DESC
    LIMIT 5`, params).catch(() => []);
  const focusRuns = runRows.map(row => {
    const total = Number(row.total_cases || 0);
    const done = total - Number(row.untested || 0);
    return Object.assign({}, row, { progress:total ? Math.round((done / total) * 100) : 0 });
  });

  const overdueMilestoneRows = overdueMilestones ? await db.all('main', `
    SELECT m.id,m.name,m.start_on,m.due_on,
      COUNT(rc.id) AS total_tests,
      SUM(CASE WHEN rc.status<>'Untested' THEN 1 ELSE 0 END) AS executed_tests
    FROM cqa_milestones m
    LEFT JOIN cqa_runs r ON r.milestone_id=m.id
    LEFT JOIN cqa_run_cases rc ON rc.run_id=r.id
    WHERE ${scoped ? 'm.project_id=? AND ' : ''}m.is_completed=0
      AND trim(coalesce(m.due_on,''))<>'' AND date(m.due_on) < date('now')
    GROUP BY m.id,m.name,m.start_on,m.due_on
    ORDER BY date(m.due_on),m.name
    LIMIT 5`, params).catch(() => []) : [];

  const risks = [];
  if (failed) risks.push({ tone:'danger', title:'Falhas abertas em execucao', detail:`${failed} caso(s) Failed precisam de triagem, evidencia e decisao.` });
  if (blocked) risks.push({ tone:'warning', title:'Bloqueios impedem aceite', detail:`${blocked} caso(s) Blocked exigem responsavel e remocao do impedimento.` });
  if (bugsOpen) risks.push({ tone:'danger', title:'Defeitos abertos', detail:`${bugsOpen} defeito(s) ainda nao encerrados antes da entrega.` });
  if (failedNoDefect) risks.push({ tone:'warning', title:'Falha sem defeito vinculado', detail:`${failedNoDefect} falha(s) sem ID/link de bug. Perde rastreabilidade.` });
  if (overdueMilestones) risks.push({
    tone:'warning',
    title:'Milestone atrasada',
    detail:`${overdueMilestones} entrega(s) com data final vencida.`,
    items:overdueMilestoneRows.map(row => ({
      id:row.id,
      name:row.name,
      start_on:row.start_on,
      due_on:row.due_on,
      execution:row.total_tests ? Math.round((Number(row.executed_tests || 0) / Number(row.total_tests || 0)) * 100) : 0
    }))
  });

  const recommendations = [];
  if (!totalCases) recommendations.push(Object.assign({ priority:'P0', title:'Montar biblioteca de casos', detail:'Crie ou importe casos antes de abrir execucoes. Sem caso, a ferramenta vira apenas cadastro.', primary:'Abrir casos' }, recommendationAttrs('cases', 'new-case')));
  if (totalCases && !milestones) recommendations.push(Object.assign({ priority:'P1', title:'Criar entrega/milestone', detail:'Agrupe o trabalho por sprint, release ou pacote para nao misturar runs soltas.', primary:'Criar fluxo completo' }, recommendationAttrs('', 'new-flow')));
  if (totalCases && !activeRuns) recommendations.push(Object.assign({ priority:'P1', title:'Abrir uma run executavel', detail:'Escolha os casos da validacao atual e transforme a biblioteca em execucao real.', primary:'Criar run' }, recommendationAttrs('', 'new-run')));
  if (untested) recommendations.push(Object.assign({ priority:'P1', title:'Concluir casos pendentes', detail:`Ainda existem ${untested} teste(s) sem execução. Priorize smoke e cenários críticos primeiro.`, primary:'Abrir execuções' }, recommendationAttrs('runs', '')));
  if (failedNoDefect) recommendations.push(Object.assign({ priority:'P1', title:'Vincular falhas a defeitos', detail:'Toda falha relevante precisa ter bug, evidencia, severidade e proximo responsavel.', primary:'Ver defeitos' }, recommendationAttrs('defects', '')));
  if (blocked) recommendations.push(Object.assign({ priority:'P1', title:'Desbloquear validação', detail:'Casos bloqueados precisam de owner, causa e prazo; sem isso a entrega fica sem decisão.', primary:'Abrir execuções' }, recommendationAttrs('runs', '')));
  if (bugsOpen) recommendations.push(Object.assign({ priority:'P2', title:'Fechar ciclo de defeitos', detail:'Revise severidade, prioridade e status dos bugs abertos antes do aceite.', primary:'Ver defeitos' }, recommendationAttrs('defects', '')));
  if (!plans && totalCases) recommendations.push(Object.assign({ priority:'P2', title:'Criar plano por estrategia', detail:'Use planos para combinar milestone, ambiente, browser, build e suites de regressao.', primary:'Criar plano' }, recommendationAttrs('', 'new-plan')));
  if (!recommendations.length) recommendations.push(Object.assign({ priority:'P3', title:'Gerar relatorio de aceite', detail:'Base consistente. Use os relatorios para comunicar status, riscos e recomendacao final.', primary:'Abrir relatorios' }, recommendationAttrs('reports', '')));

  let score = 100;
  if (!totalCases) score -= 30;
  if (!totalRuns) score -= 12;
  if (!milestones) score -= 8;
  if (!plans) score -= 8;
  if (totalTests && executionProgress < 50) score -= 14;
  if (totalTests && approvalRate < 75) score -= 10;
  score -= Math.min(18, failed * 4 + blocked * 3);
  score -= Math.min(14, bugsOpen * 3);
  score -= Math.min(10, staleRuns * 4 + overdueMilestones * 5);
  score -= Math.min(8, casesWithoutSteps ? Math.ceil((casesWithoutSteps / Math.max(totalCases, 1)) * 8) : 0);
  score = clampScore(score);
  const level = score >= 85 ? 'Alto nivel' : score >= 70 ? 'Controlado' : score >= 50 ? 'Em estruturacao' : 'Critico';
  const stage = !totalCases ? 'Preparar base' : !activeRuns ? 'Pronto para abrir execucao' : executionProgress < 100 ? 'Em execucao' : bugsOpen || failed || blocked ? 'Triagem e aceite' : 'Pronto para relatorio';
  const focus = recommendations[0] || {};
  const executiveSummary = `${level}: ${stage}. ${totalCases} caso(s), ${activeRuns} run(s) ativa(s), ${executionProgress}% executado(s), ${approvalRate}% aprovado(s), ${bugsOpen} bug(s) aberto(s).`;

  return {
    score,
    level,
    stage,
    focus,
    executiveSummary,
    metrics:{ totalCases, totalRuns, activeRuns, plans, milestones, bugsOpen, totalTests, executed, passed, failed, blocked, skipped, untested, retest, executionProgress, approvalRate, automationRate, casesWithoutSteps, failedNoDefect, staleRuns, overdueMilestones, emptyRuns },
    risks:risks.slice(0, 6),
    recommendations:recommendations.slice(0, 5),
    focusRuns,
    operatingModel:[
      { label:'Milestone', detail:'Define qual entrega, sprint ou release esta em validacao.' },
      { label:'Plano', detail:'Define estrategia, ambiente, build, browser e escopo.' },
      { label:'Run', detail:'E onde o teste acontece: status, comentario, evidencia e defeito.' },
      { label:'Relatorio', detail:'Fecha decisao: aprovado, aprovado com ressalva ou reprovado.' }
    ]
  };
}

function installCentralQa(app, deps) {
  const { db, requirePermission, ensureWorkSchema } = deps;
  const guard = requirePermission('qa_center');
  const api = '/api/centralqa';

  app.use(['/qa_center/_engine', '/qa_center/kiwi'], guard, (req, res) => res.redirect('/qa_center'));
  app.get(['/qa_center/native', '/qa_center/legacy'], guard, (req, res) => res.redirect('/qa_center'));

  app.use(api, guard, async (req, res, next) => {
    try {
        await ensureCentralQaSchema(db);
        if (typeof ensureWorkSchema === 'function') await ensureWorkSchema(db);
        await ensureCentralQaStarter(db);
      await ensureCentralQaProductionDefaults(db);
      await ensureCentralQaQualitySettings(db);
      if (String(process.env.CQA_LOAD_SAMPLE_DATA || '').toLowerCase() === 'true') {
        await ensureCentralQaSampleData(db);
      }
      const allowed = await enforceLocalRole(db, api, req, res);
      if (!allowed) return;
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get(/^\/qa_center(?:\/(?!_engine|kiwi|legacy|native).*)?$/, guard, async (req, res, next) => {
    try {
        await ensureCentralQaSchema(db);
        if (typeof ensureWorkSchema === 'function') await ensureWorkSchema(db);
        await ensureCentralQaStarter(db);
      await ensureCentralQaProductionDefaults(db);
      await ensureCentralQaQualitySettings(db);
      if (String(process.env.CQA_LOAD_SAMPLE_DATA || '').toLowerCase() === 'true') {
        await ensureCentralQaSampleData(db);
      }
      res.render('centralqa_app.html', res.locals.viewData({ endpoint:'qa_center' }));
    } catch (err) {
      next(err);
    }
  });

  app.get(`${api}/auth/me`, (req, res) => {
    res.json({ ok:true, user:publicUser(req.user), localRole:req.centralQaRole || 'Viewer', can:req.centralQaCan || permissionSetForRole('Viewer'), permissions:req.userPermissions || [] });
  });

  app.get(`${api}/bootstrap`, async (req, res) => {
    const visibility = projectVisibilitySql(req, 'p');
    const projects = await db.all('main', `SELECT p.*,
      (SELECT COUNT(*) FROM cqa_test_cases c WHERE c.project_id=p.id AND c.is_deleted=0) AS cases_count,
      (SELECT COUNT(*) FROM cqa_runs r WHERE r.project_id=p.id) AS runs_count
      FROM cqa_projects p WHERE ${visibility.clause}
      ORDER BY p.is_active DESC, p.updated_at DESC, p.name COLLATE NOCASE`, visibility.params);
    const activeProjectId = toInt(req.query.project_id, projects[0] && projects[0].id);
    const users = await db.all('main', 'SELECT * FROM cqa_users ORDER BY is_active DESC, name');
    const settings = await db.all('main', 'SELECT key,value FROM cqa_settings ORDER BY key');
    const unread = await db.scalar('main', 'SELECT COUNT(*) FROM cqa_notifications WHERE user_id=? AND lido=0', [req.centralQaUser && req.centralQaUser.id || 0]).catch(() => 0);
    res.json({ ok:true, user:publicUser(req.user), localUser:req.centralQaUser || null, localRole:req.centralQaRole || 'Viewer', can:req.centralQaCan || permissionSetForRole('Viewer'), unreadNotifications:unread, projects, activeProjectId, users, settings });
  });

  app.get(`${api}/dashboard`, async (req, res) => {
    const projectId = toInt(req.query.project_id);
    const where = projectId ? 'WHERE project_id=?' : '';
    const params = projectId ? [projectId] : [];
    const totalCases = await db.scalar('main', `SELECT COUNT(*) FROM cqa_test_cases ${where ? `${where} AND` : 'WHERE'} is_deleted=0`, params);
    const activeRuns = await db.scalar('main', `SELECT COUNT(*) FROM cqa_runs ${where ? `${where} AND` : 'WHERE'} status<>'Closed'`, params);
    const bugsOpen = await db.scalar('main', `SELECT COUNT(*) FROM cqa_defects ${where ? `${where} AND` : 'WHERE'} status NOT IN ('Closed','Cancelled')`, params);
    const statusRows = await db.all('main', `SELECT status, COUNT(*) AS total FROM cqa_run_cases ${where} GROUP BY status`, params);
    const status = RESULT_STATUS_DEFAULTS.map(name => {
      const found = statusRows.find(row => row.status === name);
      return Object.assign({ name, total:found ? found.total : 0 }, statusMeta(name));
    });
    const executed = status.filter(s => s.name !== 'Untested').reduce((sum, s) => sum + s.total, 0);
    const passed = status.find(s => s.name === 'Passed').total;
    const trend = await db.all('main', `SELECT substr(created_at,1,10) AS day, COUNT(*) AS total
      FROM cqa_results ${projectId ? 'WHERE run_id IN (SELECT id FROM cqa_runs WHERE project_id=?)' : ''}
      GROUP BY substr(created_at,1,10) ORDER BY day LIMIT 30`, params);
    const activity = await db.all('main', `SELECT * FROM cqa_activity ${where} ORDER BY id DESC LIMIT 12`, params);
    const intelligence = await projectIntelligence(db, projectId);
    res.json({
      ok:true,
      cards:{ totalCases, activeRuns, approvalRate:executed ? Math.round((passed / executed) * 100) : 0, bugsOpen },
      status,
      trend,
      activity,
      intelligence
    });
  });

  app.get(`${api}/projects`, async (req, res) => {
    const includeArchived = String(req.query.include_archived || '') === '1';
    const visibility = projectVisibilitySql(req, 'p');
    const status = String(req.query.status || '').toLowerCase();
    const q = String(req.query.q || '').trim();
    const limit = Math.min(100, Math.max(1, toInt(req.query.limit, 50)));
    const offset = Math.max(0, toInt(req.query.offset, 0));
    const filters = [];
    const params = [...visibility.params];
    if (!includeArchived || status === 'active') filters.push('p.is_active=1');
    if (status === 'archived') filters.push('p.is_active=0');
    if (q) {
      filters.push('(lower(p.name) LIKE lower(?) OR lower(coalesce(p.project_key,\'\')) LIKE lower(?) OR lower(coalesce(p.description,\'\')) LIKE lower(?))');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const where = `${visibility.clause}${filters.length ? ` AND ${filters.join(' AND ')}` : ''}`;
    const total = await db.scalar('main', `SELECT COUNT(*) FROM cqa_projects p WHERE ${where}`, params);
    const rows = await db.all('main', `SELECT p.*,
      (SELECT COUNT(*) FROM cqa_suites s WHERE s.project_id=p.id) AS suites_count,
      (SELECT COUNT(*) FROM cqa_test_cases c WHERE c.project_id=p.id AND c.is_deleted=0) AS cases_count,
      (SELECT COUNT(*) FROM cqa_plans pl WHERE pl.project_id=p.id) AS plans_count,
      (SELECT COUNT(*) FROM cqa_runs r WHERE r.project_id=p.id) AS runs_count,
      (SELECT COUNT(*) FROM cqa_milestones m WHERE m.project_id=p.id) AS milestones_count,
      (SELECT COUNT(*) FROM cqa_defects d WHERE d.project_id=p.id AND d.status NOT IN ('Closed','Cancelled')) AS bugs_count,
      (SELECT COUNT(*) FROM projetos w WHERE w.project_id=p.id AND coalesce(w.is_archived,0)=0) AS work_items_count,
      (SELECT COUNT(*) FROM work_sprints ws WHERE ws.project_id=p.id) AS sprints_count
      FROM cqa_projects p
      WHERE ${where}
      ORDER BY p.is_active DESC, p.updated_at DESC, p.name COLLATE NOCASE
      LIMIT ? OFFSET ?`, [...params, limit, offset]);
    res.json({ ok:true, rows, pagination:{ total, limit, offset, pages:Math.max(1, Math.ceil(total / limit)), page:Math.floor(offset / limit) + 1 } });
  });

  app.post(`${api}/projects`, async (req, res) => {
    const b = req.body || {};
    if (!String(b.name || '').trim()) return res.status(400).json({ ok:false, error:'Nome do projeto obrigatorio.' });
    const projectKey = String(b.project_key || slug(b.name).slice(0, 8).toUpperCase()).trim().toUpperCase();
    if (!projectKey) return res.status(400).json({ ok:false, error:'Chave do projeto obrigatoria.' });
    const duplicate = await db.get('main', 'SELECT id,name,project_key FROM cqa_projects WHERE lower(name)=lower(?) OR lower(project_key)=lower(?) LIMIT 1', [String(b.name).trim(), projectKey]);
    if (duplicate) return res.status(409).json({ ok:false, error:`Ja existe um projeto com este nome ou chave: ${duplicate.name} (${duplicate.project_key || duplicate.id}).` });
    const now = nowIso();
    const projectId = await db.transaction('main', async tx => {
      const row = await tx.insert('cqa_projects', {
        name:String(b.name).trim(),
        project_key:projectKey,
        description:b.description || '',
        type:b.type || 'Multi Suite',
        announcement:b.announcement || '',
        url:b.url || '',
        is_active:b.is_active === false ? 0 : 1,
        created_by:req.user && req.user.id,
        created_at:now,
        updated_at:now
      });
      const suite = await tx.insert('cqa_suites', { project_id:row.lastID, name:'Master', description:'Repositorio principal de casos.', is_active:1, created_at:now, updated_at:now });
      await tx.insert('cqa_sections', { project_id:row.lastID, suite_id:suite.lastID, parent_id:null, name:'Geral', description:'Secao inicial.', depth:0, order_index:1, is_active:1, created_at:now, updated_at:now });
      if (req.centralQaUser && req.centralQaUser.id) {
        await tx.insert('cqa_project_members', {
          project_id:row.lastID,
          user_id:req.centralQaUser.id,
          role:req.centralQaRole === 'Admin' ? 'Admin' : 'Lead',
          is_active:1,
          created_at:now,
          updated_at:now
        });
      }
      return row.lastID;
    });
    await logActivity(db, req, { project_id:projectId, entity_type:'project', entity_id:projectId, action:'created', summary:`Projeto criado: ${b.name}` });
    res.status(201).json({ ok:true, id:projectId });
  });

  app.get(`${api}/projects/:id`, async (req, res) => {
    const project = await db.get('main', 'SELECT * FROM cqa_projects WHERE id=?', [req.params.id]);
    if (!project) return res.status(404).json({ ok:false, error:'Projeto nao encontrado.' });
    res.json({ ok:true, project, counts:await projectCounts(db, project.id) });
  });

  app.get(`${api}/projects/:id/members`, async (req, res) => {
    const rows = await db.all('main', `SELECT u.id AS user_id,u.name,u.email,u.role AS global_role,u.is_active AS user_active,
        pm.id AS membership_id,pm.role AS project_role,pm.is_active AS membership_active
      FROM cqa_users u
      LEFT JOIN cqa_project_members pm ON pm.user_id=u.id AND pm.project_id=?
      ORDER BY u.is_active DESC,u.name`, [req.params.id]);
    res.json({ ok:true, rows, restricted:rows.some(row => row.membership_id && Number(row.membership_active) === 1) });
  });

  app.post(`${api}/projects/:id/members`, async (req, res) => {
    const b = req.body || {};
    const userId = toInt(b.user_id);
    if (!userId) return res.status(400).json({ ok:false, error:'Usuario obrigatorio.' });
    const role = normalizeLocalRole(b.role || 'Viewer');
    await db.run('main', `INSERT INTO cqa_project_members(project_id,user_id,role,is_active,created_at,updated_at)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role,is_active=1,updated_at=excluded.updated_at`, [
      req.params.id, userId, role, 1, nowIso(), nowIso()
    ]);
    await logActivity(db, req, { project_id:req.params.id, entity_type:'project_member', entity_id:userId, action:'updated', summary:`Acesso ao projeto atualizado para ${role}.` });
    res.json({ ok:true });
  });

  app.delete(`${api}/projects/:id/members/:userId`, async (req, res) => {
    await db.run('main', 'UPDATE cqa_project_members SET is_active=0,updated_at=? WHERE project_id=? AND user_id=?', [nowIso(), req.params.id, req.params.userId]);
    await logActivity(db, req, { project_id:req.params.id, entity_type:'project_member', entity_id:req.params.userId, action:'removed', summary:'Acesso ao projeto removido.' });
    res.json({ ok:true });
  });

  app.put(`${api}/projects/:id`, async (req, res) => {
    const current = await db.get('main', 'SELECT * FROM cqa_projects WHERE id=?', [req.params.id]);
    if (!current) return res.status(404).json({ ok:false, error:'Projeto nao encontrado.' });
    const data = pick(req.body || {}, ['name','project_key','description','type','announcement','url']);
    if (data.name !== undefined) data.name = String(data.name || '').trim();
    if (data.project_key !== undefined) data.project_key = String(data.project_key || '').trim().toUpperCase();
    if (!String(data.name === undefined ? current.name : data.name).trim()) return res.status(400).json({ ok:false, error:'Nome do projeto obrigatorio.' });
    if (!String(data.project_key === undefined ? current.project_key : data.project_key).trim()) return res.status(400).json({ ok:false, error:'Chave do projeto obrigatoria.' });
    const duplicate = await db.get('main', `SELECT id,name,project_key FROM cqa_projects
      WHERE id<>? AND (lower(name)=lower(?) OR lower(project_key)=lower(?)) LIMIT 1`, [
      req.params.id,
      data.name === undefined ? current.name : data.name,
      data.project_key === undefined ? current.project_key : data.project_key
    ]);
    if (duplicate) return res.status(409).json({ ok:false, error:`Ja existe um projeto com este nome ou chave: ${duplicate.name} (${duplicate.project_key || duplicate.id}).` });
    data.updated_at = nowIso();
    await db.updateById('main', 'cqa_projects', req.params.id, data);
    await logActivity(db, req, { project_id:req.params.id, entity_type:'project', entity_id:req.params.id, action:'updated', summary:'Projeto atualizado.' });
    res.json({ ok:true });
  });

  app.post(`${api}/projects/:id/restore`, async (req, res) => {
    const project = await db.get('main', 'SELECT * FROM cqa_projects WHERE id=?', [req.params.id]);
    if (!project) return res.status(404).json({ ok:false, error:'Projeto nao encontrado.' });
    if (Number(project.is_active) === 1) return res.status(409).json({ ok:false, error:'Este projeto ja esta ativo.' });
    await db.run('main', 'UPDATE cqa_projects SET is_active=1,archived_at=NULL,updated_at=? WHERE id=?', [nowIso(), req.params.id]);
    await logActivity(db, req, { project_id:req.params.id, entity_type:'project', entity_id:req.params.id, action:'restored', summary:'Projeto restaurado.' });
    res.json({ ok:true });
  });

  app.delete(`${api}/projects/:id`, async (req, res) => {
    const hard = String(req.query.hard || '') === '1';
    const project = await db.get('main', 'SELECT * FROM cqa_projects WHERE id=?', [req.params.id]);
    if (!project) return res.status(404).json({ ok:false, error:'Projeto nao encontrado.' });
    let replacement = null;
    if (hard) {
      if (!req.centralQaCan || !req.centralQaCan.admin) return res.status(403).json({ ok:false, error:'Exclusao permanente exige perfil Admin.' });
      if (Number(project.is_active) === 1) return res.status(409).json({ ok:false, error:'Arquive o projeto antes de exclui-lo definitivamente.' });
      if (String(req.body && req.body.confirm_name || '').trim() !== String(project.name || '').trim()) {
        return res.status(400).json({ ok:false, error:'Digite o nome exato do projeto para confirmar a exclusao permanente.' });
      }
      const counts = await projectCounts(db, project.id);
      const replacementId = toInt(req.body && req.body.replacement_project_id);
      if (counts.workItems || counts.sprints) {
        if (replacementId) replacement = await db.get('main', 'SELECT id,name FROM cqa_projects WHERE id=? AND id<>? AND is_active=1', [replacementId, project.id]);
        if (!replacement) {
          return res.status(409).json({
            ok:false,
            error:`Este projeto possui ${counts.workItems} item(ns) e ${counts.sprints} sprint(s) no modulo Trabalho. Selecione outro projeto ativo para transferi-los antes da exclusao.`
          });
        }
      }
      await db.transaction('main', async tx => {
        if (replacement) {
          await tx.run('UPDATE projetos SET project_id=?,milestone_id=NULL,updated_at=? WHERE project_id=?', [replacement.id, nowIso(), project.id]);
          await tx.run('UPDATE work_sprints SET project_id=?,milestone_id=NULL,updated_at=? WHERE project_id=?', [replacement.id, nowIso(), project.id]);
        }
        await tx.run('DELETE FROM cqa_results WHERE run_id IN (SELECT id FROM cqa_runs WHERE project_id=?)', [req.params.id]);
        await tx.run('DELETE FROM cqa_run_cases WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_defects WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_runs WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_plans WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_release_decisions WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_milestones WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_steps WHERE case_id IN (SELECT id FROM cqa_test_cases WHERE project_id=?)', [req.params.id]);
        await tx.run('DELETE FROM cqa_test_cases WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_sections WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_suites WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_activity WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_project_members WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_custom_fields WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_configurations WHERE project_id=?', [req.params.id]);
        await tx.run('DELETE FROM cqa_projects WHERE id=?', [req.params.id]);
      });
    } else {
      if (Number(project.is_active) === 0) return res.status(409).json({ ok:false, error:'Este projeto ja esta arquivado. Use restaurar ou excluir definitivamente.' });
      await db.run('main', 'UPDATE cqa_projects SET is_active=0, archived_at=?, updated_at=? WHERE id=?', [nowIso(), nowIso(), req.params.id]);
    }
    if (!hard) await logActivity(db, req, { project_id:req.params.id, entity_type:'project', entity_id:req.params.id, action:'archived', summary:'Projeto arquivado.' });
    res.json({ ok:true, transferred_to:replacement && replacement.id || null });
  });

  app.get(`${api}/projects/:id/suites`, async (req, res) => {
    const rows = await db.all('main', 'SELECT * FROM cqa_suites WHERE project_id=? AND is_active=1 ORDER BY name', [req.params.id]);
    res.json({ ok:true, rows });
  });

  app.post(`${api}/projects/:id/suites`, async (req, res) => {
    const b = req.body || {};
    if (!String(b.name || '').trim()) return res.status(400).json({ ok:false, error:'Nome da suite obrigatorio.' });
    const row = await db.insert('main', 'cqa_suites', { project_id:req.params.id, name:b.name, description:b.description || '', is_active:1, created_at:nowIso(), updated_at:nowIso() });
    await logActivity(db, req, { project_id:req.params.id, entity_type:'suite', entity_id:row.lastID, action:'created', summary:`Suite criada: ${b.name}` });
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.put(`${api}/suites/:id`, async (req, res) => {
    const suite = await db.get('main', 'SELECT * FROM cqa_suites WHERE id=?', [req.params.id]);
    if (!suite) return res.status(404).json({ ok:false, error:'Suite nao encontrada.' });
    const data = pick(req.body || {}, ['name','description','is_active']);
    if (!String(data.name || suite.name || '').trim()) return res.status(400).json({ ok:false, error:'Nome da suite obrigatorio.' });
    data.updated_at = nowIso();
    await db.updateById('main', 'cqa_suites', req.params.id, data);
    await logActivity(db, req, { project_id:suite.project_id, entity_type:'suite', entity_id:suite.id, action:'updated', summary:`Suite atualizada: ${data.name || suite.name}` });
    res.json({ ok:true });
  });

  app.delete(`${api}/suites/:id`, async (req, res) => {
    const suite = await db.get('main', 'SELECT * FROM cqa_suites WHERE id=?', [req.params.id]);
    if (!suite) return res.status(404).json({ ok:false, error:'Suite nao encontrada.' });
    await db.run('main', 'UPDATE cqa_suites SET is_active=0, updated_at=? WHERE id=?', [nowIso(), req.params.id]);
    await db.run('main', 'UPDATE cqa_sections SET is_active=0, updated_at=? WHERE suite_id=?', [nowIso(), req.params.id]);
    await logActivity(db, req, { project_id:suite.project_id, entity_type:'suite', entity_id:suite.id, action:'archived', summary:`Suite arquivada: ${suite.name}` });
    res.json({ ok:true });
  });

  app.get(`${api}/suites/:id/sections`, async (req, res) => {
    const rows = await db.all('main', 'SELECT * FROM cqa_sections WHERE suite_id=? AND is_active=1 ORDER BY parent_id, sort_order, order_index, name', [req.params.id]);
    res.json({ ok:true, rows, tree:buildTree(rows) });
  });

  app.post(`${api}/suites/:id/sections`, async (req, res) => {
    const suite = await db.get('main', 'SELECT * FROM cqa_suites WHERE id=?', [req.params.id]);
    if (!suite) return res.status(404).json({ ok:false, error:'Suite nao encontrada.' });
    const b = req.body || {};
    if (!String(b.name || '').trim()) return res.status(400).json({ ok:false, error:'Nome da secao obrigatorio.' });
    const parent = b.parent_id ? await db.get('main', 'SELECT * FROM cqa_sections WHERE id=?', [b.parent_id]) : null;
    const row = await db.insert('main', 'cqa_sections', {
      project_id:suite.project_id,
      suite_id:suite.id,
      parent_id:parent ? parent.id : null,
      name:b.name,
      description:b.description || '',
      depth:parent ? Number(parent.depth || 0) + 1 : 0,
      order_index:toInt(b.order_index, 999),
      is_active:1,
      created_at:nowIso(),
      updated_at:nowIso()
    });
    await logActivity(db, req, { project_id:suite.project_id, entity_type:'section', entity_id:row.lastID, action:'created', summary:`Secao criada: ${b.name}` });
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.put(`${api}/sections/:id`, async (req, res) => {
    const data = pick(req.body || {}, ['name','description','parent_id','order_index','is_active']);
    data.updated_at = nowIso();
    await db.updateById('main', 'cqa_sections', req.params.id, data);
    res.json({ ok:true });
  });

  app.delete(`${api}/sections/:id`, async (req, res) => {
    await db.run('main', 'UPDATE cqa_sections SET is_active=0, updated_at=? WHERE id=?', [nowIso(), req.params.id]);
    res.json({ ok:true });
  });

  app.patch(`${api}/sections/reorder`, async (req, res) => {
    const rows = Array.isArray(req.body) ? req.body : [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || {};
      if (!row.id) continue;
      await db.run('main', 'UPDATE cqa_sections SET sort_order=?, parent_id=coalesce(?, parent_id), updated_at=? WHERE id=?', [toInt(row.order, i + 1), row.parent_id || null, nowIso(), row.id]);
    }
    res.json({ ok:true, updated:rows.length });
  });

  app.get(`${api}/sections/:id/cases`, async (req, res) => {
    const rows = await db.all('main', `SELECT c.*, s.name AS section_name
      FROM cqa_test_cases c LEFT JOIN cqa_sections s ON s.id=c.section_id
      WHERE c.section_id=? AND c.is_deleted=0 ORDER BY c.sort_order, c.id`, [req.params.id]);
    res.json({ ok:true, rows });
  });

  app.get(`${api}/cases`, async (req, res) => {
    const where = ['c.is_deleted=0'];
    const params = [];
    for (const [field, column] of [['project_id','c.project_id'], ['suite_id','c.suite_id'], ['section_id','c.section_id'], ['status','c.status'], ['priority','c.priority'], ['type','c.type'], ['assigned_to','c.assigned_to'], ['milestone_id','c.milestone_id']]) {
      if (req.query[field]) { where.push(`${column}=?`); params.push(req.query[field]); }
    }
    if (req.query.q) {
      where.push('(lower(c.title) LIKE ? OR lower(c.preconditions) LIKE ? OR lower(c.refs) LIKE ?)');
      const q = `%${String(req.query.q).toLowerCase()}%`;
      params.push(q, q, q);
    }
    const rows = await db.all('main', `SELECT c.*, s.name AS section_name, su.name AS suite_name, u.name AS assigned_name
      FROM cqa_test_cases c
      LEFT JOIN cqa_sections s ON s.id=c.section_id
      LEFT JOIN cqa_suites su ON su.id=c.suite_id
      LEFT JOIN cqa_users u ON u.id=c.assigned_to
      WHERE ${where.join(' AND ')}
      ORDER BY s.sort_order, c.sort_order, c.updated_at DESC, c.id DESC LIMIT 600`, params);
    res.json({ ok:true, rows });
  });

  app.post(`${api}/cases`, async (req, res) => {
    const b = req.body || {};
    if (!String(b.title || '').trim()) return res.status(400).json({ ok:false, error:'Titulo do caso obrigatorio.' });
    if (!b.section_id) return res.status(400).json({ ok:false, error:'Secao obrigatoria.' });
    const section = await db.get('main', 'SELECT * FROM cqa_sections WHERE id=?', [b.section_id]);
    if (!section) return res.status(404).json({ ok:false, error:'Secao nao encontrada.' });
    const customValidation = await validateCustomFieldValues(db, 'case', section.project_id, b.custom_fields);
    if (!customValidation.ok) return res.status(400).json({ ok:false, error:customValidation.error });
    const caseStatuses = await configuredValues(db, 'case_statuses', CASE_STATUS_DEFAULTS);
    if (b.status && !caseStatuses.includes(String(b.status))) return res.status(400).json({ ok:false, error:'Status de caso invalido.' });
    const estimate = normalizeEstimateHours(b.estimate);
    if (!estimate.ok) return res.status(400).json({ ok:false, error:'Estimativa deve ser numerica e informada em horas.' });
    const now = nowIso();
    const sortOrder = await db.scalar('main', 'SELECT coalesce(MAX(sort_order),0) + 1 FROM cqa_test_cases WHERE section_id=? AND is_deleted=0', [section.id]).catch(() => 999);
    const steps = Array.isArray(b.steps) && b.steps.length ? b.steps : [{ action:b.action || '', expected_result:b.expected_result || '' }];
    const caseId = await db.transaction('main', async tx => {
      const row = await tx.insert('cqa_test_cases', {
        project_id:section.project_id,
        suite_id:section.suite_id,
        section_id:section.id,
        title:b.title,
        type:b.type || 'Functional',
        priority:b.priority || 'Medium',
        status:b.status || 'Untested',
        preconditions:b.preconditions || '',
        estimate:estimate.value,
        refs:b.refs || '',
        is_automated:b.is_automated ? 1 : 0,
        assigned_to:b.assigned_to || null,
        milestone_id:b.milestone_id || null,
        custom_fields:jsonText(customValidation.values),
        created_by:req.user && req.user.id,
        updated_by:req.user && req.user.id,
        created_at:now,
        updated_at:now,
        is_deleted:0,
        sort_order:sortOrder || 999
      });
      for (let i = 0; i < steps.length; i++) {
        await tx.insert('cqa_steps', { case_id:row.lastID, order_index:i + 1, action:steps[i].action || '', expected_result:steps[i].expected_result || '' });
      }
      return row.lastID;
    });
    await logActivity(db, req, { project_id:section.project_id, entity_type:'case', entity_id:caseId, action:'created', summary:`Caso criado: ${b.title}` });
    res.status(201).json({ ok:true, id:caseId });
  });

  app.get(`${api}/cases/:id`, async (req, res, next) => {
    if (req.params.id === 'export') return next();
    const row = await caseWithSteps(db, req.params.id);
    if (!row) return res.status(404).json({ ok:false, error:'Caso nao encontrado.' });
    res.json({ ok:true, row });
  });

  app.get(`${api}/cases/:id/detail`, async (req, res) => {
    const row = await caseWithSteps(db, req.params.id);
    if (!row) return res.status(404).json({ ok:false, error:'Caso nao encontrado.' });
    row.results = await db.all('main', `SELECT rs.*, r.name AS run_name, r.config, u.name AS user_name, rc.status AS current_status
      FROM cqa_results rs
      LEFT JOIN cqa_runs r ON r.id=rs.run_id
      LEFT JOIN cqa_users u ON u.id=rs.user_id
      LEFT JOIN cqa_run_cases rc ON rc.id=rs.run_case_id
      WHERE rs.case_id=? ORDER BY rs.id DESC LIMIT 50`, [req.params.id]);
    row.results.forEach(r => { r.attachments = jsonParse(r.attachments, []); });
    row.defects = await db.all('main', `SELECT d.*, r.name AS run_name, u.name AS assigned_name
      FROM cqa_defects d
      LEFT JOIN cqa_runs r ON r.id=d.run_id
      LEFT JOIN cqa_users u ON u.id=d.assigned_to
      WHERE d.case_id=? ORDER BY d.id DESC`, [req.params.id]);
    row.audit = await db.all('main', `SELECT a.*, u.name AS user_name
      FROM cqa_audit a LEFT JOIN cqa_users u ON u.id=a.user_id
      WHERE a.entity_type='case' AND a.entity_id=? ORDER BY a.id DESC LIMIT 100`, [req.params.id]);
    res.json({ ok:true, row });
  });

  app.put(`${api}/cases/:id`, async (req, res) => {
    const b = req.body || {};
    const current = await db.get('main', 'SELECT * FROM cqa_test_cases WHERE id=?', [req.params.id]);
    if (!current) return res.status(404).json({ ok:false, error:'Caso nao encontrado.' });
    if (b.custom_fields !== undefined) {
      const customValidation = await validateCustomFieldValues(db, 'case', current.project_id, b.custom_fields);
      if (!customValidation.ok) return res.status(400).json({ ok:false, error:customValidation.error });
      b.custom_fields = customValidation.values;
    }
    if (b.status !== undefined) {
      const caseStatuses = await configuredValues(db, 'case_statuses', CASE_STATUS_DEFAULTS);
      if (!caseStatuses.includes(String(b.status))) return res.status(400).json({ ok:false, error:'Status de caso invalido.' });
    }
    const data = pick(b, ['title','type','priority','status','preconditions','estimate','refs','is_automated','assigned_to','milestone_id','section_id']);
    if (data.estimate !== undefined) {
      const estimate = normalizeEstimateHours(data.estimate);
      if (!estimate.ok) return res.status(400).json({ ok:false, error:'Estimativa deve ser numerica e informada em horas.' });
      data.estimate = estimate.value;
    }
    if (data.section_id) {
      const section = await db.get('main', 'SELECT * FROM cqa_sections WHERE id=?', [data.section_id]);
      if (section) {
        data.project_id = section.project_id;
        data.suite_id = section.suite_id;
      }
    }
    if (b.custom_fields !== undefined) data.custom_fields = jsonText(b.custom_fields || {});
    data.updated_by = req.user && req.user.id;
    data.updated_at = nowIso();
    await db.transaction('main', async tx => {
      await tx.updateById('cqa_test_cases', req.params.id, data);
      if (Array.isArray(b.steps)) {
        await tx.run('DELETE FROM cqa_steps WHERE case_id=?', [req.params.id]);
        for (let i = 0; i < b.steps.length; i++) {
          await tx.insert('cqa_steps', { case_id:req.params.id, order_index:i + 1, action:b.steps[i].action || '', expected_result:b.steps[i].expected_result || '' });
        }
      }
    });
    await auditChanges(db, req, 'case', req.params.id, current, Object.assign({}, current, data), Object.keys(data));
    if (Array.isArray(b.steps)) {
      await addAuditEvent(db, req, 'case', req.params.id, 'steps', 'updated', `${b.steps.length} passo(s)`);
    }
    await logActivity(db, req, { project_id:current.project_id, entity_type:'case', entity_id:req.params.id, action:'updated', summary:`Caso atualizado: ${data.title || current.title}` });
    res.json({ ok:true });
  });

  app.delete(`${api}/cases/:id`, async (req, res) => {
    await db.run('main', 'UPDATE cqa_test_cases SET is_deleted=1, updated_at=? WHERE id=?', [nowIso(), req.params.id]);
    res.json({ ok:true });
  });

  app.patch(`${api}/cases/reorder`, async (req, res) => {
    const rows = Array.isArray(req.body) ? req.body : [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || {};
      if (!row.id) continue;
      const data = { sort_order:toInt(row.order, i + 1), updated_at:nowIso() };
      if (row.section_id) data.section_id = row.section_id;
      await db.updateById('main', 'cqa_test_cases', row.id, data);
    }
    res.json({ ok:true, updated:rows.length });
  });

  app.post(`${api}/cases/:id/clone`, async (req, res) => {
    const row = await caseWithSteps(db, req.params.id);
    if (!row) return res.status(404).json({ ok:false, error:'Caso nao encontrado.' });
    const created = await db.insert('main', 'cqa_test_cases', {
      project_id:row.project_id, suite_id:row.suite_id, section_id:row.section_id,
      title:`${row.title} (copy)`, type:row.type, priority:row.priority, status:'Untested',
      preconditions:row.preconditions, estimate:row.estimate, refs:row.refs, is_automated:row.is_automated,
      assigned_to:row.assigned_to, milestone_id:row.milestone_id, custom_fields:jsonText(row.custom_fields || {}),
      created_by:req.user && req.user.id, updated_by:req.user && req.user.id, created_at:nowIso(), updated_at:nowIso(), is_deleted:0, sort_order:row.sort_order || 999
    });
    for (const step of row.steps) await db.insert('main', 'cqa_steps', { case_id:created.lastID, order_index:step.order_index, action:step.action, expected_result:step.expected_result });
    res.status(201).json({ ok:true, id:created.lastID });
  });

  app.post(`${api}/cases/:id/review`, async (req, res) => {
    const row = await db.get('main', 'SELECT * FROM cqa_test_cases WHERE id=? AND is_deleted=0', [req.params.id]);
    if (!row) return res.status(404).json({ ok:false, error:'Caso nao encontrado.' });
    const action = String(req.body && req.body.action || '');
    const comment = String(req.body && req.body.comment || '').trim();
    const role = req.centralQaRole || 'Viewer';
    const transitions = {
      submit:{ from:['Draft','Needs Update'], to:'Review', min:'Tester' },
      approve:{ from:['Review','Draft','Needs Update'], to:'Approved', min:'Lead' },
      reject:{ from:['Review'], to:'Needs Update', min:'Lead', comment:true },
      obsolete:{ from:['Approved','Review','Draft','Needs Update'], to:'Obsolete', min:'Lead' }
    };
    const transition = transitions[action];
    if (!transition) return res.status(400).json({ ok:false, error:'Acao de revisao invalida.' });
    if (localRoleRank(role) < localRoleRank(transition.min)) return res.status(403).json({ ok:false, error:'Perfil sem permissao para esta transicao.' });
    if (!transition.from.includes(row.status)) return res.status(409).json({ ok:false, error:`Status atual (${row.status}) nao permite esta transicao.` });
    if (transition.comment && !comment) return res.status(400).json({ ok:false, error:'Comentario obrigatorio para solicitar ajuste.' });
    await db.run('main', 'UPDATE cqa_test_cases SET status=?, updated_by=?, updated_at=? WHERE id=?', [transition.to, req.user && req.user.id || null, nowIso(), row.id]);
    await addAuditEvent(db, req, 'case', row.id, 'status', row.status, transition.to);
    if (comment) await addAuditEvent(db, req, 'case', row.id, `review:${action}`, '', comment);
    await logActivity(db, req, { project_id:row.project_id, entity_type:'case', entity_id:row.id, action:`review:${action}`, summary:`Caso ${row.title} movido para ${transition.to}` });
    res.json({ ok:true, status:transition.to });
  });

  app.post(`${api}/cases/import`, async (req, res) => {
    const { section_id, suite_id, project_id, csv } = req.body || {};
    const rows = parseCsv(csv);
    if (!rows.length) return res.status(400).json({ ok:false, error:'CSV vazio.' });
    const headers = rows.shift();
    if (!headers || !headers.length) return res.status(400).json({ ok:false, error:'Cabecalho CSV obrigatorio.' });

    let fallbackSection = section_id ? await db.get('main', 'SELECT * FROM cqa_sections WHERE id=? AND is_active=1', [section_id]) : null;
    let suite = null;
    if (fallbackSection) suite = await db.get('main', 'SELECT * FROM cqa_suites WHERE id=?', [fallbackSection.suite_id]);
    if (!suite && suite_id) suite = await db.get('main', 'SELECT * FROM cqa_suites WHERE id=?', [suite_id]);
    if (!suite && project_id) suite = await db.get('main', 'SELECT * FROM cqa_suites WHERE project_id=? AND is_active=1 ORDER BY id LIMIT 1', [project_id]);
    if (!suite) return res.status(400).json({ ok:false, error:'Suite ou secao obrigatoria para importar.' });
    if (!fallbackSection) {
      fallbackSection = await db.get('main', 'SELECT * FROM cqa_sections WHERE suite_id=? AND is_active=1 ORDER BY order_index,id LIMIT 1', [suite.id]);
    }
    if (!fallbackSection) {
      const created = await db.insert('main', 'cqa_sections', {
        project_id:suite.project_id,
        suite_id:suite.id,
        parent_id:null,
        name:'Importados',
        description:'Casos importados via CSV.',
        depth:0,
        order_index:1,
        is_active:1,
        created_at:nowIso(),
        updated_at:nowIso()
      });
      fallbackSection = await db.get('main', 'SELECT * FROM cqa_sections WHERE id=?', [created.lastID]);
    }

    let imported = 0;
    const errors = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const get = csvGetter(headers, row);
      const title = get('Title', 'Titulo', 'Case Title', 'Test Case', 'Name') || row[0];
      if (!String(title || '').trim()) {
        errors.push({ line:i + 2, error:'Titulo vazio.' });
        continue;
      }
      const section = await ensureImportSection(db, suite, fallbackSection, get('Section', 'Secao', 'Suite Section', 'Folder'));
      const automationId = get('Automation ID', 'Automation Id', 'ID Automacao', 'Automacao ID');
      const template = get('Template', 'Modelo') || 'Test Case (Steps)';
      const automatedRaw = get('Automated', 'Automatizado', 'Automation', 'Automacao');
      const customFields = { template, automation_id:automationId };
      const sortOrder = await db.scalar('main', 'SELECT coalesce(MAX(sort_order),0) + 1 FROM cqa_test_cases WHERE section_id=? AND is_deleted=0', [section.id]).catch(() => i + 1);
      const created = await db.insert('main', 'cqa_test_cases', {
        project_id:section.project_id,
        suite_id:section.suite_id,
        section_id:section.id,
        title:String(title).trim(),
        type:get('Type', 'Tipo') || 'Functional',
        priority:get('Priority', 'Prioridade') || 'Medium',
        status:get('Status', 'Case Status', 'Status do Caso') || 'Untested',
        preconditions:get('Preconditions', 'Pre-condicoes', 'Pre Condicoes', 'Prerequisites') || '',
        estimate:get('Estimate', 'Estimativa') || '',
        refs:get('References', 'Refs', 'Referencia', 'Referencias') || '',
        is_automated:(automationId || /^sim|yes|true|1$/i.test(automatedRaw)) ? 1 : 0,
        assigned_to:null,
        milestone_id:null,
        custom_fields:jsonText(customFields),
        created_by:req.user && req.user.id,
        updated_by:req.user && req.user.id,
        created_at:nowIso(),
        updated_at:nowIso(),
        is_deleted:0,
        sort_order:sortOrder || i + 1
      });
      const steps = csvStepRows(headers, row, get);
      for (let stepIndex = 0; stepIndex < steps.length; stepIndex++) {
        await db.insert('main', 'cqa_steps', {
          case_id:created.lastID,
          order_index:stepIndex + 1,
          action:steps[stepIndex].action || '',
          expected_result:steps[stepIndex].expected_result || ''
        });
      }
      imported++;
    }
    await logActivity(db, req, { project_id:suite.project_id, entity_type:'case', entity_id:null, action:'imported', summary:`${imported} caso(s) importado(s) via CSV` });
    res.json({ ok:true, imported, errors });
  });

  app.get(`${api}/cases/export`, async (req, res) => {
    const projectId = req.query.project_id;
    const runId = req.query.run_id;
    const params = [];
    let rows;
    if (runId) {
      params.push(runId);
      if (projectId) params.push(projectId);
      rows = await db.all('main', `SELECT c.id, c.title, c.type, c.priority, c.status, c.refs, c.estimate, c.preconditions, c.is_automated, c.custom_fields,
          s.name AS section_name, r.name AS run_name, rc.status AS run_status, rc.last_comment, rc.defects, u.name AS assigned_name
        FROM cqa_run_cases rc
        JOIN cqa_test_cases c ON c.id=rc.case_id
        JOIN cqa_runs r ON r.id=rc.run_id
        LEFT JOIN cqa_sections s ON s.id=c.section_id
        LEFT JOIN cqa_users u ON u.id=rc.assigned_to
        WHERE rc.run_id=? AND c.is_deleted=0 ${projectId ? 'AND c.project_id=?' : ''}
        ORDER BY s.sort_order, c.sort_order, c.id`, params);
    } else {
      if (projectId) params.push(projectId);
      rows = await db.all('main', `SELECT c.id, c.title, c.type, c.priority, c.status, c.refs, c.estimate, c.preconditions, c.is_automated, c.custom_fields,
          s.name AS section_name, '' AS run_name, '' AS run_status, '' AS last_comment, '' AS defects, '' AS assigned_name
        FROM cqa_test_cases c LEFT JOIN cqa_sections s ON s.id=c.section_id
        WHERE c.is_deleted=0 ${projectId ? 'AND c.project_id=?' : ''}
        ORDER BY s.sort_order, c.sort_order, c.id`, params);
    }
    for (const row of rows) {
      const fields = jsonParse(row.custom_fields, {});
      const steps = await db.all('main', 'SELECT action, expected_result FROM cqa_steps WHERE case_id=? ORDER BY order_index,id', [row.id]);
      row.template = fields.template || 'Test Case (Steps)';
      row.automation_id = fields.automation_id || '';
      row.automated = row.is_automated ? 'Yes' : 'No';
      row.steps = steps.map((step, index) => `${index + 1}. ${step.action || ''}`).join('\n');
      row.expected_result = steps.map((step, index) => `${index + 1}. ${step.expected_result || ''}`).join('\n');
    }
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename=${runId ? `centralqa_run_${runId}_cases.csv` : 'centralqa_cases.csv'}`);
    const columns = [
      { key:'id', label:'ID' },
      { key:'section_name', label:'Section' },
      { key:'title', label:'Title' },
      { key:'template', label:'Template' },
      { key:'type', label:'Type' },
      { key:'priority', label:'Priority' },
      { key:'status', label:'Status' },
      { key:'estimate', label:'Estimate' },
      { key:'refs', label:'References' },
      { key:'automation_id', label:'Automation ID' },
      { key:'automated', label:'Automated' },
      { key:'preconditions', label:'Preconditions' },
      { key:'steps', label:'Steps' },
      { key:'expected_result', label:'Expected Result' }
    ];
    if (runId) {
      columns.push(
        { key:'run_name', label:'Run' },
        { key:'run_status', label:'Run Status' },
        { key:'assigned_name', label:'Assigned To' },
        { key:'last_comment', label:'Last Comment' },
        { key:'defects', label:'Defects' }
      );
    }
    res.end(csvRows(rows, columns));
  });

  app.get(`${api}/plans`, async (req, res) => {
    const rows = await db.all('main', `SELECT p.*, m.name AS milestone_name,
      (SELECT COUNT(*) FROM cqa_runs r WHERE r.plan_id=p.id) AS runs_count
      FROM cqa_plans p LEFT JOIN cqa_milestones m ON m.id=p.milestone_id
      ${req.query.project_id ? 'WHERE p.project_id=?' : ''} ORDER BY p.updated_at DESC`, req.query.project_id ? [req.query.project_id] : []);
    rows.forEach(r => { r.configurations = jsonParse(r.configurations, []); r.custom_fields = jsonParse(r.custom_fields, {}); });
    res.json({ ok:true, rows });
  });

  app.post(`${api}/plans`, async (req, res) => {
    const b = req.body || {};
    if (!b.project_id || !b.name) return res.status(400).json({ ok:false, error:'Projeto e nome do plano sao obrigatorios.' });
    const customValidation = await validateCustomFieldValues(db, 'plan', b.project_id, b.custom_fields);
    if (!customValidation.ok) return res.status(400).json({ ok:false, error:customValidation.error });
    const row = await db.insert('main', 'cqa_plans', {
      project_id:b.project_id, name:b.name, description:b.description || '', milestone_id:b.milestone_id || null,
      configurations:jsonText(b.configurations || []), status:b.status || 'Open',
      custom_fields:jsonText(customValidation.values),
      created_by:req.user && req.user.id, created_at:nowIso(), updated_at:nowIso()
    });
    await logActivity(db, req, { project_id:b.project_id, entity_type:'plan', entity_id:row.lastID, action:'created', summary:`Plano criado: ${b.name}` });
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.get(`${api}/plans/:id`, async (req, res) => {
    const row = await db.get('main', 'SELECT * FROM cqa_plans WHERE id=?', [req.params.id]);
    if (!row) return res.status(404).json({ ok:false, error:'Plano nao encontrado.' });
    row.configurations = jsonParse(row.configurations, []);
    row.custom_fields = jsonParse(row.custom_fields, {});
    row.runs = await db.all('main', 'SELECT * FROM cqa_runs WHERE plan_id=? ORDER BY id DESC', [row.id]);
    for (const run of row.runs) Object.assign(run, await runSummary(db, run.id));
    const runIds = row.runs.map(r => r.id);
    if (runIds.length) {
      const marks = runIds.map(() => '?').join(',');
      const statusRows = await db.all('main', `SELECT status, COUNT(*) AS total FROM cqa_run_cases WHERE run_id IN (${marks}) GROUP BY status`, runIds);
      row.summary = statusRows.reduce((acc, item) => { acc[item.status] = item.total; return acc; }, {});
      const total = statusRows.reduce((sum, item) => sum + item.total, 0);
      const passed = row.summary.Passed || 0;
      const executed = total - (row.summary.Untested || 0);
      row.summary.total = total;
      row.summary.progress = total ? Math.round((executed / total) * 100) : 0;
      row.summary.approvalRate = executed ? Math.round((passed / executed) * 100) : 0;
    } else {
      row.summary = { total:0, progress:0, approvalRate:0 };
    }
    res.json({ ok:true, row });
  });

  app.get(`${api}/plans/:id/matrix`, async (req, res) => {
    const plan = await db.get('main', 'SELECT * FROM cqa_plans WHERE id=?', [req.params.id]);
    if (!plan) return res.status(404).json({ ok:false, error:'Plano nao encontrado.' });
    const runs = await db.all('main', 'SELECT id, name, config, status, assigned_to FROM cqa_runs WHERE plan_id=? ORDER BY id', [plan.id]);
    const configurations = runs.map(run => ({ id:run.id, name:run.config || run.name, run_id:run.id, status:run.status }));
    const cases = await db.all('main', `SELECT DISTINCT c.id, c.title, c.priority, c.status, s.name AS section_name
      FROM cqa_run_cases rc
      JOIN cqa_test_cases c ON c.id=rc.case_id
      LEFT JOIN cqa_sections s ON s.id=c.section_id
      JOIN cqa_runs r ON r.id=rc.run_id
      WHERE r.plan_id=?
      ORDER BY s.sort_order, c.sort_order, c.id`, [plan.id]);
    const resultRows = await db.all('main', `SELECT rc.case_id, r.id AS run_id, coalesce(r.config,r.name) AS config, rc.status, rc.updated_at, rc.defects
      FROM cqa_run_cases rc JOIN cqa_runs r ON r.id=rc.run_id
      WHERE r.plan_id=?`, [plan.id]);
    const results = {};
    for (const row of resultRows) {
      if (!results[row.case_id]) results[row.case_id] = {};
      results[row.case_id][row.run_id] = { status:row.status, defects:row.defects || '', updated_at:row.updated_at || '' };
    }
    res.json({ ok:true, plan:Object.assign({}, plan, { configurations:jsonParse(plan.configurations, []) }), cases, configurations, results });
  });

  app.put(`${api}/plans/:id`, async (req, res) => {
    const current = await db.get('main', 'SELECT * FROM cqa_plans WHERE id=?', [req.params.id]);
    if (!current) return res.status(404).json({ ok:false, error:'Plano nao encontrado.' });
    const data = pick(req.body || {}, ['name','description','milestone_id','status']);
    if (req.body.configurations !== undefined) data.configurations = jsonText(req.body.configurations || []);
    if (req.body.custom_fields !== undefined) {
      const customValidation = await validateCustomFieldValues(db, 'plan', current.project_id, req.body.custom_fields);
      if (!customValidation.ok) return res.status(400).json({ ok:false, error:customValidation.error });
      data.custom_fields = jsonText(customValidation.values);
    }
    data.updated_at = nowIso();
    await db.updateById('main', 'cqa_plans', req.params.id, data);
    await auditChanges(db, req, 'plan', req.params.id, current, Object.assign({}, current, data), Object.keys(data));
    res.json({ ok:true });
  });

  app.delete(`${api}/plans/:id`, async (req, res) => {
    await db.transaction('main', async tx => {
      await tx.run('UPDATE cqa_runs SET plan_id=NULL, updated_at=? WHERE plan_id=?', [nowIso(), req.params.id]);
      await tx.run('DELETE FROM cqa_plans WHERE id=?', [req.params.id]);
    });
    res.json({ ok:true });
  });

  app.get(`${api}/projects/:id/runs`, async (req, res) => {
    const rows = await db.all('main', `SELECT r.*, p.name AS plan_name, m.name AS milestone_name, u.name AS assigned_name
      FROM cqa_runs r
      LEFT JOIN cqa_plans p ON p.id=r.plan_id
      LEFT JOIN cqa_milestones m ON m.id=r.milestone_id
      LEFT JOIN cqa_users u ON u.id=r.assigned_to
      WHERE r.project_id=? ORDER BY r.updated_at DESC, r.id DESC`, [req.params.id]);
    for (const row of rows) Object.assign(row, await runSummary(db, row.id));
    res.json({ ok:true, rows });
  });

  app.post(`${api}/runs`, async (req, res) => {
    const b = req.body || {};
    if (!b.project_id || !b.name) return res.status(400).json({ ok:false, error:'Projeto e nome da run sao obrigatorios.' });
    const customValidation = await validateCustomFieldValues(db, 'run', b.project_id, b.custom_fields);
    if (!customValidation.ok) return res.status(400).json({ ok:false, error:customValidation.error });
    let caseIds = Array.isArray(b.case_ids) ? b.case_ids : [];
    if (!caseIds.length) {
      const rows = await db.all('main', `SELECT id FROM cqa_test_cases WHERE project_id=? AND is_deleted=0 ${b.suite_id ? 'AND suite_id=?' : ''} ORDER BY id`, b.suite_id ? [b.project_id, b.suite_id] : [b.project_id]);
      caseIds = rows.map(r => r.id);
    }
    const cases = [];
    for (const caseId of caseIds) {
      const c = await caseWithSteps(db, caseId);
      if (c && Number(c.project_id) === Number(b.project_id)) cases.push(c);
    }
    const runId = await db.transaction('main', async tx => {
      const run = await tx.insert('cqa_runs', {
        plan_id:b.plan_id || null, project_id:b.project_id, suite_id:b.suite_id || null,
        milestone_id:b.milestone_id || null, name:b.name, description:b.description || '',
        config:b.config || '', assigned_to:b.assigned_to || null, status:'Open',
        custom_fields:jsonText(customValidation.values),
        created_by:req.user && req.user.id, created_at:nowIso(), updated_at:nowIso()
      });
      for (const c of cases) {
        await tx.insert('cqa_run_cases', {
          run_id:run.lastID, case_id:c.id, project_id:b.project_id, status:'Untested',
          assigned_to:b.assigned_to || c.assigned_to || null, snapshot_json:jsonText(c), elapsed:'',
          last_comment:'', defects:'', updated_at:nowIso()
        });
      }
      return run.lastID;
    });
    await logActivity(db, req, { project_id:b.project_id, entity_type:'run', entity_id:runId, action:'created', summary:`Run criada: ${b.name}` });
    res.status(201).json({ ok:true, id:runId, tests:cases.length });
  });

  app.get(`${api}/runs/:id`, async (req, res) => {
    const row = await db.get('main', `SELECT r.*, p.name AS plan_name, m.name AS milestone_name, su.name AS suite_name, u.name AS assigned_name
      FROM cqa_runs r
      LEFT JOIN cqa_plans p ON p.id=r.plan_id
      LEFT JOIN cqa_milestones m ON m.id=r.milestone_id
      LEFT JOIN cqa_suites su ON su.id=r.suite_id
      LEFT JOIN cqa_users u ON u.id=r.assigned_to
      WHERE r.id=?`, [req.params.id]);
    if (!row) return res.status(404).json({ ok:false, error:'Run nao encontrada.' });
    row.custom_fields = jsonParse(row.custom_fields, {});
    Object.assign(row, await runSummary(db, row.id));
    res.json({ ok:true, row });
  });

  app.put(`${api}/runs/:id`, async (req, res) => {
    const current = await db.get('main', 'SELECT * FROM cqa_runs WHERE id=?', [req.params.id]);
    if (!current) return res.status(404).json({ ok:false, error:'Run nao encontrada.' });
    if (current.status === 'Closed') return res.status(409).json({ ok:false, error:'Run fechada nao pode ser editada.' });
    const data = pick(req.body || {}, ['name','description','plan_id','suite_id','milestone_id','config','assigned_to','status']);
    if (req.body.custom_fields !== undefined) {
      const customValidation = await validateCustomFieldValues(db, 'run', current.project_id, req.body.custom_fields);
      if (!customValidation.ok) return res.status(400).json({ ok:false, error:customValidation.error });
      data.custom_fields = jsonText(customValidation.values);
    }
    data.updated_at = nowIso();
    await db.updateById('main', 'cqa_runs', req.params.id, data);
    await auditChanges(db, req, 'run', req.params.id, current, Object.assign({}, current, data), Object.keys(data));
    res.json({ ok:true });
  });

  app.delete(`${api}/runs/:id`, async (req, res) => {
    await db.transaction('main', async tx => {
      await tx.run('DELETE FROM cqa_results WHERE run_id=?', [req.params.id]);
      await tx.run('UPDATE cqa_defects SET run_id=NULL, run_case_id=NULL, updated_at=? WHERE run_id=?', [nowIso(), req.params.id]);
      await tx.run('DELETE FROM cqa_run_cases WHERE run_id=?', [req.params.id]);
      await tx.run('DELETE FROM cqa_runs WHERE id=?', [req.params.id]);
    });
    res.json({ ok:true });
  });

  app.get(`${api}/runs/:id/tests`, async (req, res) => {
    const rows = await db.all('main', `SELECT rc.*, c.title, c.type, c.priority, c.status AS case_status, s.name AS section_name, u.name AS assigned_name
      FROM cqa_run_cases rc
      JOIN cqa_test_cases c ON c.id=rc.case_id
      LEFT JOIN cqa_sections s ON s.id=c.section_id
      LEFT JOIN cqa_users u ON u.id=rc.assigned_to
      WHERE rc.run_id=? ORDER BY s.sort_order, c.sort_order, c.id`, [req.params.id]);
    rows.forEach(r => { r.snapshot = jsonParse(r.snapshot_json, {}); r.status_meta = statusMeta(r.status); });
    res.json({ ok:true, rows });
  });

  app.post(`${api}/runs/:id/close`, async (req, res) => {
    const pending = await db.scalar('main', "SELECT COUNT(*) FROM cqa_run_cases WHERE run_id=? AND status='Untested'", [req.params.id]);
    if (pending && !req.body.force) return res.status(409).json({ ok:false, error:`Ainda existem ${pending} teste(s) nao executados.`, pending });
    const run = await db.get('main', 'SELECT * FROM cqa_runs WHERE id=?', [req.params.id]);
    await db.run('main', "UPDATE cqa_runs SET status='Closed', closed_at=?, updated_at=? WHERE id=?", [nowIso(), nowIso(), req.params.id]);
    await addAuditEvent(db, req, 'run', req.params.id, 'status', run && run.status, 'Closed');
    if (run && run.assigned_to) await notifyUser(db, run.assigned_to, 'run_closed', `Execucao fechada: ${run.name}`);
    res.json({ ok:true });
  });

  app.post(`${api}/runs/:id/automation/upload`, automationUpload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ ok:false, error:'Arquivo de automacao obrigatorio.' });
    const run = await db.get('main', 'SELECT * FROM cqa_runs WHERE id=?', [req.params.id]);
    if (!run) return res.status(404).json({ ok:false, error:'Run nao encontrada.' });
    if (run.status === 'Closed') return res.status(409).json({ ok:false, error:'Run fechada nao recebe importacao de automacao.' });
    let items;
    try {
      items = parseAutomationPayload(req.file.originalname, req.file.buffer.toString('utf8'));
    } catch (err) {
      return res.status(400).json({ ok:false, error:'Nao foi possivel ler o arquivo. Use XML JUnit ou JSON Playwright/Cypress.' });
    }
    const runCases = await db.all('main', `SELECT rc.*, c.title
      FROM cqa_run_cases rc JOIN cqa_test_cases c ON c.id=rc.case_id
      WHERE rc.run_id=?`, [run.id]);
    const imported = [];
    const unmatched = [];
    const userId = req.centralQaUser && req.centralQaUser.id || null;
    for (const item of items) {
      const match = bestCaseMatch(item.title, runCases);
      if (!match) {
        unmatched.push({ title:item.title, status:item.status });
        continue;
      }
      const comment = item.status === 'Failed'
        ? (item.error || `Falha importada de automacao: ${item.title}`)
        : `Resultado importado de automacao: ${item.title}`;
      const result = await db.insert('main', 'cqa_results', {
        run_case_id:match.id,
        run_id:run.id,
        case_id:match.case_id,
        user_id:userId,
        status:item.status,
        comment,
        elapsed:item.duration || '',
        defects:'',
        attachments:'[]',
        evidence_url:'',
        automated_import:1,
        created_at:nowIso()
      });
      await db.run('main', 'UPDATE cqa_run_cases SET status=?, elapsed=?, last_comment=?, updated_at=? WHERE id=?', [item.status, item.duration || '', comment, nowIso(), match.id]);
      if (item.status === 'Failed' && match.assigned_to) await notifyUser(db, match.assigned_to, 'test_failed', `Automacao marcou falha no caso: ${match.title}`);
      imported.push({ result_id:result.lastID, run_case_id:match.id, case_id:match.case_id, case_title:match.title, automation_title:item.title, status:item.status });
    }
    await logActivity(db, req, { project_id:run.project_id, entity_type:'run', entity_id:run.id, action:'automation_import', summary:`${imported.length} resultado(s) importado(s) de automacao` });
    res.json({ ok:true, total:items.length, imported, unmatched });
  });

  app.get(`${api}/runs/:id/results`, async (req, res) => {
    const rows = await db.all('main', `SELECT rs.*, u.name AS user_name, c.title AS case_title
      FROM cqa_results rs
      LEFT JOIN cqa_users u ON u.id=rs.user_id
      LEFT JOIN cqa_test_cases c ON c.id=rs.case_id
      WHERE rs.run_id=? ORDER BY rs.id DESC`, [req.params.id]);
    rows.forEach(r => { r.attachments = jsonParse(r.attachments, []); r.custom_fields = jsonParse(r.custom_fields, {}); });
    res.json({ ok:true, rows });
  });

  app.post(`${api}/tests/:id/results`, async (req, res) => {
    const b = req.body || {};
    const runCase = await db.get('main', 'SELECT * FROM cqa_run_cases WHERE id=?', [req.params.id]);
    if (!runCase) return res.status(404).json({ ok:false, error:'Teste da run nao encontrado.' });
    const run = await db.get('main', 'SELECT * FROM cqa_runs WHERE id=?', [runCase.run_id]);
    if (run && run.status === 'Closed') return res.status(409).json({ ok:false, error:'Run fechada nao recebe novos resultados.' });
    const status = b.status || 'Untested';
      const resultStatuses = await configuredValues(db, 'result_statuses', RESULT_STATUS_DEFAULTS);
    if (!resultStatuses.includes(String(status))) return res.status(400).json({ ok:false, error:'Status de resultado invalido.' });
    if (status === 'Untested') return res.status(400).json({ ok:false, error:'Depois de executar, o teste nao pode voltar para Untested.' });
    if (['Failed','Blocked','Retest'].includes(status) && !String(b.comment || '').trim()) return res.status(400).json({ ok:false, error:'Falha, bloqueio ou reteste exigem comentario.' });
    const userId = b.user_id || (req.centralQaUser && req.centralQaUser.id) || null;
    const attachments = Array.isArray(b.attachments) ? b.attachments : [];
    const customValidation = await validateCustomFieldValues(db, 'result', runCase.project_id, b.custom_fields);
    if (!customValidation.ok) return res.status(400).json({ ok:false, error:customValidation.error });
    const createDefect = status === 'Failed' && (b.defect_title || b.defects);
    const resultId = await db.transaction('main', async tx => {
      const result = await tx.insert('cqa_results', {
        run_case_id:runCase.id, run_id:runCase.run_id, case_id:runCase.case_id, user_id:userId,
        status, comment:b.comment || '', elapsed:b.elapsed || '', defects:b.defects || '',
        attachments:jsonText(attachments), evidence_url:b.evidence_url || '', automated_import:0,
        custom_fields:jsonText(customValidation.values), created_at:nowIso()
      });
      await tx.run('UPDATE cqa_run_cases SET status=?, elapsed=?, last_comment=?, defects=?, evidence_url=coalesce(nullif(?, \'\'), evidence_url), updated_at=? WHERE id=?', [status, b.elapsed || '', b.comment || '', b.defects || '', b.evidence_url || '', nowIso(), runCase.id]);
      if (createDefect) {
        await tx.insert('cqa_defects', {
          project_id:runCase.project_id, run_id:runCase.run_id, run_case_id:runCase.id, case_id:runCase.case_id,
          title:b.defect_title || b.defects || 'Defeito reportado na execucao',
          description:b.comment || '',
          status:'Open', severity:b.severity || 'Medium', priority:b.priority || 'Medium',
          external_system:b.external_system || 'Manual', external_id:b.defects || '', external_url:b.external_url || '',
          created_by:req.user && req.user.id, assigned_to:null, created_at:nowIso(), updated_at:nowIso()
        });
      }
      return result.lastID;
    });
    if (createDefect) {
      await notifyRoles(db, ['Lead','Admin'], 'defect_created', `Defeito criado na execucao: ${b.defect_title || b.defects}`);
    }
    if (status === 'Failed' && runCase.assigned_to) await notifyUser(db, runCase.assigned_to, 'test_failed', `Caso atribuido a voce falhou na execucao #${runCase.run_id}.`);
    await logActivity(db, req, { project_id:runCase.project_id, entity_type:'result', entity_id:resultId, action:'created', summary:`Resultado registrado: ${status}` });
    res.status(201).json({ ok:true, id:resultId });
  });

  app.post(`${api}/results/:id/evidence/upload`, evidenceUpload.any(), async (req, res) => {
    const uploadedFiles = (req.files && req.files.length ? req.files : (req.file ? [req.file] : []));
    if (!uploadedFiles.length) return res.status(400).json({ ok:false, error:'Arquivo de evidencia obrigatorio.' });
    const result = await db.get('main', 'SELECT * FROM cqa_results WHERE id=?', [req.params.id]);
    if (!result) return res.status(404).json({ ok:false, error:'Resultado nao encontrado.' });
    const folder = path.join(CENTRALQA_UPLOAD_ROOT, 'evidencias', String(result.run_id), String(result.case_id));
    await fs.promises.mkdir(folder, { recursive:true });
    const attachments = jsonParse(result.attachments, []);
    const savedFiles = [];
    for (let i = 0; i < uploadedFiles.length; i++) {
      const uploadedFile = uploadedFiles[i];
      const safeName = safeFileName(uploadedFile.originalname);
      const fileName = `${Date.now()}_${i + 1}_${safeName}`;
      const target = path.join(folder, fileName);
      await fs.promises.writeFile(target, uploadedFile.buffer);
      const url = `/uploads/centralqa/evidencias/${result.run_id}/${result.case_id}/${fileName}`;
      const item = { name:uploadedFile.originalname, type:uploadedFile.mimetype || 'file', url, size:uploadedFile.size };
      attachments.push(item);
      savedFiles.push(item);
    }
    const mainUrl = savedFiles[0].url;
    await db.run('main', 'UPDATE cqa_results SET evidence_url=?, attachments=? WHERE id=?', [mainUrl, jsonText(attachments), req.params.id]);
    await db.run('main', 'UPDATE cqa_run_cases SET evidence_url=? WHERE id=?', [mainUrl, result.run_case_id]);
    await addAuditEvent(db, req, 'result', req.params.id, 'evidence_url', '', savedFiles.map(file => file.url).join(', '));
    res.status(201).json({ ok:true, url:mainUrl, files:savedFiles, attachments });
  });

  app.get(`${api}/cases/:id/results`, async (req, res) => {
    const rows = await db.all('main', `SELECT rs.*, r.name AS run_name, u.name AS user_name
      FROM cqa_results rs
      LEFT JOIN cqa_runs r ON r.id=rs.run_id
      LEFT JOIN cqa_users u ON u.id=rs.user_id
      WHERE rs.case_id=? ORDER BY rs.id DESC`, [req.params.id]);
    res.json({ ok:true, rows });
  });

  app.get(`${api}/milestones`, async (req, res) => {
    const rows = await db.all('main', `SELECT m.*,
      (SELECT COUNT(*) FROM cqa_runs r WHERE r.milestone_id=m.id) AS runs_count,
      (SELECT COUNT(*) FROM cqa_plans p WHERE p.milestone_id=m.id) AS plans_count,
      (SELECT COUNT(*) FROM projetos w WHERE w.milestone_id=m.id AND coalesce(w.is_archived,0)=0) AS work_count,
      (SELECT COUNT(*) FROM work_sprints s WHERE s.milestone_id=m.id) AS sprints_count
      FROM cqa_milestones m ${req.query.project_id ? 'WHERE m.project_id=?' : ''} ORDER BY m.due_on, m.id`, req.query.project_id ? [req.query.project_id] : []);
    res.json({ ok:true, rows });
  });

  app.get(`${api}/milestones/:id/detail`, async (req, res) => {
    const milestone = await db.get('main', `SELECT m.*,p.name AS project_name,p.project_key
      FROM cqa_milestones m JOIN cqa_projects p ON p.id=m.project_id WHERE m.id=?`, [req.params.id]);
    if (!milestone) return res.status(404).json({ ok:false, error:'Entrega nao encontrada.' });
    const [plans, runs, work, sprints, defects, decisions, testRows] = await Promise.all([
      db.all('main', `SELECT p.*,
        (SELECT COUNT(*) FROM cqa_runs r WHERE r.plan_id=p.id) AS runs_count
        FROM cqa_plans p WHERE p.milestone_id=? ORDER BY p.id DESC`, [milestone.id]),
      db.all('main', `SELECT r.*,
        COUNT(rc.id) AS total,
        SUM(CASE WHEN rc.status<>'Untested' THEN 1 ELSE 0 END) AS executed,
        SUM(CASE WHEN rc.status='Passed' THEN 1 ELSE 0 END) AS passed,
        SUM(CASE WHEN rc.status='Failed' THEN 1 ELSE 0 END) AS failed,
        SUM(CASE WHEN rc.status='Blocked' THEN 1 ELSE 0 END) AS blocked,
        SUM(CASE WHEN rc.status='Retest' THEN 1 ELSE 0 END) AS retest,
        SUM(CASE WHEN rc.status='Untested' THEN 1 ELSE 0 END) AS untested
        FROM cqa_runs r LEFT JOIN cqa_run_cases rc ON rc.run_id=r.id
        WHERE r.milestone_id=? GROUP BY r.id ORDER BY CASE r.status WHEN 'Open' THEN 0 ELSE 1 END,r.id DESC`, [milestone.id]),
      db.all('main', `SELECT w.*,s.name AS sprint_name FROM projetos w
        LEFT JOIN work_sprints s ON s.id=w.sprint_id
        WHERE w.milestone_id=? AND coalesce(w.is_archived,0)=0
        ORDER BY CASE WHEN lower(coalesce(w.status,'')) LIKE '%bloq%' THEN 0 WHEN lower(coalesce(w.status,'')) LIKE '%concl%' THEN 2 ELSE 1 END,w.id DESC`, [milestone.id]),
      db.all('main', 'SELECT * FROM work_sprints WHERE milestone_id=? ORDER BY start_on,id', [milestone.id]),
      db.all('main', `SELECT d.*,r.name AS run_name,c.title AS case_title
        FROM cqa_defects d
        LEFT JOIN cqa_runs r ON r.id=d.run_id
        LEFT JOIN cqa_test_cases c ON c.id=d.case_id
        WHERE r.milestone_id=? OR c.milestone_id=?
        ORDER BY CASE lower(coalesce(d.severity,'')) WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,d.id DESC`, [milestone.id, milestone.id]),
      db.all('main', 'SELECT * FROM cqa_release_decisions WHERE milestone_id=? ORDER BY id DESC LIMIT 30', [milestone.id]),
      db.all('main', `SELECT rc.status,COUNT(*) AS total FROM cqa_run_cases rc
        JOIN cqa_runs r ON r.id=rc.run_id WHERE r.milestone_id=? GROUP BY rc.status`, [milestone.id])
    ]);
    const tests = { Passed:0, Failed:0, Blocked:0, Skipped:0, Untested:0, Retest:0 };
    for (const row of testRows) tests[row.status] = Number(row.total || 0);
    tests.total = Object.values(tests).reduce((sum, value) => sum + Number(value || 0), 0);
    tests.executed = tests.total - tests.Untested;
    tests.progress = tests.total ? Math.round((tests.executed / tests.total) * 100) : 0;
    tests.approval = tests.executed ? Math.round((tests.Passed / tests.executed) * 100) : 0;
    const workSummary = {
      total:work.length,
      done:work.filter(item => /concl|done|closed/i.test(String(item.status || ''))).length,
      blocked:work.filter(item => /bloq|block/i.test(String(item.status || ''))).length
    };
    workSummary.progress = workSummary.total ? Math.round((workSummary.done / workSummary.total) * 100) : 0;
    const openDefects = defects.filter(item => !/closed|cancelled|resolved|done|concl/i.test(String(item.status || '')));
    const criticalDefects = openDefects.filter(item => /critical|high|critico|alto/i.test(String(item.severity || item.priority || '')));
    const checks = [
      { key:'scope', label:'Escopo definido', passed:work.length > 0 || plans.length > 0, detail:`${work.length} demanda(s) e ${plans.length} plano(s)` },
      { key:'coverage', label:'Cobertura executavel', passed:tests.total > 0, detail:`${tests.total} teste(s) nas execucoes` },
      { key:'execution', label:'Execucao concluida', passed:tests.total > 0 && tests.Untested === 0, detail:`${tests.Untested} teste(s) pendente(s)` },
      { key:'quality', label:'Testes sem risco aberto', passed:tests.total > 0 && tests.Failed + tests.Blocked + tests.Retest === 0, detail:`${tests.Failed} falha(s), ${tests.Blocked} bloqueado(s), ${tests.Retest} reteste(s)` },
      { key:'defects', label:'Sem defeito critico aberto', passed:criticalDefects.length === 0, detail:`${criticalDefects.length} critico(s)/alto(s) aberto(s)` },
      { key:'work', label:'Sem demanda bloqueada', passed:workSummary.blocked === 0, detail:`${workSummary.blocked} demanda(s) bloqueada(s)` }
    ];
    const passedChecks = checks.filter(check => check.passed).length;
    const score = Math.round((passedChecks / checks.length) * 100);
    const gateStatus = score === 100 ? 'Ready' : tests.total && tests.Untested === 0 && passedChecks >= checks.length - 2 ? 'At Risk' : (work.length || plans.length || runs.length ? 'Not Ready' : 'Not Started');
    res.json({
      ok:true,
      milestone,
      plans,
      runs,
      work,
      sprints,
      defects,
      decisions,
      latestDecision:decisions[0] || null,
      summary:{
        work:workSummary,
        tests,
        defects:{ total:defects.length, open:openDefects.length, critical:criticalDefects.length },
        plans:plans.length,
        runs:runs.length
      },
      gate:{ status:gateStatus, score, passed:passedChecks, total:checks.length, checks }
    });
  });

  app.post(`${api}/milestones/:id/decision`, async (req, res) => {
    const milestone = await db.get('main', 'SELECT * FROM cqa_milestones WHERE id=?', [req.params.id]);
    if (!milestone) return res.status(404).json({ ok:false, error:'Entrega nao encontrada.' });
    const b = req.body || {};
    const allowed = ['Approved','Approved with restrictions','Blocked','Pending'];
    if (!allowed.includes(String(b.decision || ''))) return res.status(400).json({ ok:false, error:'Decisao de release invalida.' });
    if (b.decision !== 'Pending' && !String(b.rationale || '').trim()) return res.status(400).json({ ok:false, error:'Registre a justificativa da decisao.' });
    const actor = req.centralQaUser || req.user || {};
    const row = await db.insert('main', 'cqa_release_decisions', {
      milestone_id:milestone.id,
      project_id:milestone.project_id,
      decision:b.decision,
      rationale:String(b.rationale || '').trim(),
      conditions:String(b.conditions || '').trim(),
      decided_by:actor.id || null,
      decided_by_name:actor.name || actor.username || 'Usuario',
      created_at:nowIso()
    });
    await logActivity(db, req, {
      project_id:milestone.project_id,
      entity_type:'release_decision',
      entity_id:row.lastID,
      action:'created',
      summary:`Decisao da entrega ${milestone.name}: ${b.decision}`
    });
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.post(`${api}/milestones`, async (req, res) => {
    const b = req.body || {};
    if (!b.project_id || !b.name) return res.status(400).json({ ok:false, error:'Projeto e nome do milestone sao obrigatorios.' });
    const row = await db.insert('main', 'cqa_milestones', {
      project_id:b.project_id, name:b.name, description:b.description || '',
      start_on:b.start_on || '', due_on:b.due_on || '', is_completed:b.is_completed ? 1 : 0,
      created_at:nowIso(), updated_at:nowIso()
    });
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.put(`${api}/milestones/:id`, async (req, res) => {
    const data = pick(req.body || {}, ['name','description','start_on','due_on','is_completed']);
    data.updated_at = nowIso();
    await db.updateById('main', 'cqa_milestones', req.params.id, data);
    res.json({ ok:true });
  });

  app.delete(`${api}/milestones/:id`, async (req, res) => {
    await db.transaction('main', async tx => {
      await tx.run('UPDATE cqa_plans SET milestone_id=NULL, updated_at=? WHERE milestone_id=?', [nowIso(), req.params.id]);
      await tx.run('UPDATE cqa_runs SET milestone_id=NULL, updated_at=? WHERE milestone_id=?', [nowIso(), req.params.id]);
      await tx.run('UPDATE cqa_test_cases SET milestone_id=NULL, updated_at=? WHERE milestone_id=?', [nowIso(), req.params.id]);
      await tx.run('UPDATE projetos SET milestone_id=NULL, updated_at=? WHERE milestone_id=?', [nowIso(), req.params.id]);
      await tx.run('UPDATE work_sprints SET milestone_id=NULL, updated_at=? WHERE milestone_id=?', [nowIso(), req.params.id]);
      await tx.run('DELETE FROM cqa_release_decisions WHERE milestone_id=?', [req.params.id]);
      await tx.run('DELETE FROM cqa_milestones WHERE id=?', [req.params.id]);
    });
    res.json({ ok:true });
  });

  app.get(`${api}/defects`, async (req, res) => {
    const rows = await db.all('main', `SELECT d.*, c.title AS case_title, r.name AS run_name
      FROM cqa_defects d
      LEFT JOIN cqa_test_cases c ON c.id=d.case_id
      LEFT JOIN cqa_runs r ON r.id=d.run_id
      ${req.query.project_id ? 'WHERE d.project_id=?' : ''}
      ORDER BY d.id DESC`, req.query.project_id ? [req.query.project_id] : []);
    rows.forEach(row => { row.custom_fields = jsonParse(row.custom_fields, {}); });
    res.json({ ok:true, rows });
  });

  app.post(`${api}/defects`, async (req, res) => {
    const b = req.body || {};
    if (!b.project_id || !b.title) return res.status(400).json({ ok:false, error:'Projeto e titulo do defeito sao obrigatorios.' });
    const customValidation = await validateCustomFieldValues(db, 'defect', b.project_id, b.custom_fields);
    if (!customValidation.ok) return res.status(400).json({ ok:false, error:customValidation.error });
    const row = await db.insert('main', 'cqa_defects', {
      project_id:b.project_id, run_id:b.run_id || null, run_case_id:b.run_case_id || null, case_id:b.case_id || null,
      title:b.title, description:b.description || '', status:b.status || 'Open',
      severity:b.severity || 'Medium', priority:b.priority || 'Medium',
      external_system:b.external_system || 'Manual', external_id:b.external_id || '', external_url:b.external_url || '',
      custom_fields:jsonText(customValidation.values),
      created_by:req.user && req.user.id, assigned_to:b.assigned_to || null, created_at:nowIso(), updated_at:nowIso()
    });
    await notifyRoles(db, ['Lead','Admin'], 'defect_created', `Defeito criado: ${b.title}`);
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.put(`${api}/defects/:id`, async (req, res) => {
    const current = await db.get('main', 'SELECT * FROM cqa_defects WHERE id=?', [req.params.id]);
    if (!current) return res.status(404).json({ ok:false, error:'Defeito nao encontrado.' });
    const data = pick(req.body || {}, ['title','description','status','severity','priority','external_system','external_id','external_url','assigned_to']);
    if (req.body.custom_fields !== undefined) {
      const customValidation = await validateCustomFieldValues(db, 'defect', current.project_id, req.body.custom_fields);
      if (!customValidation.ok) return res.status(400).json({ ok:false, error:customValidation.error });
      data.custom_fields = jsonText(customValidation.values);
    }
    data.updated_at = nowIso();
    await db.updateById('main', 'cqa_defects', req.params.id, data);
    await auditChanges(db, req, 'defect', req.params.id, current, Object.assign({}, current, data), Object.keys(data));
    res.json({ ok:true });
  });

  app.get(`${api}/reports/run/:id`, async (req, res) => {
    const run = await db.get('main', 'SELECT * FROM cqa_runs WHERE id=?', [req.params.id]);
    if (!run) return res.status(404).json({ ok:false, error:'Run nao encontrada.' });
    const summary = await runSummary(db, run.id);
    const byTester = await db.all('main', `SELECT coalesce(u.name,'Sem responsavel') AS name, rc.status, COUNT(*) AS total
      FROM cqa_run_cases rc LEFT JOIN cqa_users u ON u.id=rc.assigned_to
      WHERE rc.run_id=? GROUP BY coalesce(u.name,'Sem responsavel'), rc.status`, [run.id]);
    res.json({ ok:true, run, summary, byTester });
  });

  app.get(`${api}/reports/project/:id`, async (req, res) => {
    const project = await db.get('main', 'SELECT * FROM cqa_projects WHERE id=?', [req.params.id]);
    if (!project) return res.status(404).json({ ok:false, error:'Projeto nao encontrado.' });
    const counts = await projectCounts(db, project.id);
    const byStatus = await db.all('main', 'SELECT status, COUNT(*) AS total FROM cqa_run_cases WHERE project_id=? GROUP BY status', [project.id]);
    const byPriority = await db.all('main', 'SELECT priority, COUNT(*) AS total FROM cqa_test_cases WHERE project_id=? AND is_deleted=0 GROUP BY priority', [project.id]);
    res.json({ ok:true, project, counts, byStatus, byPriority });
  });

  app.get(`${api}/reports/activity`, async (req, res) => {
    const rows = await db.all('main', `SELECT * FROM cqa_activity ${req.query.project_id ? 'WHERE project_id=?' : ''} ORDER BY id DESC LIMIT 200`, req.query.project_id ? [req.query.project_id] : []);
    res.json({ ok:true, rows });
  });

  app.get(`${api}/audit`, async (req, res) => {
    const { entity_type, entity_id } = req.query;
    const where = [];
    const params = [];
    if (entity_type) { where.push('a.entity_type=?'); params.push(entity_type); }
    if (entity_id) { where.push('a.entity_id=?'); params.push(entity_id); }
    const rows = await db.all('main', `SELECT a.*, u.name AS user_name
      FROM cqa_audit a LEFT JOIN cqa_users u ON u.id=a.user_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY a.id DESC LIMIT 300`, params);
    res.json({ ok:true, rows });
  });

  app.get(`${api}/notifications`, async (req, res) => {
    const userId = req.centralQaUser && req.centralQaUser.id || 0;
    const rows = await db.all('main', 'SELECT * FROM cqa_notifications WHERE user_id=? ORDER BY lido ASC, id DESC LIMIT 50', [userId]);
    const unread = rows.filter(r => !r.lido).length;
    res.json({ ok:true, unread, rows });
  });

  app.post(`${api}/notifications/:id/read`, async (req, res) => {
    const userId = req.centralQaUser && req.centralQaUser.id || 0;
    await db.run('main', 'UPDATE cqa_notifications SET lido=1 WHERE id=? AND user_id=?', [req.params.id, userId]);
    res.json({ ok:true });
  });

  app.get(`${api}/reports/executive`, async (req, res) => {
    const projectId = toInt(req.query.project_id);
    const period = toInt(req.query.period, 30);
    const since = new Date(Date.now() - period * 24 * 60 * 60 * 1000).toISOString();
    const projectFilter = projectId ? 'WHERE r.project_id=?' : '';
    const params = projectId ? [projectId] : [];
    const runRows = await db.all('main', `SELECT r.*, u.name AS assigned_name
      FROM cqa_runs r LEFT JOIN cqa_users u ON u.id=r.assigned_to
      ${projectFilter} ORDER BY r.updated_at DESC LIMIT 100`, params);
    const runSummaries = [];
    for (const run of runRows) runSummaries.push(Object.assign({}, run, await runSummary(db, run.id)));

    const releaseRows = await db.all('main', `SELECT m.id, m.name,
        COUNT(DISTINCT r.id) AS runs,
        SUM(CASE WHEN rc.status='Passed' THEN 1 ELSE 0 END) AS passed,
        SUM(CASE WHEN rc.status='Failed' THEN 1 ELSE 0 END) AS failed,
        SUM(CASE WHEN rc.status='Blocked' THEN 1 ELSE 0 END) AS blocked,
        SUM(CASE WHEN rc.status='Skipped' THEN 1 ELSE 0 END) AS skipped,
        SUM(CASE WHEN rc.status='Retest' THEN 1 ELSE 0 END) AS retest,
        COUNT(rc.id) AS total
      FROM cqa_milestones m
      LEFT JOIN cqa_runs r ON r.milestone_id=m.id
      LEFT JOIN cqa_run_cases rc ON rc.run_id=r.id
      ${projectId ? 'WHERE m.project_id=?' : ''}
      GROUP BY m.id, m.name ORDER BY m.due_on DESC, m.id DESC`, projectId ? [projectId] : []);
    const releaseHealth = releaseRows.map(row => {
      const executed = Number(row.passed || 0) + Number(row.failed || 0) + Number(row.blocked || 0) + Number(row.skipped || 0) + Number(row.retest || 0);
      const approval = executed ? Math.round((Number(row.passed || 0) / executed) * 100) : 0;
      return Object.assign(row, {
        approval,
        semaphore:approval >= 90 ? 'green' : approval >= 70 ? 'yellow' : 'red'
      });
    });

    const failureRanking = await db.all('main', `SELECT c.id AS case_id, c.title, s.name AS section_name, u.name AS assigned_name,
        COUNT(rs.id) AS failures, MAX(rs.created_at) AS last_failure
      FROM cqa_results rs
      JOIN cqa_test_cases c ON c.id=rs.case_id
      LEFT JOIN cqa_sections s ON s.id=c.section_id
      LEFT JOIN cqa_users u ON u.id=c.assigned_to
      WHERE rs.status='Failed' ${projectId ? 'AND c.project_id=?' : ''}
      GROUP BY c.id, c.title, s.name, u.name
      ORDER BY failures DESC, last_failure DESC LIMIT 10`, projectId ? [projectId] : []);

    const productivity = await db.all('main', `SELECT coalesce(u.name,'Sem usuario') AS user_name,
        COUNT(rs.id) AS executed,
        SUM(CASE WHEN rs.status='Passed' THEN 1 ELSE 0 END) AS passed,
        SUM(CASE WHEN rs.status='Failed' THEN 1 ELSE 0 END) AS failed,
        AVG(CASE WHEN replace(rs.elapsed,'m','') GLOB '[0-9]*' THEN CAST(replace(rs.elapsed,'m','') AS REAL) ELSE NULL END) AS avg_elapsed
      FROM cqa_results rs
      LEFT JOIN cqa_users u ON u.id=rs.user_id
      JOIN cqa_runs r ON r.id=rs.run_id
      WHERE rs.created_at>=? ${projectId ? 'AND r.project_id=?' : ''}
      GROUP BY coalesce(u.name,'Sem usuario')
      ORDER BY executed DESC`, projectId ? [since, projectId] : [since]);

    const traceability = await db.all('main', `SELECT c.refs, c.id AS case_id, c.title, c.status AS case_status,
        rc.status AS latest_status, r.name AS run_name, rs.created_at AS last_result_at
      FROM cqa_test_cases c
      LEFT JOIN cqa_run_cases rc ON rc.case_id=c.id
      LEFT JOIN cqa_runs r ON r.id=rc.run_id
      LEFT JOIN cqa_results rs ON rs.id=(SELECT id FROM cqa_results WHERE case_id=c.id ORDER BY id DESC LIMIT 1)
      WHERE c.is_deleted=0 ${projectId ? 'AND c.project_id=?' : ''}
      GROUP BY c.id
      ORDER BY c.refs, c.id LIMIT 400`, projectId ? [projectId] : []);

    res.json({ ok:true, runSummaries, releaseHealth, failureRanking, productivity, traceability });
  });

  app.get(`${api}/users`, async (req, res) => {
    const rows = await db.all('main', 'SELECT * FROM cqa_users ORDER BY is_active DESC, name');
    res.json({ ok:true, rows });
  });

  app.post(`${api}/users`, async (req, res) => {
    const b = req.body || {};
    if (!b.name) return res.status(400).json({ ok:false, error:'Nome obrigatorio.' });
    const row = await db.insert('main', 'cqa_users', {
      name:b.name, email:b.email || '', role:b.role || 'Tester', avatar:b.avatar || String(b.name).slice(0,1).toUpperCase(),
      is_active:b.is_active === false ? 0 : 1, created_at:nowIso(), updated_at:nowIso()
    });
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.put(`${api}/users/:id`, async (req, res) => {
    const data = pick(req.body || {}, ['name','email','role','avatar','is_active']);
    data.updated_at = nowIso();
    await db.updateById('main', 'cqa_users', req.params.id, data);
    res.json({ ok:true });
  });

  app.delete(`${api}/users/:id`, async (req, res) => {
    await db.run('main', 'UPDATE cqa_users SET is_active=0, updated_at=? WHERE id=?', [nowIso(), req.params.id]);
    res.json({ ok:true });
  });

  app.get(`${api}/settings`, async (req, res) => {
    const projectId = toInt(req.query.project_id);
    const customFields = await db.all('main', `SELECT * FROM cqa_custom_fields
      ${projectId ? 'WHERE project_id IS NULL OR project_id=?' : ''}
      ORDER BY entity_type,label`, projectId ? [projectId] : []);
    const configurations = await db.all('main', `SELECT * FROM cqa_configurations
      ${projectId ? 'WHERE project_id IS NULL OR project_id=?' : ''}
      ORDER BY group_name,name`, projectId ? [projectId] : []);
    const raw = await db.all('main', 'SELECT key,value FROM cqa_settings ORDER BY key');
    res.json({ ok:true, customFields:customFields.map(f => Object.assign(f, { options:jsonParse(f.options, []) })), configurations, settings:Object.fromEntries(raw.map(r => [r.key, jsonParse(r.value, r.value)])) });
  });

  app.post(`${api}/settings`, async (req, res) => {
    const allowed = ['jira_url','jira_project','github_repo','webhook_url','result_statuses','case_statuses','case_template'];
    const b = req.body || {};
    const now = nowIso();
    for (const key of allowed) {
      if (b[key] === undefined) continue;
      let value = b[key];
      if (key === 'case_statuses') value = [...new Set([...CASE_STATUS_DEFAULTS, ...(Array.isArray(value) ? value : [])])];
      if (key === 'result_statuses') value = [...new Set([...RESULT_STATUS_DEFAULTS, ...(Array.isArray(value) ? value : [])])];
      await db.run('main', 'INSERT OR REPLACE INTO cqa_settings(key,value,updated_at) VALUES(?,?,?)', [key, jsonText(value), now]);
    }
    await logActivity(db, req, { project_id:b.project_id || null, entity_type:'settings', entity_id:null, action:'updated', summary:'Configuracoes do Central QA atualizadas.' });
    res.json({ ok:true });
  });

  app.post(`${api}/settings/custom-fields`, async (req, res) => {
    const b = req.body || {};
    if (!b.entity_type || !b.label || !b.type) return res.status(400).json({ ok:false, error:'Entidade, label e tipo sao obrigatorios.' });
    const row = await db.insert('main', 'cqa_custom_fields', {
      project_id:b.project_id || null, entity_type:b.entity_type, label:b.label, type:b.type,
      options:jsonText(b.options || []), is_required:b.is_required ? 1 : 0, created_at:nowIso(), updated_at:nowIso()
    });
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.delete(`${api}/settings/custom-fields/:id`, async (req, res) => {
    await db.run('main', 'DELETE FROM cqa_custom_fields WHERE id=?', [req.params.id]);
    res.json({ ok:true });
  });

  app.post(`${api}/settings/configurations`, async (req, res) => {
    const b = req.body || {};
    if (!b.name || !b.group_name) return res.status(400).json({ ok:false, error:'Nome e grupo obrigatorios.' });
    const row = await db.insert('main', 'cqa_configurations', { project_id:b.project_id || null, name:b.name, group_name:b.group_name, created_at:nowIso() });
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.delete(`${api}/settings/configurations/:id`, async (req, res) => {
    await db.run('main', 'DELETE FROM cqa_configurations WHERE id=?', [req.params.id]);
    res.json({ ok:true });
  });
}

module.exports = { installCentralQa, ensureCentralQaSchema, ensureCentralQaStarter, ensureCentralQaProductionDefaults, ensureCentralQaSampleData, requireLocalRole };
