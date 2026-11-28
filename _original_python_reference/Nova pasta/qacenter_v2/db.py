import json
import os
import secrets
import sqlite3
from pathlib import Path
from flask import current_app, g


SAFE_TEXT_CURRENT = "datetime('now')"


def get_db_path() -> str:
    configured = current_app.config.get('QA_CENTER_DB')
    if configured:
        Path(configured).parent.mkdir(parents=True, exist_ok=True)
        return configured
    instance = getattr(current_app, 'instance_path', '.')
    Path(instance).mkdir(parents=True, exist_ok=True)
    return os.path.join(instance, 'qa_center_v2.sqlite3')


def get_db():
    if 'qa_center_db' not in g:
        conn = sqlite3.connect(get_db_path())
        conn.row_factory = sqlite3.Row
        conn.execute('PRAGMA foreign_keys = ON')
        g.qa_center_db = conn
    return g.qa_center_db


def close_db(e=None):
    db = g.pop('qa_center_db', None)
    if db is not None:
        db.close()


def _table_exists(db, table: str) -> bool:
    row = db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
    return row is not None


def _table_columns(db, table: str) -> set[str]:
    if not _table_exists(db, table):
        return set()
    return {row['name'] if isinstance(row, sqlite3.Row) else row[1] for row in db.execute(f'PRAGMA table_info({table})').fetchall()}


def ensure_column(db, table: str, column: str, ddl: str, backfill_sql: str | None = None):
    cols = _table_columns(db, table)
    if column in cols:
        return
    db.execute(f'ALTER TABLE {table} ADD COLUMN {ddl}')
    if backfill_sql:
        db.execute(backfill_sql)


def migrate_schema(db):
    if _table_exists(db, 'tr_runs'):
        ensure_column(db, 'tr_runs', 'share_token', 'share_token TEXT')
        ensure_column(db, 'tr_runs', 'share_enabled', 'share_enabled INTEGER NOT NULL DEFAULT 0')
        ensure_column(
            db,
            'tr_runs',
            'updated_at',
            'updated_at TEXT',
            "UPDATE tr_runs SET updated_at = COALESCE(created_at, datetime('now')) WHERE updated_at IS NULL OR trim(updated_at) = ''",
        )

    if _table_exists(db, 'tr_results'):
        ensure_column(db, 'tr_results', 'evidence_json', 'evidence_json TEXT', "UPDATE tr_results SET evidence_json='[]' WHERE evidence_json IS NULL")

    if _table_exists(db, 'tr_cases'):
        ensure_column(db, 'tr_cases', 'notes', 'notes TEXT')
        ensure_column(db, 'tr_cases', 'mission', 'mission TEXT')
        ensure_column(db, 'tr_cases', 'focus_areas', 'focus_areas TEXT')
        ensure_column(db, 'tr_cases', 'description_html', 'description_html TEXT')
        ensure_column(db, 'tr_cases', 'updated_at', 'updated_at TEXT', "UPDATE tr_cases SET updated_at = COALESCE(created_at, datetime('now')) WHERE updated_at IS NULL OR trim(updated_at) = ''")

    if not _table_exists(db, 'tr_saved_views'):
        db.execute('''
            CREATE TABLE tr_saved_views (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                scope TEXT NOT NULL,
                name TEXT NOT NULL,
                filters_json TEXT,
                created_by TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE
            )
        ''')

    if not _table_exists(db, 'tr_case_attachments'):
        db.execute('''
            CREATE TABLE tr_case_attachments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                case_id INTEGER NOT NULL,
                file_name TEXT NOT NULL,
                file_path TEXT NOT NULL,
                uploaded_by TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(case_id) REFERENCES tr_cases(id) ON DELETE CASCADE
            )
        ''')

    if not _table_exists(db, 'tr_result_attachments'):
        db.execute('''
            CREATE TABLE tr_result_attachments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                result_id INTEGER NOT NULL,
                file_name TEXT NOT NULL,
                file_path TEXT NOT NULL,
                uploaded_by TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(result_id) REFERENCES tr_results(id) ON DELETE CASCADE
            )
        ''')


