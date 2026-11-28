import csv
import io
import json
import os
import secrets
import sqlite3
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from flask import (
    Blueprint,
    abort,
    current_app,
    flash,
    redirect,
    render_template,
    request,
    send_file,
    session,
    url_for,
    Response,
)

from .db import (
    close_db,
    ensure_share_token,
    execute,
    execute_many,
    get_db,
    init_db,
    log_activity,
    next_case_code,
    query_all,
    query_one,
    seed_project_defaults,
)

qa_center_bp = Blueprint(
    'qacenter_v2',
    __name__,
    url_prefix='/qa-center',
    template_folder='templates',
    static_folder='static',
)

ALLOWED_ROLES = {'admin', 'gestor', 'qa'}
STATUS_ORDER = ['passed', 'failed', 'blocked', 'retest', 'in_progress', 'untested']
STATUS_LABELS = {
    'passed': 'Passed',
    'failed': 'Failed',
    'blocked': 'Blocked',
    'retest': 'Retest',
    'untested': 'Untested',
    'in_progress': 'In Progress',
    'active': 'Open',
    'completed': 'Completed',
    'upcoming': 'Upcoming',
}
STATUS_COLORS = {
    'passed': '#34A853',
    'failed': '#D93025',
    'blocked': '#757575',
    'retest': '#F57C00',
    'untested': '#BDBDBD',
    'in_progress': '#1F73B7',
}


# ---------- helpers ----------
def now_user() -> str:
    return session.get('user_name') or session.get('username') or 'system'


def uploads_dir() -> Path:
    base = Path(current_app.root_path) / 'data' / 'qa_uploads' / 'qacenter_v2'
    base.mkdir(parents=True, exist_ok=True)
    return base


def planner_db_path():
    root = Path(current_app.root_path)
    for item in [root / 'data' / 'centralqa.db', root / 'centralqa.db']:
        if item.exists():
            return str(item)
    return str(root / 'data' / 'centralqa.db')


def planner_projects():
    db_path = planner_db_path()
    if not Path(db_path).exists():
        return []
    try:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            '''
            SELECT id,
                   COALESCE(demanda, epic, sequencia, 'Projeto sem nome') AS name,
                   COALESCE(observacoes, '') AS description,
                   COALESCE(responsavel, '') AS owner_name,
                   COALESCE(status, '') AS status
            FROM projetos
            ORDER BY id DESC
            LIMIT 200
            '''
        ).fetchall()
        conn.close()
        return [dict(r) for r in rows]
    except Exception:
        return []


def require_project(project_id: int):
    project = query_one('SELECT * FROM tr_projects WHERE id=?', (project_id,))
    if not project:
        abort(404)
    return project


def normalize_status(value: str | None) -> str:
    return (value or 'untested').strip().lower().replace(' ', '_')


def pretty_status(value: str | None) -> str:
    if not value:
        return ''
    return STATUS_LABELS.get(normalize_status(value), value.replace('_', ' ').title())


def project_tabs(project_id: int):
    return [
        ('overview', 'Visão geral', url_for('qacenter_v2.project_overview', project_id=project_id)),
        ('repository', 'Casos de teste', url_for('qacenter_v2.repository', project_id=project_id)),
        ('runs', 'Execuções e resultados', url_for('qacenter_v2.project_runs', project_id=project_id)),
        ('plans', 'Planos de teste', url_for('qacenter_v2.project_plans', project_id=project_id)),
        ('milestones', 'Milestones', url_for('qacenter_v2.project_milestones', project_id=project_id)),
        ('reports', 'Relatórios', url_for('qacenter_v2.project_reports', project_id=project_id)),
        ('admin', 'Administração', url_for('qacenter_v2.project_admin', project_id=project_id)),
    ]


def status_catalog(project_id: int):
    rows = [dict(r) for r in query_all('SELECT * FROM tr_custom_statuses WHERE project_id=? AND is_active=1 ORDER BY sort_order, name', (project_id,))]
    if not rows:
        rows = [
            {'name': 'Untested', 'abbr': 'UNT', 'color': '#BDBDBD'},
            {'name': 'Passed', 'abbr': 'PAS', 'color': '#34A853'},
            {'name': 'Failed', 'abbr': 'FAI', 'color': '#D93025'},
            {'name': 'Blocked', 'abbr': 'BLK', 'color': '#757575'},
            {'name': 'Retest', 'abbr': 'RET', 'color': '#F57C00'},
        ]
    for row in rows:
        row['slug'] = normalize_status(row['name'])
        row['label'] = pretty_status(row['slug'])
    return rows


def progress_from_counts(counts) -> dict:
    base = {
        'total': 0,
        'passed': 0,
        'failed': 0,
        'blocked': 0,
        'retest': 0,
        'untested': 0,
        'in_progress': 0,
    }
    if counts:
        for key in base:
            if key in counts.keys():
                base[key] = counts[key] or 0
    total = max(base['total'], 0)
    segments = []
    for key in STATUS_ORDER:
        value = base.get(key, 0) or 0
        pct = round((value / total) * 100, 1) if total else 0
        segments.append({'key': key, 'label': pretty_status(key), 'value': value, 'pct': pct, 'color': STATUS_COLORS.get(key, '#ccc')})
    base['segments'] = segments
    base['completion_pct'] = round(((total - base.get('untested', 0)) / total) * 100, 1) if total else 0
    return base


def build_section_tree(suite_id):
    sections = [dict(r) for r in query_all('SELECT * FROM tr_sections WHERE suite_id=? ORDER BY sort_order, id', (suite_id,))]
    counts = {
        row['section_id']: row['total']
        for row in query_all('SELECT section_id, COUNT(*) AS total FROM tr_cases WHERE suite_id=? GROUP BY section_id', (suite_id,))
    }
    by_parent = defaultdict(list)
    for sec in sections:
        sec['children'] = []
        sec['case_count'] = counts.get(sec['id'], 0)
        by_parent[sec['parent_id']].append(sec)

    def attach(node):
        node['children'] = [attach(child) for child in by_parent[node['id']]]
        node['deep_count'] = node['case_count'] + sum(child['deep_count'] for child in node['children'])
        return node

    return [attach(root) for root in by_parent[None]]


def build_reports(project_id):
    status_rows = [dict(r) for r in query_all(
        '''
        SELECT ri.status, COUNT(*) AS total
        FROM tr_run_items ri
        JOIN tr_runs r ON r.id = ri.run_id
        WHERE r.project_id = ?
        GROUP BY ri.status
        ''',
        (project_id,),
    )]
    status_map = {normalize_status(r['status']): r['total'] for r in status_rows}
    timeline = [dict(r) for r in query_all(
        '''
        SELECT substr(res.created_at,1,10) AS day, COUNT(*) AS total
        FROM tr_results res
        JOIN tr_run_items ri ON ri.id = res.run_item_id
        JOIN tr_runs r ON r.id = ri.run_id
        WHERE r.project_id = ?
        GROUP BY substr(res.created_at,1,10)
        ORDER BY day ASC
        ''',
        (project_id,),
    )]
    results_by_user = [dict(r) for r in query_all(
        '''
        SELECT COALESCE(res.created_by,'Sem usuário') AS user_name, COUNT(*) AS total
        FROM tr_results res
        JOIN tr_run_items ri ON ri.id = res.run_item_id
        JOIN tr_runs r ON r.id = ri.run_id
        WHERE r.project_id = ?
        GROUP BY COALESCE(res.created_by,'Sem usuário')
        ORDER BY total DESC
        LIMIT 10
        ''',
        (project_id,),
    )]
    compare_runs = [dict(r) for r in query_all(
        '''
        SELECT r.id, r.name,
               SUM(CASE WHEN ri.status='passed' THEN 1 ELSE 0 END) AS passed,
               SUM(CASE WHEN ri.status='failed' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN ri.status='blocked' THEN 1 ELSE 0 END) AS blocked,
               SUM(CASE WHEN ri.status='retest' THEN 1 ELSE 0 END) AS retest,
               SUM(CASE WHEN ri.status='untested' THEN 1 ELSE 0 END) AS untested,
               COUNT(ri.id) AS total
        FROM tr_runs r
        LEFT JOIN tr_run_items ri ON ri.run_id = r.id
        WHERE r.project_id = ?
        GROUP BY r.id, r.name
        ORDER BY r.created_at DESC
        LIMIT 8
        ''',
        (project_id,),
    )]
    for row in compare_runs:
        row.update(progress_from_counts(row))
    return {
        'status_map': status_map,
        'timeline': timeline,
        'results_by_user': results_by_user,
        'compare_runs': compare_runs,
    }


def parse_steps_blob(text: str):
    steps = []
    raw = (text or '').strip()
    if not raw:
        return []
    parts = [p.strip() for p in raw.split('||') if p.strip()]
    for part in parts:
        if '=>' in part:
            action, expected = part.split('=>', 1)
        elif '|' in part:
            action, expected = part.split('|', 1)
        else:
            action, expected = part, ''
        steps.append({'action': action.strip(), 'expected': expected.strip()})
    return steps


