CREATE TABLE IF NOT EXISTS tr_projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    mode TEXT NOT NULL DEFAULT 'multiple_suites',
    reference_url TEXT,
    owner_name TEXT,
    planner_project_id INTEGER,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tr_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    user_name TEXT NOT NULL,
    user_email TEXT,
    role TEXT NOT NULL DEFAULT 'tester',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_suites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    suite_id INTEGER NOT NULL,
    parent_id INTEGER,
    name TEXT NOT NULL,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(suite_id) REFERENCES tr_suites(id) ON DELETE CASCADE,
    FOREIGN KEY(parent_id) REFERENCES tr_sections(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tr_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    suite_id INTEGER NOT NULL,
    section_id INTEGER,
    case_code TEXT NOT NULL,
    title TEXT NOT NULL,
    template_kind TEXT NOT NULL DEFAULT 'steps',
    test_type TEXT NOT NULL DEFAULT 'functional',
    priority TEXT NOT NULL DEFAULT 'medium',
    estimate TEXT,
    refs TEXT,
    automation_status TEXT NOT NULL DEFAULT 'not_automated',
    preconditions TEXT,
    steps_json TEXT,
    expected_result TEXT,
    mission TEXT,
    focus_areas TEXT,
    notes TEXT,
    description_html TEXT,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_by TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE,
    FOREIGN KEY(suite_id) REFERENCES tr_suites(id) ON DELETE CASCADE,
    FOREIGN KEY(section_id) REFERENCES tr_sections(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tr_cases_project_code ON tr_cases(project_id, case_code);

CREATE TABLE IF NOT EXISTS tr_case_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    details TEXT,
    by_user TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(case_id) REFERENCES tr_cases(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_case_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    related_case_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(case_id) REFERENCES tr_cases(id) ON DELETE CASCADE,
    FOREIGN KEY(related_case_id) REFERENCES tr_cases(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_case_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    uploaded_by TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(case_id) REFERENCES tr_cases(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_configuration_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_configurations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(group_id) REFERENCES tr_configuration_groups(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    parent_id INTEGER,
    name TEXT NOT NULL,
    description TEXT,
    start_date TEXT,
    due_date TEXT,
    status TEXT NOT NULL DEFAULT 'upcoming',
    is_readonly INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE,
    FOREIGN KEY(parent_id) REFERENCES tr_milestones(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tr_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    milestone_id INTEGER,
    name TEXT NOT NULL,
    description TEXT,
    start_date TEXT,
    end_date TEXT,
    refs TEXT,
    is_closed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE,
    FOREIGN KEY(milestone_id) REFERENCES tr_milestones(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tr_plan_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id INTEGER NOT NULL,
    suite_id INTEGER,
    configuration_ids_json TEXT,
    title TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(plan_id) REFERENCES tr_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(suite_id) REFERENCES tr_suites(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tr_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    plan_id INTEGER,
    plan_entry_id INTEGER,
    suite_id INTEGER,
    milestone_id INTEGER,
    name TEXT NOT NULL,
    description TEXT,
    owner_name TEXT,
    start_date TEXT,
    due_date TEXT,
    refs TEXT,
    config_label TEXT,
    share_token TEXT,
    share_enabled INTEGER NOT NULL DEFAULT 0,
    is_closed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE,
    FOREIGN KEY(plan_id) REFERENCES tr_plans(id) ON DELETE SET NULL,
    FOREIGN KEY(plan_entry_id) REFERENCES tr_plan_entries(id) ON DELETE SET NULL,
    FOREIGN KEY(suite_id) REFERENCES tr_suites(id) ON DELETE SET NULL,
    FOREIGN KEY(milestone_id) REFERENCES tr_milestones(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tr_run_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id INTEGER NOT NULL,
    case_id INTEGER NOT NULL,
    assigned_to TEXT,
    status TEXT NOT NULL DEFAULT 'untested',
    elapsed TEXT,
    comment_last TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(run_id) REFERENCES tr_runs(id) ON DELETE CASCADE,
    FOREIGN KEY(case_id) REFERENCES tr_cases(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_item_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    comment TEXT,
    elapsed TEXT,
    evidence_json TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(run_item_id) REFERENCES tr_run_items(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_result_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    result_id INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    uploaded_by TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(result_id) REFERENCES tr_results(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_custom_fields (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    scope TEXT NOT NULL DEFAULT 'case',
    name TEXT NOT NULL,
    field_key TEXT NOT NULL,
    field_type TEXT NOT NULL DEFAULT 'text',
    options_json TEXT,
    is_required INTEGER NOT NULL DEFAULT 0,
    template_scope TEXT,
    default_value TEXT,
    sort_order INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_custom_statuses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    abbr TEXT,
    color TEXT,
    bucket TEXT NOT NULL DEFAULT 'neutral',
    is_final INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_system INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'steps',
    schema_json TEXT,
    is_system INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id INTEGER,
    action TEXT NOT NULL,
    summary TEXT NOT NULL,
    by_user TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tr_saved_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    scope TEXT NOT NULL,
    name TEXT NOT NULL,
    filters_json TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES tr_projects(id) ON DELETE CASCADE
);