def init_db():
    db = get_db()
    schema_path = Path(__file__).resolve().parents[1] / 'sql' / 'qa_center_schema.sql'
    db.executescript(schema_path.read_text(encoding='utf-8'))
    migrate_schema(db)
    seed_system(db)
    db.commit()


def seed_project_defaults(db, project_id: int):
    template_count = db.execute('SELECT COUNT(*) AS total FROM tr_templates WHERE project_id=?', (project_id,)).fetchone()['total']
    if template_count == 0:
        db.executemany(
            'INSERT INTO tr_templates (project_id, name, kind, schema_json, is_system) VALUES (?, ?, ?, ?, 1)',
            [
                (project_id, 'Test Case (Steps)', 'steps', '{}'),
                (project_id, 'Test Case (Text)', 'text', '{}'),
                (project_id, 'Exploratory Session', 'exploratory', '{}'),
            ],
        )

    status_count = db.execute('SELECT COUNT(*) AS total FROM tr_custom_statuses WHERE project_id=?', (project_id,)).fetchone()['total']
    if status_count == 0:
        statuses = [
            ('Untested', 'UNT', '#9ca3af', 'neutral', 0, 1, 1),
            ('Passed', 'PAS', '#34A853', 'passed', 1, 1, 2),
            ('Failed', 'FAI', '#D93025', 'failed', 1, 1, 3),
            ('Blocked', 'BLK', '#757575', 'neutral', 1, 1, 4),
            ('Retest', 'RET', '#F57C00', 'neutral', 0, 1, 5),
            ('In Progress', 'PRG', '#1F73B7', 'neutral', 0, 1, 6),
        ]
        db.executemany(
            '''INSERT INTO tr_custom_statuses (project_id, name, abbr, color, bucket, is_final, is_active, is_system, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)''',
            [(project_id, *row) for row in statuses],
        )

    cfg_count = db.execute('SELECT COUNT(*) AS total FROM tr_configuration_groups WHERE project_id=?', (project_id,)).fetchone()['total']
    if cfg_count == 0:
        db.execute('INSERT INTO tr_configuration_groups (project_id, name, sort_order) VALUES (?, ?, 1)', (project_id, 'Browsers'))
        group_id = db.execute('SELECT last_insert_rowid()').fetchone()[0]
        db.executemany(
            'INSERT INTO tr_configurations (group_id, name, sort_order) VALUES (?, ?, ?)',
            [(group_id, 'Chrome', 1), (group_id, 'Firefox', 2), (group_id, 'Edge', 3)],
        )

    suite_count = db.execute('SELECT COUNT(*) AS total FROM tr_suites WHERE project_id=?', (project_id,)).fetchone()['total']
    if suite_count == 0:
        db.execute(
            'INSERT INTO tr_suites (project_id, name, description, sort_order) VALUES (?, ?, ?, 1)',
            (project_id, 'Master Test Suite', 'Suite principal do projeto'),
        )

    member_count = db.execute('SELECT COUNT(*) AS total FROM tr_members WHERE project_id=?', (project_id,)).fetchone()['total']
    if member_count == 0:
        db.execute('INSERT INTO tr_members (project_id, user_name, role) VALUES (?, ?, ?)', (project_id, 'Admin', 'project_admin'))