def serialize_steps_from_form():
    actions = request.form.getlist('step_action[]')
    expecteds = request.form.getlist('step_expected[]')
    steps = []
    for action, expected in zip(actions, expecteds):
        if action.strip() or expected.strip():
            steps.append({'action': action.strip(), 'expected': expected.strip()})
    return json.dumps(steps, ensure_ascii=False)


def get_case_with_context(case_id: int):
    return query_one(
        '''
        SELECT c.*, p.name AS project_name, p.id AS project_id, s.name AS suite_name, sec.name AS section_name
        FROM tr_cases c
        JOIN tr_projects p ON p.id = c.project_id
        LEFT JOIN tr_suites s ON s.id = c.suite_id
        LEFT JOIN tr_sections sec ON sec.id = c.section_id
        WHERE c.id = ?
        ''',
        (case_id,),
    )


def create_section_if_missing(suite_id: int, name: str | None):
    label = (name or '').strip()
    if not label:
        return None
    existing = query_one('SELECT id FROM tr_sections WHERE suite_id=? AND lower(name)=lower(?)', (suite_id, label))
    if existing:
        return existing['id']
    sort_order = query_one('SELECT COALESCE(MAX(sort_order),0)+1 AS next_sort FROM tr_sections WHERE suite_id=?', (suite_id,))['next_sort']
    cur = execute('INSERT INTO tr_sections (suite_id, parent_id, name, description, sort_order) VALUES (?, NULL, ?, ?, ?)', (suite_id, label, '', sort_order))
    return cur.lastrowid


def selected_run_item(run_id: int, item_id: int | None, status_filter: str = '', assigned_filter: str = ''):
    params = [run_id]
    where = ['ri.run_id = ?']
    if status_filter:
        where.append('ri.status = ?')
        params.append(status_filter)
    if assigned_filter:
        where.append('COALESCE(ri.assigned_to, "") = ?')
        params.append(assigned_filter)
    items = [dict(r) for r in query_all(
        f'''
        SELECT ri.*, c.case_code, c.title, c.priority, c.test_type, c.preconditions, c.steps_json, c.expected_result,
               c.description_html, c.template_kind, sec.name AS section_name
        FROM tr_run_items ri
        JOIN tr_cases c ON c.id = ri.case_id
        LEFT JOIN tr_sections sec ON sec.id = c.section_id
        WHERE {' AND '.join(where)}
        ORDER BY COALESCE(sec.sort_order, 9999), ri.id
        ''',
        tuple(params),
    )]
    current = None
    if items:
        current = next((it for it in items if it['id'] == item_id), items[0])
        current['steps'] = json.loads(current.get('steps_json') or '[]')
        current['results'] = [dict(r) for r in query_all('SELECT * FROM tr_results WHERE run_item_id=? ORDER BY created_at DESC LIMIT 20', (current['id'],))]
    return items, current


# ---------- blueprint hooks ----------
@qa_center_bp.before_request
def require_access():
    if request.endpoint == 'qacenter_v2.shared_run_public':
        return None
    role = (session.get('role') or '').lower()
    user_id = session.get('user_id')
    if not user_id:
        return redirect('/login?next=' + request.path)
    if role == 'admin':
        return None
    try:
        db_path = planner_db_path()
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        row = conn.execute('SELECT allowed FROM user_module_permissions WHERE user_id=? AND permission=?', (user_id, 'qa_center')).fetchone()
        if row is not None:
            allowed = bool(row['allowed'])
        else:
            row = conn.execute('SELECT allowed FROM role_module_permissions WHERE role=? AND permission=?', (role, 'qa_center')).fetchone()
            if row is not None:
                allowed = bool(row['allowed'])
            else:
                allowed = role in ALLOWED_ROLES
        conn.close()
        if not allowed:
            abort(403)
    except Exception:
        if role not in ALLOWED_ROLES:
            abort(403)


@qa_center_bp.record_once
def on_load(state):
    app = state.app
    app.teardown_appcontext(close_db)
    with app.app_context():
        init_db()


@qa_center_bp.app_template_filter('pretty_status')
def pretty_status_filter(value):
    return pretty_status(value)


@qa_center_bp.app_template_filter('status_color')
def status_color_filter(value):
    return STATUS_COLORS.get(normalize_status(value), '#BDBDBD')


# ---------- routes ----------
@qa_center_bp.route('/')
def home():
    return redirect(url_for('qacenter_v2.projects'))


@qa_center_bp.route('/projects')
def projects():
    rows = [dict(r) for r in query_all(
        '''
        SELECT p.*,
               (SELECT COUNT(*) FROM tr_suites s WHERE s.project_id = p.id) AS suites_count,
               (SELECT COUNT(*) FROM tr_cases c WHERE c.project_id = p.id) AS cases_count,
               (SELECT COUNT(*) FROM tr_runs r WHERE r.project_id = p.id AND r.is_closed = 0) AS active_runs_count,
               (SELECT COUNT(*) FROM tr_milestones m WHERE m.project_id = p.id AND m.status != 'completed') AS active_milestones_count,
               (SELECT COUNT(*) FROM tr_run_items ri JOIN tr_runs r ON r.id = ri.run_id WHERE r.project_id = p.id AND COALESCE(ri.assigned_to,'') = ?) AS my_todos,
               (SELECT MAX(created_at) FROM tr_activity a WHERE a.project_id = p.id) AS last_activity_at
        FROM tr_projects p
        ORDER BY p.is_archived, COALESCE(last_activity_at, p.created_at) DESC, p.name
        ''',
        (now_user(),),
    )]
    activity = [dict(r) for r in query_all('SELECT * FROM tr_activity ORDER BY created_at DESC LIMIT 24')]
    todos = [dict(r) for r in query_all(
        '''
        SELECT ri.id, ri.status, r.name AS run_name, c.case_code, c.title AS case_title, p.name AS project_name, p.id AS project_id
        FROM tr_run_items ri
        JOIN tr_runs r ON r.id = ri.run_id
        JOIN tr_cases c ON c.id = ri.case_id
        JOIN tr_projects p ON p.id = r.project_id
        WHERE COALESCE(ri.assigned_to,'') = ? AND ri.status IN ('untested', 'retest', 'in_progress')
        ORDER BY ri.updated_at DESC
        LIMIT 25
        ''',
        (now_user(),),
    )]
    return render_template('qacenter/projects.html', projects=rows, activity=activity, todos=todos, planner_rows=planner_projects())


@qa_center_bp.route('/projects/create', methods=['POST'])
def create_project():
    name = request.form.get('name', '').strip()
    if not name:
        flash('Informe o nome do projeto.', 'error')
        return redirect(url_for('qacenter_v2.projects'))
    cur = execute(
        '''
        INSERT INTO tr_projects (name, description, mode, reference_url, owner_name, planner_project_id)
        VALUES (?, ?, ?, ?, ?, ?)
        ''',
        (
            name,
            request.form.get('description', '').strip(),
            request.form.get('mode', 'multiple_suites'),
            request.form.get('reference_url', '').strip(),
            request.form.get('owner_name', '').strip() or now_user(),
            request.form.get('planner_project_id') or None,
        ),
    )
    project_id = cur.lastrowid
    db = get_db()
    seed_project_defaults(db, project_id)
    log_activity(db, project_id, 'project', project_id, 'created', f'Projeto {name} criado', now_user())
    db.commit()
    flash('Projeto criado.', 'success')
    return redirect(url_for('qacenter_v2.project_overview', project_id=project_id))


@qa_center_bp.route('/projects/import-planner', methods=['POST'])
def import_planner_project():
    planner_id = request.form.get('planner_project_id')
    selected = next((r for r in planner_projects() if str(r['id']) == str(planner_id)), None)
    if not selected:
        flash('Projeto do planner não encontrado.', 'error')
        return redirect(url_for('qacenter_v2.projects'))
    existing = query_one('SELECT id FROM tr_projects WHERE planner_project_id=?', (selected['id'],))
    if existing:
        return redirect(url_for('qacenter_v2.project_overview', project_id=existing['id']))
    cur = execute(
        '''
        INSERT INTO tr_projects (name, description, mode, reference_url, owner_name, planner_project_id)
        VALUES (?, ?, 'multiple_suites', '', ?, ?)
        ''',
        (selected['name'], selected.get('description', ''), selected.get('owner_name') or now_user(), selected['id']),
    )
    project_id = cur.lastrowid
    db = get_db()
    seed_project_defaults(db, project_id)
    log_activity(db, project_id, 'project', project_id, 'imported', f'Projeto importado do planner: {selected["name"]}', now_user())
    db.commit()
    flash('Projeto importado do planner.', 'success')
    return redirect(url_for('qacenter_v2.project_overview', project_id=project_id))


