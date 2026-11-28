function nowIso() {
  return new Date().toISOString();
}

function toInt(value, fallback=null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function toNumber(value, fallback=null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function jsonParse(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch (err) { return fallback; }
}

function jsonText(value) {
  return JSON.stringify(value === undefined ? null : value);
}

async function ensureColumn(db, table, column, definition) {
  const columns = await db.columns('main', table).catch(() => []);
  if (!columns.some(item => item.name === column)) {
    await db.run('main', `ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function ensureWorkSchema(db) {
  for (const [column, definition] of [
    ['project_id', 'INTEGER'],
    ['issue_key', 'TEXT'],
    ['issue_type', "TEXT DEFAULT 'Task'"],
    ['parent_id', 'INTEGER'],
    ['sprint_id', 'INTEGER'],
    ['milestone_id', 'INTEGER'],
    ['labels_json', 'TEXT'],
    ['story_points', 'REAL'],
    ['component', 'TEXT'],
    ['reporter', 'TEXT'],
    ['due_date', 'TEXT'],
    ['created_at', 'TEXT'],
    ['updated_at', 'TEXT'],
    ['is_archived', 'INTEGER DEFAULT 0']
  ]) await ensureColumn(db, 'projetos', column, definition).catch(() => {});

  await db.run('main', `CREATE TABLE IF NOT EXISTS work_sprints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    goal TEXT,
    start_on TEXT,
    end_on TEXT,
    status TEXT DEFAULT 'Planned',
    created_by TEXT,
    created_at TEXT,
    updated_at TEXT
  )`);
  await ensureColumn(db, 'work_sprints', 'project_id', 'INTEGER').catch(() => {});
  await ensureColumn(db, 'work_sprints', 'milestone_id', 'INTEGER').catch(() => {});
  await db.run('main', `CREATE TABLE IF NOT EXISTS work_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    author_id INTEGER,
    author_name TEXT,
    created_at TEXT,
    updated_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS work_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    relationship TEXT DEFAULT 'relates to',
    target_type TEXT DEFAULT 'url',
    target_ref TEXT,
    target_url TEXT,
    created_by TEXT,
    created_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS work_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    field TEXT,
    old_value TEXT,
    new_value TEXT,
    actor_id INTEGER,
    actor_name TEXT,
    created_at TEXT
  )`);
  await db.run('main', `CREATE TABLE IF NOT EXISTS work_saved_filters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    owner_id INTEGER,
    query_json TEXT,
    is_shared INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
  )`);
  const indexes = [
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_work_issue_key ON projetos(issue_key) WHERE issue_key IS NOT NULL',
    'CREATE INDEX IF NOT EXISTS idx_work_project ON projetos(project_id,is_archived,status)',
    'CREATE INDEX IF NOT EXISTS idx_work_status ON projetos(status,is_archived)',
    'CREATE INDEX IF NOT EXISTS idx_work_sprint ON projetos(sprint_id,is_archived)',
    'CREATE INDEX IF NOT EXISTS idx_work_milestone ON projetos(milestone_id,is_archived,status)',
    'CREATE INDEX IF NOT EXISTS idx_work_parent ON projetos(parent_id,is_archived)',
    'CREATE INDEX IF NOT EXISTS idx_work_comments_item ON work_comments(item_id,created_at)',
    'CREATE INDEX IF NOT EXISTS idx_work_events_item ON work_events(item_id,created_at)',
    'CREATE INDEX IF NOT EXISTS idx_work_sprints_project ON work_sprints(project_id,status)',
    'CREATE INDEX IF NOT EXISTS idx_work_sprints_milestone ON work_sprints(milestone_id,status)'
  ];
  for (const sql of indexes) await db.run('main', sql).catch(() => {});
  await db.run('main', `UPDATE projetos SET issue_key='CQA-' || id WHERE trim(coalesce(issue_key,''))=''`).catch(() => {});
  await db.run('main', `UPDATE projetos SET issue_type=coalesce(nullif(issue_type,''),nullif(tipo,''),'Task'),
    created_at=coalesce(created_at,datetime('now')),updated_at=coalesce(updated_at,datetime('now')),
    labels_json=coalesce(labels_json,'[]'),is_archived=coalesce(is_archived,0)`).catch(() => {});
  await db.run('main', `UPDATE projetos SET project_id=(SELECT id FROM cqa_projects WHERE is_active=1 ORDER BY id LIMIT 1)
    WHERE project_id IS NULL AND EXISTS(SELECT 1 FROM cqa_projects WHERE is_active=1)`).catch(() => {});
  await db.run('main', `UPDATE work_sprints SET project_id=(SELECT id FROM cqa_projects WHERE is_active=1 ORDER BY id LIMIT 1)
    WHERE project_id IS NULL AND EXISTS(SELECT 1 FROM cqa_projects WHERE is_active=1)`).catch(() => {});
}

function mapItem(row) {
  if (!row) return null;
  return Object.assign({}, row, {
    title:row.demanda || '',
    description:row.observacoes || '',
    assignee:row.responsavel || '',
    priority:row.prioridade || 'Medium',
    type:row.issue_type || row.tipo || 'Task',
    labels:jsonParse(row.labels_json, []),
    story_points:Number(row.story_points || 0)
  });
}

async function addEvent(db, req, itemId, action, field='', oldValue='', newValue='') {
  await db.insert('main', 'work_events', {
    item_id:itemId,
    action,
    field,
    old_value:oldValue === undefined || oldValue === null ? '' : String(oldValue),
    new_value:newValue === undefined || newValue === null ? '' : String(newValue),
    actor_id:req.user && req.user.id || null,
    actor_name:req.user && (req.user.name || req.user.username) || 'system',
    created_at:nowIso()
  }).catch(() => {});
}

function installWorkManagement(app, deps) {
  const { db, requirePermission, ensureCentralQaSchema } = deps;
  const guard = requirePermission('planner');
  const api = '/api/work';

  app.use(api, guard, async (req, res, next) => {
    try {
      if (typeof ensureCentralQaSchema === 'function') await ensureCentralQaSchema(db);
      await ensureWorkSchema(db);
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get(`${api}/bootstrap`, async (req, res) => {
    const projectId = toInt(req.query.project_id);
    const projectWhere = projectId ? 'WHERE project_id=?' : '';
    const projectParams = projectId ? [projectId] : [];
    const [users, projects, milestones, sprints, statusRows, assigneeRows] = await Promise.all([
      db.all('main', 'SELECT id,name,username,email,role FROM users WHERE is_active=1 ORDER BY name'),
      db.all('main', 'SELECT id,name,project_key,is_active FROM cqa_projects WHERE is_active=1 ORDER BY name').catch(() => []),
      db.all('main', `SELECT id,project_id,name,description,start_on,due_on,is_completed FROM cqa_milestones ${projectId ? 'WHERE project_id=?' : ''} ORDER BY is_completed,due_on,id`, projectParams).catch(() => []),
      db.all('main', `SELECT s.*,m.name AS milestone_name FROM work_sprints s LEFT JOIN cqa_milestones m ON m.id=s.milestone_id ${projectId ? 'WHERE s.project_id=?' : ''} ORDER BY CASE s.status WHEN 'Active' THEN 0 WHEN 'Planned' THEN 1 ELSE 2 END,s.start_on DESC,s.id DESC`, projectParams),
      db.all('main', `SELECT coalesce(nullif(status,''),'Backlog') AS value,COUNT(*) AS total FROM projetos WHERE coalesce(is_archived,0)=0 ${projectId ? 'AND project_id=?' : ''} GROUP BY coalesce(nullif(status,''),'Backlog') ORDER BY total DESC`, projectParams),
      db.all('main', `SELECT coalesce(nullif(responsavel,''),'Sem responsavel') AS value,COUNT(*) AS total FROM projetos WHERE coalesce(is_archived,0)=0 ${projectId ? 'AND project_id=?' : ''} GROUP BY coalesce(nullif(responsavel,''),'Sem responsavel') ORDER BY value`, projectParams)
    ]);
    const defaultStatuses = ['Backlog','Em análise','Em andamento','Em teste','Bloqueado','Concluído'];
    const statuses = [...new Set([...defaultStatuses, ...statusRows.map(row => row.value)])];
    res.json({ ok:true, users, projects, milestones, activeProjectId:projectId || (projects[0] && projects[0].id) || null, sprints, statuses, statusCounts:statusRows, assignees:assigneeRows.map(row => row.value) });
  });

  app.get(`${api}/items`, async (req, res) => {
    const where = [String(req.query.include_archived || '') === '1' ? '1=1' : 'coalesce(p.is_archived,0)=0'];
    const params = [];
    const projectId = toInt(req.query.project_id);
    if (projectId) {
      where.push('p.project_id=?');
      params.push(projectId);
    }
    for (const [query, column] of [['status','p.status'],['priority','p.prioridade'],['type','p.issue_type'],['assignee','p.responsavel'],['sprint_id','p.sprint_id'],['milestone_id','p.milestone_id'],['parent_id','p.parent_id']]) {
      if (req.query[query] !== undefined && req.query[query] !== '') {
        where.push(`${column}=?`);
        params.push(req.query[query]);
      }
    }
    if (String(req.query.backlog || '') === '1') where.push('p.sprint_id IS NULL');
    if (String(req.query.open || '') === '1') {
      where.push("lower(trim(coalesce(p.status,''))) NOT IN ('concluído','concluido','cancelado','congelado')");
    }
    if (req.query.q) {
      const q = `%${String(req.query.q).toLowerCase()}%`;
      where.push(`(lower(coalesce(p.issue_key,'')) LIKE ? OR lower(coalesce(p.demanda,'')) LIKE ? OR lower(coalesce(p.observacoes,'')) LIKE ? OR lower(coalesce(p.epic,'')) LIKE ?)`);
      params.push(q, q, q, q);
    }
    const pageSize = Math.max(10, Math.min(200, toInt(req.query.page_size, 100)));
    const page = Math.max(1, toInt(req.query.page, 1));
    const [total, summaryRows] = await Promise.all([
      db.scalar('main', `SELECT COUNT(*) FROM projetos p WHERE ${where.join(' AND ')}`, params),
      db.all('main', `SELECT coalesce(nullif(p.status,''),'Backlog') AS status,COUNT(*) AS total
        FROM projetos p WHERE ${where.join(' AND ')}
        GROUP BY coalesce(nullif(p.status,''),'Backlog') ORDER BY total DESC`, params)
    ]);
    const rows = await db.all('main', `SELECT p.*,s.name AS sprint_name,m.name AS milestone_name,parent.issue_key AS parent_key,parent.demanda AS parent_title
      FROM projetos p
      LEFT JOIN work_sprints s ON s.id=p.sprint_id
      LEFT JOIN cqa_milestones m ON m.id=p.milestone_id
      LEFT JOIN projetos parent ON parent.id=p.parent_id
      WHERE ${where.join(' AND ')}
      ORDER BY CASE lower(coalesce(p.prioridade,'')) WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
        coalesce(p.updated_at,p.data_final,p.data_inicial) DESC,p.id DESC
      LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
    res.json({ ok:true, rows:rows.map(mapItem), summary:{ total, statuses:summaryRows }, pagination:{ page, pageSize, total, pages:Math.max(1, Math.ceil(total / pageSize)) } });
  });

  app.post(`${api}/items`, async (req, res) => {
    const b = req.body || {};
    if (!String(b.title || b.demanda || '').trim()) return res.status(400).json({ ok:false, error:'Titulo obrigatorio.' });
    const now = nowIso();
    const created = await db.insert('main', 'projetos', {
      demanda:String(b.title || b.demanda).trim(),
      project_id:toInt(b.project_id),
      observacoes:b.description || b.observacoes || '',
      status:b.status || 'Backlog',
      responsavel:b.assignee || b.responsavel || '',
      prioridade:b.priority || b.prioridade || 'Medium',
      issue_type:b.type || b.issue_type || 'Task',
      tipo:b.type || b.issue_type || 'Task',
      epic:b.epic || '',
      parent_id:b.parent_id || null,
      sprint_id:b.sprint_id || null,
      milestone_id:b.milestone_id || null,
      labels_json:jsonText(Array.isArray(b.labels) ? b.labels : String(b.labels || '').split(',').map(item => item.trim()).filter(Boolean)),
      story_points:toNumber(b.story_points, 0),
      component:b.component || '',
      reporter:b.reporter || (req.user && (req.user.name || req.user.username)) || '',
      due_date:b.due_date || b.data_final || '',
      data_inicial:b.start_on || b.data_inicial || '',
      data_final:b.due_date || b.data_final || '',
      created_at:now,
      updated_at:now,
      is_archived:0
    });
    const issueKey = String(b.issue_key || `CQA-${created.lastID}`).trim().toUpperCase();
    await db.run('main', 'UPDATE projetos SET issue_key=? WHERE id=?', [issueKey, created.lastID]);
    await addEvent(db, req, created.lastID, 'created', 'issue', '', issueKey);
    res.status(201).json({ ok:true, id:created.lastID, issue_key:issueKey });
  });

  app.get(`${api}/items/:id`, async (req, res) => {
    const row = await db.get('main', `SELECT p.*,s.name AS sprint_name,m.name AS milestone_name,parent.issue_key AS parent_key,parent.demanda AS parent_title
      FROM projetos p LEFT JOIN work_sprints s ON s.id=p.sprint_id LEFT JOIN cqa_milestones m ON m.id=p.milestone_id LEFT JOIN projetos parent ON parent.id=p.parent_id WHERE p.id=?`, [req.params.id]);
    if (!row) return res.status(404).json({ ok:false, error:'Item nao encontrado.' });
    const [comments, links, events, subtasks] = await Promise.all([
      db.all('main', 'SELECT * FROM work_comments WHERE item_id=? ORDER BY id DESC', [req.params.id]),
      db.all('main', 'SELECT * FROM work_links WHERE item_id=? ORDER BY id DESC', [req.params.id]),
      db.all('main', 'SELECT * FROM work_events WHERE item_id=? ORDER BY id DESC LIMIT 100', [req.params.id]),
      db.all('main', 'SELECT * FROM projetos WHERE parent_id=? AND coalesce(is_archived,0)=0 ORDER BY id', [req.params.id])
    ]);
    const item = mapItem(row);
    const ref = item.issue_key || `CQA-${item.id}`;
    const traceability = {
      cases:await db.scalar('main', "SELECT COUNT(*) FROM cqa_test_cases WHERE is_deleted=0 AND lower(coalesce(refs,'')) LIKE ?", [`%${ref.toLowerCase()}%`]).catch(() => 0),
      results:await db.scalar('main', `SELECT COUNT(*) FROM cqa_results rs JOIN cqa_test_cases c ON c.id=rs.case_id WHERE lower(coalesce(c.refs,'')) LIKE ?`, [`%${ref.toLowerCase()}%`]).catch(() => 0),
      defects:await db.scalar('main', `SELECT COUNT(*) FROM cqa_defects d LEFT JOIN cqa_test_cases c ON c.id=d.case_id WHERE lower(coalesce(c.refs,'')) LIKE ? OR lower(coalesce(d.external_id,''))=?`, [`%${ref.toLowerCase()}%`, ref.toLowerCase()]).catch(() => 0)
    };
    res.json({ ok:true, item, comments, links, events, subtasks:subtasks.map(mapItem), traceability });
  });

  app.put(`${api}/items/:id`, async (req, res) => {
    const current = await db.get('main', 'SELECT * FROM projetos WHERE id=?', [req.params.id]);
    if (!current) return res.status(404).json({ ok:false, error:'Item nao encontrado.' });
    const b = req.body || {};
    const data = {
      demanda:b.title === undefined ? undefined : String(b.title).trim(),
      project_id:b.project_id === undefined ? undefined : toInt(b.project_id),
      observacoes:b.description,
      status:b.status,
      responsavel:b.assignee,
      prioridade:b.priority,
      issue_type:b.type,
      tipo:b.type,
      epic:b.epic,
      parent_id:b.parent_id === '' ? null : b.parent_id,
      sprint_id:b.sprint_id === '' ? null : b.sprint_id,
      milestone_id:b.milestone_id === '' ? null : b.milestone_id,
      labels_json:b.labels === undefined ? undefined : jsonText(Array.isArray(b.labels) ? b.labels : String(b.labels || '').split(',').map(item => item.trim()).filter(Boolean)),
      story_points:b.story_points === undefined ? undefined : toNumber(b.story_points, 0),
      component:b.component,
      due_date:b.due_date,
      data_final:b.due_date,
      updated_at:nowIso()
    };
    const cleaned = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
    await db.updateById('main', 'projetos', req.params.id, cleaned);
    for (const [field, value] of Object.entries(cleaned)) {
      if (String(current[field] ?? '') !== String(value ?? '')) await addEvent(db, req, req.params.id, 'updated', field, current[field], value);
    }
    res.json({ ok:true });
  });

  app.delete(`${api}/items/:id`, async (req, res) => {
    await db.run('main', 'UPDATE projetos SET is_archived=1,updated_at=? WHERE id=?', [nowIso(), req.params.id]);
    await addEvent(db, req, req.params.id, 'archived');
    res.json({ ok:true });
  });

  app.post(`${api}/items/:id/transition`, async (req, res) => {
    const item = await db.get('main', 'SELECT status FROM projetos WHERE id=?', [req.params.id]);
    if (!item) return res.status(404).json({ ok:false, error:'Item nao encontrado.' });
    const status = String(req.body && req.body.status || '').trim();
    if (!status) return res.status(400).json({ ok:false, error:'Status obrigatorio.' });
    await db.transaction('main', async tx => {
      await tx.run('UPDATE projetos SET status=?,updated_at=? WHERE id=?', [status, nowIso(), req.params.id]);
      await tx.insert('historico_planner', { card_id:req.params.id, status, status_anterior:item.status || '', data:nowIso(), responsavel:req.user.username });
    });
    await addEvent(db, req, req.params.id, 'transition', 'status', item.status, status);
    res.json({ ok:true });
  });

  app.post(`${api}/items/:id/comments`, async (req, res) => {
    const body = String(req.body && req.body.body || '').trim();
    if (!body) return res.status(400).json({ ok:false, error:'Comentario vazio.' });
    const row = await db.insert('main', 'work_comments', {
      item_id:req.params.id,
      body,
      author_id:req.user.id,
      author_name:req.user.name || req.user.username,
      created_at:nowIso(),
      updated_at:nowIso()
    });
    await addEvent(db, req, req.params.id, 'commented', 'comment', '', body.slice(0, 160));
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.post(`${api}/items/:id/links`, async (req, res) => {
    const b = req.body || {};
    if (!String(b.target_ref || b.target_url || '').trim()) return res.status(400).json({ ok:false, error:'Destino do vinculo obrigatorio.' });
    const row = await db.insert('main', 'work_links', {
      item_id:req.params.id,
      relationship:b.relationship || 'relates to',
      target_type:b.target_type || 'url',
      target_ref:b.target_ref || '',
      target_url:b.target_url || '',
      created_by:req.user.name || req.user.username,
      created_at:nowIso()
    });
    await addEvent(db, req, req.params.id, 'linked', 'link', '', b.target_ref || b.target_url);
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.post(`${api}/items/:id/test-case`, async (req, res) => {
    const item = await db.get('main', 'SELECT * FROM projetos WHERE id=? AND coalesce(is_archived,0)=0', [req.params.id]);
    if (!item) return res.status(404).json({ ok:false, error:'Item nao encontrado.' });
    if (!item.project_id) return res.status(400).json({ ok:false, error:'Vincule a demanda a um projeto antes de criar o caso.' });
    if (typeof ensureCentralQaSchema === 'function') await ensureCentralQaSchema(db);
    const ref = item.issue_key || `CQA-${item.id}`;
    const existing = await db.get('main', `SELECT id FROM cqa_test_cases
      WHERE project_id=? AND is_deleted=0 AND lower(trim(coalesce(refs,'')))=lower(?) ORDER BY id LIMIT 1`, [item.project_id, ref]);
    if (existing) return res.json({ ok:true, id:existing.id, created:false });

    let suite = await db.get('main', 'SELECT * FROM cqa_suites WHERE project_id=? AND is_active=1 ORDER BY id LIMIT 1', [item.project_id]);
    if (!suite) {
      const createdSuite = await db.insert('main', 'cqa_suites', {
        project_id:item.project_id, name:'Suite principal', description:'Suite criada automaticamente pela Gestao do Trabalho.',
        is_active:1, created_at:nowIso(), updated_at:nowIso()
      });
      suite = { id:createdSuite.lastID, project_id:item.project_id };
    }
    let section = await db.get('main', 'SELECT * FROM cqa_sections WHERE suite_id=? AND is_active=1 ORDER BY depth,sort_order,order_index,id LIMIT 1', [suite.id]);
    if (!section) {
      const createdSection = await db.insert('main', 'cqa_sections', {
        suite_id:suite.id, project_id:item.project_id, parent_id:null, name:'Demandas',
        description:'Casos derivados de demandas e historias.', depth:0, order_index:1, sort_order:1,
        is_active:1, created_at:nowIso(), updated_at:nowIso()
      });
      section = { id:createdSection.lastID };
    }
    const priority = ['Critical','High','Medium','Low'].includes(item.prioridade) ? item.prioridade : 'Medium';
    const sortOrder = await db.scalar('main', 'SELECT coalesce(MAX(sort_order),0)+1 FROM cqa_test_cases WHERE section_id=?', [section.id]).catch(() => 1);
    const caseId = await db.transaction('main', async tx => {
      const row = await tx.insert('cqa_test_cases', {
        project_id:item.project_id, suite_id:suite.id, section_id:section.id,
        title:`Validar ${item.demanda}`, type:item.issue_type === 'Bug' ? 'Regression' : 'Functional',
        priority, status:'Draft',
        preconditions:item.observacoes || 'Ambiente e dados de teste disponiveis.',
        estimate:'', refs:ref, is_automated:0, assigned_to:null,
        milestone_id:item.milestone_id || null, custom_fields:'{}',
        created_by:req.user && req.user.id, updated_by:req.user && req.user.id,
        created_at:nowIso(), updated_at:nowIso(), is_deleted:0, sort_order:sortOrder || 1
      });
      const steps = [
        ['Preparar os dados e acessar o fluxo descrito na demanda.', 'O fluxo fica disponivel para validacao.'],
        ['Executar o comportamento principal e as regras de negocio.', 'O resultado atende aos criterios definidos na demanda.'],
        ['Validar mensagens, persistencia e impactos nos fluxos relacionados.', 'Nao ha regressao e os dados permanecem consistentes.']
      ];
      for (let index = 0; index < steps.length; index++) {
        await tx.insert('cqa_steps', { case_id:row.lastID, order_index:index + 1, action:steps[index][0], expected_result:steps[index][1] });
      }
      return row.lastID;
    });
    await db.insert('main', 'work_links', {
      item_id:item.id, relationship:'tested by', target_type:'test_case',
      target_ref:`C${caseId}`, target_url:`/qa_center/cases/${caseId}`,
      created_by:req.user.name || req.user.username, created_at:nowIso()
    });
    await addEvent(db, req, item.id, 'created test case', 'case', '', `C${caseId}`);
    res.status(201).json({ ok:true, id:caseId, created:true });
  });

  app.delete(`${api}/links/:id`, async (req, res) => {
    await db.run('main', 'DELETE FROM work_links WHERE id=?', [req.params.id]);
    res.json({ ok:true });
  });

  app.post(`${api}/sprints`, async (req, res) => {
    const b = req.body || {};
    const projectId = toInt(b.project_id);
    if (!String(b.name || '').trim()) return res.status(400).json({ ok:false, error:'Nome da sprint obrigatorio.' });
    if (b.status === 'Active') {
      await db.run('main', `UPDATE work_sprints SET status='Planned',updated_at=? WHERE status='Active' ${projectId ? 'AND project_id=?' : 'AND project_id IS NULL'}`, projectId ? [nowIso(), projectId] : [nowIso()]);
    }
    const row = await db.insert('main', 'work_sprints', {
      name:b.name,
      project_id:projectId,
      milestone_id:b.milestone_id || null,
      goal:b.goal || '',
      start_on:b.start_on || '',
      end_on:b.end_on || '',
      status:b.status || 'Planned',
      created_by:req.user.name || req.user.username,
      created_at:nowIso(),
      updated_at:nowIso()
    });
    res.status(201).json({ ok:true, id:row.lastID });
  });

  app.put(`${api}/sprints/:id`, async (req, res) => {
    const b = req.body || {};
    const current = await db.get('main', 'SELECT project_id FROM work_sprints WHERE id=?', [req.params.id]);
    const projectId = b.project_id === undefined ? toInt(current && current.project_id) : toInt(b.project_id);
    if (b.status === 'Active') {
      await db.run('main', `UPDATE work_sprints SET status='Planned',updated_at=? WHERE status='Active' AND id<>? ${projectId ? 'AND project_id=?' : 'AND project_id IS NULL'}`, projectId ? [nowIso(), req.params.id, projectId] : [nowIso(), req.params.id]);
    }
    await db.updateById('main', 'work_sprints', req.params.id, {
      name:b.name,
      project_id:b.project_id === undefined ? undefined : toInt(b.project_id),
      milestone_id:b.milestone_id === undefined ? undefined : (b.milestone_id || null),
      goal:b.goal,
      start_on:b.start_on,
      end_on:b.end_on,
      status:b.status,
      updated_at:nowIso()
    });
    res.json({ ok:true });
  });

  app.delete(`${api}/sprints/:id`, async (req, res) => {
    await db.transaction('main', async tx => {
      await tx.run('UPDATE projetos SET sprint_id=NULL,updated_at=? WHERE sprint_id=?', [nowIso(), req.params.id]);
      await tx.run('DELETE FROM work_sprints WHERE id=?', [req.params.id]);
    });
    res.json({ ok:true });
  });

  app.get(`${api}/filters`, async (req, res) => {
    const rows = await db.all('main', 'SELECT * FROM work_saved_filters WHERE owner_id=? OR is_shared=1 ORDER BY name', [req.user.id]);
    rows.forEach(row => { row.query = jsonParse(row.query_json, {}); });
    res.json({ ok:true, rows });
  });

  app.post(`${api}/filters`, async (req, res) => {
    const b = req.body || {};
    if (!b.name) return res.status(400).json({ ok:false, error:'Nome do filtro obrigatorio.' });
    const row = await db.insert('main', 'work_saved_filters', {
      name:b.name,
      owner_id:req.user.id,
      query_json:jsonText(b.query || {}),
      is_shared:b.is_shared ? 1 : 0,
      created_at:nowIso(),
      updated_at:nowIso()
    });
    res.status(201).json({ ok:true, id:row.lastID });
  });
}

module.exports = { installWorkManagement, ensureWorkSchema };