def seed_system(db):
    total = db.execute('SELECT COUNT(*) AS total FROM tr_projects').fetchone()['total']
    if total:
        for row in db.execute('SELECT id FROM tr_projects').fetchall():
            seed_project_defaults(db, row['id'])
        return

    db.execute(
        '''INSERT INTO tr_projects (name, description, mode, reference_url, owner_name)
           VALUES (?, ?, ?, ?, ?)''',
        ('QA Center', 'Projeto inicial do módulo de gestão de testes.', 'multiple_suites', '', 'Admin')
    )
    project_id = db.execute('SELECT last_insert_rowid() AS id').fetchone()['id']
    seed_project_defaults(db, project_id)
    suite_id = db.execute('SELECT id FROM tr_suites WHERE project_id=? ORDER BY id LIMIT 1', (project_id,)).fetchone()['id']
    db.execute('INSERT INTO tr_sections (suite_id, parent_id, name, description, sort_order) VALUES (?, NULL, ?, ?, 1)', (suite_id, 'Authentication', 'Fluxos principais de login'))
    section_id = db.execute('SELECT last_insert_rowid() AS id').fetchone()['id']
    db.execute(
        '''INSERT INTO tr_cases (
               project_id, suite_id, section_id, case_code, title, template_kind, test_type, priority,
               estimate, refs, automation_status, preconditions, steps_json, expected_result, description_html, created_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''',
        (
            project_id, suite_id, section_id, 'C001', 'Login with valid credentials', 'steps', 'functional', 'high',
            '00:05', 'AUTH-001', 'not_automated', 'Active user exists.',
            json.dumps([
                {'action': 'Open login screen', 'expected': 'Login screen is displayed'},
                {'action': 'Type valid username and password', 'expected': 'Fields accept data'},
                {'action': 'Click Sign in', 'expected': 'User reaches dashboard'}
            ], ensure_ascii=False),
            'The user is authenticated successfully.', '<p>Main happy path for authentication.</p>', 'Admin'
        )
    )
    case_id = db.execute('SELECT last_insert_rowid() AS id').fetchone()['id']
    db.execute(
        'INSERT INTO tr_milestones (project_id, parent_id, name, description, start_date, due_date, status) VALUES (?, NULL, ?, ?, date("now"), date("now", "+14 day"), ?)',
        (project_id, 'Release 1.0', 'Baseline milestone', 'active')
    )
    milestone_id = db.execute('SELECT last_insert_rowid() AS id').fetchone()['id']
    token = secrets.token_urlsafe(18)
    db.execute(
        '''INSERT INTO tr_runs (project_id, plan_id, plan_entry_id, suite_id, milestone_id, name, description, owner_name, start_date, due_date, refs, config_label, share_token, share_enabled, updated_at)
           VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, date('now'), date('now', '+3 day'), ?, ?, ?, 1, CURRENT_TIMESTAMP)''',
        (project_id, suite_id, milestone_id, 'Initial Regression Run', 'Run inicial do projeto', 'Admin', 'AUTH-RUN', 'Chrome / Desktop', token)
    )
    run_id = db.execute('SELECT last_insert_rowid() AS id').fetchone()['id']
    db.execute(
        'INSERT INTO tr_run_items (run_id, case_id, assigned_to, status) VALUES (?, ?, ?, ?)',
        (run_id, case_id, 'Admin', 'untested')
    )
    log_activity(db, project_id, 'project', project_id, 'created', 'Projeto inicial criado', 'system')


def query_all(sql, params=()):
    return get_db().execute(sql, params).fetchall()


def query_one(sql, params=()):
    return get_db().execute(sql, params).fetchone()


def execute(sql, params=()):
    db = get_db()
    cur = db.execute(sql, params)
    db.commit()
    return cur


def execute_many(sql, seq):
    db = get_db()
    db.executemany(sql, seq)
    db.commit()


def log_activity(db, project_id, entity_type, entity_id, action, summary, by_user):
    db.execute(
        '''INSERT INTO tr_activity (project_id, entity_type, entity_id, action, summary, by_user)
           VALUES (?, ?, ?, ?, ?, ?)''',
        (project_id, entity_type, entity_id, action, summary, by_user)
    )


def next_case_code(project_id: int) -> str:
    row = query_one('SELECT COUNT(*) AS total FROM tr_cases WHERE project_id = ?', (project_id,))
    return f"C{row['total'] + 1:03d}"


def ensure_share_token(db, run_id: int) -> str:
    row = db.execute('SELECT share_token FROM tr_runs WHERE id=?', (run_id,)).fetchone()
    token = row['share_token'] if row else None
    if token:
        return token
    token = secrets.token_urlsafe(18)
    db.execute('UPDATE tr_runs SET share_token=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', (token, run_id))
    db.commit()
    return token