@qa_center_bp.route('/project/<int:project_id>/archive', methods=['POST'])
def archive_project(project_id):
    project = require_project(project_id)
    execute('UPDATE tr_projects SET is_archived = CASE WHEN is_archived=1 THEN 0 ELSE 1 END WHERE id=?', (project_id,))
    flash('Status do projeto alterado.', 'success')
    return redirect(url_for('qacenter_v2.projects'))


@qa_center_bp.route('/project/<int:project_id>/delete', methods=['POST'])
def delete_project(project_id):
    require_project(project_id)
    execute('DELETE FROM tr_projects WHERE id=?', (project_id,))
    flash('Projeto excluído.', 'success')
    return redirect(url_for('qacenter_v2.projects'))


@qa_center_bp.route('/project/<int:project_id>/overview')
def project_overview(project_id):
    project = require_project(project_id)
    summary = query_one(
        '''
        SELECT
          (SELECT COUNT(*) FROM tr_cases WHERE project_id = ?) AS cases_total,
          (SELECT COUNT(*) FROM tr_suites WHERE project_id = ?) AS suites_total,
          (SELECT COUNT(*) FROM tr_runs WHERE project_id = ?) AS runs_total,
          (SELECT COUNT(*) FROM tr_runs WHERE project_id = ? AND is_closed = 0) AS runs_open,
          (SELECT COUNT(*) FROM tr_plans WHERE project_id = ?) AS plans_total,
          (SELECT COUNT(*) FROM tr_milestones WHERE project_id = ?) AS milestones_total,
          (SELECT COUNT(*) FROM tr_run_items ri JOIN tr_runs r ON r.id = ri.run_id WHERE r.project_id = ? AND ri.status = 'passed') AS passed_total,
          (SELECT COUNT(*) FROM tr_run_items ri JOIN tr_runs r ON r.id = ri.run_id WHERE r.project_id = ? AND ri.status = 'failed') AS failed_total,
          (SELECT COUNT(*) FROM tr_run_items ri JOIN tr_runs r ON r.id = ri.run_id WHERE r.project_id = ? AND ri.status = 'blocked') AS blocked_total,
          (SELECT COUNT(*) FROM tr_run_items ri JOIN tr_runs r ON r.id = ri.run_id WHERE r.project_id = ? AND ri.status = 'retest') AS retest_total,
          (SELECT COUNT(*) FROM tr_run_items ri JOIN tr_runs r ON r.id = ri.run_id WHERE r.project_id = ? AND ri.status = 'untested') AS untested_total
        ''',
        (project_id,) * 11,
    )
    runs = [dict(r) for r in query_all(
        '''
        SELECT r.*, s.name AS suite_name, m.name AS milestone_name,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id) AS total,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='passed') AS passed,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='failed') AS failed,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='blocked') AS blocked,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='retest') AS retest,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='untested') AS untested
        FROM tr_runs r
        LEFT JOIN tr_suites s ON s.id = r.suite_id
        LEFT JOIN tr_milestones m ON m.id = r.milestone_id
        WHERE r.project_id=?
        ORDER BY r.is_closed, r.created_at DESC
        LIMIT 8
        ''',
        (project_id,),
    )]
    for run in runs:
        run.update(progress_from_counts(run))
    milestones = [dict(r) for r in query_all('SELECT * FROM tr_milestones WHERE project_id=? ORDER BY CASE status WHEN "active" THEN 1 WHEN "upcoming" THEN 2 ELSE 3 END, due_date', (project_id,))]
    activity = [dict(r) for r in query_all('SELECT * FROM tr_activity WHERE project_id=? ORDER BY created_at DESC LIMIT 20', (project_id,))]
    reports = build_reports(project_id)
    return render_template('qacenter/project_overview.html', project=project, summary=summary, runs=runs, milestones=milestones, activity=activity, reports=reports, tabs=project_tabs(project_id), active_tab='overview')


@qa_center_bp.route('/project/<int:project_id>/repository')
def repository(project_id):
    project = require_project(project_id)
    suites = [dict(r) for r in query_all('SELECT * FROM tr_suites WHERE project_id=? ORDER BY sort_order, name', (project_id,))]
    suite_id = request.args.get('suite_id', type=int) or (suites[0]['id'] if suites else None)
    suite = query_one('SELECT * FROM tr_suites WHERE id=?', (suite_id,)) if suite_id else None
    section_id = request.args.get('section_id', type=int)
    search = request.args.get('search', '').strip()
    case_type = request.args.get('case_type', '').strip()
    priority = request.args.get('priority', '').strip()
    where = ['c.project_id = ?']
    params = [project_id]
    if suite_id:
        where.append('c.suite_id = ?')
        params.append(suite_id)
    if section_id:
        where.append('c.section_id = ?')
        params.append(section_id)
    if search:
        where.append('(c.case_code LIKE ? OR c.title LIKE ? OR COALESCE(c.preconditions,"") LIKE ? OR COALESCE(c.expected_result,"") LIKE ?)')
        params.extend([f'%{search}%'] * 4)
    if case_type:
        where.append('c.test_type = ?')
        params.append(case_type)
    if priority:
        where.append('c.priority = ?')
        params.append(priority)
    cases = [dict(r) for r in query_all(
        f'''
        SELECT c.*, s.name AS suite_name, sec.name AS section_name,
               (SELECT COUNT(*) FROM tr_results res JOIN tr_run_items ri ON ri.id = res.run_item_id WHERE ri.case_id = c.id) AS results_count
        FROM tr_cases c
        LEFT JOIN tr_suites s ON s.id = c.suite_id
        LEFT JOIN tr_sections sec ON sec.id = c.section_id
        WHERE {' AND '.join(where)}
        ORDER BY COALESCE(sec.sort_order,9999), c.id DESC
        ''',
        tuple(params),
    )]
    templates = [dict(r) for r in query_all('SELECT * FROM tr_templates WHERE project_id=? ORDER BY is_system DESC, name', (project_id,))]
    custom_fields = [dict(r) for r in query_all('SELECT * FROM tr_custom_fields WHERE project_id=? AND scope="case" ORDER BY sort_order, name', (project_id,))]
    saved_views = [dict(r) for r in query_all('SELECT * FROM tr_saved_views WHERE project_id=? AND scope="repository" ORDER BY created_at DESC', (project_id,))]
    tree = build_section_tree(suite_id) if suite_id else []
    return render_template(
        'qacenter/repository.html',
        project=project,
        suites=suites,
        suite=suite,
        cases=cases,
        tree=tree,
        templates=templates,
        custom_fields=custom_fields,
        saved_views=saved_views,
        selected_section_id=section_id,
        filters={'search': search, 'case_type': case_type, 'priority': priority},
        tabs=project_tabs(project_id),
        active_tab='repository',
    )


@qa_center_bp.route('/project/<int:project_id>/repository/save-view', methods=['POST'])
def save_repository_view(project_id):
    require_project(project_id)
    execute(
        'INSERT INTO tr_saved_views (project_id, scope, name, filters_json, created_by) VALUES (?, ?, ?, ?, ?)',
        (
            project_id,
            'repository',
            request.form.get('name', '').strip() or 'Saved View',
            json.dumps({
                'suite_id': request.form.get('suite_id'),
                'section_id': request.form.get('section_id'),
                'search': request.form.get('search', ''),
                'case_type': request.form.get('case_type', ''),
                'priority': request.form.get('priority', ''),
            }),
            now_user(),
        ),
    )
    return redirect(url_for('qacenter_v2.repository', project_id=project_id, **request.form.to_dict()))


@qa_center_bp.route('/project/<int:project_id>/suite/create', methods=['POST'])
def create_suite(project_id):
    require_project(project_id)
    name = request.form.get('name', '').strip()
    if not name:
        flash('Informe o nome da suite.', 'error')
        return redirect(url_for('qacenter_v2.repository', project_id=project_id))
    sort_order = query_one('SELECT COALESCE(MAX(sort_order),0)+1 AS next_sort FROM tr_suites WHERE project_id=?', (project_id,))['next_sort']
    cur = execute('INSERT INTO tr_suites (project_id, name, description, sort_order) VALUES (?, ?, ?, ?)', (project_id, name, request.form.get('description', '').strip(), sort_order))
    db = get_db()
    log_activity(db, project_id, 'suite', cur.lastrowid, 'created', f'Suite {name} criada', now_user())
    db.commit()
    return redirect(url_for('qacenter_v2.repository', project_id=project_id, suite_id=cur.lastrowid))


@qa_center_bp.route('/suite/<int:suite_id>/delete', methods=['POST'])
def delete_suite(suite_id):
    suite = query_one('SELECT * FROM tr_suites WHERE id=?', (suite_id,))
    if not suite:
        abort(404)
    execute('DELETE FROM tr_suites WHERE id=?', (suite_id,))
    flash('Suite excluída.', 'success')
    return redirect(url_for('qacenter_v2.repository', project_id=suite['project_id']))


@qa_center_bp.route('/suite/<int:suite_id>/section/create', methods=['POST'])
def create_section(suite_id):
    suite = query_one('SELECT * FROM tr_suites WHERE id=?', (suite_id,))
    if not suite:
        abort(404)
    name = request.form.get('name', '').strip()
    if not name:
        flash('Informe o nome da seção.', 'error')
        return redirect(url_for('qacenter_v2.repository', project_id=suite['project_id'], suite_id=suite_id))
    parent_id = request.form.get('parent_id') or None
    sort_order = query_one('SELECT COALESCE(MAX(sort_order),0)+1 AS next_sort FROM tr_sections WHERE suite_id=?', (suite_id,))['next_sort']
    execute('INSERT INTO tr_sections (suite_id, parent_id, name, description, sort_order) VALUES (?, ?, ?, ?, ?)', (suite_id, parent_id, name, request.form.get('description', '').strip(), sort_order))
    return redirect(url_for('qacenter_v2.repository', project_id=suite['project_id'], suite_id=suite_id))


@qa_center_bp.route('/section/<int:section_id>/delete', methods=['POST'])
def delete_section(section_id):
    section = query_one('SELECT s.*, su.project_id FROM tr_sections s JOIN tr_suites su ON su.id=s.suite_id WHERE s.id=?', (section_id,))
    if not section:
        abort(404)
    execute('DELETE FROM tr_sections WHERE id=?', (section_id,))
    return redirect(url_for('qacenter_v2.repository', project_id=section['project_id'], suite_id=section['suite_id']))


@qa_center_bp.route('/project/<int:project_id>/case/create', methods=['POST'])
def create_case(project_id):
    require_project(project_id)
    suite_id = request.form.get('suite_id', type=int)
    suite = query_one('SELECT * FROM tr_suites WHERE id=?', (suite_id,)) if suite_id else None
    if not suite:
        flash('Selecione uma suite válida.', 'error')
        return redirect(url_for('qacenter_v2.repository', project_id=project_id))
    title = request.form.get('title', '').strip()
    if not title:
        flash('Informe o título do caso.', 'error')
        return redirect(url_for('qacenter_v2.repository', project_id=project_id, suite_id=suite_id))
    template_kind = request.form.get('template_kind', 'steps')
    cur = execute(
        '''
        INSERT INTO tr_cases (
            project_id, suite_id, section_id, case_code, title, template_kind, test_type, priority,
            estimate, refs, automation_status, preconditions, steps_json, expected_result,
            mission, focus_areas, notes, description_html, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''',
        (
            project_id,
            suite_id,
            request.form.get('section_id') or None,
            next_case_code(project_id),
            title,
            template_kind,
            request.form.get('test_type', 'functional'),
            request.form.get('priority', 'medium'),
            request.form.get('estimate', '').strip(),
            request.form.get('refs', '').strip(),
            request.form.get('automation_status', 'not_automated'),
            request.form.get('preconditions', '').strip(),
            serialize_steps_from_form() if template_kind == 'steps' else '[]',
            request.form.get('expected_result', '').strip(),
            request.form.get('mission', '').strip(),
            request.form.get('focus_areas', '').strip(),
            request.form.get('notes', '').strip(),
            request.form.get('description_html', '').strip(),
            now_user(),
        ),
    )
    case_id = cur.lastrowid
    db = get_db()
    db.execute('INSERT INTO tr_case_history (case_id, action, details, by_user) VALUES (?, ?, ?, ?)', (case_id, 'created', 'Caso criado', now_user()))
    log_activity(db, project_id, 'case', case_id, 'created', f'Case {title} criado', now_user())
    db.commit()
    flash('Caso criado.', 'success')
    return redirect(url_for('qacenter_v2.case_detail', case_id=case_id))


@qa_center_bp.route('/project/<int:project_id>/cases/import', methods=['POST'])
def import_cases_csv(project_id):
    require_project(project_id)
    suite_id = request.form.get('suite_id', type=int)
    suite = query_one('SELECT * FROM tr_suites WHERE id=?', (suite_id,)) if suite_id else None
    if not suite:
        flash('Selecione uma suite para importar.', 'error')
        return redirect(url_for('qacenter_v2.repository', project_id=project_id))
    file = request.files.get('csv_file')
    if not file or not file.filename:
        flash('Selecione um arquivo CSV.', 'error')
        return redirect(url_for('qacenter_v2.repository', project_id=project_id, suite_id=suite_id))
    data = file.stream.read().decode('utf-8-sig', errors='ignore')
    reader = csv.DictReader(io.StringIO(data))
    created = 0
    db = get_db()
    for row in reader:
        title = (row.get('Title') or row.get('title') or '').strip()
        if not title:
            continue
        section_name = row.get('Section') or row.get('section') or ''
        section_id = create_section_if_missing(suite_id, section_name)
        template_kind = (row.get('Template') or row.get('template_kind') or 'steps').strip().lower()
        if template_kind not in {'steps', 'text', 'exploratory'}:
            template_kind = 'steps'
        steps = parse_steps_blob(row.get('Steps') or row.get('steps') or '')
        db.execute(
            '''
            INSERT INTO tr_cases (
                project_id, suite_id, section_id, case_code, title, template_kind, test_type, priority,
                estimate, refs, automation_status, preconditions, steps_json, expected_result,
                mission, focus_areas, notes, description_html, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''',
            (
                project_id,
                suite_id,
                section_id,
                next_case_code(project_id),
                title,
                template_kind,
                (row.get('Type') or row.get('test_type') or 'functional').strip().lower(),
                (row.get('Priority') or row.get('priority') or 'medium').strip().lower(),
                (row.get('Estimate') or row.get('estimate') or '').strip(),
                (row.get('References') or row.get('refs') or '').strip(),
                (row.get('Automation Status') or row.get('automation_status') or 'not_automated').strip().lower().replace(' ', '_'),
                (row.get('Preconditions') or row.get('preconditions') or '').strip(),
                json.dumps(steps, ensure_ascii=False),
                (row.get('Expected Result') or row.get('expected_result') or '').strip(),
                (row.get('Mission') or '').strip(),
                (row.get('Focus Areas') or '').strip(),
                (row.get('Notes') or '').strip(),
                (row.get('Description') or row.get('description_html') or '').strip(),
                now_user(),
            ),
        )
        created += 1
    log_activity(db, project_id, 'case_import', suite_id, 'imported', f'{created} casos importados por CSV', now_user())
    db.commit()
    flash(f'{created} casos importados.', 'success')
    return redirect(url_for('qacenter_v2.repository', project_id=project_id, suite_id=suite_id))


@qa_center_bp.route('/project/<int:project_id>/cases/export')
def export_cases_csv(project_id):
    require_project(project_id)
    suite_id = request.args.get('suite_id', type=int)
    params = [project_id]
    where = ['c.project_id = ?']
    if suite_id:
        where.append('c.suite_id = ?')
        params.append(suite_id)
    rows = [dict(r) for r in query_all(
        f'''
        SELECT c.case_code, c.title, s.name AS suite_name, sec.name AS section_name, c.template_kind, c.test_type,
               c.priority, c.estimate, c.refs, c.automation_status, c.preconditions, c.steps_json, c.expected_result,
               c.mission, c.focus_areas, c.notes, c.description_html
        FROM tr_cases c
        LEFT JOIN tr_suites s ON s.id = c.suite_id
        LEFT JOIN tr_sections sec ON sec.id = c.section_id
        WHERE {' AND '.join(where)}
        ORDER BY c.id
        ''',
        tuple(params),
    )]
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(['ID', 'Title', 'Suite', 'Section', 'Template', 'Type', 'Priority', 'Estimate', 'References', 'Automation Status', 'Preconditions', 'Steps', 'Expected Result', 'Mission', 'Focus Areas', 'Notes', 'Description'])
    for row in rows:
        steps = json.loads(row.get('steps_json') or '[]')
        step_blob = ' || '.join(f"{s.get('action','')} => {s.get('expected','')}" for s in steps)
        writer.writerow([
            row['case_code'], row['title'], row['suite_name'] or '', row['section_name'] or '', row['template_kind'], row['test_type'], row['priority'], row['estimate'] or '', row['refs'] or '', row['automation_status'] or '', row['preconditions'] or '', step_blob, row['expected_result'] or '', row['mission'] or '', row['focus_areas'] or '', row['notes'] or '', row['description_html'] or ''
        ])
    filename = f'project_{project_id}_cases.csv'
    return Response(output.getvalue(), mimetype='text/csv', headers={'Content-Disposition': f'attachment; filename={filename}'})


@qa_center_bp.route('/case/<int:case_id>')
def case_detail(case_id):
    case = get_case_with_context(case_id)
    if not case:
        abort(404)
    steps = json.loads(case['steps_json'] or '[]')
    history = [dict(r) for r in query_all('SELECT * FROM tr_case_history WHERE case_id=? ORDER BY created_at DESC', (case_id,))]
    latest_results = [dict(r) for r in query_all(
        '''
        SELECT res.*, r.name AS run_name, ri.status AS current_status, r.id AS run_id
        FROM tr_results res
        JOIN tr_run_items ri ON ri.id = res.run_item_id
        JOIN tr_runs r ON r.id = ri.run_id
        WHERE ri.case_id = ?
        ORDER BY res.created_at DESC
        LIMIT 40
        ''',
        (case_id,),
    )]
    linked = [dict(r) for r in query_all(
        '''
        SELECT c.id, c.case_code, c.title
        FROM tr_case_links l JOIN tr_cases c ON c.id = l.related_case_id
        WHERE l.case_id=? ORDER BY c.case_code
        ''',
        (case_id,),
    )]
    attachments = [dict(r) for r in query_all('SELECT * FROM tr_case_attachments WHERE case_id=? ORDER BY created_at DESC', (case_id,))]
    suites = [dict(r) for r in query_all('SELECT * FROM tr_suites WHERE project_id=? ORDER BY sort_order, name', (case['project_id'],))]
    sections = [dict(r) for r in query_all('SELECT sec.*, s.name AS suite_name FROM tr_sections sec JOIN tr_suites s ON s.id=sec.suite_id WHERE s.project_id=? ORDER BY s.sort_order, sec.sort_order', (case['project_id'],))]
    related_options = [dict(r) for r in query_all('SELECT id, case_code, title FROM tr_cases WHERE project_id=? AND id != ? ORDER BY id DESC LIMIT 150', (case['project_id'], case_id))]
    return render_template('qacenter/case_detail.html', case=case, steps=steps, history=history, latest_results=latest_results, linked=linked, attachments=attachments, suites=suites, sections=sections, related_options=related_options, tabs=project_tabs(case['project_id']), active_tab='repository')


@qa_center_bp.route('/case/<int:case_id>/update', methods=['POST'])
def update_case(case_id):
    case = query_one('SELECT * FROM tr_cases WHERE id=?', (case_id,))
    if not case:
        abort(404)
    title = request.form.get('title', '').strip()
    if not title:
        flash('Informe o título do caso.', 'error')
        return redirect(url_for('qacenter_v2.case_detail', case_id=case_id))
    template_kind = request.form.get('template_kind', case['template_kind'])
    execute(
        '''
        UPDATE tr_cases
        SET title=?, template_kind=?, test_type=?, priority=?, estimate=?, refs=?, automation_status=?,
            preconditions=?, steps_json=?, expected_result=?, mission=?, focus_areas=?, notes=?, description_html=?,
            section_id=?, suite_id=?, updated_at=CURRENT_TIMESTAMP
        WHERE id=?
        ''',
        (
            title,
            template_kind,
            request.form.get('test_type', 'functional'),
            request.form.get('priority', 'medium'),
            request.form.get('estimate', '').strip(),
            request.form.get('refs', '').strip(),
            request.form.get('automation_status', 'not_automated'),
            request.form.get('preconditions', '').strip(),
            serialize_steps_from_form() if template_kind == 'steps' else '[]',
            request.form.get('expected_result', '').strip(),
            request.form.get('mission', '').strip(),
            request.form.get('focus_areas', '').strip(),
            request.form.get('notes', '').strip(),
            request.form.get('description_html', '').strip(),
            request.form.get('section_id') or None,
            request.form.get('suite_id') or case['suite_id'],
            case_id,
        ),
    )
    db = get_db()
    db.execute('INSERT INTO tr_case_history (case_id, action, details, by_user) VALUES (?, ?, ?, ?)', (case_id, 'updated', 'Caso atualizado', now_user()))
    log_activity(db, case['project_id'], 'case', case_id, 'updated', f'Case {title} atualizado', now_user())
    db.commit()
    flash('Caso atualizado.', 'success')
    return redirect(url_for('qacenter_v2.case_detail', case_id=case_id))


@qa_center_bp.route('/case/<int:case_id>/delete', methods=['POST'])
def delete_case(case_id):
    case = query_one('SELECT * FROM tr_cases WHERE id=?', (case_id,))
    if not case:
        abort(404)
    execute('DELETE FROM tr_cases WHERE id=?', (case_id,))
    flash('Caso excluído.', 'success')
    return redirect(url_for('qacenter_v2.repository', project_id=case['project_id'], suite_id=case['suite_id']))


@qa_center_bp.route('/case/<int:case_id>/favorite', methods=['POST'])
def favorite_case(case_id):
    case = query_one('SELECT * FROM tr_cases WHERE id=?', (case_id,))
    if not case:
        abort(404)
    execute('UPDATE tr_cases SET is_favorite = CASE WHEN is_favorite=1 THEN 0 ELSE 1 END WHERE id=?', (case_id,))
    return redirect(url_for('qacenter_v2.case_detail', case_id=case_id))


@qa_center_bp.route('/case/<int:case_id>/clone', methods=['POST'])
def clone_case(case_id):
    case = query_one('SELECT * FROM tr_cases WHERE id=?', (case_id,))
    if not case:
        abort(404)
    cur = execute(
        '''
        INSERT INTO tr_cases (
            project_id, suite_id, section_id, case_code, title, template_kind, test_type, priority,
            estimate, refs, automation_status, preconditions, steps_json, expected_result,
            mission, focus_areas, notes, description_html, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''',
        (
            case['project_id'], case['suite_id'], case['section_id'], next_case_code(case['project_id']), f"{case['title']} (Copy)",
            case['template_kind'], case['test_type'], case['priority'], case['estimate'], case['refs'], case['automation_status'],
            case['preconditions'], case['steps_json'], case['expected_result'], case['mission'], case['focus_areas'], case['notes'], case['description_html'], now_user()
        ),
    )
    new_id = cur.lastrowid
    db = get_db()
    db.execute('INSERT INTO tr_case_history (case_id, action, details, by_user) VALUES (?, ?, ?, ?)', (new_id, 'cloned', f'Clonado de {case["case_code"]}', now_user()))
    log_activity(db, case['project_id'], 'case', new_id, 'cloned', f'Case {case["title"]} clonado', now_user())
    db.commit()
    return redirect(url_for('qacenter_v2.case_detail', case_id=new_id))


@qa_center_bp.route('/case/<int:case_id>/link', methods=['POST'])
def link_case(case_id):
    related_id = request.form.get('related_case_id', type=int)
    case = query_one('SELECT * FROM tr_cases WHERE id=?', (case_id,))
    related = query_one('SELECT * FROM tr_cases WHERE id=?', (related_id,)) if related_id else None
    if not case or not related:
        abort(404)
    exists = query_one('SELECT id FROM tr_case_links WHERE case_id=? AND related_case_id=?', (case_id, related_id))
    if not exists:
        execute('INSERT INTO tr_case_links (case_id, related_case_id) VALUES (?, ?)', (case_id, related_id))
    return redirect(url_for('qacenter_v2.case_detail', case_id=case_id))


@qa_center_bp.route('/case/<int:case_id>/attachment', methods=['POST'])
def upload_case_attachment(case_id):
    case = query_one('SELECT * FROM tr_cases WHERE id=?', (case_id,))
    if not case:
        abort(404)
    file = request.files.get('attachment')
    if file and file.filename:
        folder = uploads_dir() / 'cases' / str(case_id)
        folder.mkdir(parents=True, exist_ok=True)
        safe_name = f"{datetime.now().strftime('%Y%m%d%H%M%S')}_{Path(file.filename).name}"
        file_path = folder / safe_name
        file.save(file_path)
        execute('INSERT INTO tr_case_attachments (case_id, file_name, file_path, uploaded_by) VALUES (?, ?, ?, ?)', (case_id, Path(file.filename).name, str(file_path), now_user()))
        flash('Anexo enviado.', 'success')
    return redirect(url_for('qacenter_v2.case_detail', case_id=case_id))


@qa_center_bp.route('/case-attachment/<int:attachment_id>')
def case_attachment_download(attachment_id):
    row = query_one('SELECT * FROM tr_case_attachments WHERE id=?', (attachment_id,))
    if not row:
        abort(404)
    return send_file(row['file_path'], as_attachment=True, download_name=row['file_name'])


@qa_center_bp.route('/project/<int:project_id>/runs')
def project_runs(project_id):
    project = require_project(project_id)
    tab = request.args.get('tab', 'active')
    runs = [dict(r) for r in query_all(
        '''
        SELECT r.*, s.name AS suite_name, m.name AS milestone_name,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id) AS total,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='passed') AS passed,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='failed') AS failed,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='blocked') AS blocked,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='retest') AS retest,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='untested') AS untested,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='in_progress') AS in_progress
        FROM tr_runs r
        LEFT JOIN tr_suites s ON s.id = r.suite_id
        LEFT JOIN tr_milestones m ON m.id = r.milestone_id
        WHERE r.project_id = ?
        ORDER BY r.is_closed, r.created_at DESC
        ''',
        (project_id,),
    )]
    active_runs = []
    closed_runs = []
    for run in runs:
        run.update(progress_from_counts(run))
        (closed_runs if run['is_closed'] else active_runs).append(run)
    suites = [dict(r) for r in query_all('SELECT * FROM tr_suites WHERE project_id=? ORDER BY name', (project_id,))]
    milestones = [dict(r) for r in query_all('SELECT * FROM tr_milestones WHERE project_id=? ORDER BY due_date', (project_id,))]
    plans = [dict(r) for r in query_all('SELECT * FROM tr_plans WHERE project_id=? ORDER BY created_at DESC', (project_id,))]
    return render_template('qacenter/runs.html', project=project, active_runs=active_runs, closed_runs=closed_runs, suites=suites, milestones=milestones, plans=plans, tab=tab, tabs=project_tabs(project_id), active_tab='runs')


@qa_center_bp.route('/project/<int:project_id>/runs/create', methods=['POST'])
def create_run(project_id):
    require_project(project_id)
    suite_id = request.form.get('suite_id', type=int)
    suite = query_one('SELECT * FROM tr_suites WHERE id=?', (suite_id,)) if suite_id else None
    if not suite:
        flash('Selecione uma suite válida.', 'error')
        return redirect(url_for('qacenter_v2.project_runs', project_id=project_id))
    name = request.form.get('name', '').strip()
    if not name:
        flash('Informe o nome do run.', 'error')
        return redirect(url_for('qacenter_v2.project_runs', project_id=project_id))
    token = secrets.token_urlsafe(18)
    cur = execute(
        '''
        INSERT INTO tr_runs (project_id, plan_id, plan_entry_id, suite_id, milestone_id, name, description, owner_name, start_date, due_date, refs, config_label, share_token, share_enabled, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ''',
        (
            project_id,
            request.form.get('plan_id') or None,
            request.form.get('plan_entry_id') or None,
            suite_id,
            request.form.get('milestone_id') or None,
            name,
            request.form.get('description', '').strip(),
            request.form.get('owner_name', '').strip() or now_user(),
            request.form.get('start_date') or None,
            request.form.get('due_date') or None,
            request.form.get('refs', '').strip(),
            request.form.get('config_label', '').strip(),
            token,
            1 if request.form.get('share_enabled') else 0,
        ),
    )
    run_id = cur.lastrowid
    mode = request.form.get('selection_mode', 'all')
    if mode == 'section' and request.form.get('section_id'):
        cases = query_all('SELECT id FROM tr_cases WHERE project_id=? AND suite_id=? AND section_id=? ORDER BY id', (project_id, suite_id, request.form.get('section_id')))
    else:
        cases = query_all('SELECT id FROM tr_cases WHERE project_id=? AND suite_id=? ORDER BY id', (project_id, suite_id))
    assigned = request.form.get('assigned_to', '').strip()
    payload = [(run_id, c['id'], assigned, 'untested') for c in cases]
    if payload:
        execute_many('INSERT INTO tr_run_items (run_id, case_id, assigned_to, status) VALUES (?, ?, ?, ?)', payload)
    db = get_db()
    log_activity(db, project_id, 'run', run_id, 'created', f'Run {name} criado', now_user())
    db.commit()
    flash('Run criado.', 'success')
    return redirect(url_for('qacenter_v2.run_detail', run_id=run_id))


@qa_center_bp.route('/run/<int:run_id>')
def run_detail(run_id):
    run = query_one(
        '''
        SELECT r.*, p.name AS project_name, p.id AS project_id, s.name AS suite_name, m.name AS milestone_name
        FROM tr_runs r
        JOIN tr_projects p ON p.id = r.project_id
        LEFT JOIN tr_suites s ON s.id = r.suite_id
        LEFT JOIN tr_milestones m ON m.id = r.milestone_id
        WHERE r.id = ?
        ''',
        (run_id,),
    )
    if not run:
        abort(404)
    status_filter = normalize_status(request.args.get('status', '')) if request.args.get('status') else ''
    assigned_filter = request.args.get('assigned_to', '').strip()
    selected_id = request.args.get('item_id', type=int)
    items, current = selected_run_item(run_id, selected_id, status_filter, assigned_filter)
    counts = query_one(
        '''
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN status='passed' THEN 1 ELSE 0 END) AS passed,
               SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN status='blocked' THEN 1 ELSE 0 END) AS blocked,
               SUM(CASE WHEN status='retest' THEN 1 ELSE 0 END) AS retest,
               SUM(CASE WHEN status='untested' THEN 1 ELSE 0 END) AS untested,
               SUM(CASE WHEN status='in_progress' THEN 1 ELSE 0 END) AS in_progress
        FROM tr_run_items WHERE run_id=?
        ''',
        (run_id,),
    )
    progress = progress_from_counts(counts)
    activity = [dict(r) for r in query_all('SELECT * FROM tr_results WHERE run_item_id IN (SELECT id FROM tr_run_items WHERE run_id=?) ORDER BY created_at DESC LIMIT 20', (run_id,))]
    token = ensure_share_token(get_db(), run_id)
    public_url = url_for('qacenter_v2.shared_run_public', token=token, _external=True)
    return render_template('qacenter/run_detail.html', run=run, items=items, current=current, progress=progress, activity=activity, filters={'status': status_filter, 'assigned_to': assigned_filter}, statuses=status_catalog(run['project_id']), public_url=public_url, tabs=project_tabs(run['project_id']), active_tab='runs')


@qa_center_bp.route('/run-item/<int:item_id>/result', methods=['POST'])
def add_result(item_id):
    item = query_one(
        '''
        SELECT ri.*, r.project_id, r.id AS run_id, c.title
        FROM tr_run_items ri
        JOIN tr_runs r ON r.id = ri.run_id
        JOIN tr_cases c ON c.id = ri.case_id
        WHERE ri.id = ?
        ''',
        (item_id,),
    )
    if not item:
        abort(404)
    status = normalize_status(request.form.get('status', 'untested'))
    cur = execute(
        '''
        INSERT INTO tr_results (run_item_id, status, comment, elapsed, evidence_json, created_by)
        VALUES (?, ?, ?, ?, ?, ?)
        ''',
        (item_id, status, request.form.get('comment', '').strip(), request.form.get('elapsed', '').strip(), '[]', now_user()),
    )
    result_id = cur.lastrowid
    execute('UPDATE tr_run_items SET status=?, elapsed=?, comment_last=?, assigned_to=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', (status, request.form.get('elapsed', '').strip(), request.form.get('comment', '').strip(), request.form.get('assigned_to', '').strip(), item_id))
    files = request.files.getlist('result_attachments')
    for f in files:
        if f and f.filename:
            folder = uploads_dir() / 'results' / str(result_id)
            folder.mkdir(parents=True, exist_ok=True)
            safe_name = f"{datetime.now().strftime('%Y%m%d%H%M%S')}_{Path(f.filename).name}"
            path = folder / safe_name
            f.save(path)
            execute('INSERT INTO tr_result_attachments (result_id, file_name, file_path, uploaded_by) VALUES (?, ?, ?, ?)', (result_id, Path(f.filename).name, str(path), now_user()))
    db = get_db()
    log_activity(db, item['project_id'], 'result', item_id, 'created', f'Resultado {pretty_status(status)} para {item["title"]}', now_user())
    db.commit()
    if request.form.get('next_case') == '1':
        ids = [r['id'] for r in query_all('SELECT id FROM tr_run_items WHERE run_id=? ORDER BY id', (item['run_id'],))]
        if item_id in ids:
            idx = ids.index(item_id)
            next_idx = min(idx + 1, len(ids) - 1)
            return redirect(url_for('qacenter_v2.run_mode', run_id=item['run_id'], position=next_idx))
    return redirect(url_for('qacenter_v2.run_detail', run_id=item['run_id'], item_id=item_id))


@qa_center_bp.route('/run/<int:run_id>/close', methods=['POST'])
def close_run(run_id):
    run = query_one('SELECT * FROM tr_runs WHERE id=?', (run_id,))
    if not run:
        abort(404)
    execute('UPDATE tr_runs SET is_closed = CASE WHEN is_closed=1 THEN 0 ELSE 1 END, updated_at=CURRENT_TIMESTAMP WHERE id=?', (run_id,))
    return redirect(url_for('qacenter_v2.run_detail', run_id=run_id))


@qa_center_bp.route('/run/<int:run_id>/share', methods=['POST'])
def toggle_run_share(run_id):
    run = query_one('SELECT * FROM tr_runs WHERE id=?', (run_id,))
    if not run:
        abort(404)
    db = get_db()
    token = ensure_share_token(db, run_id)
    enabled = 0 if run['share_enabled'] else 1
    db.execute('UPDATE tr_runs SET share_enabled=?, share_token=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', (enabled, token, run_id))
    db.commit()
    flash('Compartilhamento atualizado.', 'success')
    return redirect(url_for('qacenter_v2.run_detail', run_id=run_id))


@qa_center_bp.route('/run/<int:run_id>/delete', methods=['POST'])
def delete_run(run_id):
    run = query_one('SELECT * FROM tr_runs WHERE id=?', (run_id,))
    if not run:
        abort(404)
    execute('DELETE FROM tr_runs WHERE id=?', (run_id,))
    return redirect(url_for('qacenter_v2.project_runs', project_id=run['project_id']))


@qa_center_bp.route('/run/<int:run_id>/mode')
def run_mode(run_id):
    run = query_one('SELECT * FROM tr_runs WHERE id=?', (run_id,))
    if not run:
        abort(404)
    items, current = selected_run_item(run_id, None)
    if not items:
        flash('Esse run não possui testes.', 'info')
        return redirect(url_for('qacenter_v2.run_detail', run_id=run_id))
    position = request.args.get('position', type=int) or 0
    position = max(0, min(position, len(items) - 1))
    current = items[position]
    current['steps'] = json.loads(current.get('steps_json') or '[]')
    return render_template('qacenter/run_mode.html', run=run, items=items, current=current, position=position, statuses=status_catalog(run['project_id']), tabs=project_tabs(run['project_id']), active_tab='runs')


@qa_center_bp.route('/share/run/<token>')
def shared_run_public(token):
    run = query_one(
        '''
        SELECT r.*, p.name AS project_name, s.name AS suite_name, m.name AS milestone_name
        FROM tr_runs r
        JOIN tr_projects p ON p.id = r.project_id
        LEFT JOIN tr_suites s ON s.id = r.suite_id
        LEFT JOIN tr_milestones m ON m.id = r.milestone_id
        WHERE r.share_token=? AND r.share_enabled=1
        ''',
        (token,),
    )
    if not run:
        abort(404)
    items, current = selected_run_item(run['id'], request.args.get('item_id', type=int))
    counts = query_one(
        '''
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN status='passed' THEN 1 ELSE 0 END) AS passed,
               SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN status='blocked' THEN 1 ELSE 0 END) AS blocked,
               SUM(CASE WHEN status='retest' THEN 1 ELSE 0 END) AS retest,
               SUM(CASE WHEN status='untested' THEN 1 ELSE 0 END) AS untested,
               SUM(CASE WHEN status='in_progress' THEN 1 ELSE 0 END) AS in_progress
        FROM tr_run_items WHERE run_id=?
        ''',
        (run['id'],),
    )
    return render_template('qacenter/shared_run.html', run=run, items=items, current=current, progress=progress_from_counts(counts))


@qa_center_bp.route('/project/<int:project_id>/plans')
def project_plans(project_id):
    project = require_project(project_id)
    plans = [dict(r) for r in query_all(
        '''
        SELECT pl.*, m.name AS milestone_name,
               (SELECT COUNT(*) FROM tr_plan_entries e WHERE e.plan_id = pl.id) AS entries_total,
               (SELECT COUNT(*) FROM tr_runs r WHERE r.plan_id = pl.id) AS runs_total
        FROM tr_plans pl
        LEFT JOIN tr_milestones m ON m.id = pl.milestone_id
        WHERE pl.project_id=?
        ORDER BY pl.is_closed, pl.created_at DESC
        ''',
        (project_id,),
    )]
    suites = [dict(r) for r in query_all('SELECT * FROM tr_suites WHERE project_id=? ORDER BY name', (project_id,))]
    milestones = [dict(r) for r in query_all('SELECT * FROM tr_milestones WHERE project_id=? ORDER BY due_date', (project_id,))]
    configurations = [dict(r) for r in query_all('SELECT c.*, cg.name AS group_name FROM tr_configurations c JOIN tr_configuration_groups cg ON cg.id=c.group_id WHERE cg.project_id=? ORDER BY cg.sort_order, c.sort_order', (project_id,))]
    return render_template('qacenter/plans.html', project=project, plans=plans, suites=suites, milestones=milestones, configurations=configurations, tabs=project_tabs(project_id), active_tab='plans')


@qa_center_bp.route('/project/<int:project_id>/plans/create', methods=['POST'])
def create_plan(project_id):
    require_project(project_id)
    name = request.form.get('name', '').strip()
    suite_id = request.form.get('suite_id', type=int)
    if not name or not suite_id:
        flash('Informe nome e suite.', 'error')
        return redirect(url_for('qacenter_v2.project_plans', project_id=project_id))
    cur = execute('INSERT INTO tr_plans (project_id, milestone_id, name, description, start_date, end_date, refs) VALUES (?, ?, ?, ?, ?, ?, ?)', (project_id, request.form.get('milestone_id') or None, name, request.form.get('description', '').strip(), request.form.get('start_date') or None, request.form.get('end_date') or None, request.form.get('refs', '').strip()))
    plan_id = cur.lastrowid
    selected_configs = request.form.getlist('configuration_ids')
    config_names = []
    if selected_configs:
        marks = ','.join(['?'] * len(selected_configs))
        config_names = [r['name'] for r in query_all(f'SELECT name FROM tr_configurations WHERE id IN ({marks})', tuple(selected_configs))]
    labels = config_names or ['Default']
    for label in labels:
        entry = execute('INSERT INTO tr_plan_entries (plan_id, suite_id, configuration_ids_json, title) VALUES (?, ?, ?, ?)', (plan_id, suite_id, json.dumps(selected_configs), label))
        token = secrets.token_urlsafe(18)
        run = execute(
            '''
            INSERT INTO tr_runs (project_id, plan_id, plan_entry_id, suite_id, milestone_id, name, description, owner_name, start_date, due_date, refs, config_label, share_token, share_enabled, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)
            ''',
            (project_id, plan_id, entry.lastrowid, suite_id, request.form.get('milestone_id') or None, f'{name} · {label}', request.form.get('description', '').strip(), now_user(), request.form.get('start_date') or None, request.form.get('end_date') or None, request.form.get('refs', '').strip(), label, token),
        )
        cases = query_all('SELECT id FROM tr_cases WHERE project_id=? AND suite_id=? ORDER BY id', (project_id, suite_id))
        payload = [(run.lastrowid, c['id'], now_user(), 'untested') for c in cases]
        if payload:
            execute_many('INSERT INTO tr_run_items (run_id, case_id, assigned_to, status) VALUES (?, ?, ?, ?)', payload)
    db = get_db()
    log_activity(db, project_id, 'plan', plan_id, 'created', f'Plan {name} criado', now_user())
    db.commit()
    return redirect(url_for('qacenter_v2.plan_detail', plan_id=plan_id))


@qa_center_bp.route('/plan/<int:plan_id>')
def plan_detail(plan_id):
    plan = query_one('SELECT pl.*, p.name AS project_name FROM tr_plans pl JOIN tr_projects p ON p.id=pl.project_id WHERE pl.id=?', (plan_id,))
    if not plan:
        abort(404)
    runs = [dict(r) for r in query_all(
        '''
        SELECT r.*, e.title AS entry_title,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id) AS total,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='passed') AS passed,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='failed') AS failed,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='blocked') AS blocked,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='retest') AS retest,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='untested') AS untested,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='in_progress') AS in_progress
        FROM tr_runs r
        LEFT JOIN tr_plan_entries e ON e.id = r.plan_entry_id
        WHERE r.plan_id = ?
        ORDER BY r.created_at
        ''',
        (plan_id,),
    )]
    totals = {'total': 0, 'passed': 0, 'failed': 0, 'blocked': 0, 'retest': 0, 'untested': 0, 'in_progress': 0}
    for run in runs:
        run.update(progress_from_counts(run))
        for key in totals:
            totals[key] += run.get(key, 0) or 0
    progress = progress_from_counts(totals)
    return render_template('qacenter/plan_detail.html', plan=plan, runs=runs, progress=progress, tabs=project_tabs(plan['project_id']), active_tab='plans')


@qa_center_bp.route('/plan/<int:plan_id>/toggle', methods=['POST'])
def toggle_plan(plan_id):
    plan = query_one('SELECT * FROM tr_plans WHERE id=?', (plan_id,))
    if not plan:
        abort(404)
    execute('UPDATE tr_plans SET is_closed = CASE WHEN is_closed=1 THEN 0 ELSE 1 END WHERE id=?', (plan_id,))
    return redirect(url_for('qacenter_v2.plan_detail', plan_id=plan_id))


@qa_center_bp.route('/project/<int:project_id>/milestones')
def project_milestones(project_id):
    project = require_project(project_id)
    milestones = [dict(r) for r in query_all(
        '''
        SELECT m.*,
               (SELECT COUNT(*) FROM tr_runs r WHERE r.milestone_id = m.id) AS runs_total,
               (SELECT COUNT(*) FROM tr_plans p WHERE p.milestone_id = m.id) AS plans_total
        FROM tr_milestones m
        WHERE m.project_id=?
        ORDER BY CASE m.status WHEN 'active' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END, m.due_date
        ''',
        (project_id,),
    )]
    return render_template('qacenter/milestones.html', project=project, milestones=milestones, tabs=project_tabs(project_id), active_tab='milestones')


@qa_center_bp.route('/project/<int:project_id>/milestones/create', methods=['POST'])
def create_milestone(project_id):
    require_project(project_id)
    execute('INSERT INTO tr_milestones (project_id, parent_id, name, description, start_date, due_date, status) VALUES (?, ?, ?, ?, ?, ?, ?)', (project_id, request.form.get('parent_id') or None, request.form.get('name', '').strip(), request.form.get('description', '').strip(), request.form.get('start_date') or None, request.form.get('due_date') or None, request.form.get('status', 'upcoming')))
    return redirect(url_for('qacenter_v2.project_milestones', project_id=project_id))


@qa_center_bp.route('/milestone/<int:milestone_id>')
def milestone_detail(milestone_id):
    milestone = query_one('SELECT m.*, p.name AS project_name, p.id AS project_id FROM tr_milestones m JOIN tr_projects p ON p.id=m.project_id WHERE m.id=?', (milestone_id,))
    if not milestone:
        abort(404)
    runs = [dict(r) for r in query_all(
        '''
        SELECT r.*, (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id) AS total,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='passed') AS passed,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='failed') AS failed,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='blocked') AS blocked,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='retest') AS retest,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='untested') AS untested,
               (SELECT COUNT(*) FROM tr_run_items WHERE run_id = r.id AND status='in_progress') AS in_progress
        FROM tr_runs r WHERE r.milestone_id=? ORDER BY r.created_at DESC
        ''',
        (milestone_id,),
    )]
    plans = [dict(r) for r in query_all('SELECT * FROM tr_plans WHERE milestone_id=? ORDER BY created_at DESC', (milestone_id,))]
    totals = {'total': 0, 'passed': 0, 'failed': 0, 'blocked': 0, 'retest': 0, 'untested': 0, 'in_progress': 0}
    for run in runs:
        run.update(progress_from_counts(run))
        for key in totals:
            totals[key] += run.get(key, 0) or 0
    activity = [dict(r) for r in query_all('SELECT * FROM tr_activity WHERE project_id=? ORDER BY created_at DESC LIMIT 20', (milestone['project_id'],))]
    return render_template('qacenter/milestone_detail.html', milestone=milestone, runs=runs, plans=plans, progress=progress_from_counts(totals), activity=activity, tabs=project_tabs(milestone['project_id']), active_tab='milestones')


@qa_center_bp.route('/milestone/<int:milestone_id>/toggle', methods=['POST'])
def toggle_milestone(milestone_id):
    milestone = query_one('SELECT * FROM tr_milestones WHERE id=?', (milestone_id,))
    if not milestone:
        abort(404)
    new_status = 'completed' if milestone['status'] != 'completed' else 'active'
    execute('UPDATE tr_milestones SET status=?, is_readonly=? WHERE id=?', (new_status, 1 if new_status == 'completed' else 0, milestone_id))
    return redirect(url_for('qacenter_v2.milestone_detail', milestone_id=milestone_id))


@qa_center_bp.route('/project/<int:project_id>/reports')
def project_reports(project_id):
    project = require_project(project_id)
    reports = build_reports(project_id)
    cases_overview = [dict(r) for r in query_all(
        '''
        SELECT COALESCE(sec.name,'No section') AS section_name, c.priority, c.test_type, COUNT(*) AS total
        FROM tr_cases c
        LEFT JOIN tr_sections sec ON sec.id = c.section_id
        WHERE c.project_id = ?
        GROUP BY COALESCE(sec.name,'No section'), c.priority, c.test_type
        ORDER BY total DESC
        ''',
        (project_id,),
    )]
    results_detail = [dict(r) for r in query_all(
        '''
        SELECT res.created_at, res.status, res.elapsed, res.created_by, r.name AS run_name, c.case_code, c.title
        FROM tr_results res
        JOIN tr_run_items ri ON ri.id = res.run_item_id
        JOIN tr_runs r ON r.id = ri.run_id
        JOIN tr_cases c ON c.id = ri.case_id
        WHERE r.project_id = ?
        ORDER BY res.created_at DESC
        LIMIT 60
        ''',
        (project_id,),
    )]
    return render_template('qacenter/reports.html', project=project, reports=reports, cases_overview=cases_overview, results_detail=results_detail, tabs=project_tabs(project_id), active_tab='reports')


@qa_center_bp.route('/project/<int:project_id>/admin')
def project_admin(project_id):
    project = require_project(project_id)
    members = [dict(r) for r in query_all('SELECT * FROM tr_members WHERE project_id=? ORDER BY role, user_name', (project_id,))]
    field_rows = [dict(r) for r in query_all('SELECT * FROM tr_custom_fields WHERE project_id=? ORDER BY scope, sort_order, name', (project_id,))]
    statuses = [dict(r) for r in query_all('SELECT * FROM tr_custom_statuses WHERE project_id=? ORDER BY sort_order, name', (project_id,))]
    templates = [dict(r) for r in query_all('SELECT * FROM tr_templates WHERE project_id=? ORDER BY is_system DESC, name', (project_id,))]
    config_groups = [dict(r) for r in query_all('SELECT * FROM tr_configuration_groups WHERE project_id=? ORDER BY sort_order, name', (project_id,))]
    configurations = [dict(r) for r in query_all('SELECT c.*, cg.name AS group_name FROM tr_configurations c JOIN tr_configuration_groups cg ON cg.id=c.group_id WHERE cg.project_id=? ORDER BY cg.sort_order, c.sort_order', (project_id,))]
    return render_template('qacenter/admin.html', project=project, members=members, field_rows=field_rows, statuses=statuses, templates=templates, config_groups=config_groups, configurations=configurations, tabs=project_tabs(project_id), active_tab='admin')


@qa_center_bp.route('/project/<int:project_id>/admin/member', methods=['POST'])
def add_member(project_id):
    require_project(project_id)
    execute('INSERT INTO tr_members (project_id, user_name, user_email, role) VALUES (?, ?, ?, ?)', (project_id, request.form.get('user_name', '').strip(), request.form.get('user_email', '').strip(), request.form.get('role', 'tester')))
    return redirect(url_for('qacenter_v2.project_admin', project_id=project_id))


@qa_center_bp.route('/project/<int:project_id>/admin/field', methods=['POST'])
def add_field(project_id):
    require_project(project_id)
    execute(
        'INSERT INTO tr_custom_fields (project_id, scope, name, field_key, field_type, options_json, is_required, template_scope, default_value, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        (project_id, request.form.get('scope', 'case'), request.form.get('name', '').strip(), request.form.get('field_key', '').strip(), request.form.get('field_type', 'text'), request.form.get('options_json', '').strip(), 1 if request.form.get('is_required') else 0, request.form.get('template_scope', '').strip(), request.form.get('default_value', '').strip(), request.form.get('sort_order', type=int) or 1),
    )
    return redirect(url_for('qacenter_v2.project_admin', project_id=project_id))


@qa_center_bp.route('/project/<int:project_id>/admin/status', methods=['POST'])
def add_status(project_id):
    require_project(project_id)
    execute(
        'INSERT INTO tr_custom_statuses (project_id, name, abbr, color, bucket, is_final, is_active, is_system, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)',
        (project_id, request.form.get('name', '').strip(), request.form.get('abbr', '').strip(), request.form.get('color', '#1F73B7'), request.form.get('bucket', 'neutral'), 1 if request.form.get('is_final') else 0, 1 if request.form.get('is_active', '1') == '1' else 0, request.form.get('sort_order', type=int) or 99),
    )
    return redirect(url_for('qacenter_v2.project_admin', project_id=project_id))


@qa_center_bp.route('/project/<int:project_id>/admin/template', methods=['POST'])
def add_template(project_id):
    require_project(project_id)
    execute('INSERT INTO tr_templates (project_id, name, kind, schema_json, is_system) VALUES (?, ?, ?, ?, 0)', (project_id, request.form.get('name', '').strip(), request.form.get('kind', 'steps'), request.form.get('schema_json', '{}')))
    return redirect(url_for('qacenter_v2.project_admin', project_id=project_id))


@qa_center_bp.route('/project/<int:project_id>/admin/config-group', methods=['POST'])
def add_config_group(project_id):
    require_project(project_id)
    cur = execute('INSERT INTO tr_configuration_groups (project_id, name, sort_order) VALUES (?, ?, ?)', (project_id, request.form.get('name', '').strip(), request.form.get('sort_order', type=int) or 1))
    return redirect(url_for('qacenter_v2.project_admin', project_id=project_id))


@qa_center_bp.route('/config-group/<int:group_id>/config', methods=['POST'])
def add_config(group_id):
    group = query_one('SELECT * FROM tr_configuration_groups WHERE id=?', (group_id,))
    if not group:
        abort(404)
    execute('INSERT INTO tr_configurations (group_id, name, sort_order) VALUES (?, ?, ?)', (group_id, request.form.get('name', '').strip(), request.form.get('sort_order', type=int) or 1))
    return redirect(url_for('qacenter_v2.project_admin', project_id=group['project_id']))
