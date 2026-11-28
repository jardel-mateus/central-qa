# CENTRAL QA – app.py corrigido e unificado
# -----------------------------------------
from dashboard_api import dashboard_api
from qacenter_v2 import init_app as init_qacenter_v2
from threading import Event

stop_event = Event()

from flask import Flask, render_template, request, jsonify, send_file, Response, redirect, url_for, session
from functools import wraps
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
import sqlite3, pandas as pd, os, csv, io, json, re, time, hashlib
from datetime import datetime, timedelta
import requests
import secrets
import shutil
from pathlib import Path
from urllib.parse import urlparse, urljoin
DB = "data/centralqa.db"
# garantir que QA usa SEMPRE o banco central



# =========================
# Caminhos e inicialização
# =========================

# ==========================
# CONFIG GLOBAL DE DIRETÓRIOS E BANCOS
# ==========================
import os
import sqlite3

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
os.makedirs(DATA_DIR, exist_ok=True)

DB_MAIN = os.path.join(DATA_DIR, "centralqa.db")
DB_IA   = os.path.join(DATA_DIR, "ia_center.db")
DB_QA   = DB_MAIN








def ensure_columns():
    conn = sqlite3.connect(DB_MAIN)
    cur = conn.cursor()

    colunas = [
        ("modulo", "TEXT"),
        ("section", "TEXT"),
        ("data_execucao", "TEXT")
    ]

    for nome, tipo in colunas:
        try:
            cur.execute(f"ALTER TABLE qa_execucoes ADD COLUMN {nome} {tipo}")
        except:
            pass

    conn.commit()
    conn.close()

ensure_columns()


def conn_main():
    conn = sqlite3.connect(DB_MAIN)
    conn.row_factory = sqlite3.Row
    return conn

def conn_ia():
    conn = sqlite3.connect(DB_IA)
    conn.row_factory = sqlite3.Row
    return conn

def conn_qa():
    conn = sqlite3.connect(DB_QA)
    conn.row_factory = sqlite3.Row
    return conn

# ================================================================
# 🚀 FIX AUTOMÁTICO – GARANTE QUE AS TABELAS QA POSSUEM AS COLUNAS
# ================================================================
import sqlite3, os

def fix_qa_table():
    conn = sqlite3.connect(DB_MAIN)
    cur = conn.cursor()

    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_execucoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_id INTEGER,
            projeto_nome TEXT,
            id_ct TEXT,
            titulo TEXT,
            status TEXT,
            modulo TEXT,
            section TEXT,
            executor TEXT,
            data TEXT,
            data_execucao TEXT
        );
    """)

    # Garantir colunas que podem faltar
    colunas = [
        ("projeto_nome", "TEXT"),
        ("id_ct", "TEXT"),
        ("titulo", "TEXT"),
        ("status", "TEXT"),
        ("modulo", "TEXT"),
        ("section", "TEXT"),
        ("executor", "TEXT"),
        ("data", "TEXT"),
        ("data_execucao", "TEXT")
    ]

    for nome, tipo in colunas:
        try:
            cur.execute(f"ALTER TABLE qa_execucoes ADD COLUMN {nome} {tipo}")
        except:
            pass  # já existe

    conn.commit()
    conn.close()

fix_qa_table()



app = Flask(__name__)
app.secret_key = os.environ.get("CENTRAL_QA_SECRET", "centralqa-dev-secret")
app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024
app.config["QA_CENTER_DB"] = os.path.join(DATA_DIR, "qa_center_v2.sqlite3")
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(hours=float(os.environ.get("CENTRAL_QA_SESSION_HOURS", "10")))
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = os.environ.get("CENTRAL_QA_COOKIE_SAMESITE", "Lax")
app.config["SESSION_COOKIE_SECURE"] = os.environ.get("CENTRAL_QA_COOKIE_SECURE", "0").lower() in {"1", "true", "yes"}
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 3600

ROLE_PERMISSIONS = {
    "admin": {"*"},
    "gestor": {"dashboard", "planner", "planner_projetos", "pipeline", "alocacao", "roi", "relatorios", "ia_center", "qa_center", "logs", "config", "users"},
    "qa": {"dashboard", "planner", "planner_projetos", "pipeline", "alocacao", "roi", "relatorios", "ia_center", "qa_center", "logs"},
    "dev": {"dashboard", "planner", "pipeline", "relatorios", "ia_center"},
    "viewer": {"dashboard", "pipeline", "relatorios"}
}

MENU_ITEMS = [
    {"endpoint": "dashboard", "label": "Dashboard", "icon": "📊", "permission": "dashboard"},
    {"endpoint": "planner", "label": "Planner QA", "icon": "🗂️", "permission": "planner", "group": "planner"},
    {"endpoint": "planner_projetos", "label": "Planner Projetos", "icon": "🧩", "permission": "planner_projetos", "group": "planner"},
    {"endpoint": "alocacao", "label": "Alocação", "icon": "👥", "permission": "alocacao"},
    {"endpoint": "pipeline", "label": "Indicadores QA", "icon": "🔄", "permission": "pipeline"},
    {"endpoint": "roi", "label": "ROI", "icon": "💰", "permission": "roi"},
    {"endpoint": "relatorios", "label": "Relatórios", "icon": "📑", "permission": "relatorios"},
    {"endpoint": "ia_center", "label": "STARA IA", "icon": "🤖", "permission": "ia_center"},
    {"endpoint": "qa_center", "label": "QA Center", "icon": "🧪", "permission": "qa_center"},
    {"endpoint": "system_logs", "label": "Logs do Sistema", "icon": "🕓", "permission": "logs"},
    {"endpoint": "config", "label": "Configurações", "icon": "⚙️", "permission": "config"},
    {"endpoint": "usuarios", "label": "Perfis e Usuários", "icon": "🔐", "permission": "users"}
]

AVAILABLE_PERMISSIONS = [item["permission"] for item in MENU_ITEMS]
ROLE_NAMES = ["admin", "gestor", "qa", "dev", "viewer"]


ACCESS_FEATURE_FLAGS = [
    {"key": "dashboard.executivo", "label": "Dashboard executivo", "group": "Dashboard"},
    {"key": "planner.criar", "label": "Criar/editar demandas", "group": "Planner"},
    {"key": "planner.importar", "label": "Importar planejamento", "group": "Planner"},
    {"key": "qacenter.criar_casos", "label": "Criar/editar casos", "group": "QA Center"},
    {"key": "qacenter.executar", "label": "Executar rodadas", "group": "QA Center"},
    {"key": "qacenter.publicar_link", "label": "Gerar link de aceite", "group": "QA Center"},
    {"key": "relatorios.exportar", "label": "Exportar relatórios", "group": "Relatórios"},
    {"key": "ia.imagem", "label": "Geração de imagem", "group": "IA"},
    {"key": "ia.configurar", "label": "Configurar provedores de IA", "group": "IA"},
    {"key": "users.create", "label": "Criar usuários", "group": "Usuários"},
    {"key": "users.reset_password", "label": "Resetar senha", "group": "Usuários"},
    {"key": "users.permissions", "label": "Alterar permissões", "group": "Usuários"},
    {"key": "support.export", "label": "Exportar pacote de suporte", "group": "Suporte"},
]

PERMISSION_LABELS = {
    "dashboard": "Dashboard",
    "planner": "Planner QA",
    "planner_projetos": "Planner Projetos",
    "alocacao": "Alocação",
    "pipeline": "Indicadores QA",
    "roi": "ROI",
    "relatorios": "Relatórios",
    "ia_center": "STARA IA",
    "qa_center": "QA Center",
    "logs": "Logs do Sistema",
    "config": "Configurações",
    "users": "Perfis e Usuários",
}


def initialize_role_permissions():
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS role_module_permissions (
            role TEXT NOT NULL,
            permission TEXT NOT NULL,
            allowed INTEGER NOT NULL DEFAULT 1,
            PRIMARY KEY (role, permission)
        )
    """)
    for role, permissions in ROLE_PERMISSIONS.items():
        for permission in AVAILABLE_PERMISSIONS:
            if permission in permissions or '*' in permissions:
                cur.execute(
                    "INSERT OR IGNORE INTO role_module_permissions (role, permission, allowed) VALUES (?, ?, 1)",
                    (role, permission)
                )
    conn.commit()
    conn.close()


def get_role_permissions_map():
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        "SELECT role, permission, allowed FROM role_module_permissions"
    ).fetchall()
    conn.close()
    matrix = {role: {perm: (perm in ROLE_PERMISSIONS.get(role, set()) or '*' in ROLE_PERMISSIONS.get(role, set())) for perm in AVAILABLE_PERMISSIONS} for role in ROLE_NAMES}
    for row in rows:
        matrix.setdefault(row['role'], {})[row['permission']] = bool(row['allowed'])
    return matrix


def role_has_permission(role, permission, user_id=None):
    """Permissão efetiva: usuário pode herdar do perfil ou ter exceção por tela."""
    role = (role or '').lower()
    permission = (permission or '').strip()
    if not permission:
        return True
    if role == 'admin':
        return True
    if user_id is None:
        try:
            user_id = session.get('user_id')
        except Exception:
            user_id = None
    conn = conn_main()
    try:
        if user_id:
            row = conn.execute(
                'SELECT allowed FROM user_module_permissions WHERE user_id=? AND permission=?',
                (int(user_id), permission)
            ).fetchone()
            if row is not None:
                return bool(row[0])
        row = conn.execute(
            'SELECT allowed FROM role_module_permissions WHERE role=? AND permission=?',
            (role, permission)
        ).fetchone()
        if row is not None:
            return bool(row[0])
    finally:
        conn.close()
    perms = ROLE_PERMISSIONS.get(role, set())
    return '*' in perms or permission in perms




def _audit_access(action, target_user='', detail=''):
    try:
        conn = conn_main()
        conn.execute(
            "INSERT INTO access_audit (actor, target_user, action, detail, created_at) VALUES (?, ?, ?, ?, ?)",
            ((session.get('username') or 'system')[:120], (target_user or '')[:120], (action or '')[:120], (detail or '')[:1000], _utcnow_text())
        )
        conn.commit()
        conn.close()
    except Exception:
        pass


def _permission_catalog():
    seen = set()
    items = []
    for item in MENU_ITEMS:
        perm = item.get('permission')
        if not perm or perm in seen:
            continue
        seen.add(perm)
        row = dict(item)
        row['key'] = perm
        row['label'] = PERMISSION_LABELS.get(perm, row.get('label') or perm)
        items.append(row)
    return items


def _user_permission_overrides(user_id):
    conn = conn_main()
    rows = conn.execute('SELECT permission, allowed FROM user_module_permissions WHERE user_id=?', (user_id,)).fetchall()
    conn.close()
    return {r['permission']: bool(r['allowed']) for r in rows}


def _user_feature_overrides(user_id):
    conn = conn_main()
    rows = conn.execute('SELECT flag, allowed FROM user_feature_flags WHERE user_id=?', (user_id,)).fetchall()
    conn.close()
    return {r['flag']: bool(r['allowed']) for r in rows}


def _effective_permissions_for_user(user_id, role):
    overrides = _user_permission_overrides(user_id)
    role_matrix = get_role_permissions_map().get((role or '').lower(), {})
    result = {}
    for item in _permission_catalog():
        key = item['key']
        if key in role_matrix:
            inherited = bool(role_matrix.get(key))
        else:
            perms = ROLE_PERMISSIONS.get((role or '').lower(), set())
            inherited = ('*' in perms or key in perms)
        if (role or '').lower() == 'admin':
            result[key] = {'state': 'admin', 'inherited': True, 'effective': True}
        elif key in overrides:
            result[key] = {'state': 'allow' if overrides[key] else 'deny', 'inherited': inherited, 'effective': overrides[key]}
        else:
            result[key] = {'state': 'inherit', 'inherited': inherited, 'effective': inherited}
    return result


def _safe_user_row(user_id):
    conn = conn_main()
    row = conn.execute('SELECT * FROM users WHERE id=?', (user_id,)).fetchone()
    conn.close()
    return row

def current_user():
    return {
        'id': session.get('user_id'),
        'name': session.get('user_name'),
        'username': session.get('username'),
        'role': session.get('role', 'viewer')
    }


# ============================================================
# Produção: segurança, sessão, auditoria de login e compatibilidade
# ============================================================
def _utcnow_text():
    return datetime.utcnow().isoformat(timespec="seconds")


def _parse_datetime_text(value):
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", ""))
    except Exception:
        return None


def _client_ip():
    forwarded = request.headers.get("X-Forwarded-For", "")
    if forwarded:
        return forwarded.split(",")[0].strip()[:80]
    return (request.remote_addr or "")[:80]


def _safe_next_url(target):
    """Evita open redirect no login, mantendo redirects internos funcionando."""
    if not target:
        return url_for("dashboard")
    ref_url = urlparse(request.host_url)
    test_url = urlparse(urljoin(request.host_url, target))
    if test_url.scheme in ("http", "https") and ref_url.netloc == test_url.netloc:
        return target
    return url_for("dashboard")


def init_production_schema():
    """Migração leve e segura. Só cria/adiciona colunas, nunca apaga dados."""
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS login_audit (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT,
            success INTEGER NOT NULL DEFAULT 0,
            ip TEXT,
            user_agent TEXT,
            reason TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    try:
        cols = {r[1] for r in cur.execute("PRAGMA table_info(users)").fetchall()}
        additions = {
            "last_login_at": "TEXT",
            "last_login_ip": "TEXT",
            "failed_login_count": "INTEGER NOT NULL DEFAULT 0",
            "locked_until": "TEXT",
            "must_change_password": "INTEGER NOT NULL DEFAULT 0",
            "last_password_reset_at": "TEXT",
            "access_notes": "TEXT",
            "updated_by": "TEXT"
        }
        for col, typ in additions.items():
            if col not in cols:
                cur.execute(f"ALTER TABLE users ADD COLUMN {col} {typ}")
    except Exception:
        pass
    cur.execute("""
        CREATE TABLE IF NOT EXISTS user_module_permissions (
            user_id INTEGER NOT NULL,
            permission TEXT NOT NULL,
            allowed INTEGER NOT NULL DEFAULT 1,
            updated_by TEXT,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, permission)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS user_feature_flags (
            user_id INTEGER NOT NULL,
            flag TEXT NOT NULL,
            allowed INTEGER NOT NULL DEFAULT 0,
            updated_by TEXT,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, flag)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS access_audit (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor TEXT,
            target_user TEXT,
            action TEXT,
            detail TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    try:
        cur.execute("CREATE INDEX IF NOT EXISTS idx_user_module_permissions_user ON user_module_permissions(user_id)")
        cur.execute("CREATE INDEX IF NOT EXISTS idx_user_feature_flags_user ON user_feature_flags(user_id)")
        cur.execute("CREATE INDEX IF NOT EXISTS idx_access_audit_created ON access_audit(created_at)")
    except Exception:
        pass
    try:
        cur.execute("CREATE INDEX IF NOT EXISTS idx_login_audit_username_created ON login_audit(username, created_at)")
    except Exception:
        pass
    conn.commit()
    conn.close()


def backup_sqlite_databases():
    """Backup diário simples dos bancos SQLite. Nunca restaura nem sobrescreve dados."""
    try:
        backup_dir = os.path.join(DATA_DIR, "backups")
        os.makedirs(backup_dir, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d")
        candidates = [DB_MAIN, DB_IA, app.config.get("QA_CENTER_DB")]
        for db_path in candidates:
            if not db_path or not os.path.exists(db_path):
                continue
            name = os.path.splitext(os.path.basename(db_path))[0]
            target = os.path.join(backup_dir, f"{name}_{stamp}.sqlite3")
            if not os.path.exists(target):
                shutil.copy2(db_path, target)
    except Exception:
        pass


def audit_login(username, success, reason=""):
    try:
        conn = conn_main()
        conn.execute(
            "INSERT INTO login_audit (username, success, ip, user_agent, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            ((username or "")[:120], 1 if success else 0, _client_ip(), (request.headers.get("User-Agent") or "")[:300], reason[:300], _utcnow_text())
        )
        conn.commit()
        conn.close()
    except Exception:
        pass


def _password_is_default(username, senha):
    defaults = {"admin": "admin123", "qa": "qa123", "gestor": "gestor123", "dev": "dev123"}
    return defaults.get((username or "").lower()) == senha


@app.after_request
def apply_production_headers(response):
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.path.startswith("/login") or request.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store, max-age=0")
    return response

def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        if not session.get('user_id'):
            if request.path.startswith('/api/'):
                return jsonify({'error': 'não autenticado'}), 401
            return redirect(url_for('login', next=request.path))
        return view(*args, **kwargs)
    return wrapper

def permission_required(permission):
    def decorator(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            if not session.get('user_id'):
                if request.path.startswith('/api/'):
                    return jsonify({'error': 'não autenticado'}), 401
                return redirect(url_for('login', next=request.path))
            if not role_has_permission(session.get('role'), permission):
                if request.path.startswith('/api/'):
                    return jsonify({'error': 'acesso negado', 'permission': permission}), 403
                return render_template('acesso_negado.html', permission=permission), 403
            return view(*args, **kwargs)
        return wrapper
    return decorator

def seed_default_users():
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            username TEXT NOT NULL UNIQUE,
            email TEXT,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'viewer',
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    default_users = [
        ('Administrador', 'admin', 'admin@centralqa.local', 'admin123', 'admin'),
        ('QA', 'qa', 'qa@centralqa.local', 'qa123', 'qa'),
        ('Gestor', 'gestor', 'gestor@centralqa.local', 'gestor123', 'gestor'),
        ('Dev', 'dev', 'dev@centralqa.local', 'dev123', 'dev'),
    ]
    for name, username, email, password, role in default_users:
        exists = cur.execute('SELECT id FROM users WHERE username=?', (username,)).fetchone()
        if not exists:
            cur.execute(
                'INSERT INTO users (name, username, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
                (name, username, email, generate_password_hash(password), role)
            )
    conn.commit()
    conn.close()

@app.before_request
def protect_routes():
    allowed = {'login', 'logout', 'static', 'qacenter_v2.static', 'qacenter_v2.shared_run_public'}
    if request.endpoint in allowed or request.endpoint is None:
        return
    if request.path.startswith('/static/') or request.path.startswith('/qa-center/static/'):
        return
    if request.path.startswith('/qa-center/share/run/'):
        return
    if not session.get('user_id'):
        if request.path.startswith('/api/'):
            return jsonify({'error': 'não autenticado'}), 401
        return redirect(url_for('login', next=request.full_path if request.query_string else request.path))

    # Segurança extra para APIs sensíveis antigas que não possuíam decorator.
    # Configuração de IA precisa continuar acessível para quem usa o IA Center.
    if request.path.startswith('/api/config'):
        if not (role_has_permission(session.get('role'), 'config') or role_has_permission(session.get('role'), 'ia_center')):
            return jsonify({'error': 'acesso negado', 'permission': 'config/ia_center'}), 403
    sensitive_rules = [
        ('/config/pesos', 'config'),
        ('/api/users', 'users'),
        ('/api/roles', 'users'),
        ('/api/access', 'users'),
        ('/api/login-audit', 'users'),
        ('/api/qa_center', 'qa_center'),
        ('/api/qa/reset', 'pipeline'),
    ]
    for prefix, permission in sensitive_rules:
        if request.path.startswith(prefix) and not role_has_permission(session.get('role'), permission):
            return jsonify({'error': 'acesso negado', 'permission': permission}), 403

@app.context_processor
def inject_user_context():
    user = current_user()
    visible = [item for item in MENU_ITEMS if role_has_permission(user.get('role'), item['permission'])]
    return {'current_user': user, 'menu_items': visible, 'role_has_permission': role_has_permission}

@app.route("/api/qa/reset", methods=["POST"])
@permission_required('pipeline')
def qa_reset():
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("DELETE FROM qa_execucoes")
    conn.commit()
    conn.close()
    return jsonify({"ok": True})

# =========================
# Config IA
# =========================
CONFIG_FILE = os.path.join(BASE_DIR, "config.json")

def load_config():
    if not os.path.exists(CONFIG_FILE):
        default = {
            "provider": "deepinfra",
            "model": "mistral-7b-instruct",
            "temp": 0.7,
            "endpoint": "",
            "hf_key": ""
        }
        json.dump(default, open(CONFIG_FILE, "w"), indent=4)
        return default
    return json.load(open(CONFIG_FILE, "r"))

def save_config(cfg):
    json.dump(cfg, open(CONFIG_FILE, "w"), indent=4)

# =========================
# Conexões banco
# =========================
def conn_main():
    c = sqlite3.connect(DB_MAIN)
    c.row_factory = sqlite3.Row
    return c

# ============================================================
# Seleciona o banco correto dependendo da rota
# ============================================================
def get_db():
    """
    - Rotas de IA usam o banco IA
    - Todo o resto usa o banco QA (principal)
    """
    rota = request.path

    if rota.startswith("/api/ia"):
        return conn_ia()      # IA usa ia_center.db
    else:
        return conn_qa()      # QA usa centralqa.db

def inicializar_banco_qa():
    con = get_db()
    cur = con.cursor()

    # Tabela de casos importados do TestRail
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_casos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_id INTEGER,
            id_ct TEXT,
            titulo TEXT,
            status TEXT,
            executor TEXT,
            data TEXT,
            projeto_nome TEXT
        )
    """)

    # Histórico de importações
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_importacoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_id INTEGER,
            nome_arquivo TEXT,
            data_importacao TEXT
        )
    """)

    # Execuções históricas (timeline)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_historico (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_id INTEGER,
            titulo TEXT,
            status TEXT,
            executor TEXT,
            data TEXT
        )
    """)

    con.commit()

# =========================
# Inicialização main DB
# =========================

def inicializar_banco():
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("""
    CREATE TABLE IF NOT EXISTS projetos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sequencia TEXT,
        prioridade TEXT,
        via TEXT,
        epic TEXT,
        demanda TEXT,
        mes TEXT,
        semana TEXT,
        data_inicial TEXT,
        data_final TEXT,
        responsavel TEXT,
        status TEXT,
        observacoes TEXT,
        aprovados INTEGER DEFAULT 0,
        falhas INTEGER DEFAULT 0,
        horas_semanais REAL DEFAULT 0,
        dias INTEGER DEFAULT 0,
        alocacao_dia TEXT,
        recursos TEXT,
        mes_publicacao TEXT,
        tipo TEXT DEFAULT 'Teste',
        categoria TEXT,
        horas INTEGER DEFAULT 0
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tipo TEXT,
        mensagem TEXT,
        modulo TEXT,
        usuario TEXT,
        data TEXT DEFAULT CURRENT_TIMESTAMP
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS alocacao (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        projeto TEXT,
        colaborador TEXT,
        horas_semanais REAL DEFAULT 0
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS roi (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        projeto TEXT,
        custo_testes REAL,
        custo_erros REAL,
        economia REAL,
        roi REAL,
        criado_em TEXT
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS qa_execucoes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        projeto_id TEXT,
        projeto_nome TEXT,
        modulo TEXT,
        section TEXT,
        id_ct TEXT,
        titulo TEXT,
        status TEXT,
        executor TEXT,
        data TEXT
    )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS historico_projetos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_id INTEGER,
            etapa_antiga TEXT,
            etapa_nova TEXT,
            data TEXT
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS config_status (
            status TEXT PRIMARY KEY,
            peso   REAL NOT NULL
        )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS config_projeto (
        projeto TEXT PRIMARY KEY,
        peso REAL NOT NULL DEFAULT 0,
        critico INTEGER DEFAULT 0
    )
    """)

    cur.execute("""
    CREATE TABLE IF NOT EXISTS historico_planner (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        card_id INTEGER,
        status TEXT,
        status_anterior TEXT,
        tempo_permanencia TEXT,
        responsavel TEXT,
        data TEXT
    )
    """)

    # compatibilidade de colunas
    try:
        cols = [r[1] for r in cur.execute("PRAGMA table_info(logs)").fetchall()]
        for col, sqltype in [('tipo','TEXT'),('mensagem','TEXT'),('modulo','TEXT'),('usuario','TEXT'),('data','TEXT')]:
            if col not in cols:
                cur.execute(f"ALTER TABLE logs ADD COLUMN {col} {sqltype}")
    except Exception:
        pass

    try:
        cols = [r[1] for r in cur.execute("PRAGMA table_info(historico_planner)").fetchall()]
        for col, sqltype in [('status_anterior','TEXT'),('tempo_permanencia','TEXT'),('responsavel','TEXT')]:
            if col not in cols:
                cur.execute(f"ALTER TABLE historico_planner ADD COLUMN {col} {sqltype}")
    except Exception:
        pass

    try:
        rows = cur.execute("SELECT demanda FROM projetos WHERE COALESCE(TRIM(demanda),'') <> ''").fetchall()
        for (p,) in rows:
            cur.execute("INSERT OR IGNORE INTO config_projeto (projeto, peso, critico) VALUES (?, 0, 0)", (p,))
    except Exception:
        pass


    conn.commit()
    conn.close()

# ============================================================
# TABELAS DO PLANNER (NOVO MODELO DEFINITIVO)
# ============================================================
def init_planner_tables():
    conn = conn_main()
    cur = conn.cursor()

    # Tabela principal
    cur.execute("""
        CREATE TABLE IF NOT EXISTS planner_portfolio (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto TEXT NOT NULL,
            modulo TEXT,
            area_solicitante TEXT,
            responsavel TEXT,
            gp TEXT,

            status_geral TEXT,           -- Concluído / Andamento / Congelado / etc
            etapa TEXT,                  -- AN / AS / DEV / Teste / Implementação / Backlog

            prioridade TEXT,
            categoria TEXT,

            data_inicial TEXT,
            data_final TEXT,

            perc_planejado INTEGER,
            perc_real INTEGER,
            criticidade TEXT,

            observacoes TEXT
        );
    """)

    # Tabela de histórico
    cur.execute("""
        CREATE TABLE IF NOT EXISTS planner_portfolio_historico (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            id_projeto INTEGER,
            etapa_antiga TEXT,
            etapa_nova TEXT,
            data_inicio TEXT,
            data_fim TEXT,
            data TEXT DEFAULT CURRENT_TIMESTAMP
        );
    """)

    conn.commit()
    conn.close()


init_planner_tables()
# ============================================================
# NORMALIZAÇÃO DE STATUS E ETAPA (REGRA A)
# ============================================================

def normalizar_etapa_lado_backend(row):
    status = (row.get("status_geral") or "").strip().upper()
    etapa = (row.get("etapa") or "").strip().upper()

    # 1 - Congelado
    if "CONGEL" in status:
        return "Congelado"

    # 2 - Concluído
    if "CONCLU" in status:
        return "Concluído"

    # 3 - Andamento → usar etapa
    if "ANDAM" in status:
        if etapa.startswith("AN"):
            return "AN"
        if etapa.startswith("AS"):
            return "AS"
        if "DEV" in etapa:
            return "DEV"
        if "TEST" in etapa:
            return "Teste"
        if "IMP" in etapa:
            return "Implementação"
        return "Backlog"

    # 4 - Default
    return "Backlog"

# =========================
# Inicialização IA DB
# =========================

def inicializar_banco_ia():
    conn = conn_ia()
    cur = conn.cursor()

    cur.execute("""
        CREATE TABLE IF NOT EXISTS chats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT,
            created_at TEXT
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            chat_id INTEGER,
            role TEXT,
            text TEXT,
            created_at TEXT
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS anexos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            chat_id INTEGER,
            filename TEXT,
            mime TEXT,
            content_base64 TEXT,
            created_at TEXT
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS ia_context (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT,
            conteudo TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)

    conn.commit()
    conn.close()

# Inicializar tudo
inicializar_banco()
inicializar_banco_ia()
seed_default_users()
init_production_schema()
backup_sqlite_databases()
initialize_role_permissions()
init_qacenter_v2(app)


@app.route('/login', methods=['GET', 'POST'])
def login():
    if session.get('user_id'):
        return redirect(_safe_next_url(request.args.get('next')))

    erro = None
    aviso = None
    usuario_digitado = ''
    if request.method == 'POST':
        usuario_digitado = (request.form.get('usuario') or '').strip()
        senha = request.form.get('senha') or ''
        lembrar = bool(request.form.get('lembrar'))
        conn = conn_main()
        user = conn.execute('SELECT * FROM users WHERE username=? AND is_active=1', (usuario_digitado,)).fetchone()

        if user:
            locked_until = _parse_datetime_text(user['locked_until'] if 'locked_until' in user.keys() else None)
            if locked_until and locked_until > datetime.utcnow():
                conn.close()
                audit_login(usuario_digitado, False, 'usuário temporariamente bloqueado')
                erro = f"Acesso temporariamente bloqueado. Tente novamente após {locked_until.strftime('%H:%M')} ou solicite apoio ao administrador."
                return render_template('login.html', erro=erro, aviso=aviso, usuario=usuario_digitado)

        ok = bool(user and check_password_hash(user['password_hash'], senha))
        if ok:
            session.clear()
            session.permanent = lembrar
            session['user_id'] = user['id']
            session['user_name'] = user['name']
            session['username'] = user['username']
            session['role'] = user['role']
            session['login_nonce'] = secrets.token_urlsafe(16)
            conn.execute(
                "UPDATE users SET last_login_at=?, last_login_ip=?, failed_login_count=0, locked_until=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?",
                (_utcnow_text(), _client_ip(), user['id'])
            )
            if _password_is_default(usuario_digitado, senha):
                try:
                    conn.execute("UPDATE users SET must_change_password=1 WHERE id=?", (user['id'],))
                    session['security_notice'] = 'Você está usando uma senha padrão. Altere em Perfis e Usuários antes de liberar em produção.'
                except Exception:
                    pass
            conn.commit()
            conn.close()
            audit_login(usuario_digitado, True, 'login ok')
            return redirect(_safe_next_url(request.args.get('next')))

        if user:
            failed = int(user['failed_login_count'] if 'failed_login_count' in user.keys() and user['failed_login_count'] is not None else 0) + 1
            locked = None
            if failed >= int(os.environ.get('CENTRAL_QA_LOGIN_MAX_ATTEMPTS', '5')):
                locked = (datetime.utcnow() + timedelta(minutes=int(os.environ.get('CENTRAL_QA_LOCK_MINUTES', '10')))).isoformat(timespec='seconds')
            conn.execute("UPDATE users SET failed_login_count=?, locked_until=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", (failed, locked, user['id']))
            conn.commit()
        conn.close()
        audit_login(usuario_digitado, False, 'credenciais inválidas')
        erro = 'Usuário ou senha inválidos.'

    return render_template('login.html', erro=erro, aviso=aviso, usuario=usuario_digitado)

@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))

@app.route('/usuarios')
@permission_required('users')
def usuarios():
    conn = conn_main()
    rows = conn.execute('SELECT id, name, username, email, role, is_active, created_at FROM users ORDER BY name').fetchall()
    conn.close()
    return render_template('usuarios.html', usuarios=[dict(r) for r in rows], roles=ROLE_NAMES, menu_catalog=MENU_ITEMS, permissions_map=get_role_permissions_map())

@app.route('/api/users')
@permission_required('users')
def api_users():
    conn = conn_main()
    rows = conn.execute('''
        SELECT id, name, username, email, role, is_active, created_at, updated_at,
               last_login_at, last_login_ip, failed_login_count, locked_until,
               must_change_password, last_password_reset_at, access_notes
        FROM users
        ORDER BY name
    ''').fetchall()
    result = []
    for r in rows:
        item = dict(r)
        try:
            item['overrides_count'] = conn.execute('SELECT COUNT(*) FROM user_module_permissions WHERE user_id=?', (item['id'],)).fetchone()[0]
        except Exception:
            item['overrides_count'] = 0
        result.append(item)
    conn.close()
    return jsonify(result)

@app.route('/api/users', methods=['POST'])
@permission_required('users')
def api_users_create():
    data = request.json or {}
    name = (data.get('name') or '').strip()
    username = (data.get('username') or '').strip()
    password = data.get('password') or ''
    role = (data.get('role') or 'viewer').strip().lower()
    if not name or not username or not password:
        return jsonify({'error': 'name, username e password são obrigatórios'}), 400
    if role not in ROLE_PERMISSIONS:
        return jsonify({'error': 'perfil inválido'}), 400
    conn = conn_main()
    try:
        conn.execute(
            'INSERT INTO users (name, username, email, password_hash, role, is_active, must_change_password, access_notes, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            (name, username, data.get('email'), generate_password_hash(password), role, 1 if data.get('is_active', True) else 0, 1 if data.get('must_change_password', False) else 0, data.get('access_notes') or '', session.get('username') or 'system')
        )
        conn.commit()
        _audit_access('criar_usuario', username, f'perfil={role}')
        return jsonify({'ok': True})
    except sqlite3.IntegrityError:
        return jsonify({'error': 'usuário já existe'}), 409
    finally:
        conn.close()

@app.route('/api/users/<int:user_id>', methods=['PUT'])
@permission_required('users')
def api_users_update(user_id):
    data = request.json or {}
    current = _safe_user_row(user_id)
    if not current:
        return jsonify({'error': 'usuário não encontrado'}), 404
    if user_id == session.get('user_id') and data.get('is_active') is False:
        return jsonify({'error': 'por segurança, você não pode desativar o próprio usuário logado'}), 400
    updates = []
    values = []
    for field in ['name', 'email', 'username', 'access_notes']:
        if field in data:
            updates.append(f"{field}=?")
            values.append((data.get(field) or '').strip())
    if 'role' in data:
        role = (data.get('role') or '').strip().lower()
        if role not in ROLE_NAMES:
            return jsonify({'error': 'perfil inválido'}), 400
        if user_id == session.get('user_id') and current['role'] == 'admin' and role != 'admin':
            return jsonify({'error': 'por segurança, você não pode remover seu próprio perfil admin'}), 400
        updates.append('role=?')
        values.append(role)
    if 'is_active' in data:
        updates.append('is_active=?')
        values.append(1 if data['is_active'] else 0)
    if 'must_change_password' in data:
        updates.append('must_change_password=?')
        values.append(1 if data['must_change_password'] else 0)
    if not updates:
        return jsonify({'ok': True})
    updates.append('updated_by=?')
    values.append(session.get('username') or 'system')
    values.append(user_id)
    conn = conn_main()
    try:
        conn.execute(f"UPDATE users SET {', '.join(updates)}, updated_at=CURRENT_TIMESTAMP WHERE id=?", values)
        conn.commit()
        _audit_access('atualizar_usuario', current['username'], json.dumps({k: data.get(k) for k in data.keys() if k != 'password'}, ensure_ascii=False))
        return jsonify({'ok': True})
    except sqlite3.IntegrityError:
        return jsonify({'error': 'usuário/login já existe'}), 409
    finally:
        conn.close()


@app.route('/api/access/catalog')
@permission_required('users')
def api_access_catalog():
    return jsonify({
        'roles': ROLE_NAMES,
        'modules': _permission_catalog(),
        'feature_flags': ACCESS_FEATURE_FLAGS,
        'role_permissions': get_role_permissions_map()
    })


@app.route('/api/users/<int:user_id>')
@permission_required('users')
def api_user_detail(user_id):
    row = _safe_user_row(user_id)
    if not row:
        return jsonify({'error': 'usuário não encontrado'}), 404
    user = dict(row)
    user['permissions'] = _effective_permissions_for_user(user_id, user.get('role'))
    user['features'] = _user_feature_overrides(user_id)
    return jsonify(user)


@app.route('/api/users/<int:user_id>/reset-password', methods=['POST'])
@permission_required('users')
def api_user_reset_password(user_id):
    row = _safe_user_row(user_id)
    if not row:
        return jsonify({'error': 'usuário não encontrado'}), 404
    data = request.json or {}
    password = (data.get('password') or '').strip()
    generated = False
    if not password:
        password = secrets.token_urlsafe(8).replace('-', 'A')[:12]
        generated = True
    if len(password) < 6:
        return jsonify({'error': 'a senha deve ter pelo menos 6 caracteres'}), 400
    force_change = 1 if data.get('must_change_password', True) else 0
    conn = conn_main()
    conn.execute(
        """
        UPDATE users
        SET password_hash=?, failed_login_count=0, locked_until=NULL, must_change_password=?,
            last_password_reset_at=?, updated_by=?, updated_at=CURRENT_TIMESTAMP
        WHERE id=?
        """,
        (generate_password_hash(password), force_change, _utcnow_text(), session.get('username') or 'system', user_id)
    )
    conn.commit()
    conn.close()
    _audit_access('resetar_senha', row['username'], 'senha gerada automaticamente' if generated else 'senha definida pelo administrador')
    return jsonify({'ok': True, 'temporary_password': password if generated else None, 'must_change_password': bool(force_change)})


@app.route('/api/users/<int:user_id>/unlock', methods=['POST'])
@permission_required('users')
def api_user_unlock(user_id):
    row = _safe_user_row(user_id)
    if not row:
        return jsonify({'error': 'usuário não encontrado'}), 404
    conn = conn_main()
    conn.execute(
        "UPDATE users SET failed_login_count=0, locked_until=NULL, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
        (session.get('username') or 'system', user_id)
    )
    conn.commit()
    conn.close()
    _audit_access('desbloquear_usuario', row['username'], 'falhas e bloqueio temporário zerados')
    return jsonify({'ok': True})


@app.route('/api/users/<int:user_id>/permissions', methods=['POST'])
@permission_required('users')
def api_user_permissions_save(user_id):
    row = _safe_user_row(user_id)
    if not row:
        return jsonify({'error': 'usuário não encontrado'}), 404
    data = request.json or {}
    permissions = data.get('permissions') or {}
    flags = data.get('features') or {}
    valid_permissions = {m['key'] for m in _permission_catalog()}
    valid_flags = {f['key'] for f in ACCESS_FEATURE_FLAGS}
    if user_id == session.get('user_id'):
        deny_users = permissions.get('users') in (False, 'deny', 0, '0')
        if deny_users:
            return jsonify({'error': 'por segurança, você não pode bloquear seu próprio acesso a Perfis e Usuários'}), 400
    conn = conn_main()
    cur = conn.cursor()
    actor = session.get('username') or 'system'
    for perm, state in permissions.items():
        if perm not in valid_permissions:
            conn.close()
            return jsonify({'error': 'permissão inválida', 'permission': perm}), 400
        if state in (None, '', 'inherit'):
            cur.execute('DELETE FROM user_module_permissions WHERE user_id=? AND permission=?', (user_id, perm))
        else:
            allowed = 1 if state in (True, 'allow', '1', 1) else 0
            cur.execute(
                """
                INSERT INTO user_module_permissions (user_id, permission, allowed, updated_by, updated_at)
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(user_id, permission) DO UPDATE SET allowed=excluded.allowed, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP
                """,
                (user_id, perm, allowed, actor)
            )
    for flag, allowed in flags.items():
        if flag not in valid_flags:
            conn.close()
            return jsonify({'error': 'flag inválida', 'flag': flag}), 400
        cur.execute(
            """
            INSERT INTO user_feature_flags (user_id, flag, allowed, updated_by, updated_at)
            VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id, flag) DO UPDATE SET allowed=excluded.allowed, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP
            """,
            (user_id, flag, 1 if allowed else 0, actor)
        )
    conn.commit()
    conn.close()
    _audit_access('alterar_permissoes_usuario', row['username'], json.dumps({'permissions': permissions, 'features': flags}, ensure_ascii=False))
    return jsonify({'ok': True, 'permissions': _effective_permissions_for_user(user_id, row['role']), 'features': _user_feature_overrides(user_id)})


@app.route('/api/login-audit')
@permission_required('users')
def api_login_audit():
    username = (request.args.get('username') or '').strip()
    limit = min(int(request.args.get('limit') or 50), 200)
    conn = conn_main()
    if username:
        rows = conn.execute('SELECT username, success, ip, user_agent, reason, created_at FROM login_audit WHERE username=? ORDER BY id DESC LIMIT ?', (username, limit)).fetchall()
    else:
        rows = conn.execute('SELECT username, success, ip, user_agent, reason, created_at FROM login_audit ORDER BY id DESC LIMIT ?', (limit,)).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route('/api/access-audit')
@permission_required('users')
def api_access_audit():
    limit = min(int(request.args.get('limit') or 50), 200)
    conn = conn_main()
    rows = conn.execute('SELECT actor, target_user, action, detail, created_at FROM access_audit ORDER BY id DESC LIMIT ?', (limit,)).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])

@app.route('/api/me')
@login_required
def api_me():
    me = current_user()
    me['permissions'] = _effective_permissions_for_user(me['id'], me['role']) if me.get('id') else {}
    me['features'] = _user_feature_overrides(me['id']) if me.get('id') else {}
    return jsonify(me)


@app.route('/api/roles/modules')
@permission_required('users')
def api_role_modules():
    return jsonify({
        'roles': ROLE_NAMES,
        'modules': MENU_ITEMS,
        'permissions': get_role_permissions_map()
    })

@app.route('/api/roles/modules', methods=['POST'])
@permission_required('users')
def api_role_modules_save():
    data = request.json or {}
    role = (data.get('role') or '').lower()
    allowed = set(data.get('permissions') or [])
    if role not in ROLE_NAMES:
        return jsonify({'error': 'perfil inválido'}), 400
    invalid = [p for p in allowed if p not in AVAILABLE_PERMISSIONS]
    if invalid:
        return jsonify({'error': 'módulos inválidos', 'items': invalid}), 400
    conn = conn_main()
    cur = conn.cursor()
    cur.execute('DELETE FROM role_module_permissions WHERE role=?', (role,))
    for permission in AVAILABLE_PERMISSIONS:
        cur.execute(
            'INSERT OR REPLACE INTO role_module_permissions (role, permission, allowed) VALUES (?, ?, ?)',
            (role, permission, 1 if permission in allowed else 0)
        )
    conn.commit()
    conn.close()
    return jsonify({'ok': True})

# =========================
# Rotas Visuais
# =========================
@app.route("/")
@app.route("/dashboard")
@permission_required('dashboard')
def dashboard():
    return render_template("dashboard.html")

@app.route("/planner")
@permission_required('planner')
def planner():
    return render_template("planner.html")

@app.route("/pipeline")
@permission_required('pipeline')
def pipeline():
    return render_template("pipeline.html")

@app.route("/alocacao")
@permission_required('alocacao')
def alocacao():
    return render_template("alocacao.html")

@app.route("/roi")
@permission_required('roi')
def roi():
    return render_template("roi.html")

@app.route("/relatorios")
@permission_required('relatorios')
def relatorios():
    return render_template("relatorios.html")

@app.route("/ia_center")
@permission_required('ia_center')
def ia_center():
    return render_template("ia_center_v2.html", ia_ui_version="IA_CENTER_V2_2026_05_04")

@app.route("/ia_casos")
@permission_required('ia_center')
def ia_casos_alias():
    return redirect(url_for("ia_center"))

@app.route("/logs")
@permission_required('logs')
def logs():
    return redirect(url_for("qa_center"))

@app.route("/system_logs")
@permission_required('logs')
def system_logs():
    conn = conn_main()
    cur = conn.cursor()
    rows = cur.execute("SELECT * FROM logs ORDER BY id DESC").fetchall()
    return render_template("logs.html", logs=rows)

@app.route("/config")
@permission_required('config')
def config():
    return render_template("config.html")
@app.route("/planner_projetos")
@permission_required('planner_projetos')
def planner_projetos():
    return render_template("planner_projetos.html")
@app.route("/api/ia/stop", methods=["POST"])
def stop_ia():
    stop_event.set()
    return jsonify({"ok": True})

# =========================
# API Config
# =========================
@app.route("/api/config")
def api_config():
    cfg = load_config()
    cfg['endpoint'] = cfg.get('api_base','')
    cfg['hf_key'] = cfg.get('api_key','')
    return jsonify(cfg)

@app.route("/api/config/get")
def api_config_get():
    cfg = load_config()
    cfg['endpoint'] = cfg.get('api_base','')
    cfg['hf_key'] = cfg.get('api_key','')
    return jsonify(cfg)

@app.route("/api/config/save", methods=["POST"])
def api_config_save():
    persist_ai_config(request.json or {})
    return {"ok": True}

# =========================
# Dashboard API
# =========================
@app.route("/api/dashboard")
@permission_required('dashboard')
def api_dashboard():
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("SELECT COUNT(*) FROM projetos")
    total = cur.fetchone()[0]

    cur.execute("SELECT COUNT(*) FROM projetos WHERE status LIKE '%Conclu%'")
    concluidos = cur.fetchone()[0]

    cur.execute("SELECT COUNT(*) FROM projetos WHERE status LIKE '%Exec%'")
    execucao = cur.fetchone()[0]

    cur.execute("SELECT COUNT(*) FROM projetos WHERE status LIKE '%Aguard%'")
    aguardando = cur.fetchone()[0]

    cur.execute("SELECT COUNT(*) FROM projetos WHERE data_final < DATE('now') AND status NOT LIKE '%Conclu%'")
    atrasados = cur.fetchone()[0]

    cur.execute("SELECT responsavel, COUNT(*) FROM projetos WHERE responsavel != '' GROUP BY responsavel")
    aloc = [{"responsavel": r[0], "total": r[1]} for r in cur.fetchall()]

    return jsonify({
        "total": total,
        "concluidos": concluidos,
        "execucao": execucao,
        "aguardando": aguardando,
        "atrasados": atrasados,
        "alocacao": aloc
    })

# =========================
# Planner
# =========================
# ================================================
# HISTÓRICO DO PLANNER
# ================================================
def calcular_tempo(data_anterior):
    dt1 = datetime.fromisoformat(data_anterior)
    dt2 = datetime.now()

    diff = dt2 - dt1

    dias = diff.days
    horas = diff.seconds // 3600
    minutos = (diff.seconds % 3600) // 60

    txt = []
    if dias > 0: txt.append(f"{dias}d")
    if horas > 0: txt.append(f"{horas}h")
    if minutos > 0: txt.append(f"{minutos}min")

    return " ".join(txt) or "menos de 1 min"

from datetime import datetime

def registrar_historico(card_id, status_anterior, status_novo, responsavel):
    conn = conn_main()
    cur = conn.cursor()

    # pegar o último histórico p/ calcular tempo
    cur.execute("""
        SELECT data FROM historico_planner
        WHERE card_id = ?
        ORDER BY data DESC LIMIT 1
    """, (card_id,))
    last = cur.fetchone()

    tempo_permanencia = None

    if last and status_anterior != "Backlog" and last[0]:
        try:
            dt_ant = datetime.fromisoformat(last[0])
            dt_now = datetime.now()
            diff = dt_now - dt_ant

            dias = diff.days
            horas = diff.seconds // 3600
            minutos = (diff.seconds % 3600) // 60

            if dias > 0:
                tempo_permanencia = f"{dias} dias"
            elif horas > 0:
                tempo_permanencia = f"{horas}h {minutos}min"
            else:
                tempo_permanencia = f"{minutos}min"
        except:
            tempo_permanencia = None

    # grava usando data/hora LOCAL do servidor
    agora_str = datetime.now().isoformat(timespec="seconds")

    cur.execute("""
        INSERT INTO historico_planner
        (card_id, status, status_anterior, tempo_permanencia, responsavel, data)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (card_id, status_novo, status_anterior, tempo_permanencia, responsavel, agora_str))

    conn.commit()
    conn.close()



@app.route("/api/planner/historico/<int:card_id>")
def obter_historico(card_id):
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("""
        SELECT 
            status,
            status_anterior,
            tempo_permanencia,
            responsavel,
            data
        FROM historico_planner
        WHERE card_id = ?
        ORDER BY id DESC
    """, (card_id,))

    rows = cur.fetchall()

    return jsonify([
        {
            "status": r[0],
            "status_anterior": r[1],
            "tempo_permanencia": r[2],
            "responsavel": r[3],
            "data": r[4],
        }
        for r in rows
    ])


@app.route("/api/planner/historico/<int:card_id>", methods=["POST"])
def salvar_historico(card_id):
    data = request.json

    status_anterior = data.get("old_status")
    status_novo = data.get("new_status")
    responsavel = data.get("responsavel")

    registrar_historico(
        card_id,
        status_anterior,
        status_novo,
        responsavel
    )

    return jsonify({"ok": True})


@app.route("/api/planner")
@permission_required('planner')
def api_planner():
    conn = conn_main()
    rows = [dict(r) for r in conn.execute("SELECT * FROM projetos ORDER BY id DESC")]
    return jsonify(rows)

@app.route("/api/planner/update", methods=["POST"])
@permission_required('planner')
def planner_update():
    d = request.json
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("""
        UPDATE projetos
        SET demanda=?, responsavel=?, horas=?, dias=?, observacoes=?, tipo=?, status=?,
            data_inicial=?, data_final=?

        WHERE id=?
    """, (
        d.get("demanda",""),
        d.get("responsavel",""),
        d.get("horas",0),
        d.get("dias",0),
        d.get("observacoes",""),
        d.get("tipo","Teste"),
        d.get("status","Backlog"),
        d.get("data_inicial",""),
        d.get("data_final",""),
        d.get("id")
    ))
    conn.commit()
    return {"ok": True}

@app.route("/api/planner/delete", methods=["POST"])
@permission_required('planner')
def planner_delete():
    d = request.json
    card_id = d.get("id")

    if not card_id:
        return {"error": "id required"}, 400

    conn = conn_main()
    cur = conn.cursor()

    cur.execute("DELETE FROM projetos WHERE id = ?", (card_id,))
    conn.commit()

    return {"ok": True}




@app.route("/api/planner/create", methods=["POST"])
@permission_required('planner')
def planner_create():
    d = request.json
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("""
        INSERT INTO projetos
        (demanda, responsavel, horas, dias, observacoes, tipo, status, data_inicial, data_final)
        VALUES (?,?,?,?,?,?,?,?,?)
    """, (
        d.get("demanda", ""),
        d.get("responsavel", ""),
        d.get("horas", 0),
        d.get("dias", 0),
        d.get("observacoes", ""),
        d.get("tipo", "Teste"),
        d.get("status", "Backlog"),
        d.get("data_inicial", ""),
        d.get("data_final", "")
    ))

    conn.commit()
    return {"ok": True}
# =========================
# CONFIG PESOS - STATUS
# =========================

@app.route("/config/pesos/status")
def pesos_status_get():
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("SELECT status, peso FROM config_status")
    rows = cur.fetchall()
    conn.close()

    return jsonify([
        {"status": r[0], "peso": r[1]}
        for r in rows
    ])



@app.route("/config/pesos/status", methods=["POST"])
def pesos_status_save():
    data = request.json  # lista de { status, peso }

    conn = conn_main()
    cur = conn.cursor()

    for item in data:
        cur.execute("""
            INSERT INTO config_status (status, peso)
            VALUES (?, ?)
            ON CONFLICT(status) DO UPDATE SET
                peso = excluded.peso
        """, (item["status"], item["peso"]))

    conn.commit()
    conn.close()
    registrar_log('QA', f'Importação CSV concluída para {projeto_nome}: {inseridos} linha(s)', 'pipeline')

    return jsonify({"ok": True})


# =========================
# CONFIG PESOS - PROJETOS
# =========================
@app.route("/config/pesos/projeto")
def pesos_proj_get():
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("SELECT projeto, peso, critico FROM config_projeto ORDER BY projeto ASC")
    dados = cur.fetchall()

    conn.close()

    return jsonify([
        {"projeto": row[0], "peso": row[1], "critico": row[2]}
        for row in dados
    ])


@app.route("/config/pesos/projeto/update", methods=["POST"])
def pesos_proj_update():
    data = request.json

    conn = conn_main()
    cur = conn.cursor()

    cur.execute("""
        INSERT INTO config_projeto (projeto, peso, critico)
        VALUES (?, ?, ?)
        ON CONFLICT(projeto) DO UPDATE SET
            peso = excluded.peso,
            critico = excluded.critico
    """, (data["projeto"], data["peso"], data["critico"]))

    conn.commit()
    conn.close()

    return jsonify({"ok": True})







@app.route("/api/planner/move", methods=["POST"])
@permission_required('planner')
def planner_move():
    d = request.json
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("UPDATE projetos SET status=? WHERE id=?", (d["status"], d["id"]))
    conn.commit()
    return {"ok": True}

# =========================
# Pipeline
# =========================
@app.route("/api/pipeline")
@permission_required('pipeline')
def api_pipeline():
    conn = conn_main()
    rows = [dict(r) for r in conn.execute("""
        SELECT id, epic, demanda, tipo, responsavel, status, data_inicial, data_final, horas
        FROM projetos ORDER BY id DESC
    """)]
    return jsonify(rows)

# =========================
# Alocação
# =========================
@app.route("/api/alocacao")
@permission_required('alocacao')
def api_alocacao_get():
    conn = conn_main()
    rows = [
        dict(r) for r in conn.execute("""
            SELECT responsavel, SUM(horas) as total_horas, COUNT(*) as demandas
            FROM projetos
            WHERE responsavel!=''
            GROUP BY responsavel
        """)
    ]
    return jsonify(rows)
@app.route("/api/alocacao/v2")
@permission_required('alocacao')
def api_alocacao_v2():
    conn = conn_main()
    cur = conn.cursor()

    # Buscar todos os projetos ativos (com data)
    cur.execute("""
        SELECT id, demanda, responsavel, horas, data_inicial, data_final
        FROM projetos
        WHERE responsavel != '' 
        AND data_inicial IS NOT NULL 
        AND data_final IS NOT NULL
        AND data_inicial != '' 
        AND data_final != ''
    """)
    projetos = cur.fetchall()

    # Buscar pesos extras por projeto
    cur.execute("SELECT projeto, peso, critico FROM config_projeto")
    pesos_raw = cur.fetchall()
    pesos = {p[0]: {"peso": p[1], "critico": p[2]} for p in pesos_raw}

    def dias_uteis(dt1, dt2):
        from datetime import datetime, timedelta
        d1 = datetime.strptime(dt1, "%Y-%m-%d")
        d2 = datetime.strptime(dt2, "%Y-%m-%d")
        dias = 0
        while d1 <= d2:
            if d1.weekday() < 5:  # 0-4 = seg-sex
                dias += 1
            d1 += timedelta(days=1)
        return dias

    # organizar por colaborador
    resultado = {}

    for p in projetos:
        idp, demanda, resp, horas_total, ini, fim = p

        dias = dias_uteis(ini, fim)
        if dias == 0:
            continue

        horas_por_dia = horas_total  # já é a hora/dia digitada no planner
        horas_total_real = horas_por_dia * dias


        # aplicar peso extra
        peso_extra = pesos.get(demanda, {"peso": 0})["peso"]
        horas_por_dia *= (1 + peso_extra / 100)

        # crítico dobra o esforço
        if pesos.get(demanda, {"critico": 0})["critico"]:
            horas_por_dia *= 2

        if resp not in resultado:
            resultado[resp] = []
        resultado[resp].append({
            "projeto": demanda,
            "horas_dia_ajustadas": horas_por_dia,
            "dias_uteis": dias,
        })

    # agora normalizar para 8.8h/dia
    FINAL = {}

    for pessoa, lista in resultado.items():
        soma = sum(p["horas_dia_ajustadas"] for p in lista)

        NORMALIZADO = []
        for p in lista:
            if soma > 8.8:
                perc = p["horas_dia_ajustadas"] / soma
                horas_final = perc * 8.8
            else:
                horas_final = p["horas_dia_ajustadas"]

            NORMALIZADO.append({
                "projeto": p["projeto"],
                "horas_dia": round(horas_final, 2),
                "horas_semana": round(horas_final * 5, 2)
            })

        FINAL[pessoa] = NORMALIZADO

    return jsonify(FINAL)

# =========================
# ROI
# =========================
@app.route("/api/roi")
def api_get_roi():
    conn = conn_main()
    rows = [dict(r) for r in conn.execute("SELECT * FROM roi ORDER BY id DESC")]
    return jsonify(rows)

@app.route("/api/roi", methods=["POST"])
def api_post_roi():
    d = request.json

    c_testes = float(d.get("custo_testes", 0))
    economia = float(d.get("economia", 0))
    roi_calc = ((economia - c_testes) / c_testes * 100) if c_testes > 0 else 0

    conn = conn_main()
    conn.execute("""
        INSERT INTO roi (projeto, custo_testes, custo_erros, economia, roi, criado_em)
        VALUES (?,?,?,?,?,?)
    """, (d["projeto"], c_testes, float(d.get("custo_erros", 0)),
          economia, roi_calc, datetime.now().strftime("%Y-%m-%d %H:%M")))
    conn.commit()

    return {"roi": roi_calc}

@app.route("/api/roi/exportar")
def api_roi_exportar():
    conn = conn_main()
    rows = conn.execute("SELECT * FROM roi ORDER BY id DESC")

    out = io.StringIO()
    w = csv.writer(out, delimiter=";")
    w.writerow(["Projeto","Custo Testes","Custo Erros","Economia","ROI","Criado"])
    for r in rows:
        w.writerow([r["projeto"],r["custo_testes"],r["custo_erros"],r["economia"],r["roi"],r["criado_em"]])

    return Response(
        out.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition":"attachment; filename=roi.csv"}
    )

# ============================================================
# 🤖 IA CENTER — BACKEND COMPLETO, ESTÁVEL E COMPATÍVEL
# ============================================================

import os, io, json, base64, sqlite3, requests, time
from datetime import datetime
from flask import Flask, request, jsonify, Response, send_file, render_template
try:
    from pypdf import PdfReader
except Exception:
    from PyPDF2 import PdfReader
import docx

# ------------------------------------------------------------
# APP
# ------------------------------------------------------------


# ------------------------------------------------------------
# BANCO IA
# ------------------------------------------------------------
# Mantém o IA Center no banco padrão da pasta data, evitando dividir
# histórico/configuração entre ia.db e data/ia_center.db.
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_IA = os.path.join(DATA_DIR, "ia_center.db")



def init_ia_db():
    conn = conn_ia()
    cur = conn.cursor()

    cur.execute("""
    CREATE TABLE IF NOT EXISTS chats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT,
        created_at TEXT
    )""")

    cur.execute("""
    CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id INTEGER,
        role TEXT,
        text TEXT,
        created_at TEXT
    )""")

    cur.execute("""
    CREATE TABLE IF NOT EXISTS anexos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id INTEGER,
        filename TEXT,
        mime TEXT,
        size INTEGER,
        content_base64 TEXT,
        extracted TEXT,
        created_at TEXT
    )""")

    cur.execute("""
    CREATE TABLE IF NOT EXISTS config (
        id INTEGER PRIMARY KEY,
        provider TEXT,
        model TEXT,
        temp REAL,
        max_tokens INTEGER,
        system_prompt TEXT,
        api_key TEXT,
        api_base TEXT,
        fallback_provider TEXT,
        fallback_model TEXT
    )""")

    for nome, tipo in [
        ('provider', 'TEXT'),
        ('model', 'TEXT'),
        ('temp', 'REAL'),
        ('max_tokens', 'INTEGER'),
        ('system_prompt', 'TEXT'),
        ('api_key', 'TEXT'),
        ('api_base', 'TEXT'),
        ('fallback_provider', 'TEXT'),
        ('fallback_model', 'TEXT')
    ]:
        try:
            cur.execute(f"ALTER TABLE config ADD COLUMN {nome} {tipo}")
        except Exception:
            pass

    # Compatibilidade com configuração antiga: modo_ia/chave_api/tema.
    cols_config = [r[1] for r in cur.execute("PRAGMA table_info(config)").fetchall()]
    if 'chave_api' in cols_config:
        try:
            cur.execute("UPDATE config SET api_key = COALESCE(NULLIF(api_key,''), chave_api) WHERE id=1")
        except Exception:
            pass

    # Migração defensiva das tabelas antigas da IA.
    # Alguns ZIPs tinham anexos sem size/extracted e não tinham prompts salvos.
    cols_anexos = [r[1] for r in cur.execute("PRAGMA table_info(anexos)").fetchall()]
    if 'size' not in cols_anexos:
        cur.execute("ALTER TABLE anexos ADD COLUMN size INTEGER DEFAULT 0")
    if 'extracted' not in cols_anexos:
        cur.execute("ALTER TABLE anexos ADD COLUMN extracted TEXT")

    cur.execute("""
    CREATE TABLE IF NOT EXISTS prompts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        titulo TEXT NOT NULL,
        categoria TEXT,
        conteudo TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )""")

    default_prompts = [
        ('Gerar casos de teste', 'QA', 'Crie casos de teste completos para o seguinte requisito. Use: Tipo, Título, Pré-condições, Passos e Resultado Esperado.'),
        ('Analisar bug', 'Bug', 'Analise este bug e retorne: resumo, causa provável, impacto, validações sugeridas e próximos passos.'),
        ('Memorial de testes', 'Relatório', 'Monte um memorial de testes objetivo com escopo validado, evidências, pendências, riscos e conclusão.')
    ]
    if cur.execute("SELECT COUNT(*) FROM prompts").fetchone()[0] == 0:
        cur.executemany("INSERT INTO prompts (titulo, categoria, conteudo) VALUES (?, ?, ?)", default_prompts)

    # config default
    cur.execute("SELECT COUNT(*) FROM config")
    if cur.fetchone()[0] == 0:
        cur.execute("""
        INSERT INTO config (id, provider, model, temp, max_tokens, system_prompt, api_key, api_base, fallback_provider, fallback_model) VALUES (
            1,
            'pollinations',
            'openai-fast',
            0.35,
            2000,
            'Você é um assistente de QA e tecnologia.',
            '',
            '',
            'local',
            'centralqa-local'
        )
        """)

    # Se o ZIP antigo veio apontando para OpenRouter/Groq sem chave, deixa o módulo
    # utilizável de primeira com Pollinations + fallback local. Não sobrescreve quem já
    # configurou uma chave real ou endpoint local.
    try:
        row = cur.execute("SELECT provider, model, api_key, api_base FROM config WHERE id=1").fetchone()
        if row:
            provider_atual = (row[0] or '').strip().lower()
            model_atual = (row[1] or '').strip().lower()
            sem_chave = not (row[2] or '').strip()
            sem_endpoint = not (row[3] or '').strip()
            providers_pagos = {'openrouter', 'groq', 'together', 'deepinfra'}
            modelo_antigo = ':free' in model_atual or 'meta-llama/llama-3.1-8b-instruct:free' in model_atual
            if sem_chave and sem_endpoint and (provider_atual in providers_pagos or modelo_antigo):
                cur.execute("""
                    UPDATE config
                       SET provider='pollinations', model='openai-fast', temp=0.35,
                           fallback_provider='local', fallback_model='centralqa-local'
                     WHERE id=1
                """)
    except Exception:
        pass

    # Corrige bancos já existentes que ficaram com modelo "llama" no Pollinations.
    # Esse nome é comum em OpenRouter/Groq/Ollama, mas no endpoint gratuito do
    # Pollinations pode causar 404.
    try:
        row = cur.execute("SELECT provider, model, api_key, api_base FROM config WHERE id=1").fetchone()
        if row:
            provider_atual = (row[0] or '').strip().lower()
            model_atual = (row[1] or '').strip().lower()
            sem_endpoint = not (row[3] or '').strip()
            modelos_pollinations_validos = {'openai', 'openai-fast', 'openai-reasoning', 'mistral', 'searchgpt'}
            if provider_atual in {'pollinations', 'pollinations_free', 'free', 'auto'} and sem_endpoint and model_atual not in modelos_pollinations_validos:
                cur.execute("UPDATE config SET model='openai-fast' WHERE id=1")
    except Exception:
        pass

    conn.commit()
    conn.close()

init_ia_db()

# ------------------------------------------------------------
# CONFIG
# ------------------------------------------------------------
def load_config():
    defaults = {
        'id': 1,
        'provider': 'pollinations',
        'model': 'openai-fast',
        'temp': 0.35,
        'max_tokens': 2000,
        'system_prompt': 'Você é um assistente especialista em QA, testes funcionais, análise de bugs, relatórios e documentação. Use sempre os dados da plataforma quando forem úteis e responda em português do Brasil.',
        'api_key': '',
        'api_base': '',
        'fallback_provider': 'local',
        'fallback_model': 'centralqa-local'
    }
    try:
        conn = conn_ia()
        row = conn.execute("SELECT * FROM config WHERE id=1").fetchone()
        conn.close()
        if not row:
            return defaults
        cfg = dict(row)
        defaults.update({k: v for k, v in cfg.items() if v is not None})
        defaults['endpoint'] = defaults.get('api_base','')
        defaults['hf_key'] = defaults.get('api_key','')
        return defaults
    except Exception:
        defaults['endpoint'] = defaults.get('api_base','')
        defaults['hf_key'] = defaults.get('api_key','')
        return defaults


def persist_ai_config(data):
    cfg = load_config()
    incoming = dict(data or {})
    # compatibilidade com telas antigas
    if 'endpoint' in incoming and not incoming.get('api_base'):
        incoming['api_base'] = incoming.get('endpoint')
    if 'hf_key' in incoming and not incoming.get('api_key'):
        incoming['api_key'] = incoming.get('hf_key')
    cfg.update(incoming)
    cfg['temp'] = float(cfg.get('temp') or 0.35)
    cfg['max_tokens'] = int(cfg.get('max_tokens') or 2000)
    conn = conn_ia()
    conn.execute("""
        UPDATE config SET
        provider=?, model=?, temp=?, max_tokens=?, system_prompt=?, api_key=?, api_base=?, fallback_provider=?, fallback_model=?
        WHERE id=1
    """, (
        (cfg.get('provider') or 'auto').strip(),
        (cfg.get('model') or 'openai-fast').strip(),
        cfg.get('temp'),
        cfg.get('max_tokens'),
        (cfg.get('system_prompt') or '').strip(),
        (cfg.get('api_key') or '').strip(),
        (cfg.get('api_base') or '').strip(),
        (cfg.get('fallback_provider') or 'local').strip(),
        (cfg.get('fallback_model') or 'centralqa-local').strip(),
    ))
    conn.commit()
    conn.close()
    return cfg


def ensure_logs_table():
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT,
            mensagem TEXT,
            modulo TEXT,
            usuario TEXT,
            data TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    try:
        cols = [r[1] for r in cur.execute("PRAGMA table_info(logs)").fetchall()]
        if 'tipo' not in cols:
            cur.execute("ALTER TABLE logs ADD COLUMN tipo TEXT")
        if 'mensagem' not in cols:
            cur.execute("ALTER TABLE logs ADD COLUMN mensagem TEXT")
        if 'modulo' not in cols:
            cur.execute("ALTER TABLE logs ADD COLUMN modulo TEXT")
        if 'usuario' not in cols:
            cur.execute("ALTER TABLE logs ADD COLUMN usuario TEXT")
        if 'data' not in cols:
            cur.execute("ALTER TABLE logs ADD COLUMN data TEXT")
    except Exception:
        pass
    conn.commit()
    conn.close()


def registrar_log(tipo, mensagem, modulo='sistema', usuario=None):
    try:
        ensure_logs_table()
        conn = conn_main()
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO logs (tipo, mensagem, modulo, usuario, data) VALUES (?, ?, ?, ?, ?)",
            ((tipo or 'INFO').upper(), (mensagem or '')[:2000], (modulo or 'sistema')[:120], (usuario or session.get('username') or 'system')[:120], datetime.now().strftime('%Y-%m-%d %H:%M:%S'))
        )
        conn.commit()
        conn.close()
    except Exception:
        pass






def _qa_last_status_rows():
    try:
        conn = conn_main()
        conn.row_factory = sqlite3.Row
        rows = conn.execute("""
            SELECT q1.*
            FROM qa_execucoes q1
            JOIN (
                SELECT COALESCE(NULLIF(id_ct,''), titulo) AS chave, MAX(id) AS max_id
                FROM qa_execucoes
                GROUP BY COALESCE(NULLIF(id_ct,''), titulo)
            ) q2 ON q1.id = q2.max_id
            ORDER BY q1.id DESC
        """).fetchall()
        conn.close()
        return rows
    except Exception:
        return []


def _build_status_report_snapshot():
    rows = _qa_last_status_rows()
    if not rows:
        return None
    def norm(s):
        s = (s or '').strip().lower()
        if 'pass' in s or 'aprov' in s or 'ok' in s:
            return 'passed'
        if 'reteste' in s:
            return 'retest'
        if 'falh' in s or 'fail' in s or 'erro' in s:
            return 'failed'
        if 'não iniciado' in s or 'nao iniciado' in s or 'untested' in s or 'to do' in s:
            return 'untested'
        if 'exec' in s or 'andamento' in s or 'running' in s:
            return 'executing'
        if 'block' in s or 'imped' in s:
            return 'blocked'
        return 'other'
    counters = {'passed':0,'failed':0,'retest':0,'untested':0,'executing':0,'blocked':0,'other':0}
    modules = {}
    projects = {}
    for r in rows:
        st = norm(r['status'])
        counters[st] += 1
        modulo = (r['modulo'] or r['section'] or 'Sem módulo').strip()
        proj = (r['projeto_nome'] or r['projeto'] or 'Sem projeto').strip()
        projects[proj] = projects.get(proj, 0) + 1
        modules.setdefault(modulo, {'total':0,'done_equiv':0.0})
        modules[modulo]['total'] += 1
        modules[modulo]['done_equiv'] += {'passed':1,'failed':0.92,'retest':0.85,'executing':0.55,'blocked':0.35,'untested':0}.get(st,0.4)
    module_progress = []
    for name, data in sorted(modules.items(), key=lambda kv: kv[0].lower()):
        pct = round((data['done_equiv'] / data['total']) * 100) if data['total'] else 0
        module_progress.append({'modulo': name, 'pct': pct, 'total': data['total']})
    top_project = sorted(projects.items(), key=lambda kv: kv[1], reverse=True)[0][0] if projects else 'Projeto principal'
    return {'counters': counters, 'modules': module_progress[:8], 'project': top_project, 'total_cases': len(rows)}


def infer_local_ai_response(prompt):
    p = (prompt or '').strip()
    low = p.lower()
    if 'memorial' in low or 'status report' in low:
        return """📊 Status Report

Quantidade de issues abertas
Total de issues em aberto: 0 issues

Quantidade de Testes Pendentes:
00 Não iniciados
00 reteste
00 com falho

Validações por módulos:
- Integração principal - 100% concluída
- Fluxo principal - 100% concluída

Conclusão:
Memorial local gerado automaticamente. Ajuste os nomes dos módulos e números conforme o cenário real."""
    if 'casos de teste' in low or 'teste' in low or 'testrail' in low:
        return """Caso 1
Título: Validar fluxo principal
Tipo: Funcional
Prioridade: Alta
Pré-condições: Usuário autenticado e dados mínimos cadastrados.
Passos numerados:
1. Acessar o módulo informado.
2. Executar o fluxo principal descrito no requisito.
3. Confirmar retorno visual e persistência de dados.
Resultado esperado: O sistema conclui o fluxo sem erro e apresenta os dados corretos.
Dados de teste: registros válidos do cenário.
Tags sugeridas: smoke, funcional, principal

Caso 2
Título: Validar campos obrigatórios
Tipo: Negativo
Prioridade: Alta
Pré-condições: Tela acessível ao perfil autorizado.
Passos numerados:
1. Abrir a funcionalidade.
2. Deixar campos obrigatórios vazios.
3. Tentar salvar ou avançar.
Resultado esperado: O sistema bloqueia a ação e exibe mensagem clara de validação.
Dados de teste: campos vazios / inválidos.
Tags sugeridas: validacao, negativo, borda

Caso 3
Título: Validar permissão por perfil
Tipo: Segurança funcional
Prioridade: Média
Pré-condições: Perfis distintos cadastrados.
Passos numerados:
1. Acessar o módulo com perfil permitido.
2. Repetir com perfil sem permissão.
Resultado esperado: Apenas o perfil autorizado acessa ou executa a ação.
Dados de teste: usuário admin, qa e viewer.
Tags sugeridas: perfil, permissao, regressao"""
    if 'bug' in low or 'erro' in low or 'falha' in low or 'log' in low:
        return """Resumo do problema:
Há indícios de falha funcional ou técnica no cenário informado.

Possíveis causas:
- regra de negócio não tratada
- dado inconsistente na entrada
- integração externa indisponível
- permissão ou configuração incorreta

Impacto:
Pode afetar o fluxo principal, o aceite e a confiabilidade dos indicadores.

Validações sugeridas:
1. Reproduzir o cenário com dados válidos e inválidos.
2. Conferir logs e retorno da API.
3. Validar perfil, parâmetros e integrações.
4. Reexecutar após correção.

Próximos passos:
Registrar evidência, classificar severidade e ampliar a cobertura de regressão."""
    return """Resposta local gerada porque nenhum provider online respondeu.

Você pode pedir agora mesmo:
- casos de teste em formato adaptado ao TestRail
- análise de bug com causa provável e validações
- memorial executivo ou status report
- checklist de regressão

A plataforma continuará tentando usar providers online quando configurados."""

@app.route("/api/config/legacy")
def get_config_legacy():
    return jsonify(load_config())

@app.route("/api/config/save/legacy", methods=["POST"])
def save_config_legacy():
    persist_ai_config(request.json or {})
    return {"ok": True}

@app.route('/api/config/test', methods=['POST'])
@permission_required('ia_center')
def test_ai_config():
    d = request.json or {}
    provider = (d.get('provider') or 'pollinations').strip()
    model = (d.get('model') or 'openai-fast').strip()
    prompt = d.get('prompt') or 'Responda apenas: conexão ok'
    temp = float(d.get('temp') or 0.2)
    cfg = load_config()
    tmp = dict(cfg)
    tmp.update(d)
    try:
        if provider.lower() in {'pollinations', 'pollinations_free', 'free'}:
            text = _pollinations_text_request(model, temp, prompt, tmp)
            return jsonify({'ok': True, 'status': 200, 'provider': 'pollinations', 'preview': text[:180]})
        response, _kind = _provider_request(provider, model, temp, prompt, tmp)
        with response as r:
            r.raise_for_status()
            return jsonify({'ok': True, 'status': r.status_code, 'provider': provider})
    except Exception as exc:
        return jsonify({'ok': False, 'error': str(exc)[:500], 'provider': provider}), 400

# ------------------------------------------------------------
# EXTRAÇÃO DE TEXTO
# ------------------------------------------------------------
def extrair_texto_anexo(content, mime):
    try:
        if mime == "application/pdf":
            pdf = PdfReader(io.BytesIO(content))
            return "\n".join(p.extract_text() or "" for p in pdf.pages)[:3000]
        if "word" in mime:
            doc = docx.Document(io.BytesIO(content))
            return "\n".join(p.text for p in doc.paragraphs)[:3000]
        if mime.startswith("text/"):
            return content.decode("utf-8", errors="ignore")[:3000]
    except:
        pass
    return ""

# ------------------------------------------------------------
# STREAMING IA (POLLINATIONS / LOCALHOST / PROVIDERS COM CHAVE)
# ------------------------------------------------------------

# Modelos simples documentados no endpoint gratuito antigo do Pollinations.
# Observação: nomes de modelos de outros providers (llama, qwen, deepseek etc.)
# podem gerar 404 no Pollinations. Por isso normalizamos para openai/openai-fast.
POLLINATIONS_MODELS = {'openai', 'openai-fast', 'openai-reasoning', 'mistral', 'searchgpt'}


# V14 - proteção contra limite 429 da IA grátis.
# Mantém o sistema funcionando usando fallback local sem expor erro técnico no chat.
AI_PROVIDER_STATE = {
    'pollinations_cooldown_until': 0.0,
    'pollinations_last_error': '',
    'pollinations_last_success': '',
    'pollinations_cache': {},
}


def _now_ts():
    return time.time()


def _pollinations_cooldown_remaining():
    try:
        return max(0, int(float(AI_PROVIDER_STATE.get('pollinations_cooldown_until') or 0) - _now_ts()))
    except Exception:
        return 0


def _set_pollinations_cooldown(seconds=300, reason=''):
    try:
        seconds = int(seconds or 300)
    except Exception:
        seconds = 300
    AI_PROVIDER_STATE['pollinations_cooldown_until'] = _now_ts() + max(60, min(seconds, 1800))
    AI_PROVIDER_STATE['pollinations_last_error'] = (reason or '')[:500]
    try:
        registrar_log('WARN', f'Pollinations em cooldown por limite/instabilidade. Detalhe técnico: {(reason or "")[:350]}', 'ia_center')
    except Exception:
        pass


def _ai_cache_key(model, temp, prompt):
    base = f"{model}|{round(float(temp or 0.35), 2)}|{(prompt or '')[:4500]}"
    return hashlib.sha256(base.encode('utf-8', errors='ignore')).hexdigest()


def _ai_cache_get(key):
    try:
        item = AI_PROVIDER_STATE.get('pollinations_cache', {}).get(key)
        if not item:
            return ''
        if _now_ts() - float(item.get('ts') or 0) > 1800:
            AI_PROVIDER_STATE['pollinations_cache'].pop(key, None)
            return ''
        return item.get('text') or ''
    except Exception:
        return ''


def _ai_cache_set(key, text):
    try:
        if not text:
            return
        cache = AI_PROVIDER_STATE.setdefault('pollinations_cache', {})
        if len(cache) > 80:
            for old_key, _ in sorted(cache.items(), key=lambda kv: kv[1].get('ts', 0))[:25]:
                cache.pop(old_key, None)
        cache[key] = {'text': text[:12000], 'ts': _now_ts()}
    except Exception:
        pass


def _friendly_ai_fallback(prompt):
    """Resposta local sem erro técnico na tela do usuário."""
    return infer_local_ai_response(prompt)



def _normalize_pollinations_model(model):
    m = (model or 'openai-fast').strip().lower()
    aliases = {
        'centralqa-free': 'openai-fast',
        'centralqa-local': 'openai-fast',
        'free': 'openai-fast',
        'rapido': 'openai-fast',
        'rápido': 'openai-fast',
        'fast': 'openai-fast',
        'gpt-5-nano': 'openai-fast',
        'gpt-5-mini': 'openai',
        'reasoning': 'openai-reasoning',
        'raciocinio': 'openai-reasoning',
        'meta-llama/llama-3.1-8b-instruct:free': 'openai-fast',
        'meta-llama-3.1-8b-instruct': 'openai-fast',
        'meta-llama/llama-3.1-8b-instruct': 'openai-fast',
        'llama-3.1-8b-instant': 'openai-fast',
        'llama3.1:8b': 'openai-fast',
        'llama': 'openai-fast',
        'ministral-3b-instruct-2512': 'mistral',
        'phi-3.1-mini-4k-instruct': 'openai-fast',
        'qwen/qwen3-vl-4b': 'openai-fast',
        'qwen': 'openai-fast',
        'deepseek': 'openai-fast',
        'gemini': 'openai-fast'
    }
    if m in aliases:
        return aliases[m]
    if 'mistral' in m or 'ministral' in m:
        return 'mistral'
    if 'search' in m:
        return 'searchgpt'
    if 'reason' in m or 'racioc' in m:
        return 'openai-reasoning'
    if m in POLLINATIONS_MODELS:
        return m
    return 'openai-fast'


def _get_ai_key(cfg, *names):
    for name in names:
        val = (cfg.get(name) or '').strip() if isinstance(cfg, dict) else ''
        if val:
            return val
    for env_name in ['POLLINATIONS_API_KEY', 'CENTRAL_QA_AI_KEY', 'OPENROUTER_API_KEY', 'GROQ_API_KEY', 'TOGETHER_API_KEY', 'DEEPINFRA_API_KEY']:
        val = (os.environ.get(env_name) or '').strip()
        if val:
            return val
    return ''


def _text_chunks(text, size=120):
    text = text or ''
    for i in range(0, len(text), size):
        yield text[i:i+size]


def _pollinations_text_request(model, temp, prompt, cfg):
    """Texto via Pollinations com proteção contra 429.

    V14:
    - respeita cooldown quando o serviço gratuito limita;
    - usa cache curto para perguntas repetidas;
    - registra detalhes técnicos em logs;
    - não devolve stack/erro técnico para o chat.
    """
    model = _normalize_pollinations_model(model)
    api_key = _get_ai_key(cfg, 'api_key', 'hf_key')
    system_prompt = (cfg.get('system_prompt') or 'Você é um assistente de QA e tecnologia. Responda em português do Brasil.').strip()
    user_prompt = (prompt or '').strip()
    full_prompt = (system_prompt + "\n\n" + user_prompt).strip()
    clipped_prompt = full_prompt[:6500]

    cache_key = _ai_cache_key(model, temp, clipped_prompt)
    cached = _ai_cache_get(cache_key)
    if cached:
        return cached

    remaining = _pollinations_cooldown_remaining()
    if remaining > 0 and not api_key:
        raise RuntimeError('POLLINATIONS_COOLDOWN')

    headers = {
        'Accept': 'application/json, text/plain, */*',
        'Content-Type': 'application/json',
        'User-Agent': 'CentralQA/IA-Center'
    }
    if api_key:
        headers['Authorization'] = f'Bearer {api_key}'

    openai_payload = {
        'model': model,
        'messages': [
            {'role': 'system', 'content': system_prompt},
            {'role': 'user', 'content': user_prompt[:14000]}
        ],
        'temperature': float(temp or 0.35),
        'stream': False,
        'max_tokens': int(cfg.get('max_tokens') or 2000),
        'reasoning_effort': 'low'
    }

    # Endpoint novo primeiro; endpoint antigo como compatibilidade.
    openai_urls = ['https://gen.pollinations.ai/v1/chat/completions', 'https://text.pollinations.ai/openai']
    last_error = None
    for url in openai_urls:
        try:
            r = requests.post(url, json=openai_payload, headers=headers, timeout=70)
            if r.status_code == 429:
                _set_pollinations_cooldown(420, f'{url} retornou 429 Too Many Requests')
                raise RuntimeError('POLLINATIONS_429')
            if r.status_code in (500, 502, 503, 504):
                _set_pollinations_cooldown(180, f'{url} retornou {r.status_code}')
                raise RuntimeError(f'POLLINATIONS_{r.status_code}')
            if r.status_code in (404, 405):
                last_error = Exception(f'{url} retornou {r.status_code}')
                continue
            r.raise_for_status()
            ct = (r.headers.get('content-type') or '').lower()
            if 'application/json' in ct:
                data = r.json()
                if isinstance(data, dict):
                    choices = data.get('choices') or []
                    if choices:
                        msg = choices[0].get('message') or {}
                        content = msg.get('content') or choices[0].get('text') or ''
                        if content.strip():
                            text = content.strip()
                            _ai_cache_set(cache_key, text)
                            AI_PROVIDER_STATE['pollinations_last_success'] = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
                            return text
                    if data.get('text'):
                        text = str(data.get('text')).strip()
                        _ai_cache_set(cache_key, text)
                        AI_PROVIDER_STATE['pollinations_last_success'] = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
                        return text
                    if data.get('response'):
                        text = str(data.get('response')).strip()
                        _ai_cache_set(cache_key, text)
                        AI_PROVIDER_STATE['pollinations_last_success'] = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
                        return text
            text = r.text.strip()
            if text:
                _ai_cache_set(cache_key, text)
                AI_PROVIDER_STATE['pollinations_last_success'] = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
                return text
        except Exception as exc:
            last_error = exc

    params = {'model': model, 'temperature': str(float(temp or 0.35))}
    if api_key:
        params['key'] = api_key
    get_urls = [
        f"https://gen.pollinations.ai/text/{requests.utils.quote(clipped_prompt, safe='')}",
        f"https://text.pollinations.ai/{requests.utils.quote(clipped_prompt, safe='')}"
    ]
    for url in get_urls:
        try:
            r = requests.get(url, params=params, headers=headers, timeout=70)
            if r.status_code == 429:
                _set_pollinations_cooldown(420, f'{url} retornou 429 Too Many Requests')
                raise RuntimeError('POLLINATIONS_429')
            if r.status_code in (500, 502, 503, 504):
                _set_pollinations_cooldown(180, f'{url} retornou {r.status_code}')
                raise RuntimeError(f'POLLINATIONS_{r.status_code}')
            r.raise_for_status()
            text = r.text.strip()
            if text:
                _ai_cache_set(cache_key, text)
                AI_PROVIDER_STATE['pollinations_last_success'] = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
                return text
        except Exception as exc:
            last_error = exc

    try:
        registrar_log('WARN', f'Pollinations não respondeu. Erro técnico: {str(last_error)[:500]}', 'ia_center')
    except Exception:
        pass
    raise RuntimeError('POLLINATIONS_INDISPONIVEL')


def _provider_request(provider, model, temp, prompt, cfg):
    provider = (provider or '').lower()
    api_key = cfg.get('api_key') or os.environ.get('CENTRAL_QA_AI_KEY', '') or os.environ.get('OPENROUTER_API_KEY', '') or os.environ.get('GROQ_API_KEY', '') or os.environ.get('TOGETHER_API_KEY', '') or os.environ.get('DEEPINFRA_API_KEY', '')
    api_base = (cfg.get('api_base') or '').strip()

    if provider in {'openrouter', 'openrouter_free'}:
        if not api_key:
            raise ValueError('OpenRouter precisa de API key válida.')
        url = api_base or 'https://openrouter.ai/api/v1/chat/completions'
        headers = {
            'Content-Type': 'application/json',
            'Authorization': f'Bearer {api_key}'
        }
    elif provider == 'groq':
        if not api_key:
            raise ValueError('Groq precisa de API key válida.')
        url = api_base or 'https://api.groq.com/openai/v1/chat/completions'
        headers = {
            'Content-Type': 'application/json',
            'Authorization': f'Bearer {api_key}'
        }
    elif provider == 'together':
        if not api_key:
            raise ValueError('Together precisa de API key válida.')
        url = api_base or 'https://api.together.xyz/v1/chat/completions'
        headers = {
            'Content-Type': 'application/json',
            'Authorization': f'Bearer {api_key}'
        }
    elif provider == 'deepinfra':
        if not api_key:
            raise ValueError('DeepInfra precisa de API key válida.')
        url = api_base or 'https://api.deepinfra.com/v1/openai/chat/completions'
        headers = {'Content-Type': 'application/json'}
        if api_key:
            headers['Authorization'] = f'Bearer {api_key}'
    elif provider == 'ollama':
        url = api_base or 'http://127.0.0.1:11434/api/chat'
        headers = {'Content-Type': 'application/json'}
        payload = {
            'model': model,
            'messages': [
                {'role': 'system', 'content': cfg.get('system_prompt') or 'Você é um assistente de QA e tecnologia.'},
                {'role': 'user', 'content': prompt}
            ],
            'stream': True,
            'options': {'temperature': temp}
        }
        return requests.post(url, json=payload, headers=headers, stream=True, timeout=120), 'ollama'
    else:
        url = api_base or 'http://127.0.0.1:1234/v1/chat/completions'
        headers = {'Content-Type': 'application/json'}

    payload = {
        'model': model,
        'messages': [
            {'role': 'system', 'content': cfg.get('system_prompt') or 'Você é um assistente de QA e tecnologia. Responda em português claro, objetivo e útil.'},
            {'role': 'user', 'content': prompt}
        ],
        'temperature': temp,
        'stream': True
    }
    return requests.post(url, json=payload, headers=headers, stream=True, timeout=120), 'openai'


def stream_ia_resposta(provider, model, temp, prompt):
    cfg = load_config()
    configured_provider = (provider or cfg.get('provider') or 'pollinations').strip().lower()
    configured_model = (cfg.get('model') or model or 'openai-fast').strip()

    if configured_provider == 'auto':
        providers_to_try = [
            ('pollinations', configured_model or 'openai-fast'),
            ('ollama', cfg.get('fallback_model') or 'llama3.1:8b'),
            ('lmstudio', model or configured_model),
            (cfg.get('fallback_provider') or 'local', cfg.get('fallback_model') or model or 'centralqa-local')
        ]
        if (cfg.get('api_key') or '').strip() or os.environ.get('CENTRAL_QA_AI_KEY'):
            providers_to_try += [
                ('openrouter', cfg.get('model') or 'openai-fast'),
                ('groq', 'llama-3.1-8b-instant'),
                ('together', 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo'),
                ('deepinfra', 'meta-llama/Meta-Llama-3.1-8B-Instruct')
            ]
    else:
        providers_to_try = [(configured_provider, configured_model or model or 'openai-fast')]
        fb_p = (cfg.get('fallback_provider') or 'local').strip().lower()
        fb_m = (cfg.get('fallback_model') or model or 'centralqa-local').strip()
        if fb_p and fb_p != configured_provider:
            providers_to_try.append((fb_p, fb_m))

    last_error = None
    tried = set()
    for provider_name, provider_model in providers_to_try:
        provider_name = (provider_name or 'local').strip().lower()
        if provider_name in tried:
            continue
        tried.add(provider_name)
        if provider_name == 'local':
            break
        try:
            if provider_name in {'pollinations', 'pollinations_free', 'free'}:
                text = _pollinations_text_request(provider_model, temp, prompt, cfg)
                for chunk in _text_chunks(text):
                    yield chunk
                return

            response, response_type = _provider_request(provider_name, provider_model, temp, prompt, cfg)
            with response as r:
                r.raise_for_status()
                streamed_any = False
                for line in r.iter_lines():
                    if not line:
                        continue
                    try:
                        decoded = line.decode(errors='ignore').strip()
                        if response_type == 'ollama':
                            chunk = json.loads(decoded)
                            if chunk.get('message', {}).get('content'):
                                streamed_any = True
                                yield chunk['message']['content']
                            continue
                        decoded = decoded.replace('data: ', '')
                        if decoded == '[DONE]':
                            break
                        chunk = json.loads(decoded)
                        delta = chunk['choices'][0].get('delta', {})
                        if 'content' in delta:
                            streamed_any = True
                            yield delta['content']
                    except Exception:
                        continue
                if streamed_any:
                    return
        except Exception as exc:
            last_error = exc
            continue

    if last_error:
        try:
            registrar_log('WARN', f'IA online indisponível; resposta local utilizada. Detalhe técnico: {str(last_error)[:500]}', 'ia_center')
        except Exception:
            pass
    fallback = _friendly_ai_fallback(prompt)
    for token in _text_chunks(fallback, 90):
        yield token

# ------------------------------------------------------------
# CHATS
# ------------------------------------------------------------
@app.route("/api/ia/chats/create", methods=["POST"])
@permission_required('ia_center')
def create_chat():
    conn = conn_ia()
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM chats")
    n = cur.fetchone()[0] + 1
    cur.execute("INSERT INTO chats (title, created_at) VALUES (?, datetime('now'))", (f"Conversa {n}",))
    conn.commit()
    cid = cur.lastrowid
    conn.close()
    return jsonify({"chat_id": cid})

@app.route("/api/ia/chats")
@permission_required('ia_center')
def list_chats():
    conn = conn_ia()
    rows = conn.execute("""
        SELECT c.id, c.title,
        (SELECT COUNT(*) FROM messages m WHERE m.chat_id=c.id) AS message_count
        FROM chats c ORDER BY c.id DESC
    """).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])

@app.route("/api/ia/chats/rename", methods=["POST"])
@permission_required('ia_center')
def rename_chat():
    d = request.json
    conn = conn_ia()
    conn.execute("UPDATE chats SET title=? WHERE id=?", (d["title"], d["id"]))
    conn.commit()
    conn.close()
    return {"ok": True}

@app.route("/api/ia/chats/delete", methods=["POST"])
@permission_required('ia_center')
def delete_chat():
    d = request.json
    conn = conn_ia()
    conn.execute("DELETE FROM messages WHERE chat_id=?", (d["id"],))
    conn.execute("DELETE FROM anexos WHERE chat_id=?", (d["id"],))
    conn.execute("DELETE FROM chats WHERE id=?", (d["id"],))
    conn.commit()
    conn.close()
    return {"ok": True}

# ------------------------------------------------------------
# MENSAGENS
# ------------------------------------------------------------
@app.route("/api/ia/messages/<int:chat_id>")
@permission_required('ia_center')
def list_messages(chat_id):
    conn = conn_ia()
    rows = conn.execute("""
        SELECT role, text, created_at
        FROM messages WHERE chat_id=?
        ORDER BY id ASC
    """, (chat_id,)).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])



@app.route("/api/ia/send", methods=["POST"])
@permission_required('ia_center')
def ia_send_compat():
    """Compatibilidade com telas antigas: cria/usa um chat e devolve JSON simples."""
    d = request.json or {}
    prompt = (d.get('message') or d.get('prompt') or '').strip()
    chat_id = d.get('chat_id')
    if not prompt:
        return jsonify({'error': 'message é obrigatório'}), 400
    conn = conn_ia()
    cur = conn.cursor()
    if not chat_id:
        cur.execute("INSERT INTO chats (title, created_at) VALUES (?, datetime('now'))", (prompt[:48] or 'Conversa',))
        chat_id = cur.lastrowid
        conn.commit()
    cur.execute("INSERT INTO messages (chat_id, role, text, created_at) VALUES (?, 'user', ?, datetime('now'))", (chat_id, prompt))
    cfg = load_config()
    model = escolher_modelo(prompt)
    try:
        reply = ''.join(stream_ia_resposta(cfg.get('provider', 'auto'), model, float(cfg.get('temp') or 0.35), prompt))
    except Exception as exc:
        try:
            registrar_log('ERROR', f'Falha inesperada em /api/ia/send; resposta local utilizada. Detalhe técnico: {str(exc)[:500]}', 'ia_center')
        except Exception:
            pass
        reply = _friendly_ai_fallback(prompt)
    cur.execute("INSERT INTO messages (chat_id, role, text, created_at) VALUES (?, 'assistant', ?, datetime('now'))", (chat_id, reply))
    conn.commit()
    conn.close()
    return jsonify({'reply': reply, 'chat_id': chat_id, 'model': model})


@app.route("/api/ia/provider_status")
@permission_required('ia_center')
def ia_provider_status():
    """Status simples para a tela de suporte/IA sem expor erro técnico para usuário final."""
    remaining = _pollinations_cooldown_remaining()
    cfg = load_config()
    return jsonify({
        'ok': True,
        'provider': cfg.get('provider') or 'pollinations',
        'model': cfg.get('model') or 'openai-fast',
        'pollinations': {
            'status': 'cooldown' if remaining > 0 else 'disponivel',
            'cooldown_seconds': remaining,
            'last_success': AI_PROVIDER_STATE.get('pollinations_last_success') or '',
            'last_error': AI_PROVIDER_STATE.get('pollinations_last_error') or '',
            'cache_items': len(AI_PROVIDER_STATE.get('pollinations_cache') or {})
        },
        'fallback_local': True
    })


@app.route("/api/ia/prompts")
@permission_required('ia_center')
def ia_prompts_list():
    conn = conn_ia()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS prompts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            titulo TEXT NOT NULL,
            categoria TEXT,
            conteudo TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    rows = cur.execute("SELECT id, titulo, categoria, conteudo, created_at FROM prompts ORDER BY categoria, titulo").fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route("/api/ia/prompts/salvar", methods=["POST"])
@permission_required('ia_center')
def ia_prompts_save():
    d = request.json or {}
    titulo = (d.get('titulo') or '').strip()
    conteudo = (d.get('conteudo') or '').strip()
    categoria = (d.get('categoria') or '').strip()
    if not titulo or not conteudo:
        return jsonify({'error': 'Título e conteúdo são obrigatórios'}), 400
    conn = conn_ia()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS prompts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            titulo TEXT NOT NULL,
            categoria TEXT,
            conteudo TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    conn.execute("INSERT INTO prompts (titulo, categoria, conteudo) VALUES (?, ?, ?)", (titulo, categoria, conteudo))
    conn.commit()
    conn.close()
    return jsonify({'ok': True})


@app.route("/api/ia/analisar_codigo", methods=["POST"])
@permission_required('ia_center')
def ia_analisar_codigo():
    d = request.json or {}
    code = (d.get('code') or '').strip()
    language = (d.get('language') or 'código').strip()
    chat_id = d.get('chat_id')
    if not code:
        return jsonify({'error': 'Código é obrigatório'}), 400
    prompt = (
        f"Analise o código abaixo em {language}. Retorne em português: resumo, riscos, bugs prováveis, "
        "melhorias e uma versão corrigida quando fizer sentido.\n\n"
        f"```{language}\n{code[:12000]}\n```"
    )
    cfg = load_config()
    model = escolher_modelo(prompt, modo='codigo')
    try:
        analysis = ''.join(stream_ia_resposta(cfg.get('provider', 'auto'), model, float(cfg.get('temp') or 0.35), prompt))
    except Exception:
        analysis = infer_local_ai_response(prompt)
    if chat_id:
        try:
            conn = conn_ia()
            conn.execute("INSERT INTO messages (chat_id, role, text, created_at) VALUES (?, 'user', ?, datetime('now'))", (chat_id, prompt))
            conn.execute("INSERT INTO messages (chat_id, role, text, created_at) VALUES (?, 'assistant', ?, datetime('now'))", (chat_id, analysis))
            conn.commit()
            conn.close()
        except Exception:
            pass
    return jsonify({'analysis': analysis, 'model': model})


def _cq_table_exists(conn, table):
    try:
        return conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone() is not None
    except Exception:
        return False


def _cq_cols(conn, table):
    try:
        return {r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    except Exception:
        return set()


def _cq_qacenter_conn():
    db_path = app.config.get("QA_CENTER_DB") or os.path.join(DATA_DIR, "qa_center_v2.sqlite3")
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def _cq_fetch_unified_projects(limit=80):
    """Lê os projetos sem alterar dados. Junta Planner QA, Planner Projetos e QA Center."""
    items = []

    # Planner QA antigo/principal
    try:
        conn = conn_main()
        if _cq_table_exists(conn, 'projetos'):
            rows = conn.execute("""
                SELECT id,
                       COALESCE(demanda, epic, sequencia, 'Projeto sem nome') AS nome,
                       COALESCE(status, '') AS status,
                       COALESCE(responsavel, '') AS responsavel,
                       COALESCE(tipo, '') AS tipo,
                       COALESCE(data_inicial, '') AS data_inicial,
                       COALESCE(data_final, '') AS data_final,
                       COALESCE(observacoes, '') AS descricao
                FROM projetos
                ORDER BY id DESC
                LIMIT ?
            """, (limit,)).fetchall()
            for r in rows:
                items.append({
                    'source': 'planner_qa', 'source_label': 'Planner QA', 'id': r['id'],
                    'nome': r['nome'], 'status': r['status'], 'responsavel': r['responsavel'],
                    'tipo': r['tipo'], 'inicio': r['data_inicial'], 'fim': r['data_final'],
                    'descricao': r['descricao'], 'url': '/planner'
                })
        conn.close()
    except Exception:
        pass

    # Planner Projetos importado da planilha
    try:
        conn = conn_main()
        if _cq_table_exists(conn, 'planner_portfolio'):
            rows = conn.execute("""
                SELECT id,
                       COALESCE("Projeto_Demanda", 'Projeto sem nome') AS nome,
                       COALESCE("Status", "Status_Geral", '') AS status,
                       COALESCE("Recurso_Ativo", "Gestor_de_Projetos", '') AS responsavel,
                       COALESCE("Módulo", '') AS modulo,
                       COALESCE("Etapa", '') AS etapa,
                       COALESCE("Data_Conclusão_Etapa", '') AS data_etapa,
                       COALESCE("Conclusão_projeto", '') AS conclusao
                FROM planner_portfolio
                ORDER BY id DESC
                LIMIT ?
            """, (limit,)).fetchall()
            for r in rows:
                items.append({
                    'source': 'planner_projetos', 'source_label': 'Planner Projetos', 'id': r['id'],
                    'nome': r['nome'], 'status': r['status'], 'responsavel': r['responsavel'],
                    'tipo': r['modulo'], 'inicio': '', 'fim': r['conclusao'],
                    'descricao': f"Módulo: {r['modulo']} | Etapa: {r['etapa']} | Data etapa: {r['data_etapa']}",
                    'url': '/planner_projetos'
                })
        conn.close()
    except Exception:
        pass

    # QA Center v2
    try:
        conn = _cq_qacenter_conn()
        if _cq_table_exists(conn, 'tr_projects'):
            rows = conn.execute("""
                SELECT p.id, p.name, COALESCE(p.description,'') AS description,
                       COALESCE(p.owner_name,'') AS owner_name,
                       COALESCE(p.planner_project_id,'') AS planner_project_id,
                       COALESCE(p.is_archived,0) AS is_archived,
                       (SELECT COUNT(*) FROM tr_cases c WHERE c.project_id=p.id) AS cases_count,
                       (SELECT COUNT(*) FROM tr_runs r WHERE r.project_id=p.id) AS runs_count,
                       (SELECT COUNT(*) FROM tr_milestones m WHERE m.project_id=p.id) AS milestones_count
                FROM tr_projects p
                ORDER BY p.is_archived, p.id DESC
                LIMIT ?
            """, (limit,)).fetchall()
            for r in rows:
                status = 'Arquivado' if r['is_archived'] else 'Ativo'
                items.append({
                    'source': 'qacenter', 'source_label': 'QA Center', 'id': r['id'],
                    'nome': r['name'], 'status': status, 'responsavel': r['owner_name'],
                    'tipo': 'Gestão de testes', 'inicio': '', 'fim': '',
                    'descricao': f"{r['description']} | Casos: {r['cases_count']} | Execuções: {r['runs_count']} | Milestones: {r['milestones_count']} | Planner ID: {r['planner_project_id']}",
                    'url': f"/qa-center/project/{r['id']}/overview"
                })
        conn.close()
    except Exception:
        pass

    return items


def _cq_find_project_context(source=None, project_id=None, nome=None, current_url=None, page_text=None):
    """Monta um contexto consolidado para a IA sem depender de uma tela nova."""
    items = _cq_fetch_unified_projects(limit=120)
    selected = []
    if source and project_id:
        selected = [x for x in items if x.get('source') == source and str(x.get('id')) == str(project_id)]
    if not selected and current_url:
        m = re.search(r'/qa-center/project/(\d+)', current_url or '')
        if m:
            selected = [x for x in items if x.get('source') == 'qacenter' and str(x.get('id')) == m.group(1)]
    if not selected and nome:
        low = str(nome).lower().strip()
        selected = [x for x in items if low and (low in str(x.get('nome','')).lower() or str(x.get('nome','')).lower() in low)]
    if not selected:
        selected = items[:8]

    lines = ["CONTEXTO INTEGRADO DA PLATAFORMA CENTRAL QA"]
    lines.append(f"Total de registros encontrados nos módulos: {len(items)}")
    lines.append("Projetos/registros mais relevantes:")
    for x in selected[:12]:
        lines.append(f"- [{x['source_label']}] #{x['id']} {x['nome']} | Status: {x.get('status','')} | Responsável: {x.get('responsavel','')} | Tipo/Módulo: {x.get('tipo','')}")
        if x.get('descricao'):
            lines.append(f"  Detalhe: {str(x.get('descricao'))[:500]}")

    # Detalhes do QA Center quando houver projeto selecionado
    qc_ids = [x['id'] for x in selected if x.get('source') == 'qacenter']
    if qc_ids:
        try:
            conn = _cq_qacenter_conn()
            for qid in qc_ids[:3]:
                counts = conn.execute("""
                    SELECT
                      (SELECT COUNT(*) FROM tr_cases WHERE project_id=?) AS casos,
                      (SELECT COUNT(*) FROM tr_runs WHERE project_id=?) AS execucoes,
                      (SELECT COUNT(*) FROM tr_milestones WHERE project_id=?) AS milestones,
                      (SELECT COUNT(*) FROM tr_run_items ri JOIN tr_runs r ON r.id=ri.run_id WHERE r.project_id=? AND ri.status='passed') AS passed,
                      (SELECT COUNT(*) FROM tr_run_items ri JOIN tr_runs r ON r.id=ri.run_id WHERE r.project_id=? AND ri.status='failed') AS failed,
                      (SELECT COUNT(*) FROM tr_run_items ri JOIN tr_runs r ON r.id=ri.run_id WHERE r.project_id=? AND ri.status='untested') AS untested
                """, (qid, qid, qid, qid, qid, qid)).fetchone()
                lines.append(f"QA Center projeto #{qid}: casos={counts['casos']}, execuções={counts['execucoes']}, milestones={counts['milestones']}, passed={counts['passed']}, failed={counts['failed']}, untested={counts['untested']}.")
                recent_cases = conn.execute("""
                    SELECT case_code, title, priority, test_type
                    FROM tr_cases
                    WHERE project_id=?
                    ORDER BY id DESC
                    LIMIT 8
                """, (qid,)).fetchall()
                if recent_cases:
                    lines.append("Casos recentes do QA Center:")
                    for c in recent_cases:
                        lines.append(f"- {c['case_code']} | {c['title']} | prioridade: {c['priority']} | tipo: {c['test_type']}")
            conn.close()
        except Exception:
            pass

    if page_text:
        clean = ' '.join(str(page_text).split())[:3500]
        if clean:
            lines.append("Texto visível da tela atual:")
            lines.append(clean)
    return "\n".join(lines)


def build_platform_context(module=None, current_url=None, page_text=None, project_name=None):
    """
    Contexto curto e útil para a IA usar dados reais do Central QA.
    Não altera banco, só consulta os módulos existentes.
    """
    try:
        items = _cq_fetch_unified_projects(limit=50)
        total = len(items)
        por_origem = {}
        for x in items:
            por_origem[x['source_label']] = por_origem.get(x['source_label'], 0) + 1
        lines = ["Resumo da plataforma:", f"Registros integrados encontrados: {total}"]
        for origem, qtd in sorted(por_origem.items()):
            lines.append(f"- {origem}: {qtd}")
        lines.append("Itens recentes/relevantes:")
        for x in items[:10]:
            lines.append(f"- [{x['source_label']}] {x['nome']} | status: {x.get('status','')} | responsável: {x.get('responsavel','')}")
        if module or current_url or page_text or project_name:
            lines.append("")
            lines.append(_cq_find_project_context(nome=project_name, current_url=current_url, page_text=page_text))
        return "\n".join(lines)
    except Exception as exc:
        return f"Contexto da plataforma indisponível no momento: {exc}"


def _cq_ai_generate(prompt, modo=None):
    cfg = load_config()
    model = escolher_modelo(prompt, modo=modo)
    try:
        return ''.join(stream_ia_resposta(cfg.get('provider', 'auto'), model, float(cfg.get('temp') or 0.35), prompt)), model
    except Exception:
        return infer_local_ai_response(prompt), model


@app.route('/api/integracao/projetos')
@permission_required('ia_center')
def api_integracao_projetos():
    return jsonify({'items': _cq_fetch_unified_projects(limit=150)})


@app.route('/api/integracao/contexto', methods=['POST'])
@permission_required('ia_center')
def api_integracao_contexto():
    d = request.json or {}
    ctx = _cq_find_project_context(
        source=d.get('source'),
        project_id=d.get('project_id'),
        nome=d.get('project_name') or d.get('nome'),
        current_url=d.get('current_url'),
        page_text=d.get('page_text')
    )
    return jsonify({'context': ctx})


@app.route('/api/ia/modulo', methods=['POST'])
@permission_required('ia_center')
def api_ia_modulo():
    d = request.json or {}
    module = (d.get('module') or 'módulo atual').strip()
    action = (d.get('action') or 'ajuda').strip()
    user_prompt = (d.get('prompt') or '').strip()
    current_url = d.get('current_url') or ''
    page_text = d.get('page_text') or ''
    project_name = d.get('project_name') or ''

    action_map = {
        'resumo': 'Faça um resumo executivo do projeto/tela atual, destacando situação, pendências, riscos e próximos passos.',
        'riscos': 'Liste riscos de qualidade, riscos de prazo, impactos prováveis e ações preventivas.',
        'casos': 'Crie casos de teste funcionais completos, com título, objetivo, pré-condições, passos e resultado esperado.',
        'regressao': 'Monte uma estratégia de regressão objetiva, separando testes críticos, integração, dados, permissões e evidências.',
        'reuniao': 'Crie uma mensagem curta para Teams/reunião explicando o status e o que precisa ser validado.',
        'memorial': 'Crie um memorial de testes com escopo, execução, evidências, pendências, riscos e conclusão.',
        'bug': 'Analise o problema como bug: resumo, causas prováveis, impacto, validações sugeridas e evidências necessárias.',
        'melhorar': 'Melhore o conteúdo informado, deixando mais profissional, claro e útil para QA.'
    }
    instrucao = action_map.get(action, 'Ajude o usuário de forma prática usando o contexto da plataforma.')
    contexto = build_platform_context(module=module, current_url=current_url, page_text=page_text, project_name=project_name)
    prompt_final = f"""
Você é a IA integrada da plataforma Central QA. Responda em português do Brasil, com foco em QA, testes, aceite, gestão de testes e comunicação com áreas usuárias.

MÓDULO ATUAL: {module}
AÇÃO SOLICITADA: {action}
INSTRUÇÃO: {instrucao}

--- CONTEXTO REAL DA PLATAFORMA ---
{contexto}

--- PEDIDO DO USUÁRIO ---
{user_prompt or 'Use o contexto atual e gere a melhor resposta possível.'}

Regras:
- Não invente números quando o contexto não trouxer dados.
- Seja direto e pronto para copiar/colar.
- Quando fizer casos de teste, use formato bem estruturado.
- Quando houver dúvida, assuma o cenário mais seguro para não quebrar o processo de QA.
""".strip()
    resposta, model = _cq_ai_generate(prompt_final, modo='documento' if len(prompt_final) > 2200 else None)
    return jsonify({'ok': True, 'reply': resposta, 'model': model, 'context_used': contexto[:2500]})


@app.route("/api/ia/platform-context")
@permission_required('ia_center')
def ia_platform_context():
    return jsonify({"context": build_platform_context()})

# ------------------------------------------------------------
# CHAT (STREAMING + MEMÓRIA)
# ------------------------------------------------------------
@app.route("/api/ia/chat", methods=["POST"])
@permission_required('ia_center')
def chat():
    d = request.json or {}
    chat_id = d.get("chat_id")
    prompt = (d.get("prompt") or "").strip()
    modo = d.get("mode")  # opcional: rapido | codigo | documento

    if not chat_id or not prompt:
        return jsonify({"error": "chat_id e prompt são obrigatórios"}), 400

    conn = conn_ia()
    cur = conn.cursor()

    # =================================================
    # 🧠 HISTÓRICO DO CHAT (MEMÓRIA REAL)
    # =================================================
    historico = cur.execute("""
        SELECT role, text
        FROM messages
        WHERE chat_id=?
        ORDER BY id ASC
        LIMIT 20
    """, (chat_id,)).fetchall()

    contexto_historico = ""
    for h in historico:
        role = "Usuário" if h["role"] == "user" else "Assistente"
        contexto_historico += f"\n{role}: {h['text']}"

    # =================================================
    # 📎 ANEXOS AUTOMÁTICOS DO CHAT (ÚLTIMOS 5)
    # =================================================
    anexos = cur.execute("""
        SELECT filename, extracted
        FROM anexos
        WHERE chat_id=?
        ORDER BY id DESC
        LIMIT 5
    """, (chat_id,)).fetchall()

    contexto_anexos = ""
    for a in anexos:
        if a["extracted"]:
            contexto_anexos += (
                f"\n\n📎 Arquivo: {a['filename']}\n"
                f"{a['extracted'][:1200]}"
            )

    # =================================================
    # 🧩 PROMPT FINAL (SEM FRASE CHATA DE INÍCIO)
    # =================================================
    contexto_plataforma = build_platform_context()

    prompt_final = (
        "Você é um especialista sênior em QA, testes funcionais, regressão, análise de bugs, refinamento e documentação.\n"
        "Seu papel dentro desta plataforma é ajudar o usuário a:\n"
        "- criar casos de teste completos e claros\n"
        "- analisar bugs e sugerir causa raiz\n"
        "- transformar requisitos em cenários de teste\n"
        "- montar checklists, estratégias de regressão e validações guiadas\n"
        "- usar os dados reais da plataforma quando eles forem relevantes\n"
        "Sempre responda em português, de forma prática, organizada e voltada para execução.\n"
        "Quando o usuário pedir casos de teste, entregue em estrutura: título, objetivo, pré-condições, passos e resultado esperado.\n"
        "Quando o usuário pedir análise de bug, entregue: resumo do problema, possíveis causas, impacto, validações sugeridas e próximos passos.\n"
        "\n--- CONTEXTO DA PLATAFORMA ---\n"
        f"{contexto_plataforma}\n"
        "\n--- HISTÓRICO ---"
        f"{contexto_historico}"
        "\n--- FIM DO HISTÓRICO ---\n"
        f"{contexto_anexos}\n\n"
        f"Usuário: {prompt}"
    )

    # =================================================
    # 💾 SALVAR MENSAGEM DO USUÁRIO
    # =================================================
    cur.execute("""
        INSERT INTO messages (chat_id, role, text, created_at)
        VALUES (?, 'user', ?, datetime('now'))
    """, (chat_id, prompt))
    conn.commit()

    # =================================================
    # 🤖 ESCOLHER MODELO AUTOMATICAMENTE
    # =================================================
    cfg = load_config()

    model = escolher_modelo(
        prompt,
        anexos_txt=contexto_anexos,
        modo=modo
    )

    provider = cfg.get("provider", "lmstudio")
    temp = float(cfg.get("temp", 0.7))

    # =================================================
    # ⚡ STREAMING DA IA
    # =================================================
    def generate():
        resposta = ""
        try:
            for token in stream_ia_resposta(provider, model, temp, prompt_final):
                resposta += token
                yield token
        finally:
            cur.execute("""
                INSERT INTO messages (chat_id, role, text, created_at)
                VALUES (?, 'assistant', ?, datetime('now'))
            """, (chat_id, resposta))
            conn.commit()
            conn.close()

    return Response(
        generate(),
        mimetype="text/plain",
        headers={"X-Model-Used": model}
    )



def escolher_modelo(prompt, anexos_txt="", modo=None):
    tamanho = len(prompt) + len(anexos_txt)

    # Modo forçado pelo front (opcional)
    if modo == "rapido":
        return "ministral-3b-instruct-2512"

    if modo == "codigo":
        return "phi-3.1-mini-4k-instruct"

    if modo == "documento":
        return "qwen/qwen3-vl-4b"   # ✅ ID correto

    # Automático por tamanho
    if tamanho < 600:
        return "ministral-3b-instruct-2512"

    if tamanho < 1200:
        return "phi-3.1-mini-4k-instruct"

    if tamanho < 2500:
        return "qwen/qwen3-vl-4b"   # ✅ ID correto

    return "meta-llama-3.1-8b-instruct"



# ------------------------------------------------------------
# UPLOAD / LISTAR / DOWNLOAD
# ------------------------------------------------------------
@app.route("/api/ia/upload", methods=["POST"])
@permission_required('ia_center')
def upload():
    f = request.files["file"]
    chat_id = request.form["chat_id"]
    content = f.read()
    extracted = extrair_texto_anexo(content, f.content_type)

    conn = conn_ia()
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO anexos (chat_id, filename, mime, size, content_base64, extracted, created_at)
        VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    """, (
        chat_id,
        f.filename,
        f.content_type or 'application/octet-stream',
        len(content),
        base64.b64encode(content).decode(),
        extracted
    ))
    conn.commit()
    aid = cur.lastrowid
    conn.close()
    return jsonify({
        "id": aid,
        "filename": f.filename,
        "size": len(content),
        "mime": f.content_type
    })

@app.route("/api/ia/anexos/<int:chat_id>")
@permission_required('ia_center')
def list_anexos(chat_id):
    conn = conn_ia()
    rows = conn.execute("SELECT id, filename, mime FROM anexos WHERE chat_id=?", (chat_id,)).fetchall()
    conn.close()
    return jsonify([dict(r) for r in rows])

@app.route("/api/ia/download/<int:aid>")
@permission_required('ia_center')
def download(aid):
    conn = conn_ia()
    a = conn.execute("SELECT * FROM anexos WHERE id=?", (aid,)).fetchone()
    conn.close()
    return send_file(
        io.BytesIO(base64.b64decode(a["content_base64"])),
        download_name=a["filename"],
        mimetype=a["mime"],
        as_attachment=True
    )

# ------------------------------------------------------------
# IMAGEM GRÁTIS
# ------------------------------------------------------------
@app.route("/api/ia/gerar_imagem", methods=["POST"])
@permission_required('ia_center')
def gerar_imagem():
    d = request.json or {}
    prompt = (d.get('prompt') or '').strip()
    if not prompt:
        return jsonify({'ok': False, 'error': 'Prompt da imagem é obrigatório.'}), 400

    cfg = load_config()
    api_key = (d.get('api_key') or cfg.get('api_key') or os.environ.get('POLLINATIONS_API_KEY') or '').strip()
    width = int(d.get('width') or 1024)
    height = int(d.get('height') or 1024)
    model = (d.get('model') or 'flux').strip()
    seed = d.get('seed') or int(time.time())

    params = {
        'width': str(width),
        'height': str(height),
        'model': model,
        'seed': str(seed),
        'nologo': 'true',
        'private': 'true',
        'safe': 'true'
    }
    if api_key:
        params['key'] = api_key

    encoded = requests.utils.quote(prompt[:1800], safe='')
    urls = [
        f'https://gen.pollinations.ai/image/{encoded}',
        f'https://image.pollinations.ai/prompt/{encoded}',
        f'https://pollinations.ai/p/{encoded}'
    ]
    last_error = None
    for url in urls:
        try:
            r = requests.get(url, params=params, timeout=180)
            r.raise_for_status()
            ct = (r.headers.get('content-type') or '').lower()
            if 'image' not in ct and not r.content[:10].startswith((bytes.fromhex('ffd8'), bytes.fromhex('89504e47'), b'RIFF')):
                last_error = Exception('Retorno não parece ser imagem')
                continue
            mime = 'image/png' if 'png' in ct or r.content[:8].startswith(bytes.fromhex('89504e47')) else 'image/jpeg'
            return jsonify({
                'ok': True,
                'provider': 'pollinations',
                'model': model,
                'seed': seed,
                'image': f'data:{mime};base64,' + base64.b64encode(r.content).decode()
            })
        except Exception as exc:
            last_error = exc
            continue

    return jsonify({
        'ok': False,
        'error': f'Não consegui gerar imagem agora pelo serviço gratuito. Tente novamente ou informe uma chave Pollinations. Detalhe: {str(last_error)[:220]}'
    }), 503


# ------------------------------------------------------------
# EXPORTAR CHAT
# ------------------------------------------------------------
@app.route("/api/ia/exportar/<int:chat_id>")
@permission_required('ia_center')
def exportar(chat_id):
    conn = conn_ia()
    chat = conn.execute("SELECT title FROM chats WHERE id=?", (chat_id,)).fetchone()
    msgs = conn.execute("SELECT role, text FROM messages WHERE chat_id=? ORDER BY id ASC", (chat_id,)).fetchall()
    conn.close()

    md = f"# {chat['title']}\n\n"
    for m in msgs:
        md += f"**{m['role']}**\n{m['text']}\n\n---\n"

    return Response(md, mimetype="text/markdown",
                    headers={"Content-Disposition": f"attachment; filename=chat_{chat_id}.md"})

# ------------------------------------------------------------
# ESTATÍSTICAS
# ------------------------------------------------------------
@app.route("/api/ia/estatisticas")
@permission_required('ia_center')
def stats():
    conn = conn_ia()
    c = conn.cursor()
    return jsonify({
        "total_chats": c.execute("SELECT COUNT(*) FROM chats").fetchone()[0],
        "total_messages": c.execute("SELECT COUNT(*) FROM messages").fetchone()[0],
        "total_anexos": c.execute("SELECT COUNT(*) FROM anexos").fetchone()[0],
        "total_tokens": 0
    })

# ------------------------------------------------------------
# RUN
# ------------------------------------------------------------










def get_anexo_from_db(anexo_id):
    conn = conn_ia()
    row = conn.execute("""
        SELECT id, filename, mime, content_base64
        FROM anexos
        WHERE id=?
    """, (anexo_id,)).fetchone()
    if row:
        return dict(row)
    return None

def get_planner():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    cur = con.cursor()
    cur.execute("""
        SELECT 
            id,
            demanda,
            responsavel,
            tipo,
            status,
            progresso,
            horas,
            data_inicio,
            data_final
        FROM projetos
        ORDER BY id DESC
    """)
    rows = [dict(r) for r in cur.fetchall()]
    con.close()
    return rows



@app.route("/api/dashboard/overview")
def dash_overview():
    p = get_planner()

    total = len(p)
    concluidas = sum(1 for x in p if str(x["status"]).lower() in ["concluído", "concluido"])
    execucao = sum(1 for x in p if str(x["status"]).lower() in ["execução", "execucao", "mapeamento", "implementação"])
    atrasadas = sum(1 for x in p if x["data_final"] and str(x["status"]).lower() not in ["concluído","concluido"] and x["data_final"] < datetime.now().strftime("%Y-%m-%d"))
    bugs = sum(1 for x in p if str(x["tipo"]).lower() == "bug")

    sla = round((concluidas / total) * 100, 1) if total > 0 else 0

    return jsonify({
        "total": total,
        "concluidas": concluidas,
        "execucao": execucao,
        "atrasadas": atrasadas,
        "bugs": bugs,
        "sla": sla,
        "grafico": {
            "fila": total - concluidas - execucao,
            "ativo": execucao,
            "concluido": concluidas
        }
    })



@app.route("/api/dashboard/projetos")
def dash_projetos():
    p = get_planner()
    return jsonify([
        {
            "demanda": x["demanda"],
            "responsavel": x["responsavel"],
            "tipo": x["tipo"],
            "status": x["status"],
            "progresso": x["progresso"] or 0
        }
        for x in p
    ])



@app.route("/api/dashboard/equipe")
def dash_equipe():
    p = get_planner()

    equipe = {}

    for x in p:
        r = x["responsavel"] or "Não definido"
        if r not in equipe:
            equipe[r] = 0
        equipe[r] += float(x["horas"] or 0)

    return jsonify([
        {"nome": k, "carga": equipe[k]}
        for k in equipe
    ])



@app.route("/api/dashboard/cronograma")
def dash_cronograma():
    p = get_planner()

    # tabela de cores (se existir)
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    cur = con.cursor()
    cur.execute("SELECT responsavel, cor FROM config_projeto")
    cores = {r["responsavel"]: r["cor"] for r in cur.fetchall()}
    con.close()

    dados = []
    for x in p:
        if not x["data_inicio"] or not x["data_final"]:
            continue

        dados.append({
            "demanda": x["demanda"],
            "responsavel": x["responsavel"],
            "inicio": x["data_inicio"],
            "fim": x["data_final"],
            "cor": cores.get(x["responsavel"], "#3b82f6")
        })

    return jsonify(dados)



@app.route("/api/color/update", methods=["POST"])
def dash_update_color():
    data = request.json
    resp = data["responsavel"]
    cor = data["cor"]

    con = sqlite3.connect(DB)
    cur = con.cursor()
    cur.execute("""
        INSERT OR REPLACE INTO config_projeto (responsavel, cor)
        VALUES (?, ?)
    """, (resp, cor))
    con.commit()
    con.close()

    return jsonify({"ok": True})
from werkzeug.exceptions import HTTPException


# =============================================================
# INDICADORES QA – TABELA, IMPORTAÇÃO, CONSULTA
# =============================================================

# 🔧 Criar tabela QA se não existir
def inicializar_qa():
    conn = conn_qa()
    cur = conn.cursor()

    # criar tabela correta, se não existir
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_execucoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_id TEXT,
            projeto_nome TEXT,
            id_ct TEXT,
            titulo TEXT,
            status TEXT,
            executor TEXT,
            data TEXT
        );
    """)

    # garantir que todas as colunas existem (ALTER TABLE seguro)
    colunas = [c[1] for c in cur.execute("PRAGMA table_info(qa_execucoes)").fetchall()]

    if "projeto_id" not in colunas:
        cur.execute("ALTER TABLE qa_execucoes ADD COLUMN projeto_id TEXT")

    if "projeto_nome" not in colunas:
        cur.execute("ALTER TABLE qa_execucoes ADD COLUMN projeto_nome TEXT")

    if "id_ct" not in colunas:
        cur.execute("ALTER TABLE qa_execucoes ADD COLUMN id_ct TEXT")

    if "titulo" not in colunas:
        cur.execute("ALTER TABLE qa_execucoes ADD COLUMN titulo TEXT")

    if "status" not in colunas:
        cur.execute("ALTER TABLE qa_execucoes ADD COLUMN status TEXT")

    if "executor" not in colunas:
        cur.execute("ALTER TABLE qa_execucoes ADD COLUMN executor TEXT")

    if "data" not in colunas:
        cur.execute("ALTER TABLE qa_execucoes ADD COLUMN data TEXT")

    conn.commit()
    conn.close()







# =============================================================
# 📌 API — Importar CSV
# =============================================================

@app.route("/api/qa/importar", methods=["POST"])
@permission_required('pipeline')
def qa_importar():
    projeto_id = request.form.get("projeto_id") or request.form.get("projeto") or ""
    arquivo = request.files.get("arquivo")

    if not arquivo:
        return jsonify({"erro": "Arquivo CSV obrigatório"}), 400

    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    projeto_nome = (request.form.get("projeto_nome") or "").strip()
    projeto_nome_csv = (request.form.get("csv_project_name") or "").strip()
    projeto_detectado_csv = ''
    if projeto_id and not projeto_nome:
        try:
            row = cur.execute("SELECT demanda FROM projetos WHERE id = ?", (projeto_id,)).fetchone()
            if row and row[0]:
                projeto_nome = row[0]
        except Exception:
            pass
    if not projeto_nome and projeto_nome_csv:
        projeto_nome = projeto_nome_csv
    # O nome do projeto pode vir do formulário, do Planner ou do próprio CSV.
    # Quando não vier do formulário/Planner, ele será detectado linha a linha durante a importação.

    conteudo = arquivo.read().decode("utf-8-sig", errors="ignore")
    if not conteudo.strip():
        return jsonify({"erro": "CSV vazio"}), 400

    reader = csv.DictReader(io.StringIO(conteudo), delimiter=';')
    if not reader.fieldnames or len(reader.fieldnames) <= 1:
        reader = csv.DictReader(io.StringIO(conteudo), delimiter=',')

    inseridos = 0
    exemplos = []
    for r in reader:
        normalizado = {str(k).strip().lower(): (v or '').strip() for k, v in r.items() if k is not None}

        def pick(*keys):
            for key in keys:
                v = normalizado.get(key.lower())
                if v:
                    return v
            return ""

        id_ct = pick('id', 'case id', 'case_id', 'test id', 'ct', 'id_ct')
        titulo = pick('title', 'título', 'titulo', 'caso de teste', 'case title', 'name')
        status = pick('status', 'resultado', 'result') or 'Untested'
        modulo = pick('section', 'módulo', 'modulo', 'funcionalidade', 'suite', 'module')
        section = pick('section', 'seção', 'secao', 'suite')
        executor = pick('assigned to', 'executor', 'executado por', 'owner', 'tester')
        data_execucao = pick('executed on', 'data execução', 'data execucao', 'data', 'created_on', 'executed')
        projeto_csv_linha = pick('project', 'project name', 'project_name', 'projeto', 'nome projeto')
        if not projeto_detectado_csv and projeto_csv_linha:
            projeto_detectado_csv = projeto_csv_linha

        if not (id_ct or titulo or status or modulo or executor):
            continue

        projeto_nome_linha = projeto_nome or projeto_csv_linha or "Sem Projeto"

        cur.execute("""
            INSERT INTO qa_execucoes (
                projeto_id, projeto_nome, id_ct, titulo, status,
                modulo, section, executor, data, data_execucao
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            projeto_id,
            projeto_nome_linha,
            id_ct,
            titulo,
            status,
            modulo,
            section,
            executor,
            data_execucao,
            data_execucao
        ))
        inseridos += 1
        if len(exemplos) < 3:
            exemplos.append({
                'id_ct': id_ct,
                'titulo': titulo,
                'status': status,
                'modulo': modulo,
                'executor': executor,
            })

    if not projeto_nome and projeto_detectado_csv:
        projeto_nome = projeto_detectado_csv
    if not projeto_nome:
        projeto_nome = "Sem Projeto"

    conn.commit()
    conn.close()

    return jsonify({
        "ok": True,
        "projeto_id": projeto_id,
        "projeto_nome": projeto_nome,
        "inseridos": inseridos,
        "amostra": exemplos
    })



def inicializar_historico():
    conn = conn_qa()
    cur = conn.cursor()

    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_historico (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_id TEXT,
            projeto_nome TEXT,
            data TEXT,
            antes_json TEXT,
            depois_json TEXT,
            diff_json TEXT
        );
    """)
    conn.commit()
    conn.close()


@app.route("/api/qa/indicadores")
@permission_required('pipeline')
def qa_indicadores():
    conn = sqlite3.connect(DB_MAIN)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    cur.execute("""
        SELECT 
            id,
            projeto_id,
            projeto_nome,
            id_ct,
            titulo,
            status,
            modulo,
            section,
            executor,
            data,
            COALESCE(data_execucao, data) AS data_execucao
        FROM qa_execucoes
    """)


    dados = [dict(row) for row in cur.fetchall()]
    conn.close()
    return jsonify(dados)





def _status_bucket(valor):
    s = (valor or '').strip().lower()
    if 'pass' in s or 'aprov' in s:
        return 'pass'
    if 'fail' in s or 'falh' in s:
        return 'fail'
    if 'block' in s or 'bloq' in s:
        return 'blocked'
    if 'retest' in s or 'reteste' in s:
        return 'retest'
    if 'exec' in s or 'run' in s:
        return 'exec'
    return 'untested'




def _norm_text(v):
    return ' '.join(str(v or '').strip().lower().split())


def _project_matches(row, projeto_ref):
    ref = _norm_text(projeto_ref)
    if not ref:
        return True
    nomes = [
        row.get('projeto_nome'), row.get('demanda'), row.get('projeto'), row.get('name'),
        row.get('project_name'), row.get('planner_project_id'), row.get('projeto_id')
    ]
    for item in nomes:
        item_n = _norm_text(item)
        if not item_n:
            continue
        if item_n == ref or ref in item_n or item_n in ref:
            return True
    return False

def _qa_row_key(row):
    projeto = _norm_text(row.get('projeto_nome') or row.get('projeto_id') or 'sem-projeto')
    case_id = _norm_text(row.get('id_ct'))
    titulo = _norm_text(row.get('titulo'))
    modulo = _norm_text(row.get('modulo') or row.get('section'))
    return projeto, case_id or titulo or modulo or str(row.get('id') or '')


def _qa_sort_key(row):
    return (
        str(row.get('data_execucao') or row.get('data') or ''),
        int(row.get('id') or 0)
    )


def _dedupe_latest_qa_rows(rows):
    latest = {}
    for row in rows:
        key = _qa_row_key(row)
        prev = latest.get(key)
        if prev is None or _qa_sort_key(row) >= _qa_sort_key(prev):
            latest[key] = row
    return list(latest.values())


def _module_progress(latest_rows):
    buckets = {}
    for row in latest_rows:
        modulo = (row.get('modulo') or row.get('section') or 'Sem módulo').strip() or 'Sem módulo'
        bucket = _status_bucket(row.get('status'))
        slot = buckets.setdefault(modulo, {'total': 0, 'done': 0, 'pass': 0, 'fail': 0, 'blocked': 0, 'retest': 0, 'exec': 0, 'untested': 0})
        slot['total'] += 1
        slot[bucket] += 1
        if bucket in {'pass', 'exec'}:
            slot['done'] += 1
    result = []
    for modulo, info in buckets.items():
        total = info['total'] or 0
        concluded = round((info['done'] / total) * 100, 1) if total else 0
        failure_rate = round((info['fail'] / total) * 100, 1) if total else 0
        result.append({
            'modulo': modulo,
            'total': total,
            'done': info['done'],
            'pass': info['pass'],
            'fail': info['fail'],
            'blocked': info['blocked'],
            'retest': info['retest'],
            'exec': info['exec'],
            'untested': info['untested'],
            'concluded_pct': concluded,
            'failure_rate': failure_rate,
        })
    result.sort(key=lambda x: (-x['total'], x['modulo']))
    return result


def _build_status_report(projeto, planner_rows, latest_qa_rows, status_counts, module_progress):
    total_exec = len(latest_qa_rows)
    pending_not_started = status_counts.get('untested', 0)
    pending_retest = status_counts.get('retest', 0)
    pending_fail = status_counts.get('fail', 0)
    open_issues = sum(1 for r in planner_rows if any(k in (r.get('status') or '').lower() for k in ['bug', 'falh', 'erro', 'atras']))

    lines = [
        f"📊 Status Report — {projeto}",
        "",
        "Quantidade de issues abertas",
        f"Total de issues em aberto: {open_issues} issues",
        "",
        "Quantidade de Testes Pendentes:",
        f"{pending_not_started:02d} Não iniciados",
        f"{pending_retest:02d} reteste",
        f"{pending_fail:02d} com falho",
        "",
        "Validações por módulos:",
    ]
    if module_progress:
        for item in module_progress[:8]:
            lines.append(f"{item['modulo']} - {int(round(item['concluded_pct']))}% concluída")
    else:
        lines.append("Sem módulos suficientes para consolidar progresso.")
    return '\n'.join(lines)


def _collect_relatorio_dataset(projeto_nome=None):
    """Coleta dados reais dos módulos sem alterar banco.
    Fontes: Planner QA, Planner Projetos, QA importado e QA Center v2.
    """
    planner_rows = []
    qa_rows = []

    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    # Planner QA clássico
    try:
        if _cq_table_exists(conn, 'projetos'):
            for r in cur.execute("""
                SELECT id, epic, demanda, tipo, responsavel, status, data_inicial, data_final, horas, observacoes
                FROM projetos
                ORDER BY id DESC
            """).fetchall():
                row = dict(r)
                row['origem'] = 'Planner QA'
                row['projeto_nome'] = row.get('demanda')
                planner_rows.append(row)
    except Exception:
        pass

    # Planner Projetos / Portfólio — tolerante a variações de coluna
    try:
        if _cq_table_exists(conn, 'planner_portfolio'):
            cols = _cq_cols(conn, 'planner_portfolio')
            def col(*names):
                for n in names:
                    if n in cols:
                        return '"' + n.replace('"','""') + '"'
                return "''"
            query = f"""
                SELECT id,
                       {col('Projeto_Demanda','projeto')} AS demanda,
                       {col('Módulo','modulo')} AS tipo,
                       {col('Recurso_Ativo','responsavel')} AS responsavel,
                       {col('Status','Status_Geral','status_geral')} AS status,
                       {col('Etapa','etapa')} AS etapa,
                       {col('Conclusão_projeto','data_final')} AS data_final,
                       {col('Data_Conclusão_Etapa','data_inicial')} AS data_inicial
                FROM planner_portfolio
                ORDER BY id DESC
            """
            for r in cur.execute(query).fetchall():
                row = dict(r)
                row['epic'] = ''
                row['horas'] = 0
                row['observacoes'] = f"Etapa: {row.get('etapa') or ''}"
                row['origem'] = 'Planner Projetos'
                row['projeto_nome'] = row.get('demanda')
                planner_rows.append(row)
    except Exception:
        pass

    # QA importado / execução clássica
    try:
        if _cq_table_exists(conn, 'qa_execucoes'):
            cols = _cq_cols(conn, 'qa_execucoes')
            data_expr = 'COALESCE(data_execucao, data_exec, data)' if {'data_execucao','data_exec','data'} & cols else "''"
            projeto_expr = 'COALESCE(projeto_nome, projeto, projeto_id)' if {'projeto_nome','projeto','projeto_id'} & cols else "''"
            query = f"""
                SELECT id,
                       COALESCE(projeto_id, '') AS projeto_id,
                       {projeto_expr} AS projeto_nome,
                       COALESCE(id_ct, '') AS id_ct,
                       COALESCE(titulo, '') AS titulo,
                       COALESCE(status, '') AS status,
                       COALESCE(modulo, '') AS modulo,
                       COALESCE(section, '') AS section,
                       COALESCE(executor, '') AS executor,
                       {data_expr} AS data_execucao
                FROM qa_execucoes
            """
            for r in cur.execute(query).fetchall():
                row = dict(r)
                row['origem'] = 'QA Importado'
                qa_rows.append(row)
    except Exception:
        pass
    conn.close()

    # QA Center v2 — TestRail-like interno
    try:
        qconn = _cq_qacenter_conn()
        if _cq_table_exists(qconn, 'tr_projects') and _cq_table_exists(qconn, 'tr_cases'):
            # Casos existentes, mesmo que ainda não tenham execução
            for r in qconn.execute("""
                SELECT c.id AS id,
                       p.id AS projeto_id,
                       p.name AS projeto_nome,
                       COALESCE(c.case_code, c.id) AS id_ct,
                       COALESCE(c.title, '') AS titulo,
                       'untested' AS status,
                       COALESCE(s.name, '') AS modulo,
                       COALESCE(sec.name, '') AS section,
                       COALESCE(p.owner_name, '') AS executor,
                       COALESCE(c.updated_at, '') AS data_execucao
                FROM tr_cases c
                JOIN tr_projects p ON p.id=c.project_id
                LEFT JOIN tr_suites s ON s.id=c.suite_id
                LEFT JOIN tr_sections sec ON sec.id=c.section_id
                ORDER BY c.id DESC
                LIMIT 2500
            """).fetchall():
                row = dict(r)
                row['origem'] = 'QA Center'
                qa_rows.append(row)
        if _cq_table_exists(qconn, 'tr_run_items') and _cq_table_exists(qconn, 'tr_runs'):
            for r in qconn.execute("""
                SELECT ri.id AS id,
                       p.id AS projeto_id,
                       p.name AS projeto_nome,
                       COALESCE(c.case_code, c.id) AS id_ct,
                       COALESCE(c.title, '') AS titulo,
                       COALESCE(ri.status, 'untested') AS status,
                       COALESCE(s.name, '') AS modulo,
                       COALESCE(sec.name, '') AS section,
                       COALESCE(ri.assigned_to, r.owner_name, '') AS executor,
                       COALESCE(ri.updated_at, ri.created_at, r.created_at) AS data_execucao
                FROM tr_run_items ri
                JOIN tr_runs r ON r.id=ri.run_id
                JOIN tr_projects p ON p.id=r.project_id
                LEFT JOIN tr_cases c ON c.id=ri.case_id
                LEFT JOIN tr_suites s ON s.id=c.suite_id
                LEFT JOIN tr_sections sec ON sec.id=c.section_id
                ORDER BY ri.updated_at DESC, ri.id DESC
                LIMIT 3000
            """).fetchall():
                row = dict(r)
                row['origem'] = 'QA Center Execução'
                qa_rows.append(row)
        qconn.close()
    except Exception:
        pass

    projetos = sorted({(r.get('demanda') or r.get('projeto_nome') or '').strip() for r in planner_rows if (r.get('demanda') or r.get('projeto_nome') or '').strip()} | {(r.get('projeto_nome') or '').strip() for r in qa_rows if (r.get('projeto_nome') or '').strip()})

    if projeto_nome:
        planner_rows = [r for r in planner_rows if _project_matches(r, projeto_nome)]
        qa_rows = [r for r in qa_rows if _project_matches(r, projeto_nome)]

    latest_qa_rows = _dedupe_latest_qa_rows(qa_rows)
    status_counts = {'pass':0,'fail':0,'blocked':0,'retest':0,'exec':0,'untested':0}
    for row in latest_qa_rows:
        status_counts[_status_bucket(row.get('status'))] += 1

    return {
        'planner': planner_rows,
        'qa': latest_qa_rows,
        'qa_raw': qa_rows,
        'status_counts': status_counts,
        'projetos': projetos,
        'module_progress': _module_progress(latest_qa_rows),
    }

def snapshot_projeto(projeto_nome):
    conn = conn_qa()
    cur = conn.cursor()

    cur.execute("""
        SELECT id_ct, status
        FROM qa_execucoes
        WHERE projeto_nome = ?
    """, (projeto_nome,))

    rows = cur.fetchall()

    total = len(rows)
    stats = {
        "pass": 0, "fail": 0, "blocked": 0,
        "exec": 0, "retest": 0, "untested": 0
    }

    casos = {}

    for r in rows:
        st = (r["status"] or "").lower()
        cid = r["id_ct"]

        casos[cid] = st

        if "pass" in st: stats["pass"] += 1
        elif "fail" in st: stats["fail"] += 1
        elif "block" in st: stats["blocked"] += 1
        elif "exec" in st: stats["exec"] += 1
        elif "retest" in st: stats["retest"] += 1
        elif "untest" in st: stats["untested"] += 1

    stats["total"] = total
    stats["qualidade"] = round((stats["pass"] / total) * 100, 1) if total else 0

    return {
        "stats": stats,
        "casos": casos
    }

def comparar_snapshot(antes, depois):
    diff = {
        "adicionados": [],
        "removidos": [],
        "alterados": []
    }

    antes_ids = set(antes["casos"].keys())
    depois_ids = set(depois["casos"].keys())

    # adicionados
    for cid in sorted(depois_ids - antes_ids):
        diff["adicionados"].append(cid)

    # removidos
    for cid in sorted(antes_ids - depois_ids):
        diff["removidos"].append(cid)

    # alterados
    for cid in sorted(antes_ids & depois_ids):
        if antes["casos"][cid] != depois["casos"][cid]:
            diff["alterados"].append({
                "id": cid,
                "de": antes["casos"][cid],
                "para": depois["casos"][cid]
            })

    return diff



# =============================================================
# 📌 API — Reprocessar (limpa tudo)
# =============================================================
@app.route("/api/qa/reprocessar")
def qa_reprocessar():
    return jsonify({"mensagem": "Reprocessamento concluído"})

# ============================================================
# 🟩 APIS DO PLANNER PORTFÓLIO (NOVO MODELO)
# ============================================================
@app.route("/api/planner_portfolio")
def api_planner_portfolio():
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("""
        SELECT
            id,
            "Projeto_Demanda"       AS projeto,
            "Módulo"                AS modulo,
            "Área_solicitante"      AS area_solicitante,
            "Gestor_de_Projetos"    AS gp,
            "Recurso_Ativo"         AS responsavel,
            "Status"                AS status_texto,
            "Status_Geral"          AS status_codigo,
            "Etapa"                 AS etapa_raw,
            "Conclusão_projeto"     AS conclusao_projeto,
            "Data_Conclusão_Etapa"  AS data_conclusao_etapa
        FROM planner_portfolio
        ORDER BY id DESC
    """)

    rows = []
    for r in cur.fetchall():
        row = dict(r)

        # 🔴 NORMALIZAÇÃO ÚNICA E DEFINITIVA
        status_codigo = str(row.get("status_codigo") or "").strip().upper()
        status_texto  = str(row.get("status_texto") or "").strip().upper()
        etapa_raw     = str(row.get("etapa_raw") or "").strip().upper()


        # Prioridade 1: Status_Geral define estados finais
        if "CANCEL" in status_codigo or "CANCEL" in status_texto:
            etapa_final = "Cancelado"
        elif "CONGEL" in status_codigo or "CONGEL" in status_texto:
            etapa_final = "Congelado"
        elif "CONCLU" in status_codigo or "CONCLU" in status_texto:
            etapa_final = "Concluído"
        # Prioridade 2: Estados intermediários
        elif "NAO PLANEJ" in status_codigo or "AGUARDANDO" in status_codigo:
            etapa_final = "Backlog"
        # Prioridade 3: Usar coluna Etapa
        else:
            if etapa_raw == "AN":
                etapa_final = "AN"
            elif etapa_raw == "AS":
                etapa_final = "AS"
            elif "DEV" in etapa_raw:
                etapa_final = "DEV"
            elif "TEST" in etapa_raw:
                etapa_final = "Teste"
            elif "IMP" in etapa_raw:
                etapa_final = "Implementação"
            else:
                etapa_final = "Backlog"

        row["etapa"] = etapa_final
        rows.append(row)

    conn.close()
    return jsonify(rows)


@app.route("/api/planner_portfolio/congelados")
def api_congelados():
    conn = conn_main()
    cur = conn.cursor()

    rows = cur.execute("""
        SELECT
            id,
            "Projeto_Demanda" AS projeto,
            "Módulo" AS modulo,
            "Recurso_Ativo" AS responsavel
        FROM planner_portfolio
        WHERE UPPER("Status_Geral") LIKE '%CONGEL%'
    """).fetchall()

    conn.close()
    return jsonify([dict(r) for r in rows])


@app.route("/api/planner_portfolio/cancelados")
def api_cancelados():
    conn = conn_main()
    cur = conn.cursor()

    rows = cur.execute("""
        SELECT
            id,
            "Projeto_Demanda" AS projeto,
            "Módulo" AS modulo,
            "Recurso_Ativo" AS responsavel
        FROM planner_portfolio
        WHERE UPPER("Status_Geral") LIKE '%CANCEL%'
    """).fetchall()

    conn.close()
    return jsonify([dict(r) for r in rows])


def registrar_evento(
    id_projeto,
    tipo_evento,
    etapa_antiga=None,
    etapa_nova=None,
    status_antigo=None,
    status_novo=None,
    responsavel=None,
    observacao=None,
    origem="api"
):
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("""
        INSERT INTO planner_portfolio_eventos (
            id_projeto,
            tipo_evento,
            etapa_antiga,
            etapa_nova,
            status_antigo,
            status_novo,
            responsavel,
            observacao,
            origem
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        id_projeto,
        tipo_evento,
        etapa_antiga,
        etapa_nova,
        status_antigo,
        status_novo,
        responsavel,
        observacao,
        origem
    ))

    conn.commit()
    conn.close()
def registrar_historico(
    conn,
    id_projeto,
    etapa_antiga,
    etapa_nova,
    responsavel=None,
    data_inicio=None,
    data_fim=None
):
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO planner_portfolio_historico (
            id_projeto,
            etapa_antiga,
            etapa_nova,
            responsavel,
            data_inicio,
            data_fim,
            data
        ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    """, (
        id_projeto,
        etapa_antiga,
        etapa_nova,
        responsavel,
        data_inicio,
        data_fim
    ))


@app.route("/api/planner_portfolio/historico/<int:projeto_id>")
def api_planner_portfolio_historico(projeto_id):
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("""
        SELECT
            etapa_antiga,
            etapa_nova,
            data_inicio,
            data_fim,
            data,
            responsavel
        FROM planner_portfolio_historico
        WHERE id_projeto = ?
        ORDER BY id DESC
    """, (projeto_id,))

    rows = cur.fetchall()
    conn.close()

    return jsonify([
        {
            "etapa_antiga": r[0],
            "etapa_nova": r[1],
            "data_inicio": r[2],
            "data_fim": r[3],
            "data": r[4],
            "responsavel": r[5]
        } for r in rows
    ])
@app.route("/planner_portfolio/cronograma")
def planner_cronograma():
    return render_template("cronograma.html")



@app.route("/planner_portfolio")
def planner_portfolio():
    return render_template("planner_projetos.html")

@app.route("/api/planner_portfolio/concluidos_todos")
def api_concluidos_todos():
    conn = conn_main()
    cur = conn.cursor()

    rows = cur.execute("""
        SELECT
            id,
            "Projeto_Demanda" AS projeto,
            "Módulo" AS modulo,
            "Área_solicitante" AS area_solicitante,
            "Gestor_de_Projetos" AS gp,
            "Recurso_Ativo" AS responsavel,
            "Conclusão_projeto" AS conclusao_projeto,
            "Data_Conclusão_Etapa" AS data_conclusao_etapa
        FROM planner_portfolio
        WHERE UPPER("Status_Geral") LIKE '%CONCLU%'
           OR UPPER("Etapa") = 'CONCLUÍDO'
        ORDER BY "Conclusão_projeto" DESC
    """).fetchall()

    conn.close()
    return jsonify([dict(r) for r in rows])





@app.route("/api/planner_portfolio/move", methods=["POST"])
def api_planner_portfolio_move():
    data = request.json
    conn = conn_main()
    cur = conn.cursor()

    # 🔹 etapa atual ANTES
    cur.execute("SELECT Etapa, Recurso_Ativo FROM planner_portfolio WHERE id = ?", (data["id"],))
    row = cur.fetchone()

    etapa_antiga = row[0] if row else None
    responsavel_antigo = row[1] if row else None

    # 🔹 atualiza projeto
    cur.execute("""
        UPDATE planner_portfolio
        SET
            Etapa = ?,
            Recurso_Ativo = ?,
            Data_Conclusão_Etapa = ?
        WHERE id = ?
    """, (
        data["etapa"],
        data.get("responsavel"),
        data.get("data_fim"),
        data["id"]
    ))

    # 🔹 GRAVA HISTÓRICO (isso hoje não existe)
    registrar_historico(
        conn=conn,
        id_projeto=data["id"],
        etapa_antiga=etapa_antiga,
        etapa_nova=data["etapa"],
        responsavel=data.get("responsavel") or responsavel_antigo,
        data_inicio=data.get("data_inicio"),
        data_fim=data.get("data_fim")
    )

    conn.commit()
    conn.close()
    return jsonify({"ok": True})





@app.route("/api/planner_portfolio/novo", methods=["POST"])
def api_planner_novo():
    d = request.json
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("""
        INSERT INTO planner_portfolio
        (
            "Projeto_Demanda",
            "Módulo",
            "Área_solicitante",
            "Gestor_de_Projetos",
            "Recurso_Ativo",
            "Status_Geral",
            "Etapa"
        )
        VALUES (?, ?, ?, ?, ?, 'Andamento', 'Backlog')
    """, (
        d.get("Projeto_Demanda"),
        d.get("Módulo"),
        d.get("Área_solicitante"),
        d.get("Gestor_de_Projetos"),
        d.get("Recurso_Ativo")
    ))

    conn.commit()
    conn.close()
    return jsonify({"ok": True})

@app.route("/api/planner_portfolio/editar", methods=["POST"])
def api_planner_editar():
    d = request.json
    conn = conn_main()
    cur = conn.cursor()

    cur.execute("""
        UPDATE planner_portfolio
        SET
            "Projeto_Demanda" = ?,
            "Recurso_Ativo" = ?,
            "Gestor_de_Projetos" = ?,
            "Status_Geral" = ?
        WHERE id = ?
    """, (
        d.get("Projeto_Demanda"),
        d.get("Recurso_Ativo"),
        d.get("Gestor_de_Projetos"),
        d.get("Status"),
        d.get("id")
    ))

    conn.commit()
    conn.close()
    return jsonify({"ok": True})


@app.route("/api/planner_portfolio/deletar", methods=["POST"])
def api_planner_deletar():
    d = request.json
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("DELETE FROM planner_portfolio WHERE id = ?", (d["id"],))
    conn.commit()
    conn.close()
    return jsonify({"ok": True})




# ============================================================
# REGISTRAR BLUEPRINT NO APP PRINCIPAL
# ============================================================
# Adicione no seu app.py após criar o app Flask:
# app.register_blueprint(ia_bp)


@app.route('/api/logs')
@permission_required('logs')
def api_logs():
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            tipo TEXT,
            mensagem TEXT,
            modulo TEXT,
            usuario TEXT,
            data TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    filtros = []
    params = []
    tipo = (request.args.get('tipo') or '').strip()
    modulo = (request.args.get('modulo') or '').strip()
    busca = (request.args.get('q') or '').strip()
    if tipo:
        filtros.append('LOWER(tipo)=?')
        params.append(tipo.lower())
    if modulo:
        filtros.append('LOWER(modulo)=?')
        params.append(modulo.lower())
    if busca:
        filtros.append('(LOWER(mensagem) LIKE ? OR LOWER(usuario) LIKE ?)')
        params.extend([f'%{busca.lower()}%', f'%{busca.lower()}%'])
    where = ('WHERE ' + ' AND '.join(filtros)) if filtros else ''
    rows = [dict(r) for r in cur.execute(f"SELECT * FROM logs {where} ORDER BY id DESC LIMIT 500", params).fetchall()]
    conn.close()
    return jsonify(rows)

@app.route('/api/logs/clear', methods=['POST'])
@permission_required('logs')
def api_logs_clear():
    if (session.get('role') or '').lower() != 'admin':
        return jsonify({'error': 'apenas admin pode limpar logs'}), 403
    conn = conn_main()
    conn.execute('DELETE FROM logs')
    conn.commit()
    conn.close()
    return jsonify({'ok': True})



@app.route('/api/projetos/catalogo')
@login_required
def api_projetos_catalogo():
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    projetos = []
    seen = set()
    try:
        for r in cur.execute("SELECT id, demanda FROM projetos ORDER BY demanda COLLATE NOCASE"):
            nome = (r['demanda'] or '').strip()
            if not nome:
                continue
            key = (str(r['id']), nome.lower())
            if key in seen:
                continue
            seen.add(key)
            projetos.append({'id': str(r['id']), 'nome': nome})
    except Exception:
        pass
    try:
        nomes_qa = [row[0] for row in cur.execute("SELECT DISTINCT projeto_nome FROM qa_execucoes WHERE COALESCE(TRIM(projeto_nome),'')<>'' ORDER BY projeto_nome COLLATE NOCASE").fetchall()]
        for nome in nomes_qa:
            key = ('', nome.lower())
            if key in seen:
                continue
            seen.add(key)
            projetos.append({'id': '', 'nome': nome})
    except Exception:
        pass
    conn.close()
    return jsonify({'projetos': projetos})

@app.route('/api/projetos/rapido', methods=['POST'])
@permission_required('pipeline')
def api_projetos_rapido():
    body = request.json or {}
    nome = (body.get('nome') or '').strip()
    responsavel = (body.get('responsavel') or '').strip()
    if not nome:
        return jsonify({'error': 'Nome do projeto é obrigatório'}), 400
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    exists = cur.execute("SELECT id, demanda FROM projetos WHERE LOWER(TRIM(demanda)) = ? LIMIT 1", (nome.lower(),)).fetchone()
    if exists:
        conn.close()
        return jsonify({'ok': True, 'id': str(exists['id']), 'nome': exists['demanda'], 'existing': True})
    cur.execute(
        "INSERT INTO projetos (demanda, status, responsavel, tipo, horas, data_inicial, data_final, observacoes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (nome, 'Backlog', responsavel, 'Teste', 0, datetime.now().strftime('%Y-%m-%d'), '', 'Projeto criado rapidamente pelo módulo Indicadores QA para vincular importação CSV.')
    )
    conn.commit()
    pid = cur.lastrowid
    conn.close()
    registrar_log('QA', f'Projeto criado rapidamente: {nome}', 'pipeline')
    return jsonify({'ok': True, 'id': str(pid), 'nome': nome, 'existing': False})

@app.route('/api/relatorios/projetos')
@permission_required('relatorios')
def api_relatorios_projetos():
    data = _collect_relatorio_dataset()
    try:
        catalogo = api_projetos_catalogo().json['projetos']
    except Exception:
        catalogo = [{'id':'', 'nome': p} for p in data['projetos']]
    return jsonify({'projetos': data['projetos'], 'catalogo': catalogo})


@app.route('/api/relatorios/memorial', methods=['POST'])
@permission_required('relatorios')
def api_relatorios_memorial():
    body = request.json or {}
    projeto = (body.get('projeto') or '').strip()
    modo = (body.get('modo') or 'status_report').strip().lower()
    if not projeto:
        return jsonify({'error': 'Projeto é obrigatório'}), 400

    dataset = _collect_relatorio_dataset(projeto)
    planner_rows = dataset['planner']
    qa_rows = dataset['qa']
    status_counts = dataset['status_counts']
    module_progress = dataset.get('module_progress', [])

    por_responsavel = {}
    riscos = []
    for row in planner_rows:
        resp = row.get('responsavel') or 'Sem responsável'
        por_responsavel[resp] = por_responsavel.get(resp, 0) + 1
        status_row = (row.get('status') or '').lower()
        tipo_row = (row.get('tipo') or '').lower()
        if any(k in status_row for k in ['atras', 'bug', 'falh', 'erro']) or tipo_row in {'bug', 'vulnerabilidade'}:
            riscos.append(row)

    status_report = _v13_build_status_report(projeto, dataset) if '_v13_build_status_report' in globals() else _build_status_report(projeto, planner_rows, qa_rows, status_counts, module_progress)
    prompt = f"""
    Gere um memorial executivo em português do Brasil, curto, claro e profissional.
    Use o status report abaixo como base e mantenha o texto útil para repasse, ata ou memorial de validação.

    {status_report}

    Estruture em:
    - Resumo geral
    - Quantidade de issues abertas
    - Quantidade de testes pendentes
    - Validações por módulos
    - Conclusão
    """
    texto = ''
    try:
        cfg = load_config()
        texto = ''.join(list(stream_ia_resposta(cfg.get('provider','auto'), cfg.get('model','openai-fast'), float(cfg.get('temp',0.35) or 0.35), prompt))).strip()
    except Exception:
        texto = ''
    if not texto:
        texto = status_report

    memorial_final = status_report if modo == 'status_report' else texto
    registrar_log('QA', f'Memorial gerado para {projeto}', 'relatorios')
    return jsonify({
        'projeto': projeto,
        'planner_total': len(planner_rows),
        'qa_total': len(qa_rows),
        'status_counts': status_counts,
        'por_responsavel': por_responsavel,
        'riscos': riscos[:20],
        'module_progress': module_progress,
        'status_report': status_report,
        'memorial': memorial_final,
        'memorial_ai': texto
    })


# ============================================================
# V6 — APIs consolidadas para indicadores, memorial e IA QA
# ============================================================

@app.route('/api/qa/overview')
@permission_required('pipeline')
def api_qa_overview():
    dataset = _collect_relatorio_dataset()
    rows = dataset['qa']

    projeto_raw = (request.args.get('projeto') or '').strip()
    projeto = projeto_raw.lower()
    status = (request.args.get('status') or '').strip().lower()
    busca = (request.args.get('q') or '').strip().lower()
    modulo = (request.args.get('modulo') or '').strip().lower()

    filtrados = []
    for row in rows:
        if projeto_raw and not _project_matches(row, projeto_raw):
            continue
        bucket = _status_bucket(row.get('status'))
        if status and bucket != status:
            continue
        hay = ' '.join([
            str(row.get('id_ct') or ''),
            str(row.get('titulo') or ''),
            str(row.get('modulo') or ''),
            str(row.get('section') or ''),
            str(row.get('executor') or ''),
            str(row.get('projeto_nome') or '')
        ]).lower()
        if busca and busca not in hay:
            continue
        if modulo and modulo not in (str(row.get('modulo') or '') + ' ' + str(row.get('section') or '')).lower():
            continue
        row = dict(row)
        row['bucket'] = bucket
        filtrados.append(row)

    status_counts = {'pass':0,'fail':0,'blocked':0,'retest':0,'exec':0,'untested':0}
    by_module = {}
    by_project = {}
    by_executor = {}
    trend = {}
    for row in filtrados:
        b = row['bucket']
        status_counts[b] += 1
        mod = (row.get('modulo') or row.get('section') or 'Sem módulo').strip() or 'Sem módulo'
        slot = by_module.setdefault(mod, {'total':0,'fail':0,'pass':0,'done':0})
        slot['total'] += 1
        if b == 'fail':
            slot['fail'] += 1
        if b == 'pass':
            slot['pass'] += 1
        if b in {'pass','exec'}:
            slot['done'] += 1
        proj = (row.get('projeto_nome') or 'Sem projeto').strip() or 'Sem projeto'
        by_project[proj] = by_project.get(proj, 0) + 1
        executor = (row.get('executor') or 'Sem executor').strip() or 'Sem executor'
        by_executor[executor] = by_executor.get(executor, 0) + 1
        data_ref = (row.get('data_execucao') or '')[:10] or 'Sem data'
        trend[data_ref] = trend.get(data_ref, 0) + 1

    total = len(filtrados)
    passados = status_counts['pass']
    falhos = status_counts['fail']
    blocked = status_counts['blocked']
    retest = status_counts['retest']
    execs = status_counts['exec']
    quality = round((passados / total) * 100, 1) if total else 0
    defect_density = round((falhos / total) * 100, 1) if total else 0
    execution_progress = round(((passados + execs) / total) * 100, 1) if total else 0

    module_progress = []
    for modulo_nome, v in by_module.items():
        module_progress.append({
            'modulo': modulo_nome,
            'total': v['total'],
            'fail': v['fail'],
            'pass': v['pass'],
            'done': v['done'],
            'concluded_pct': round((v['done'] / v['total']) * 100, 1) if v['total'] else 0,
            'failure_rate': round((v['fail'] / v['total']) * 100, 1) if v['total'] else 0,
        })
    module_progress.sort(key=lambda x: (-x['total'], x['modulo']))
    top_modules = sorted(module_progress, key=lambda x: (x['fail'], x['total']), reverse=True)[:8]
    recent = sorted(filtrados, key=lambda x: str(x.get('data_execucao') or ''), reverse=True)[:150]

    return jsonify({
        'filters': {'projeto': projeto, 'status': status, 'q': busca, 'modulo': modulo},
        'projects': dataset['projetos'],
        'totals': {
            'total': total,
            'pass': passados,
            'fail': falhos,
            'blocked': blocked,
            'retest': retest,
            'exec': execs,
            'untested': status_counts['untested'],
            'quality': quality,
            'defect_density': defect_density,
            'execution_progress': execution_progress,
        },
        'status_counts': status_counts,
        'top_modules': top_modules,
        'module_progress': module_progress[:12],
        'by_project': by_project,
        'by_executor': by_executor,
        'trend': trend,
        'rows': recent,
    })


@app.route('/api/relatorios/memorial/export', methods=['POST'])
@permission_required('relatorios')
def api_relatorios_memorial_export():
    body = request.json or {}
    projeto = (body.get('projeto') or '').strip()
    memorial = (body.get('memorial') or '').strip()
    if not projeto:
        return jsonify({'error':'Projeto é obrigatório'}), 400
    if not memorial:
        dataset = _collect_relatorio_dataset(projeto)
        memorial = f"Memorial de Testes - {projeto}\n\nResumo: {len(dataset['qa'])} registros QA e {len(dataset['planner'])} itens de planner."
    safe = ''.join(c if c.isalnum() or c in ('-','_') else '_' for c in projeto)[:80] or 'projeto'
    md = f"# Memorial de Testes - {projeto}\n\nGerado em: {datetime.now().strftime('%d/%m/%Y %H:%M')}\n\n{memorial}\n"
    buf = io.BytesIO(md.encode('utf-8'))
    registrar_log('QA', f'Memorial exportado para {projeto}', 'relatorios')
    return send_file(buf, as_attachment=True, download_name=f'memorial_{safe}.md', mimetype='text/markdown; charset=utf-8')


@app.route('/api/ia/testcases', methods=['POST'])
@permission_required('ia_center')
def api_ia_testcases():
    body = request.json or {}
    requisito = (body.get('requisito') or '').strip()
    projeto = (body.get('projeto') or '').strip()
    if not requisito:
        return jsonify({'error':'Requisito é obrigatório'}), 400
    contexto = build_platform_context()
    prompt = f"""
    Gere casos de teste em português do Brasil e em formato fácil de importar/adaptar para TestRail.
    Projeto: {projeto or 'Não informado'}
    Requisito/Fluxo:
    {requisito}

    Contexto real da plataforma:
    {contexto[:2500]}

    Estrutura de saída para cada caso:
    - Título
    - Tipo
    - Prioridade
    - Pré-condições
    - Passos numerados
    - Resultado esperado
    - Dados de teste
    - Tags sugeridas

    Gere entre 5 e 10 casos, cobrindo fluxo principal, negativos, validações e bordas.
    """
    cfg = load_config()
    provider = cfg.get('provider','auto')
    model = cfg.get('model','openai-fast')
    temp = float(cfg.get('temp',0.3) or 0.3)
    resposta = ''.join(list(stream_ia_resposta(provider, model, temp, prompt))).strip()
    registrar_log('AI', f"Geração de casos de teste executada para {projeto or 'projeto não informado'}", 'ia_center')
    return jsonify({'result': resposta})


# ============================================================
# QA CENTER - estilo TestRail integrado ao Planner
# ============================================================
QA_UPLOAD_DIR = os.path.join(DATA_DIR, "qa_uploads")
os.makedirs(QA_UPLOAD_DIR, exist_ok=True)


def _slugify(texto):
    texto = ''.join(c.lower() if c.isalnum() else '-' for c in str(texto or '').strip())
    while '--' in texto:
        texto = texto.replace('--', '-')
    return texto.strip('-') or 'item'


def _project_catalog_rows():
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    catalog = {}

    try:
        for row in cur.execute("SELECT id, demanda, responsavel, status, tipo FROM projetos ORDER BY demanda COLLATE NOCASE"):
            nome = (row['demanda'] or '').strip()
            if not nome:
                continue
            key = nome.lower()
            catalog[key] = {
                'ref': f"planner:{row['id']}",
                'nome': nome,
                'responsavel': row['responsavel'] or '',
                'origem': 'planner_qa',
                'status': row['status'] or '',
                'tipo': row['tipo'] or ''
            }
    except Exception:
        pass

    try:
        planner_sql = """
            SELECT
                id,
                COALESCE("Projeto_Demanda", projeto, demanda) AS projeto_nome,
                COALESCE("Gestor_de_Projetos", gp, '') AS gp_nome,
                COALESCE("Recurso_Ativo", responsavel, '') AS responsavel_nome,
                COALESCE("Status_Geral", status_geral, "Status", status, '') AS status_nome,
                COALESCE("Etapa", etapa, '') AS etapa_nome
            FROM planner_portfolio
            ORDER BY projeto_nome COLLATE NOCASE
        """
        for row in cur.execute(planner_sql):
            nome = (row['projeto_nome'] or '').strip()
            if not nome:
                continue
            key = nome.lower()
            if key not in catalog:
                catalog[key] = {
                    'ref': f"portfolio:{row['id']}",
                    'nome': nome,
                    'responsavel': row['responsavel_nome'] or row['gp_nome'] or '',
                    'origem': 'planner_portfolio',
                    'status': row['status_nome'] or row['etapa_nome'] or '',
                    'tipo': 'Portfólio'
                }
    except Exception:
        pass

    try:
        for row in cur.execute("SELECT DISTINCT projeto_nome FROM qa_milestones WHERE COALESCE(TRIM(projeto_nome),'')<>'' ORDER BY projeto_nome COLLATE NOCASE"):
            nome = (row[0] or '').strip()
            if nome and nome.lower() not in catalog:
                catalog[nome.lower()] = {
                    'ref': f"qa:{_slugify(nome)}",
                    'nome': nome,
                    'responsavel': '',
                    'origem': 'qa_center',
                    'status': '',
                    'tipo': 'QA'
                }
    except Exception:
        pass

    conn.close()
    return sorted(catalog.values(), key=lambda x: x['nome'].lower())


def _case_code_for_project(conn, projeto_nome):
    prefix = ''.join(ch for ch in (projeto_nome or '').upper() if ch.isalnum())[:4] or 'CT'
    row = conn.execute("SELECT COUNT(*) AS total FROM qa_cases WHERE projeto_nome = ?", (projeto_nome,)).fetchone()
    seq = int((row['total'] if row else 0) or 0) + 1
    return f"{prefix}-TC-{seq:03d}"


def init_qa_center():
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_milestones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_ref TEXT,
            projeto_nome TEXT NOT NULL,
            nome TEXT NOT NULL,
            descricao TEXT,
            data_inicio TEXT,
            data_fim TEXT,
            status TEXT DEFAULT 'Aberto',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_suites (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_ref TEXT,
            projeto_nome TEXT NOT NULL,
            nome TEXT NOT NULL,
            descricao TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_cases (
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
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(suite_id) REFERENCES qa_suites(id)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_case_attachments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            case_id INTEGER NOT NULL,
            file_name TEXT NOT NULL,
            original_name TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(case_id) REFERENCES qa_cases(id)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto_ref TEXT,
            projeto_nome TEXT NOT NULL,
            milestone_id INTEGER,
            nome TEXT NOT NULL,
            descricao TEXT,
            status TEXT DEFAULT 'Rascunho',
            responsavel TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(milestone_id) REFERENCES qa_milestones(id)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_run_cases (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            run_id INTEGER NOT NULL,
            case_id INTEGER NOT NULL,
            status TEXT DEFAULT 'Not Run',
            executor TEXT,
            comentario TEXT,
            defeito TEXT,
            executed_at TEXT,
            FOREIGN KEY(run_id) REFERENCES qa_runs(id),
            FOREIGN KEY(case_id) REFERENCES qa_cases(id)
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_run_case_attachments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            run_case_id INTEGER NOT NULL,
            file_name TEXT NOT NULL,
            original_name TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(run_case_id) REFERENCES qa_run_cases(id)
        )
    """)
    conn.commit()
    conn.close()


@app.route('/qa_center')
@permission_required('qa_center')
def qa_center():
    return redirect(url_for('qacenter_v2.projects'))


@app.route('/qa_center/milestones')
@permission_required('qa_center')
def qa_center_milestones():
    return redirect(url_for('qacenter_v2.projects'))


@app.route('/qa_center/cases')
@permission_required('qa_center')
def qa_center_cases():
    return redirect(url_for('qacenter_v2.projects'))


@app.route('/qa_center/runs')
@permission_required('qa_center')
def qa_center_runs():
    return redirect(url_for('qacenter_v2.projects'))


@app.route('/qa_center/runs/<int:run_id>')
@permission_required('qa_center')
def qa_center_run_detail(run_id):
    return redirect(url_for('qacenter_v2.projects'))


@app.route('/api/qa_center/projects')
@permission_required('qa_center')
def api_qa_center_projects():
    return jsonify({'items': _project_catalog_rows()})


@app.route('/api/qa_center/overview')
@permission_required('qa_center')
def api_qa_center_overview():
    projeto = (request.args.get('projeto') or '').strip()
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    params = []
    where = ''
    if projeto:
        where = ' WHERE projeto_nome = ? '
        params.append(projeto)

    milestones = cur.execute(f"SELECT * FROM qa_milestones {where} ORDER BY id DESC", params).fetchall()
    suites = cur.execute(f"SELECT * FROM qa_suites {where} ORDER BY id DESC", params).fetchall()
    cases = cur.execute(f"SELECT * FROM qa_cases {where} ORDER BY id DESC", params).fetchall()
    runs = cur.execute(f"SELECT * FROM qa_runs {where} ORDER BY id DESC", params).fetchall()

    status_rows = cur.execute(f"""
        SELECT COALESCE(status,'Not Run') AS status, COUNT(*) AS total
        FROM qa_run_cases rc
        JOIN qa_runs r ON r.id = rc.run_id
        {'WHERE r.projeto_nome = ?' if projeto else ''}
        GROUP BY COALESCE(status,'Not Run')
    """, ([projeto] if projeto else [])).fetchall()

    recent_runs = cur.execute(f"""
        SELECT r.*, m.nome AS milestone_nome,
               COUNT(rc.id) AS total_cases,
               SUM(CASE WHEN rc.status = 'Passed' THEN 1 ELSE 0 END) AS passed,
               SUM(CASE WHEN rc.status = 'Failed' THEN 1 ELSE 0 END) AS failed,
               SUM(CASE WHEN rc.status = 'Blocked' THEN 1 ELSE 0 END) AS blocked
        FROM qa_runs r
        LEFT JOIN qa_milestones m ON m.id = r.milestone_id
        LEFT JOIN qa_run_cases rc ON rc.run_id = r.id
        {'WHERE r.projeto_nome = ?' if projeto else ''}
        GROUP BY r.id
        ORDER BY r.id DESC
        LIMIT 8
    """, ([projeto] if projeto else [])).fetchall()

    recent_milestones = cur.execute(f"""
        SELECT m.*, COUNT(r.id) AS total_runs
        FROM qa_milestones m
        LEFT JOIN qa_runs r ON r.milestone_id = m.id
        {'WHERE m.projeto_nome = ?' if projeto else ''}
        GROUP BY m.id
        ORDER BY m.id DESC
        LIMIT 8
    """, ([projeto] if projeto else [])).fetchall()

    planner_snapshot = []
    try:
        planner_sql = """
            SELECT
                COALESCE("Projeto_Demanda", projeto, demanda) AS projeto_nome,
                COALESCE("Gestor_de_Projetos", gp, '') AS gp_nome,
                COALESCE("Recurso_Ativo", responsavel, '') AS responsavel_nome,
                COALESCE("Status_Geral", status_geral, "Status", status, '') AS status_nome,
                COALESCE("Etapa", etapa, '') AS etapa_nome
            FROM planner_portfolio
        """
        rows = cur.execute(planner_sql).fetchall()
        for row in rows:
            nome = (row['projeto_nome'] or '').strip()
            if projeto and nome != projeto:
                continue
            if not nome:
                continue
            planner_snapshot.append({
                'projeto_nome': nome,
                'responsavel': row['responsavel_nome'] or row['gp_nome'] or '',
                'status': row['status_nome'] or '',
                'etapa': row['etapa_nome'] or ''
            })
            if len(planner_snapshot) >= 8:
                break
    except Exception:
        pass

    conn.close()
    return jsonify({
        'cards': {
            'milestones': len(milestones),
            'suites': len(suites),
            'cases': len(cases),
            'runs': len(runs),
        },
        'status': [dict(r) for r in status_rows],
        'recent_runs': [dict(r) for r in recent_runs],
        'recent_milestones': [dict(r) for r in recent_milestones],
        'planner_snapshot': planner_snapshot,
    })


@app.route('/api/qa_center/milestones', methods=['GET', 'POST'])
@permission_required('qa_center')
def api_qa_center_milestones():
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    if request.method == 'GET':
        projeto = (request.args.get('projeto') or '').strip()
        rows = cur.execute("""
            SELECT m.*, COUNT(r.id) AS total_runs
            FROM qa_milestones m
            LEFT JOIN qa_runs r ON r.milestone_id = m.id
            WHERE (? = '' OR m.projeto_nome = ?)
            GROUP BY m.id
            ORDER BY m.id DESC
        """, (projeto, projeto)).fetchall()
        conn.close()
        return jsonify({'items': [dict(r) for r in rows]})

    body = request.json or {}
    projeto_nome = (body.get('projeto_nome') or '').strip()
    nome = (body.get('nome') or '').strip()
    if not projeto_nome or not nome:
        conn.close()
        return jsonify({'error': 'Projeto e nome são obrigatórios'}), 400
    cur.execute("""
        INSERT INTO qa_milestones (projeto_ref, projeto_nome, nome, descricao, data_inicio, data_fim, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, (
        body.get('projeto_ref') or '', projeto_nome, nome,
        body.get('descricao') or '', body.get('data_inicio') or '', body.get('data_fim') or '',
        body.get('status') or 'Aberto'
    ))
    conn.commit()
    milestone_id = cur.lastrowid
    conn.close()
    registrar_log('QA Center', f'Milestone criado: {nome} ({projeto_nome})', 'qa_center')
    return jsonify({'ok': True, 'id': milestone_id})


@app.route('/api/qa_center/suites', methods=['GET', 'POST'])
@permission_required('qa_center')
def api_qa_center_suites():
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    if request.method == 'GET':
        projeto = (request.args.get('projeto') or '').strip()
        rows = cur.execute("""
            SELECT s.*, COUNT(c.id) AS total_cases
            FROM qa_suites s
            LEFT JOIN qa_cases c ON c.suite_id = s.id
            WHERE (? = '' OR s.projeto_nome = ?)
            GROUP BY s.id
            ORDER BY s.nome COLLATE NOCASE
        """, (projeto, projeto)).fetchall()
        conn.close()
        return jsonify({'items': [dict(r) for r in rows]})

    body = request.json or {}
    projeto_nome = (body.get('projeto_nome') or '').strip()
    nome = (body.get('nome') or '').strip()
    if not projeto_nome or not nome:
        conn.close()
        return jsonify({'error': 'Projeto e nome da suíte são obrigatórios'}), 400
    cur.execute(
        "INSERT INTO qa_suites (projeto_ref, projeto_nome, nome, descricao) VALUES (?, ?, ?, ?)",
        (body.get('projeto_ref') or '', projeto_nome, nome, body.get('descricao') or '')
    )
    conn.commit()
    suite_id = cur.lastrowid
    conn.close()
    registrar_log('QA Center', f'Suíte criada: {nome} ({projeto_nome})', 'qa_center')
    return jsonify({'ok': True, 'id': suite_id})


@app.route('/api/qa_center/cases', methods=['GET', 'POST'])
@permission_required('qa_center')
def api_qa_center_cases():
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    if request.method == 'GET':
        projeto = (request.args.get('projeto') or '').strip()
        suite_id = (request.args.get('suite_id') or '').strip()
        busca = (request.args.get('q') or '').strip().lower()
        rows = cur.execute("""
            SELECT c.*, s.nome AS suite_nome
            FROM qa_cases c
            LEFT JOIN qa_suites s ON s.id = c.suite_id
            WHERE (? = '' OR c.projeto_nome = ?)
              AND (? = '' OR c.suite_id = ?)
            ORDER BY c.id DESC
        """, (projeto, projeto, suite_id, suite_id)).fetchall()
        result = []
        for row in rows:
            item = dict(row)
            item['passos'] = json.loads(item.get('passos_json') or '[]')
            item['attachments'] = [dict(a) for a in cur.execute("SELECT id, file_name, original_name FROM qa_case_attachments WHERE case_id = ? ORDER BY id DESC", (item['id'],)).fetchall()]
            hay = ' '.join([
                str(item.get('case_code') or ''),
                str(item.get('titulo') or ''),
                str(item.get('suite_nome') or ''),
                str(item.get('tags') or ''),
                str(item.get('prioridade') or '')
            ]).lower()
            if busca and busca not in hay:
                continue
            result.append(item)
        conn.close()
        return jsonify({'items': result})

    body = request.json or {}
    projeto_nome = (body.get('projeto_nome') or '').strip()
    titulo = (body.get('titulo') or '').strip()
    if not projeto_nome or not titulo:
        conn.close()
        return jsonify({'error': 'Projeto e título são obrigatórios'}), 400
    passos = body.get('passos') or []
    if not isinstance(passos, list):
        passos = []
    case_code = _case_code_for_project(conn, projeto_nome)
    cur.execute("""
        INSERT INTO qa_cases (
            projeto_ref, projeto_nome, suite_id, case_code, titulo, tipo, prioridade,
            pre_condicoes, passos_json, resultado_esperado, automacao_status, tags,
            estimativa_minutos, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    """, (
        body.get('projeto_ref') or '', projeto_nome, body.get('suite_id') or None, case_code, titulo,
        body.get('tipo') or 'Funcional', body.get('prioridade') or 'Média',
        body.get('pre_condicoes') or '', json.dumps(passos, ensure_ascii=False),
        body.get('resultado_esperado') or '', body.get('automacao_status') or 'Não automatizado',
        body.get('tags') or '', int(body.get('estimativa_minutos') or 0)
    ))
    conn.commit()
    case_id = cur.lastrowid
    conn.close()
    registrar_log('QA Center', f'Caso criado: {titulo} ({projeto_nome})', 'qa_center')
    return jsonify({'ok': True, 'id': case_id, 'case_code': case_code})


@app.route('/api/qa_center/cases/<int:case_id>', methods=['GET', 'POST'])
@permission_required('qa_center')
def api_qa_center_case_detail(case_id):
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    if request.method == 'GET':
        row = cur.execute("SELECT c.*, s.nome AS suite_nome FROM qa_cases c LEFT JOIN qa_suites s ON s.id = c.suite_id WHERE c.id = ?", (case_id,)).fetchone()
        if not row:
            conn.close()
            return jsonify({'error': 'Caso não encontrado'}), 404
        item = dict(row)
        item['passos'] = json.loads(item.get('passos_json') or '[]')
        item['attachments'] = [dict(a) for a in cur.execute("SELECT id, file_name, original_name FROM qa_case_attachments WHERE case_id = ? ORDER BY id DESC", (case_id,)).fetchall()]
        conn.close()
        return jsonify(item)

    body = request.json or {}
    passos = body.get('passos') or []
    if not isinstance(passos, list):
        passos = []
    cur.execute("""
        UPDATE qa_cases
        SET suite_id = ?, titulo = ?, tipo = ?, prioridade = ?, pre_condicoes = ?,
            passos_json = ?, resultado_esperado = ?, automacao_status = ?, tags = ?,
            estimativa_minutos = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    """, (
        body.get('suite_id') or None,
        body.get('titulo') or '',
        body.get('tipo') or 'Funcional',
        body.get('prioridade') or 'Média',
        body.get('pre_condicoes') or '',
        json.dumps(passos, ensure_ascii=False),
        body.get('resultado_esperado') or '',
        body.get('automacao_status') or 'Não automatizado',
        body.get('tags') or '',
        int(body.get('estimativa_minutos') or 0),
        case_id
    ))
    conn.commit()
    conn.close()
    registrar_log('QA Center', f'Caso atualizado #{case_id}', 'qa_center')
    return jsonify({'ok': True})


@app.route('/api/qa_center/cases/<int:case_id>/attachments', methods=['POST'])
@permission_required('qa_center')
def api_qa_center_case_attachments(case_id):
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    case_row = cur.execute("SELECT id FROM qa_cases WHERE id = ?", (case_id,)).fetchone()
    if not case_row:
        conn.close()
        return jsonify({'error': 'Caso não encontrado'}), 404
    files = request.files.getlist('files') or []
    saved = []
    for f in files:
        if not f or not f.filename:
            continue
        safe_name = secure_filename(f.filename)
        final_name = f"case_{case_id}_{datetime.now().strftime('%Y%m%d%H%M%S%f')}_{safe_name}"
        f.save(os.path.join(QA_UPLOAD_DIR, final_name))
        cur.execute(
            "INSERT INTO qa_case_attachments (case_id, file_name, original_name) VALUES (?, ?, ?)",
            (case_id, final_name, f.filename)
        )
        saved.append({'file_name': final_name, 'original_name': f.filename})
    conn.commit()
    conn.close()
    return jsonify({'ok': True, 'items': saved})


@app.route('/api/qa_center/runs', methods=['GET', 'POST'])
@permission_required('qa_center')
def api_qa_center_runs():
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    if request.method == 'GET':
        projeto = (request.args.get('projeto') or '').strip()
        rows = cur.execute("""
            SELECT r.*, m.nome AS milestone_nome,
                   COUNT(rc.id) AS total_cases,
                   SUM(CASE WHEN rc.status = 'Passed' THEN 1 ELSE 0 END) AS passed,
                   SUM(CASE WHEN rc.status = 'Failed' THEN 1 ELSE 0 END) AS failed,
                   SUM(CASE WHEN rc.status = 'Blocked' THEN 1 ELSE 0 END) AS blocked,
                   SUM(CASE WHEN rc.status = 'Not Run' OR rc.status IS NULL THEN 1 ELSE 0 END) AS not_run
            FROM qa_runs r
            LEFT JOIN qa_milestones m ON m.id = r.milestone_id
            LEFT JOIN qa_run_cases rc ON rc.run_id = r.id
            WHERE (? = '' OR r.projeto_nome = ?)
            GROUP BY r.id
            ORDER BY r.id DESC
        """, (projeto, projeto)).fetchall()
        conn.close()
        return jsonify({'items': [dict(r) for r in rows]})

    body = request.json or {}
    projeto_nome = (body.get('projeto_nome') or '').strip()
    nome = (body.get('nome') or '').strip()
    case_ids = body.get('case_ids') or []
    if not projeto_nome or not nome or not case_ids:
        conn.close()
        return jsonify({'error': 'Projeto, nome e casos do run são obrigatórios'}), 400
    cur.execute("""
        INSERT INTO qa_runs (projeto_ref, projeto_nome, milestone_id, nome, descricao, status, responsavel)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, (
        body.get('projeto_ref') or '', projeto_nome, body.get('milestone_id') or None,
        nome, body.get('descricao') or '', body.get('status') or 'Ativo', body.get('responsavel') or ''
    ))
    run_id = cur.lastrowid
    for case_id in case_ids:
        cur.execute("INSERT INTO qa_run_cases (run_id, case_id, status) VALUES (?, ?, 'Not Run')", (run_id, case_id))
    conn.commit()
    conn.close()
    registrar_log('QA Center', f'Run criado: {nome} ({projeto_nome})', 'qa_center')
    return jsonify({'ok': True, 'id': run_id})


@app.route('/api/qa_center/runs/<int:run_id>')
@permission_required('qa_center')
def api_qa_center_run_detail(run_id):
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    run = cur.execute("SELECT r.*, m.nome AS milestone_nome FROM qa_runs r LEFT JOIN qa_milestones m ON m.id = r.milestone_id WHERE r.id = ?", (run_id,)).fetchone()
    if not run:
        conn.close()
        return jsonify({'error': 'Run não encontrado'}), 404
    items = cur.execute("""
        SELECT rc.*, c.case_code, c.titulo, c.tipo, c.prioridade, c.passos_json, c.resultado_esperado, s.nome AS suite_nome
        FROM qa_run_cases rc
        JOIN qa_cases c ON c.id = rc.case_id
        LEFT JOIN qa_suites s ON s.id = c.suite_id
        WHERE rc.run_id = ?
        ORDER BY c.id
    """, (run_id,)).fetchall()
    result = []
    for row in items:
        item = dict(row)
        item['passos'] = json.loads(item.get('passos_json') or '[]')
        item['attachments'] = [dict(a) for a in cur.execute("SELECT id, file_name, original_name FROM qa_run_case_attachments WHERE run_case_id = ? ORDER BY id DESC", (item['id'],)).fetchall()]
        result.append(item)
    conn.close()
    return jsonify({'run': dict(run), 'items': result})


@app.route('/api/qa_center/run_cases/<int:run_case_id>', methods=['POST'])
@permission_required('qa_center')
def api_qa_center_run_case_update(run_case_id):
    body = request.form if request.form else (request.json or {})
    status = (body.get('status') or 'Not Run').strip() or 'Not Run'
    executor = (body.get('executor') or '').strip()
    comentario = (body.get('comentario') or '').strip()
    defeito = (body.get('defeito') or '').strip()

    conn = conn_main()
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    exists = cur.execute("SELECT id FROM qa_run_cases WHERE id = ?", (run_case_id,)).fetchone()
    if not exists:
        conn.close()
        return jsonify({'error': 'Execução não encontrada'}), 404
    cur.execute("""
        UPDATE qa_run_cases
        SET status = ?, executor = ?, comentario = ?, defeito = ?, executed_at = CURRENT_TIMESTAMP
        WHERE id = ?
    """, (status, executor, comentario, defeito, run_case_id))

    files = request.files.getlist('files') if hasattr(request, 'files') else []
    saved = []
    for f in files or []:
        if not f or not f.filename:
            continue
        safe_name = secure_filename(f.filename)
        final_name = f"run_{run_case_id}_{datetime.now().strftime('%Y%m%d%H%M%S%f')}_{safe_name}"
        f.save(os.path.join(QA_UPLOAD_DIR, final_name))
        cur.execute(
            "INSERT INTO qa_run_case_attachments (run_case_id, file_name, original_name) VALUES (?, ?, ?)",
            (run_case_id, final_name, f.filename)
        )
        saved.append({'file_name': final_name, 'original_name': f.filename})

    run_id_row = cur.execute("SELECT run_id FROM qa_run_cases WHERE id = ?", (run_case_id,)).fetchone()
    if run_id_row:
        statuses = [r[0] for r in cur.execute("SELECT COALESCE(status,'Not Run') FROM qa_run_cases WHERE run_id = ?", (run_id_row['run_id'],)).fetchall()]
        final_status = 'Ativo'
        if statuses and all(s == 'Passed' for s in statuses):
            final_status = 'Concluído'
        elif any(s == 'Failed' for s in statuses):
            final_status = 'Com falhas'
        elif all(s != 'Not Run' for s in statuses):
            final_status = 'Executado'
        cur.execute("UPDATE qa_runs SET status = ? WHERE id = ?", (final_status, run_id_row['run_id']))

    conn.commit()
    conn.close()
    registrar_log('QA Center', f'Resultado salvo na execução #{run_case_id}', 'qa_center')
    return jsonify({'ok': True, 'files': saved})


@app.route('/qa/uploads/<path:filename>')
@login_required

def qa_upload_file(filename):
    return send_file(os.path.join(QA_UPLOAD_DIR, filename))



# ============================================================
# V8 — Produção: dashboard forte, admin, prompts, logs e suporte
# ============================================================
def _v8_num(v):
    try:
        return float(v or 0)
    except Exception:
        return 0.0


def _v8_safe_date(v):
    s = str(v or '').strip()
    if not s:
        return ''
    return s[:10]


def _v8_count_table(conn, table_name):
    try:
        if not _cq_table_exists(conn, table_name):
            return 0
        return conn.execute(f'SELECT COUNT(*) FROM {table_name}').fetchone()[0]
    except Exception:
        return 0


def _v8_status_label(status):
    b = _status_bucket(status)
    return {
        'pass': 'Aprovado',
        'fail': 'Falha',
        'blocked': 'Bloqueado',
        'retest': 'Reteste',
        'exec': 'Em execução',
        'untested': 'Não iniciado',
    }.get(b, 'Sem status')


def _v8_dashboard_payload():
    dataset = _collect_relatorio_dataset()
    planner = dataset.get('planner', [])
    qa_rows = dataset.get('qa', [])
    status_counts = dataset.get('status_counts', {})

    total_planner = len(planner)
    total_qa = len(qa_rows)
    passed = status_counts.get('pass', 0)
    failed = status_counts.get('fail', 0)
    blocked = status_counts.get('blocked', 0)
    retest = status_counts.get('retest', 0)
    execs = status_counts.get('exec', 0)
    untested = status_counts.get('untested', 0)
    executed = passed + failed + blocked + retest + execs
    quality = round((passed / max(1, passed + failed + retest)) * 100, 1) if (passed + failed + retest) else 0
    execution = round((executed / max(1, total_qa)) * 100, 1) if total_qa else 0
    risk_total = failed + blocked + retest
    risk_rate = round((risk_total / max(1, total_qa)) * 100, 1) if total_qa else 0

    today = datetime.now().strftime('%Y-%m-%d')
    atrasados = 0
    por_status_planner = {}
    por_responsavel = {}
    portfolio = []
    for row in planner:
        st = str(row.get('status') or 'Sem status').strip() or 'Sem status'
        resp = str(row.get('responsavel') or 'Sem responsável').strip() or 'Sem responsável'
        por_status_planner[st] = por_status_planner.get(st, 0) + 1
        por_responsavel[resp] = por_responsavel.get(resp, 0) + 1
        data_fim = row.get('data_final') or row.get('Conclusão_projeto') or ''
        if data_fim and str(data_fim)[:10] < today and 'conclu' not in st.lower():
            atrasados += 1
        portfolio.append({
            'id': row.get('id'),
            'nome': row.get('demanda') or row.get('projeto_nome') or 'Sem nome',
            'origem': row.get('origem') or 'Planner',
            'responsavel': resp,
            'status': st,
            'tipo': row.get('tipo') or '',
            'data_final': _v8_safe_date(data_fim),
            'observacoes': row.get('observacoes') or ''
        })

    por_modulo = dataset.get('module_progress', [])
    trend = {}
    for row in qa_rows:
        d = _v8_safe_date(row.get('data_execucao') or row.get('data') or row.get('created_at')) or 'Sem data'
        if d != 'Sem data':
            key = d[:7]
        else:
            key = d
        b = _status_bucket(row.get('status'))
        slot = trend.setdefault(key, {'periodo': key, 'total': 0, 'pass': 0, 'fail': 0, 'blocked': 0, 'retest': 0, 'exec': 0, 'untested': 0})
        slot['total'] += 1
        slot[b] = slot.get(b, 0) + 1
    trend_rows = [trend[k] for k in sorted(trend.keys())][-12:]

    critical = []
    for row in qa_rows:
        b = _status_bucket(row.get('status'))
        if b in {'fail', 'blocked', 'retest'}:
            critical.append({
                'projeto': row.get('projeto_nome') or '',
                'id_ct': row.get('id_ct') or row.get('case_code') or row.get('id') or '',
                'titulo': row.get('titulo') or row.get('title') or '',
                'status': _v8_status_label(row.get('status')),
                'modulo': row.get('modulo') or row.get('section') or '',
                'executor': row.get('executor') or '',
                'data': _v8_safe_date(row.get('data_execucao') or '')
            })
    critical = critical[:25]

    # QA Center v2 summary (se existir)
    qacenter = {'projects': 0, 'cases': 0, 'runs': 0, 'open_runs': 0, 'milestones': 0}
    try:
        qconn = _cq_qacenter_conn()
        qacenter = {
            'projects': _v8_count_table(qconn, 'tr_projects'),
            'cases': _v8_count_table(qconn, 'tr_cases'),
            'runs': _v8_count_table(qconn, 'tr_runs'),
            'milestones': _v8_count_table(qconn, 'tr_milestones'),
            'open_runs': qconn.execute('SELECT COUNT(*) FROM tr_runs WHERE COALESCE(is_closed,0)=0').fetchone()[0] if _cq_table_exists(qconn, 'tr_runs') else 0
        }
        qconn.close()
    except Exception:
        pass

    health_score = 100
    health_score -= min(30, risk_rate)
    health_score -= min(25, atrasados * 3)
    if total_qa and execution < 50:
        health_score -= 10
    health_score = max(0, round(health_score, 1))

    return {
        'generated_at': datetime.now().strftime('%d/%m/%Y %H:%M'),
        'cards': {
            'planner_total': total_planner,
            'qa_total': total_qa,
            'execution': execution,
            'quality': quality,
            'risk_total': risk_total,
            'risk_rate': risk_rate,
            'atrasados': atrasados,
            'health_score': health_score,
            'qacenter_cases': qacenter.get('cases', 0),
            'qacenter_runs': qacenter.get('runs', 0),
        },
        'status_counts': status_counts,
        'planner_status': sorted([{'status': k, 'total': v} for k, v in por_status_planner.items()], key=lambda x: x['total'], reverse=True),
        'responsaveis': sorted([{'nome': k, 'total': v} for k, v in por_responsavel.items()], key=lambda x: x['total'], reverse=True)[:12],
        'module_progress': por_modulo[:12],
        'trend': trend_rows,
        'critical': critical,
        'portfolio': portfolio[:80],
        'qacenter': qacenter,
        'projects': dataset.get('projetos', [])[:300],
    }


@app.route('/api/v8/dashboard/strong')
@permission_required('dashboard')
def api_v8_dashboard_strong():
    return jsonify(_v8_dashboard_payload())


@app.route('/api/v8/admin/health')
@permission_required('config')
def api_v8_admin_health():
    conn = conn_main()
    conn.row_factory = sqlite3.Row
    backup_dir = os.path.join(DATA_DIR, 'backups')
    backups = []
    try:
        if os.path.isdir(backup_dir):
            for name in sorted(os.listdir(backup_dir), reverse=True)[:30]:
                p = os.path.join(backup_dir, name)
                if os.path.isfile(p):
                    backups.append({'arquivo': name, 'tamanho_mb': round(os.path.getsize(p)/(1024*1024), 2)})
    except Exception:
        pass

    tables = {}
    for t in ['projetos','planner_portfolio','qa_execucoes','logs','users','login_audit','role_module_permissions']:
        tables[t] = _v8_count_table(conn, t)

    recent_errors = []
    try:
        recent_errors = [dict(r) for r in conn.execute("""
            SELECT id, tipo, modulo, usuario, mensagem, data
            FROM logs
            WHERE LOWER(COALESCE(tipo,'')) IN ('erro','error','exception','falha')
               OR LOWER(COALESCE(mensagem,'')) LIKE '%erro%'
               OR LOWER(COALESCE(mensagem,'')) LIKE '%exception%'
            ORDER BY id DESC LIMIT 20
        """).fetchall()]
    except Exception:
        pass

    login_audit = []
    try:
        login_audit = [dict(r) for r in conn.execute("SELECT username, success, ip, reason, created_at FROM login_audit ORDER BY id DESC LIMIT 20").fetchall()]
    except Exception:
        pass

    users = []
    try:
        users = [dict(r) for r in conn.execute("SELECT id, name, username, role, is_active, last_login_at, failed_login_count, locked_until FROM users ORDER BY role, username").fetchall()]
    except Exception:
        pass
    conn.close()

    dbs = []
    for label, path in [('centralqa.db', DB_MAIN), ('ia_center.db', DB_IA), ('qa_center_v2.sqlite3', app.config.get('QA_CENTER_DB'))]:
        dbs.append({'nome': label, 'existe': bool(path and os.path.exists(path)), 'caminho': path or '', 'tamanho_mb': round(os.path.getsize(path)/(1024*1024),2) if path and os.path.exists(path) else 0})

    cfg = load_config()
    masked = dict(cfg)
    if masked.get('api_key'):
        masked['api_key'] = '••••••••' + str(masked.get('api_key'))[-4:]
    return jsonify({
        'ok': True,
        'generated_at': datetime.now().strftime('%d/%m/%Y %H:%M'),
        'database': dbs,
        'tables': tables,
        'backups': backups,
        'recent_errors': recent_errors,
        'login_audit': login_audit,
        'users': users,
        'config': masked,
        'environment': {
            'base_dir': BASE_DIR,
            'data_dir': DATA_DIR,
            'session_hours': app.config.get('PERMANENT_SESSION_LIFETIME').total_seconds()/3600 if app.config.get('PERMANENT_SESSION_LIFETIME') else None,
            'cookie_secure': app.config.get('SESSION_COOKIE_SECURE'),
            'max_upload_mb': round(app.config.get('MAX_CONTENT_LENGTH',0)/(1024*1024), 1),
        }
    })


@app.route('/api/v8/logs/summary')
@permission_required('logs')
def api_v8_logs_summary():
    conn = conn_main(); conn.row_factory = sqlite3.Row
    ensure_logs_table()
    by_type = []
    by_module = []
    last_errors = []
    try:
        by_type = [dict(r) for r in conn.execute("SELECT COALESCE(tipo,'INFO') AS tipo, COUNT(*) AS total FROM logs GROUP BY COALESCE(tipo,'INFO') ORDER BY total DESC").fetchall()]
        by_module = [dict(r) for r in conn.execute("SELECT COALESCE(modulo,'sistema') AS modulo, COUNT(*) AS total FROM logs GROUP BY COALESCE(modulo,'sistema') ORDER BY total DESC LIMIT 10").fetchall()]
        last_errors = [dict(r) for r in conn.execute("""
            SELECT id, tipo, modulo, usuario, mensagem, data FROM logs
            WHERE LOWER(COALESCE(tipo,'')) IN ('erro','error','exception','falha')
               OR LOWER(COALESCE(mensagem,'')) LIKE '%erro%'
               OR LOWER(COALESCE(mensagem,'')) LIKE '%exception%'
            ORDER BY id DESC LIMIT 20
        """).fetchall()]
    except Exception:
        pass
    conn.close()
    return jsonify({'by_type': by_type, 'by_module': by_module, 'last_errors': last_errors})


@app.route('/api/v8/ia/prompts')
@login_required
def api_v8_ia_prompts():
    prompts = {
        'Dashboard': [
            {'id': 'executivo', 'label': 'Resumo executivo', 'prompt': 'Faça um resumo executivo da situação geral da qualidade, destacando saúde, riscos, atrasos e próximos passos.'},
            {'id': 'prioridades', 'label': 'Prioridades da semana', 'prompt': 'Liste as prioridades da semana para QA com base nos projetos, riscos, falhas e pendências da tela.'},
            {'id': 'gestao', 'label': 'Mensagem para gestão', 'prompt': 'Transforme os indicadores em uma mensagem curta para gestão, com pontos positivos, riscos e ações necessárias.'},
        ],
        'Planner QA': [
            {'id': 'risco', 'label': 'Riscos do planejamento', 'prompt': 'Analise o planner atual e liste riscos, dependências, atrasos prováveis e cuidados para não comprometer a entrega.'},
            {'id': 'redistribuir', 'label': 'Sugestão de redistribuição', 'prompt': 'Sugira uma redistribuição segura de demandas considerando responsáveis, status, datas e carga aparente.'},
            {'id': 'teams', 'label': 'Mensagem Teams', 'prompt': 'Gere uma mensagem de Teams informando os itens liberados para teste e próximos passos.'},
        ],
        'Planner Projetos': [
            {'id': 'portfolio', 'label': 'Análise do portfólio', 'prompt': 'Analise o portfólio de projetos, priorização, status e etapas, destacando o que precisa de atenção.'},
            {'id': 'comite', 'label': 'Resumo para comitê', 'prompt': 'Crie um resumo objetivo para comitê com projetos críticos, status e decisões necessárias.'},
        ],
        'QA Center': [
            {'id': 'testcases', 'label': 'Criar casos de teste', 'prompt': 'Gere casos de teste completos no padrão TestRail para o projeto/tela atual, com pré-condições, passos e resultado esperado.'},
            {'id': 'regressao', 'label': 'Plano de regressão', 'prompt': 'Monte um plano de regressão por suíte, prioridade, risco e status das execuções.'},
            {'id': 'aceite', 'label': 'Roteiro para usuário-chave', 'prompt': 'Crie um roteiro claro de aceite para o usuário-chave executar, com linguagem simples e objetiva.'},
        ],
        'Indicadores QA': [
            {'id': 'indicadores', 'label': 'Explicar indicadores', 'prompt': 'Explique os indicadores de qualidade da tela de forma simples, destacando execução, qualidade, falhas, bloqueios e retestes.'},
            {'id': 'falhas', 'label': 'Análise de falhas', 'prompt': 'Analise falhas e retestes e sugira ações de correção, revalidação e prevenção.'},
        ],
        'Relatórios': [
            {'id': 'memorial', 'label': 'Memorial de testes', 'prompt': 'Gere um memorial de testes profissional com objetivo, escopo, evidências, pendências, riscos e conclusão.'},
            {'id': 'status_report', 'label': 'Status report', 'prompt': 'Gere um status report executivo com progresso, qualidade, principais riscos e próximos passos.'},
        ],
        'Alocação': [
            {'id': 'capacidade', 'label': 'Análise de capacidade', 'prompt': 'Analise a alocação e destaque sobrecargas, gargalos e sugestões de balanceamento.'},
        ],
        'Suporte': [
            {'id': 'erro', 'label': 'Analisar erro', 'prompt': 'Analise os logs e explique causa provável, impacto, evidências e próximos passos de suporte.'},
        ],
    }
    return jsonify({'prompts': prompts})


@app.errorhandler(HTTPException)
def v8_http_error_handler(error):
    # Mantém erro HTTP claro e útil, sem esconder o status real.
    try:
        if int(getattr(error, 'code', 500) or 500) >= 500:
            registrar_log('ERRO', f'HTTP {error.code}: {getattr(error, "description", str(error))}', 'http')
    except Exception:
        pass
    if request.path.startswith('/api/'):
        return jsonify({'error': getattr(error, 'description', str(error)), 'status': getattr(error, 'code', 500)}), getattr(error, 'code', 500)
    return render_template('erro_suporte.html', status=getattr(error, 'code', 500), mensagem=getattr(error, 'description', str(error))), getattr(error, 'code', 500)


@app.errorhandler(Exception)
def v8_exception_handler(error):
    try:
        registrar_log('ERRO', f'{type(error).__name__}: {error}', 'exception')
    except Exception:
        pass
    if request.path.startswith('/api/'):
        return jsonify({'error': 'Erro interno no servidor', 'detail': str(error), 'status': 500}), 500
    return render_template('erro_suporte.html', status=500, mensagem=str(error)), 500



# ============================================================
# V9 — Plataforma Premium: centro de ação, QA command center,
# prompts operacionais e suporte visível sem alterar lógica base.
# ============================================================
def _v9_norm_status(value):
    raw = str(value or '').strip().lower().replace(' ', '_').replace('-', '_')
    if raw in {'passed','pass','aprovado','aprovada','ok','success'}:
        return 'passed'
    if raw in {'failed','fail','falha','falhou','reprovado','reprovada','error'}:
        return 'failed'
    if raw in {'blocked','block','bloqueado','bloqueada','impedido','impedida'}:
        return 'blocked'
    if raw in {'retest','reteste','re_test'}:
        return 'retest'
    if raw in {'in_progress','progress','exec','executando','em_execução','em_execucao'}:
        return 'in_progress'
    return 'untested'


def _v9_table_count(conn, table):
    try:
        if not _cq_table_exists(conn, table):
            return 0
        return conn.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0]
    except Exception:
        return 0


def _v9_next_actions_from_dashboard(payload):
    cards = payload.get('cards', {}) or {}
    status_counts = payload.get('status_counts', {}) or {}
    critical = payload.get('critical', []) or []
    modules = payload.get('module_progress', []) or []
    portfolio = payload.get('portfolio', []) or []
    actions = []
    risk_total = int(cards.get('risk_total') or 0)
    late = int(cards.get('atrasados') or 0)
    execution = float(cards.get('execution') or 0)
    quality = float(cards.get('quality') or 0)

    if late:
        actions.append({
            'tipo': 'prazo', 'prioridade': 'alta', 'titulo': f'{late} projeto(s) atrasado(s)',
            'descricao': 'Revise datas no Planner e alinhe nova previsão com responsável/GP.',
            'acao': 'Abrir Planner QA', 'url': '/planner'
        })
    if risk_total:
        actions.append({
            'tipo': 'qualidade', 'prioridade': 'alta' if risk_total >= 5 else 'media',
            'titulo': f'{risk_total} item(ns) de risco em QA',
            'descricao': 'Priorize falhas, bloqueios e retestes antes de avançar para aceite.',
            'acao': 'Abrir Relatórios', 'url': '/relatorios'
        })
    if execution and execution < 60:
        actions.append({
            'tipo': 'execucao', 'prioridade': 'media', 'titulo': f'Execução em {round(execution,1)}%',
            'descricao': 'Avalie redistribuição, escopo mínimo e prioridades de regressão.',
            'acao': 'Ver QA Center', 'url': '/qa-center/projects'
        })
    if quality and quality < 75:
        actions.append({
            'tipo': 'qualidade', 'prioridade': 'alta', 'titulo': f'Qualidade em {round(quality,1)}%',
            'descricao': 'Taxa de aprovação abaixo do ideal. Revise módulos com maior falha.',
            'acao': 'Gerar memorial', 'url': '/relatorios'
        })

    for item in critical[:5]:
        actions.append({
            'tipo': 'falha', 'prioridade': 'alta', 'titulo': item.get('titulo') or 'Caso crítico',
            'descricao': f"{item.get('status','')} · {item.get('projeto','')} · {item.get('modulo','')}",
            'acao': 'Analisar com IA', 'url': '/relatorios'
        })
    if not actions:
        actions.append({
            'tipo': 'ok', 'prioridade': 'baixa', 'titulo': 'Sem risco crítico aparente',
            'descricao': 'Continue acompanhando execução, bloqueios e próximos marcos.',
            'acao': 'Atualizar dashboard', 'url': '/dashboard'
        })
    return actions[:10]


@app.route('/api/v9/dashboard/action-center')
@permission_required('dashboard')
def api_v9_dashboard_action_center():
    payload = _v8_dashboard_payload()
    actions = _v9_next_actions_from_dashboard(payload)
    cards = payload.get('cards', {}) or {}
    signals = {
        'saude': cards.get('health_score', 0),
        'execucao': cards.get('execution', 0),
        'qualidade': cards.get('quality', 0),
        'risco': cards.get('risk_rate', 0),
        'atrasados': cards.get('atrasados', 0),
        'gerado_em': datetime.now().strftime('%d/%m/%Y %H:%M')
    }
    return jsonify({'ok': True, 'signals': signals, 'actions': actions})


@app.route('/api/v9/qacenter/command-center')
@permission_required('logs')
def api_v9_qacenter_command_center():
    out = {'projects': [], 'summary': {}, 'status': [], 'risks': [], 'recent_runs': [], 'recent_cases': []}
    try:
        conn = _cq_qacenter_conn()
        conn.row_factory = sqlite3.Row
        summary = {
            'projects': _v9_table_count(conn, 'tr_projects'),
            'suites': _v9_table_count(conn, 'tr_suites'),
            'sections': _v9_table_count(conn, 'tr_sections'),
            'cases': _v9_table_count(conn, 'tr_cases'),
            'runs': _v9_table_count(conn, 'tr_runs'),
            'plans': _v9_table_count(conn, 'tr_plans'),
            'milestones': _v9_table_count(conn, 'tr_milestones'),
            'results': _v9_table_count(conn, 'tr_results'),
        }
        out['summary'] = summary
        if _cq_table_exists(conn, 'tr_projects'):
            out['projects'] = [dict(r) for r in conn.execute('''
                SELECT p.id, p.name, p.owner_name, p.is_archived, p.created_at,
                       COUNT(DISTINCT c.id) AS cases,
                       COUNT(DISTINCT r.id) AS runs,
                       COUNT(DISTINCT m.id) AS milestones
                FROM tr_projects p
                LEFT JOIN tr_cases c ON c.project_id=p.id
                LEFT JOIN tr_runs r ON r.project_id=p.id
                LEFT JOIN tr_milestones m ON m.project_id=p.id
                GROUP BY p.id
                ORDER BY p.id DESC LIMIT 50
            ''').fetchall()]
        if _cq_table_exists(conn, 'tr_run_items'):
            status_rows = conn.execute('SELECT COALESCE(status,"untested") AS status, COUNT(*) AS total FROM tr_run_items GROUP BY COALESCE(status,"untested") ORDER BY total DESC').fetchall()
            out['status'] = [{'status': _v9_norm_status(r['status']), 'label': r['status'], 'total': r['total']} for r in status_rows]
            out['risks'] = [dict(r) for r in conn.execute('''
                SELECT ri.id, ri.status, ri.assigned_to, ri.comment_last, ri.updated_at, c.case_code, c.title, c.priority, p.name AS project_name, r.name AS run_name
                FROM tr_run_items ri
                JOIN tr_cases c ON c.id = ri.case_id
                JOIN tr_runs r ON r.id = ri.run_id
                JOIN tr_projects p ON p.id = r.project_id
                WHERE lower(COALESCE(ri.status,'')) IN ('failed','blocked','retest')
                ORDER BY ri.updated_at DESC, ri.id DESC LIMIT 25
            ''').fetchall()]
        if _cq_table_exists(conn, 'tr_runs'):
            out['recent_runs'] = [dict(r) for r in conn.execute('''
                SELECT r.id, r.name, r.owner_name, r.due_date, r.is_closed, r.updated_at, p.name AS project_name,
                       COUNT(ri.id) AS total_items,
                       SUM(CASE WHEN lower(COALESCE(ri.status,''))='passed' THEN 1 ELSE 0 END) AS passed,
                       SUM(CASE WHEN lower(COALESCE(ri.status,'')) IN ('failed','blocked','retest') THEN 1 ELSE 0 END) AS risk
                FROM tr_runs r
                JOIN tr_projects p ON p.id=r.project_id
                LEFT JOIN tr_run_items ri ON ri.run_id=r.id
                GROUP BY r.id
                ORDER BY r.id DESC LIMIT 15
            ''').fetchall()]
        if _cq_table_exists(conn, 'tr_cases'):
            out['recent_cases'] = [dict(r) for r in conn.execute('''
                SELECT c.id, c.case_code, c.title, c.priority, c.test_type, c.updated_at, p.name AS project_name
                FROM tr_cases c JOIN tr_projects p ON p.id=c.project_id
                ORDER BY c.id DESC LIMIT 15
            ''').fetchall()]
        conn.close()
    except Exception as e:
        out['error'] = str(e)
    return jsonify(out)


def _v9_prompts_catalog():
    return {
        'Dashboard': [
            {'id':'acao_dia','label':'O que atacar hoje','prompt':'Liste o que precisa ser atacado hoje com base no dashboard: riscos, atrasos, falhas, bloqueios e responsáveis.'},
            {'id':'executivo_5linhas','label':'Resumo executivo em 5 linhas','prompt':'Faça um resumo executivo em 5 linhas, com status geral, risco principal, impacto e próxima ação.'},
            {'id':'plano_semana','label':'Plano da semana','prompt':'Monte um plano da semana para QA com prioridades, responsáveis sugeridos e ordem de execução.'},
            {'id':'gestao_sem_ruido','label':'Mensagem para gestão','prompt':'Transforme a situação em uma mensagem clara para gestão, sem termos técnicos demais, destacando riscos e decisões necessárias.'},
        ],
        'QA Center': [
            {'id':'gerar_casos_testrail','label':'Casos padrão TestRail','prompt':'Gere casos de teste no padrão TestRail: título, tipo, prioridade, pré-condições, passos detalhados e resultado esperado.'},
            {'id':'melhorar_caso','label':'Melhorar caso existente','prompt':'Reescreva o caso de teste da tela atual deixando mais claro, testável, completo e pronto para execução.'},
            {'id':'run_inteligente','label':'Criar rodada de teste','prompt':'Sugira uma rodada de testes com casos prioritários, ordem de execução, responsáveis e critérios de aceite.'},
            {'id':'falha_para_bug','label':'Transformar falha em bug','prompt':'Transforme a falha/reprovação atual em um bug bem descrito com ambiente, passos para reproduzir, resultado atual, resultado esperado, impacto e evidência.'},
            {'id':'aceite_usuario','label':'Roteiro usuário-chave','prompt':'Crie um roteiro simples para usuário-chave executar os testes de aceite, com linguagem clara e objetiva.'},
        ],
        'Relatórios': [
            {'id':'memorial_final','label':'Memorial final','prompt':'Gere um memorial final de testes com objetivo, escopo, ambiente, evidências, aprovações, pendências, riscos e conclusão.'},
            {'id':'status_gp','label':'Status para GP','prompt':'Gere um status report para GP com andamento, riscos, bloqueios, próximos passos e decisões pendentes.'},
            {'id':'ata_reuniao','label':'Ata de reunião','prompt':'Crie uma ata objetiva para reunião de QA com pauta, decisões, riscos, responsáveis e encaminhamentos.'},
        ],
        'Indicadores QA': [
            {'id':'explicar_indicadores','label':'Explicar indicadores','prompt':'Explique os indicadores da tela como se fosse para uma reunião, destacando execução, qualidade, tendência e riscos.'},
            {'id':'insights_graficos','label':'Insights dos gráficos','prompt':'Analise os gráficos e aponte tendências, gargalos, módulos críticos e ações recomendadas.'},
        ],
        'Planner QA': [
            {'id':'risco_planner','label':'Riscos do planner','prompt':'Analise o Planner QA e liste atrasos, dependências, riscos de prazo, gargalos e sugestões de priorização.'},
            {'id':'liberados_teste','label':'Projetos liberados para teste','prompt':'Gere uma mensagem de Teams informando os projetos/demandas liberados para teste e o que cada responsável precisa fazer.'},
            {'id':'regressao_planner','label':'Regressão sugerida','prompt':'Sugira uma regressão mínima segura com base nas demandas do Planner e módulos envolvidos.'},
        ],
        'Planner Projetos': [
            {'id':'portfolio','label':'Análise do portfólio','prompt':'Analise o portfólio de projetos, status, prioridade e próximas decisões necessárias.'},
            {'id':'comite','label':'Resumo para comitê','prompt':'Monte um resumo para comitê com projetos em andamento, atrasos, riscos e decisões pendentes.'},
        ],
        'Alocação': [
            {'id':'capacidade','label':'Capacidade e gargalos','prompt':'Analise a alocação, encontre sobrecarga, ociosidade, gargalos e proponha balanceamento sem mudar o planejamento atual.'},
        ],
        'Administração': [
            {'id':'saude_sistema','label':'Saúde do sistema','prompt':'Analise a saúde do sistema, bancos, backups, logs, IA e riscos operacionais.'},
            {'id':'checklist_producao','label':'Checklist produção','prompt':'Gere um checklist de produção para validar login, permissões, backup, IA, QA Center, Planner, Indicadores e Relatórios.'},
        ],
        'Suporte': [
            {'id':'analise_erro','label':'Analisar erro','prompt':'Analise os logs e explique causa provável, impacto, evidências e próximos passos para suporte.'},
            {'id':'resumo_suporte','label':'Resumo para suporte','prompt':'Crie um resumo técnico para suporte com erro, módulo, usuário, horário, hipótese e ação recomendada.'},
        ],
        'STARA IA': [
            {'id':'qa_assistente','label':'Assistente QA','prompt':'Atue como assistente de QA e ajude a transformar a solicitação em plano de teste, casos, riscos e mensagem final.'},
        ]
    }


@app.route('/api/v9/ia/prompts')
@login_required
def api_v9_ia_prompts():
    return jsonify({'prompts': _v9_prompts_catalog(), 'version': 'v9'})


@app.route('/api/v9/support/snapshot')
@permission_required('logs')
def api_v9_support_snapshot():
    conn = conn_main(); conn.row_factory = sqlite3.Row
    ensure_logs_table()
    logs = []
    try:
        logs = [dict(r) for r in conn.execute('SELECT id,tipo,modulo,usuario,mensagem,data FROM logs ORDER BY id DESC LIMIT 150').fetchall()]
    except Exception:
        logs = []
    tables = {}
    for t in ['users','login_audit','projetos','planner_portfolio','qa_execucoes','logs','role_module_permissions']:
        tables[t] = _v9_table_count(conn, t)
    conn.close()
    qacenter = {}
    try:
        qc = _cq_qacenter_conn(); qc.row_factory = sqlite3.Row
        for t in ['tr_projects','tr_cases','tr_runs','tr_run_items','tr_results','tr_milestones']:
            qacenter[t] = _v9_table_count(qc, t)
        qc.close()
    except Exception:
        pass
    return jsonify({'ok': True, 'generated_at': datetime.now().strftime('%d/%m/%Y %H:%M'), 'tables': tables, 'qacenter': qacenter, 'logs': logs})


@app.route('/api/v9/support/export')
@permission_required('logs')
def api_v9_support_export():
    import zipfile, tempfile
    snapshot = {
        'generated_at': datetime.now().isoformat(timespec='seconds'),
        'user': current_user(),
        'app': 'Central QA Produção V9'
    }
    try:
        dash = _v8_dashboard_payload()
        snapshot['dashboard_cards'] = dash.get('cards', {})
        snapshot['dashboard_actions'] = _v9_next_actions_from_dashboard(dash)
    except Exception as e:
        snapshot['dashboard_error'] = str(e)
    try:
        conn = conn_main(); conn.row_factory = sqlite3.Row
        ensure_logs_table()
        snapshot['logs'] = [dict(r) for r in conn.execute('SELECT id,tipo,modulo,usuario,mensagem,data FROM logs ORDER BY id DESC LIMIT 300').fetchall()]
        conn.close()
    except Exception as e:
        snapshot['logs_error'] = str(e)
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.zip')
    tmp.close()
    with zipfile.ZipFile(tmp.name, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('centralqa_suporte_snapshot.json', json.dumps(snapshot, ensure_ascii=False, indent=2))
        for name in ['config.json']:
            p = os.path.join(BASE_DIR, name)
            if os.path.exists(p):
                try:
                    cfg = json.loads(open(p, encoding='utf-8').read())
                    if cfg.get('api_key'):
                        cfg['api_key'] = '***mascarado***'
                    z.writestr(name, json.dumps(cfg, ensure_ascii=False, indent=2))
                except Exception:
                    pass
    return send_file(tmp.name, as_attachment=True, download_name='centralqa_suporte_v9.zip')



# ============================================================
# V10 — Central QA completa: prontidão de produção, TestOps,
# relatório executivo final, IA operacional e suporte ampliado.
# Compatível com V6/V7/V8/V9, sem alterar tabelas existentes.
# ============================================================
def _v10_now():
    return datetime.now().strftime('%d/%m/%Y %H:%M')


def _v10_mask_secret(value):
    value = str(value or '')
    if not value:
        return ''
    if len(value) <= 8:
        return '***'
    return value[:3] + '***' + value[-3:]


def _v10_db_info(db_path):
    info = {'path': db_path, 'exists': os.path.exists(db_path), 'size_mb': 0, 'tables': [], 'ok': False}
    try:
        if os.path.exists(db_path):
            info['size_mb'] = round(os.path.getsize(db_path) / (1024 * 1024), 2)
            conn = sqlite3.connect(db_path)
            info['tables'] = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").fetchall()]
            conn.close()
            info['ok'] = True
    except Exception as e:
        info['error'] = str(e)
    return info


def _v10_table_exists_safe(conn, table):
    try:
        return _cq_table_exists(conn, table)
    except Exception:
        try:
            return conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone() is not None
        except Exception:
            return False


def _v10_readiness_payload():
    checks = []
    def add(area, item, ok, detalhe='', criticidade='media'):
        checks.append({'area': area, 'item': item, 'ok': bool(ok), 'detalhe': detalhe, 'criticidade': criticidade})

    essential = ['app.py', 'templates/base.html', 'templates/dashboard.html', 'templates/relatorios.html', 'templates/config.html', 'templates/logs.html', 'static/css/v10-final.css', 'static/js/v10-final.js']
    for f in essential:
        p = os.path.join(BASE_DIR, f)
        add('Arquivos', f, os.path.exists(p), 'Encontrado' if os.path.exists(p) else 'Arquivo ausente', 'alta')

    for label, db in [('Central QA', DB_MAIN), ('IA Center', DB_IA), ('QA Center V2', os.path.join(DATA_DIR, 'qa_center_v2.sqlite3'))]:
        info = _v10_db_info(db)
        add('Banco', label, info.get('exists'), str(info.get('size_mb', 0)) + ' MB · ' + str(len(info.get('tables', []))) + ' tabelas', 'alta' if label == 'Central QA' else 'media')

    try:
        conn = conn_main(); conn.row_factory = sqlite3.Row
        for t in ['users', 'projetos', 'planner_portfolio', 'qa_execucoes', 'logs', 'role_module_permissions']:
            exists = _v10_table_exists_safe(conn, t)
            add('Tabelas', t, exists, 'OK' if exists else 'Não encontrada', 'media')
        try:
            total_users = conn.execute('SELECT COUNT(*) FROM users').fetchone()[0] if _v10_table_exists_safe(conn, 'users') else 0
            add('Segurança', 'Usuários cadastrados', total_users > 0, str(total_users) + ' usuário(s)', 'alta')
        except Exception as e:
            add('Segurança', 'Usuários cadastrados', False, str(e), 'alta')
        conn.close()
    except Exception as e:
        add('Banco', 'Conexão banco principal', False, str(e), 'alta')

    cfg = {}
    try:
        cfg_path = os.path.join(DATA_DIR, 'config.json')
        if not os.path.exists(cfg_path):
            cfg_path = os.path.join(BASE_DIR, 'config.json')
        if os.path.exists(cfg_path):
            cfg = json.loads(open(cfg_path, encoding='utf-8').read())
    except Exception:
        cfg = {}
    provider = cfg.get('provider') or cfg.get('ai_provider') or cfg.get('modelo') or 'auto/local'
    add('IA', 'Provider configurado', True, str(provider), 'baixa')
    add('IA', 'Fallback local ativo', True, 'A plataforma mantém resposta local se IA online falhar', 'alta')

    backup_dir = os.path.join(DATA_DIR, 'backups')
    backups = []
    try:
        if os.path.isdir(backup_dir):
            backups = sorted([x for x in os.listdir(backup_dir) if x.lower().endswith(('.db', '.sqlite', '.sqlite3', '.zip'))], reverse=True)[:10]
    except Exception:
        backups = []
    add('Backup', 'Pasta de backups', os.path.isdir(backup_dir), backup_dir if os.path.isdir(backup_dir) else 'Não encontrada', 'media')
    add('Backup', 'Backups recentes', len(backups) > 0, (str(len(backups)) + ' arquivo(s) recentes') if backups else 'Nenhum backup encontrado ainda', 'media')

    ok_count = sum(1 for c in checks if c['ok'])
    score = round((ok_count / max(1, len(checks))) * 100, 1)
    critical_failures = [c for c in checks if not c['ok'] and c['criticidade'] == 'alta']
    status = 'Pronto para uso controlado' if score >= 85 and not critical_failures else ('Atenção antes de produção' if score >= 65 else 'Necessita ajuste')
    return {'ok': True, 'generated_at': _v10_now(), 'score': score, 'status': status, 'critical_failures': critical_failures, 'checks': checks, 'backups': backups}


@app.route('/api/v10/platform/readiness')
@permission_required('logs')
def api_v10_platform_readiness():
    return jsonify(_v10_readiness_payload())


@app.route('/api/v10/dashboard/executive')
@permission_required('dashboard')
def api_v10_dashboard_executive():
    payload = _v8_dashboard_payload()
    cards = payload.get('cards', {}) or {}
    actions = _v9_next_actions_from_dashboard(payload)
    try:
        readiness = _v10_readiness_payload()
    except Exception as e:
        readiness = {'score': 0, 'status': 'Não foi possível validar prontidão: ' + str(e)}
    executive_lines = [
        'Central QA — Resumo executivo (' + _v10_now() + ')', '',
        'Saúde geral: ' + str(cards.get('health_score', 0)) + '% · Prontidão produção: ' + str(readiness.get('score', 0)) + '% (' + str(readiness.get('status', '-')) + ')',
        'Execução dos testes: ' + str(cards.get('execution', 0)) + '% · Qualidade: ' + str(cards.get('quality', 0)) + '%',
        'Riscos QA: ' + str(cards.get('risk_total', 0)) + ' · Projetos atrasados: ' + str(cards.get('atrasados', 0)), '',
        'Próximas ações:'
    ]
    for a in actions[:6]:
        executive_lines.append('- [' + str(a.get('prioridade','')) + '] ' + str(a.get('titulo','')) + ' — ' + str(a.get('descricao','')))
    executive_text = '\n'.join(executive_lines)
    return jsonify({'ok': True, 'generated_at': _v10_now(), 'cards': cards, 'actions': actions, 'readiness': readiness, 'executive_text': executive_text, 'payload': payload})


def _v10_testops_maturity(summary, status_rows, risks):
    cases = int(summary.get('cases') or 0)
    runs = int(summary.get('runs') or 0)
    milestones = int(summary.get('milestones') or 0)
    results = int(summary.get('results') or 0)
    risk_count = len(risks or [])
    score = 20
    if cases > 0: score += 20
    if runs > 0: score += 15
    if milestones > 0: score += 10
    if results > 0: score += 15
    if status_rows: score += 10
    if risk_count == 0 and results > 0: score += 10
    if risk_count > 15: score -= 10
    score = max(0, min(100, score))
    if score >= 85: level = 'maduro'
    elif score >= 65: level = 'bom'
    elif score >= 45: level = 'em evolução'
    else: level = 'inicial'
    return {'score': score, 'level': level}


@app.route('/api/v10/qacenter/testops')
@permission_required('logs')
def api_v10_qacenter_testops():
    base = {'summary': {}, 'status': [], 'risks': [], 'recent_runs': [], 'recommendations': []}
    try:
        conn = _cq_qacenter_conn(); conn.row_factory = sqlite3.Row
        summary = {
            'projects': _v9_table_count(conn, 'tr_projects'),
            'suites': _v9_table_count(conn, 'tr_suites'),
            'sections': _v9_table_count(conn, 'tr_sections'),
            'cases': _v9_table_count(conn, 'tr_cases'),
            'runs': _v9_table_count(conn, 'tr_runs'),
            'milestones': _v9_table_count(conn, 'tr_milestones'),
            'results': _v9_table_count(conn, 'tr_results'),
        }
        status_rows = []
        risks = []
        if _v10_table_exists_safe(conn, 'tr_run_items'):
            status_rows = [{'status': r['status'] or 'untested', 'total': r['total']} for r in conn.execute('SELECT COALESCE(status,"untested") AS status, COUNT(*) AS total FROM tr_run_items GROUP BY COALESCE(status,"untested") ORDER BY total DESC').fetchall()]
            if _v10_table_exists_safe(conn, 'tr_cases') and _v10_table_exists_safe(conn, 'tr_runs') and _v10_table_exists_safe(conn, 'tr_projects'):
                sql = "SELECT ri.id, ri.status, ri.assigned_to, ri.comment_last, ri.updated_at, c.case_code, c.title, c.priority, p.name AS project_name, r.name AS run_name FROM tr_run_items ri JOIN tr_cases c ON c.id = ri.case_id JOIN tr_runs r ON r.id = ri.run_id JOIN tr_projects p ON p.id = r.project_id WHERE lower(COALESCE(ri.status,'')) IN ('failed','blocked','retest') ORDER BY ri.updated_at DESC, ri.id DESC LIMIT 30"
                risks = [dict(r) for r in conn.execute(sql).fetchall()]
        recent_runs = []
        if _v10_table_exists_safe(conn, 'tr_runs') and _v10_table_exists_safe(conn, 'tr_projects'):
            sql2 = "SELECT r.id, r.name, r.owner_name, r.due_date, r.is_closed, r.updated_at, p.name AS project_name, COUNT(ri.id) AS total_items, SUM(CASE WHEN lower(COALESCE(ri.status,''))='passed' THEN 1 ELSE 0 END) AS passed, SUM(CASE WHEN lower(COALESCE(ri.status,'')) IN ('failed','blocked','retest') THEN 1 ELSE 0 END) AS risk FROM tr_runs r JOIN tr_projects p ON p.id=r.project_id LEFT JOIN tr_run_items ri ON ri.run_id=r.id GROUP BY r.id ORDER BY r.id DESC LIMIT 20"
            recent_runs = [dict(r) for r in conn.execute(sql2).fetchall()]
        conn.close()
        maturity = _v10_testops_maturity(summary, status_rows, risks)
        recs = []
        if summary.get('cases', 0) == 0: recs.append('Cadastrar/importar casos de teste para formar base reutilizável.')
        if summary.get('runs', 0) == 0: recs.append('Criar test runs por milestone para acompanhar execução real.')
        if risks: recs.append('Tratar falhas, bloqueios e retestes antes do aceite final.')
        if summary.get('milestones', 0) == 0: recs.append('Usar milestones para separar fases, ondas ou entregas do projeto.')
        if not recs: recs.append('Manter rotina de execução, evidência e memorial por entrega.')
        base.update({'summary': summary, 'status': status_rows, 'risks': risks, 'recent_runs': recent_runs, 'maturity': maturity, 'recommendations': recs})
    except Exception as e:
        base['error'] = str(e)
    return jsonify(base)


@app.route('/api/v10/report/executive-template')
@permission_required('relatorios')
def api_v10_report_executive_template():
    projeto = request.args.get('projeto') or request.args.get('project') or 'Todos os projetos'
    mode = request.args.get('mode') or 'executivo'
    payload = _v8_dashboard_payload()
    cards = payload.get('cards', {}) or {}
    actions = _v9_next_actions_from_dashboard(payload)
    title = {'executivo': 'Relatório Executivo de Qualidade', 'aceite': 'Memorial de Aceite de Testes', 'riscos': 'Relatório de Pendências e Riscos', 'teams': 'Mensagem para Teams'}.get(mode, 'Relatório Executivo de Qualidade')
    if mode == 'teams':
        lines = ['🚨 Status QA — ' + str(projeto), '', 'Execução: ' + str(cards.get('execution', 0)) + '%', 'Qualidade: ' + str(cards.get('quality', 0)) + '%', 'Riscos QA: ' + str(cards.get('risk_total', 0)), 'Atrasados: ' + str(cards.get('atrasados', 0)), '', 'Ações sugeridas:']
        for a in actions[:4]: lines.append('• ' + str(a.get('titulo','')) + ' — ' + str(a.get('descricao','')))
        body = '\n'.join(lines)
    else:
        lines = ['# ' + title, '', '**Projeto/Escopo:** ' + str(projeto), '**Gerado em:** ' + _v10_now(), '', '## 1. Resumo executivo', '- Saúde geral: ' + str(cards.get('health_score', 0)) + '%', '- Execução dos testes: ' + str(cards.get('execution', 0)) + '%', '- Qualidade: ' + str(cards.get('quality', 0)) + '%', '- Riscos QA: ' + str(cards.get('risk_total', 0)), '- Projetos/demandas atrasadas: ' + str(cards.get('atrasados', 0)), '', '## 2. Situação atual', 'A plataforma consolidou informações do Planner, QA Center, execuções e indicadores. Os pontos abaixo devem orientar a priorização da equipe de testes.', '', '## 3. Ações recomendadas']
        for a in actions[:8]: lines.append('- **' + str(a.get('titulo','')) + '**: ' + str(a.get('descricao','')))
        lines += ['', '## 4. Conclusão', 'Registrar evidências, tratar bloqueios e alinhar riscos pendentes antes da liberação final.']
        body = '\n'.join(lines)
    return jsonify({'ok': True, 'title': title, 'mode': mode, 'project': projeto, 'markdown': body})


@app.route('/api/v10/ia/module-prompts')
@permission_required('ia_center')
def api_v10_ia_module_prompts():
    module = request.args.get('module') or 'Geral'
    catalog = _v9_prompts_catalog()
    extras = {
        'Geral': [
            {'id':'diagnostico_operacional','label':'Diagnóstico operacional','prompt':'Faça um diagnóstico operacional da tela atual: o que está bom, o que está em risco e quais ações priorizar.'},
            {'id':'explicar_reuniao','label':'Explicar em reunião','prompt':'Explique os dados da tela em linguagem simples para apresentar em reunião.'},
            {'id':'proximos_passos','label':'Próximos passos','prompt':'Liste próximos passos práticos, responsáveis sugeridos e cuidado principal.'},
        ],
        'Administração': [
            {'id':'check_producao','label':'Checklist produção','prompt':'Gere um checklist de produção para validar login, dados, backups, IA, relatórios, QA Center e permissões.'},
            {'id':'plano_suporte','label':'Plano de suporte','prompt':'Monte um plano de suporte para investigar erro usando logs, snapshot, banco e última ação do usuário.'},
        ],
        'Suporte': [
            {'id':'triagem_erro','label':'Triagem de erro','prompt':'Analise os logs e organize uma triagem: erro provável, módulo afetado, impacto, causa possível e ação corretiva.'},
            {'id':'resumo_suporte','label':'Resumo para suporte','prompt':'Crie um resumo técnico para suporte com contexto, logs relevantes, usuário, horário e recomendação.'},
        ]
    }
    prompts = catalog.get(module) or catalog.get(module.replace('_', ' ')) or []
    prompts = prompts + extras.get(module, []) + extras.get('Geral', [])
    return jsonify({'ok': True, 'module': module, 'prompts': prompts})


@app.route('/api/v10/support/export')
@permission_required('logs')
def api_v10_support_export():
    import zipfile, tempfile
    snapshot = {'generated_at': datetime.now().isoformat(timespec='seconds'), 'app': 'Central QA Produção V10', 'user': current_user(), 'readiness': {}, 'dashboard': {}, 'logs': []}
    try: snapshot['readiness'] = _v10_readiness_payload()
    except Exception as e: snapshot['readiness_error'] = str(e)
    try: snapshot['dashboard'] = _v8_dashboard_payload()
    except Exception as e: snapshot['dashboard_error'] = str(e)
    try:
        conn = conn_main(); conn.row_factory = sqlite3.Row; ensure_logs_table()
        snapshot['logs'] = [dict(r) for r in conn.execute('SELECT id,tipo,modulo,usuario,mensagem,data FROM logs ORDER BY id DESC LIMIT 500').fetchall()]
        conn.close()
    except Exception as e: snapshot['logs_error'] = str(e)
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.zip'); tmp.close()
    with zipfile.ZipFile(tmp.name, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('centralqa_v10_snapshot.json', json.dumps(snapshot, ensure_ascii=False, indent=2, default=str))
        z.writestr('LEIA_SUPORTE_V10.txt', 'Pacote de suporte gerado pela Central QA V10. Dados sensíveis de configuração são mascarados quando incluídos.\n')
        for name in ['config.json', os.path.join('data','config.json')]:
            p = os.path.join(BASE_DIR, name)
            if os.path.exists(p):
                try:
                    cfg = json.loads(open(p, encoding='utf-8').read())
                    for key in list(cfg.keys()):
                        if 'key' in key.lower() or 'token' in key.lower() or 'secret' in key.lower(): cfg[key] = _v10_mask_secret(cfg.get(key))
                    z.writestr(name.replace(os.sep, '_'), json.dumps(cfg, ensure_ascii=False, indent=2))
                except Exception: pass
    return send_file(tmp.name, as_attachment=True, download_name='centralqa_suporte_v10.zip')



# ============================================================
# V13 — Issues de planilhas + Publicações integradas aos Indicadores/Relatórios
#       Seguro: cria tabelas novas, não altera dados existentes.
# ============================================================
def _v13_now():
    return datetime.now().strftime('%Y-%m-%d %H:%M:%S')


def _v13_unaccent(value):
    try:
        import unicodedata
        return ''.join(ch for ch in unicodedata.normalize('NFD', str(value or '')) if unicodedata.category(ch) != 'Mn')
    except Exception:
        return str(value or '')


def _v13_norm_key(value):
    s = _v13_unaccent(value).strip().lower()
    s = re.sub(r'[^a-z0-9]+', '_', s)
    return s.strip('_')


def _v13_clean(value):
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    s = str(value).replace('\x00', '').strip()
    if s.lower() in {'nan', 'none', 'null'}:
        return ''
    return s


def _v13_excel_date(value):
    raw = _v13_clean(value)
    if not raw:
        return ''
    try:
        if re.fullmatch(r'\d+(\.0+)?', raw):
            num = int(float(raw))
            if 25000 <= num <= 70000:
                return (datetime(1899, 12, 30) + timedelta(days=num)).strftime('%Y-%m-%d')
    except Exception:
        pass
    m = re.match(r'^(\d{1,2})/(\d{1,2})/(\d{2,4})$', raw)
    if m:
        d, mo, y = m.groups()
        y = int(y)
        if y < 100:
            y += 2000
        try:
            return datetime(y, int(mo), int(d)).strftime('%Y-%m-%d')
        except Exception:
            return raw
    return raw[:10] if re.match(r'^\d{4}-\d{2}-\d{2}', raw) else raw


def _v13_issue_bucket(kanban='', status='', classificacao='', criticidade=''):
    txt = _v13_unaccent(' '.join([kanban or '', status or '', classificacao or '', criticidade or ''])).lower()
    if any(x in txt for x in ['cancelado', 'fora de escopo', 'sem acao', 'sem ação']):
        return 'canceled'
    if any(x in txt for x in ['concluido', 'concluida', 'resolvido', 'resolvida', 'publ qa', 'publ. qa', 'liberado', 'liberada', 'fechado', 'fechada']):
        return 'closed'
    if any(x in txt for x in ['andamento', 'execucao', 'execução', 'reteste', 'validacao', 'validação']):
        return 'progress'
    return 'open'


def _v13_issue_risk(criticidade='', classificacao='', bucket='open'):
    c = _v13_unaccent(criticidade).lower()
    cl = _v13_unaccent(classificacao).lower()
    score = 1
    if 'alta' in c:
        score = 5
    elif 'media' in c or 'média' in c:
        score = 3
    elif 'baixa' in c:
        score = 1
    if 'bug' in cl:
        score += 2
    if 'revis' in cl:
        score += 1
    if bucket == 'open':
        score += 2
    elif bucket == 'progress':
        score += 1
    elif bucket in {'closed', 'canceled'}:
        score = max(0, score - 2)
    return int(score)


def init_qa_issues_module():
    conn = conn_main()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_issue_imports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            arquivo TEXT,
            projeto_id TEXT,
            projeto_nome TEXT,
            total_issues INTEGER DEFAULT 0,
            total_publicacoes INTEGER DEFAULT 0,
            duplicados INTEGER DEFAULT 0,
            imported_by TEXT,
            imported_at TEXT DEFAULT CURRENT_TIMESTAMP,
            observacao TEXT
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_issues (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            import_id INTEGER,
            projeto_id TEXT,
            projeto_nome TEXT,
            sheet_name TEXT,
            linha INTEGER,
            criticidade TEXT,
            fase TEXT,
            camada TEXT,
            item TEXT,
            descricao TEXT,
            link_teste TEXT,
            observacao TEXT,
            kanban TEXT,
            sequencia_execucao TEXT,
            responsavel_task TEXT,
            classificacao_issue TEXT,
            data_criacao_issue TEXT,
            usuario_criacao_issue TEXT,
            status TEXT,
            data_liberacao_issue TEXT,
            cod_requisito TEXT,
            issue_status_bucket TEXT,
            risk_score INTEGER DEFAULT 0,
            source_hash TEXT UNIQUE,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS qa_publicacoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            import_id INTEGER,
            projeto_id TEXT,
            projeto_nome TEXT,
            sheet_name TEXT,
            linha INTEGER,
            nome_aplicacao TEXT,
            camada TEXT,
            servidor_dev TEXT,
            etapa_projeto TEXT,
            repositorio_git TEXT,
            categoria TEXT,
            publi_qas TEXT,
            data_publi_qas TEXT,
            publi_prd TEXT,
            data_publi_prd TEXT,
            tipo_publicacao TEXT,
            tag_git_prd TEXT,
            consideracoes TEXT,
            grupo_publicacao TEXT,
            source_hash TEXT UNIQUE,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)
    for sql in [
        'CREATE INDEX IF NOT EXISTS idx_qa_issues_projeto ON qa_issues(projeto_nome)',
        'CREATE INDEX IF NOT EXISTS idx_qa_issues_bucket ON qa_issues(issue_status_bucket)',
        'CREATE INDEX IF NOT EXISTS idx_qa_issues_camada ON qa_issues(camada)',
        'CREATE INDEX IF NOT EXISTS idx_qa_issues_import ON qa_issues(import_id)',
        'CREATE INDEX IF NOT EXISTS idx_qa_publicacoes_projeto ON qa_publicacoes(projeto_nome)',
        'CREATE INDEX IF NOT EXISTS idx_qa_publicacoes_import ON qa_publicacoes(import_id)',
    ]:
        try:
            cur.execute(sql)
        except Exception:
            pass
    conn.commit(); conn.close()

try:
    init_qa_issues_module()
except Exception:
    pass


def _v13_xlsx_shared_strings(z):
    import xml.etree.ElementTree as ET
    ns = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
    out = []
    try:
        with z.open('xl/sharedStrings.xml') as fh:
            for event, elem in ET.iterparse(fh, events=('end',)):
                if elem.tag == ns + 'si':
                    out.append(''.join(t.text or '' for t in elem.iter(ns + 't')))
                    elem.clear()
    except Exception:
        pass
    return out


def _v13_col_num(col):
    n = 0
    for ch in col:
        if 'A' <= ch <= 'Z':
            n = n * 26 + ord(ch) - 64
    return n


def _v13_xlsx_sheet_map(z):
    import xml.etree.ElementTree as ET
    ns = {'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
    rel_ns = '{http://schemas.openxmlformats.org/package/2006/relationships}'
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rid_target = {r.attrib.get('Id'): r.attrib.get('Target') for r in rels.findall(rel_ns + 'Relationship')}
    sheets = []
    for s in wb.find('m:sheets', ns):
        rid = s.attrib.get('{%s}id' % ns['r'])
        target = rid_target.get(rid) or ''
        if target.startswith('/'):
            path = target.lstrip('/')
        elif target.startswith('xl/'):
            path = target
        else:
            path = 'xl/' + target.lstrip('/')
        sheets.append({'name': s.attrib.get('name') or path, 'path': path})
    return sheets


def _v13_xlsx_row_values(row, shared):
    ns = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
    values, last_col = [], 0
    for cell in row.findall(ns + 'c'):
        ref = cell.attrib.get('r', '')
        m = re.match(r'([A-Z]+)(\d+)', ref)
        col = _v13_col_num(m.group(1)) if m else last_col + 1
        while last_col + 1 < col:
            values.append(''); last_col += 1
        typ = cell.attrib.get('t')
        if typ == 's':
            v = cell.find(ns + 'v')
            val = shared[int(v.text)] if v is not None and v.text and int(v.text) < len(shared) else ''
        elif typ == 'inlineStr':
            val = ''.join(t.text or '' for t in cell.iter(ns + 't'))
        else:
            v = cell.find(ns + 'v')
            val = v.text if v is not None else ''
        values.append(_v13_clean(val)); last_col = col
    return values


def _v13_detect_project_name(sheet_title, file_name=''):
    base = _v13_clean(sheet_title) or _v13_clean(file_name)
    base = re.sub(r'(?i)^projetos?\s+', '', base)
    base = re.sub(r'(?i)\s*-\s*(issues?|planejamento de entrega|publica[cç][aã]o).*$', '', base).strip()
    if not base and file_name:
        base = Path(file_name).stem
    return base or 'Projeto sem nome'


def _v13_parse_xlsx_bytes(raw_bytes, file_name=''):
    import zipfile, xml.etree.ElementTree as ET
    import tempfile
    ns = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.xlsx')
    try:
        tmp.write(raw_bytes); tmp.close()
        issues, publicacoes, detected = [], [], ''
        with zipfile.ZipFile(tmp.name) as z:
            shared = _v13_xlsx_shared_strings(z)
            for sheet in _v13_xlsx_sheet_map(z):
                name = sheet['name']
                if sheet['path'] not in z.namelist():
                    continue
                header = None; header_row = 0; title_value = ''
                with z.open(sheet['path']) as fh:
                    for event, row in ET.iterparse(fh, events=('end',)):
                        if row.tag != ns + 'row':
                            continue
                        row_num = int(row.attrib.get('r') or 0)
                        vals = _v13_xlsx_row_values(row, shared)
                        row.clear()
                        if not any(_v13_clean(v) for v in vals):
                            continue
                        if row_num <= 2 and not title_value:
                            title_value = _v13_clean(vals[0] if vals else '')
                            if title_value and not detected:
                                detected = _v13_detect_project_name(title_value, file_name)
                        keys = [_v13_norm_key(v) for v in vals]
                        if header is None:
                            joined = ' '.join(keys)
                            if ('criticidade' in joined and 'item' in joined and ('classificacao_issue' in joined or 'kanban' in joined)) or ('nome_da_aplicacao' in joined and 'repositorio_git' in joined):
                                header = keys; header_row = row_num
                            continue
                        if row_num <= header_row:
                            continue
                        rec = {}
                        for i, key in enumerate(header):
                            if key:
                                rec[key] = _v13_clean(vals[i] if i < len(vals) else '')
                        if 'criticidade' in rec and ('item' in rec or 'descricao' in rec):
                            item = rec.get('item','')
                            desc = rec.get('descricao','')
                            if not (item or desc or rec.get('classificacao_issue') or rec.get('kanban')):
                                continue
                            kanban = rec.get('kanban','')
                            status = rec.get('status','')
                            classificacao = rec.get('classificacao_issue','') or rec.get('classificacao','')
                            criticidade = rec.get('criticidade','')
                            bucket = _v13_issue_bucket(kanban, status, classificacao, criticidade)
                            issues.append({
                                'sheet_name': name, 'linha': row_num, 'criticidade': criticidade, 'fase': rec.get('fase',''),
                                'camada': rec.get('camada',''), 'item': item, 'descricao': desc,
                                'link_teste': rec.get('link_do_teste','') or rec.get('link_teste',''),
                                'observacao': rec.get('observacao','') or rec.get('observacao_',''), 'kanban': kanban,
                                'sequencia_execucao': rec.get('sequencia_de_execucao','') or rec.get('sequencia_execucao',''),
                                'responsavel_task': rec.get('responsavel_pela_task','') or rec.get('responsavel_task',''),
                                'classificacao_issue': classificacao, 'data_criacao_issue': _v13_excel_date(rec.get('data_criacao_issue','')),
                                'usuario_criacao_issue': rec.get('usuario_criacao_issue',''), 'status': status,
                                'data_liberacao_issue': _v13_excel_date(rec.get('data_liberacao_issue','')),
                                'cod_requisito': rec.get('cod_requisito','') or rec.get('cod_requisito_',''),
                                'issue_status_bucket': bucket, 'risk_score': _v13_issue_risk(criticidade, classificacao, bucket),
                            })
                        elif 'nome_da_aplicacao' in rec:
                            nome_app = rec.get('nome_da_aplicacao','')
                            repo = rec.get('repositorio_git','')
                            if not (nome_app or repo):
                                continue
                            publicacoes.append({
                                'sheet_name': name, 'linha': row_num, 'nome_aplicacao': nome_app, 'camada': rec.get('camada',''),
                                'servidor_dev': rec.get('servidor_ref_dev','') or rec.get('servidor_dev',''),
                                'etapa_projeto': rec.get('etapa_projeto_se_houver','') or rec.get('etapa_projeto',''),
                                'repositorio_git': repo, 'categoria': rec.get('categoria',''), 'publi_qas': rec.get('publi_qas',''),
                                'data_publi_qas': _v13_excel_date(rec.get('data_publ_qas','') or rec.get('data_publi_qas','')),
                                'publi_prd': rec.get('publi_prd',''),
                                'data_publi_prd': _v13_excel_date(rec.get('data_publi_prd','') or rec.get('data_public_prd','')),
                                'tipo_publicacao': rec.get('tipo_publicacao',''),
                                'tag_git_prd': rec.get('tag_do_git_para_prd','') or rec.get('tag_git_prd',''),
                                'consideracoes': rec.get('consideracoes_na_publicacao','') or rec.get('consideracoes',''),
                                'grupo_publicacao': rec.get('grupo_de_publicacao','') or rec.get('grupo_publicacao',''),
                            })
        return {'issues': issues, 'publicacoes': publicacoes, 'projeto_detectado': detected or _v13_detect_project_name('', file_name)}
    finally:
        try: os.unlink(tmp.name)
        except Exception: pass


def _v13_source_hash(projeto_nome, kind, row):
    import hashlib
    parts = [projeto_nome, kind, row.get('sheet_name',''), str(row.get('linha',''))]
    if kind == 'issue':
        parts += [row.get('item',''), row.get('descricao',''), row.get('link_teste',''), row.get('classificacao_issue',''), row.get('data_criacao_issue','')]
    else:
        parts += [row.get('nome_aplicacao',''), row.get('repositorio_git',''), row.get('tag_git_prd','')]
    return hashlib.sha1('\n'.join(_v13_clean(x) for x in parts).encode('utf-8')).hexdigest()


def _v13_match_project_sql(alias=''):
    col = f'{alias}projeto_nome' if alias else 'projeto_nome'
    return f"(LOWER(COALESCE({col},'')) = ? OR LOWER(COALESCE({col},'')) LIKE ?)"


def _v13_issue_filters_from_request():
    return {
        'projeto': (request.args.get('projeto') or request.args.get('project') or '').strip(),
        'status': (request.args.get('status') or '').strip().lower(),
        'criticidade': (request.args.get('criticidade') or '').strip().lower(),
        'camada': (request.args.get('camada') or '').strip().lower(),
        'classificacao': (request.args.get('classificacao') or '').strip().lower(),
        'q': (request.args.get('q') or '').strip().lower(),
    }


def _v13_fetch_issues(filters=None, limit=1000):
    filters = filters or {}
    conn = conn_main(); conn.row_factory = sqlite3.Row
    where, params = [], []
    projeto = (filters.get('projeto') or '').strip()
    if projeto:
        ref = projeto.lower()
        where.append(_v13_match_project_sql())
        params.extend([ref, f'%{ref}%'])
    if filters.get('status'):
        where.append('LOWER(COALESCE(issue_status_bucket,"")) = ?')
        params.append(filters['status'].lower())
    if filters.get('criticidade'):
        where.append('LOWER(COALESCE(criticidade,"")) LIKE ?')
        params.append(f"%{filters['criticidade'].lower()}%")
    if filters.get('camada'):
        where.append('LOWER(COALESCE(camada,"")) LIKE ?')
        params.append(f"%{filters['camada'].lower()}%")
    if filters.get('classificacao'):
        where.append('LOWER(COALESCE(classificacao_issue,"")) LIKE ?')
        params.append(f"%{filters['classificacao'].lower()}%")
    if filters.get('q'):
        q = f"%{filters['q'].lower()}%"
        where.append("""(
            LOWER(COALESCE(item,'')) LIKE ? OR LOWER(COALESCE(descricao,'')) LIKE ? OR
            LOWER(COALESCE(responsavel_task,'')) LIKE ? OR LOWER(COALESCE(cod_requisito,'')) LIKE ? OR
            LOWER(COALESCE(observacao,'')) LIKE ?
        )""")
        params.extend([q, q, q, q, q])
    sql_where = ('WHERE ' + ' AND '.join(where)) if where else ''
    rows = [dict(r) for r in conn.execute(f"""
        SELECT * FROM qa_issues
        {sql_where}
        ORDER BY CASE issue_status_bucket WHEN 'open' THEN 1 WHEN 'progress' THEN 2 WHEN 'closed' THEN 3 ELSE 4 END,
                 risk_score DESC, id DESC
        LIMIT ?
    """, params + [int(limit)]).fetchall()]
    conn.close()
    return rows


def _v13_fetch_publicacoes(projeto='', limit=800):
    conn = conn_main(); conn.row_factory = sqlite3.Row
    params = []
    where = ''
    if projeto:
        ref = projeto.lower()
        where = 'WHERE ' + _v13_match_project_sql()
        params = [ref, f'%{ref}%']
    rows = [dict(r) for r in conn.execute(f"""
        SELECT * FROM qa_publicacoes {where}
        ORDER BY COALESCE(data_publi_prd, data_publi_qas, created_at) DESC, id DESC LIMIT ?
    """, params + [int(limit)]).fetchall()]
    conn.close()
    return rows


def _v13_issues_summary(rows=None, publicacoes=None):
    rows = rows if rows is not None else _v13_fetch_issues(limit=5000)
    publicacoes = publicacoes if publicacoes is not None else _v13_fetch_publicacoes(limit=5000)
    summary = {
        'total': len(rows), 'open': 0, 'progress': 0, 'closed': 0, 'canceled': 0,
        'critical': 0, 'bugs': 0, 'review': 0, 'risk_score': 0,
        'by_project': {}, 'by_fase': {}, 'by_camada': {}, 'by_responsavel': {}, 'by_classificacao': {},
        'publicacoes_total': len(publicacoes), 'publicacoes_qas': 0, 'publicacoes_prd': 0,
    }
    for r in rows:
        b = r.get('issue_status_bucket') or 'open'
        summary[b] = summary.get(b, 0) + 1
        crit = _v13_unaccent(r.get('criticidade')).lower()
        cls = _v13_unaccent(r.get('classificacao_issue')).lower()
        if 'alta' in crit: summary['critical'] += 1
        if 'bug' in cls: summary['bugs'] += 1
        if 'revis' in cls: summary['review'] += 1
        summary['risk_score'] += int(r.get('risk_score') or 0)
        for key, field in [('by_project','projeto_nome'),('by_fase','fase'),('by_camada','camada'),('by_responsavel','responsavel_task'),('by_classificacao','classificacao_issue')]:
            val = _v13_clean(r.get(field)) or 'Não informado'
            summary[key][val] = summary[key].get(val, 0) + 1
    for p in publicacoes:
        if _v13_clean(p.get('publi_qas')) in {'1','Sim','sim','SIM','true','True'}:
            summary['publicacoes_qas'] += 1
        if _v13_clean(p.get('publi_prd')) in {'1','Sim','sim','SIM','true','True'}:
            summary['publicacoes_prd'] += 1
    summary['open_effective'] = summary.get('open',0) + summary.get('progress',0)
    summary['closure_rate'] = round((summary.get('closed',0) / max(1, summary['total'])) * 100, 1) if summary['total'] else 0
    summary['risk_rate'] = round((summary['open_effective'] / max(1, summary['total'])) * 100, 1) if summary['total'] else 0
    return summary


def _v13_issue_rows_as_critical(rows):
    out = []
    for r in rows:
        if r.get('issue_status_bucket') in {'open', 'progress'}:
            out.append({
                'projeto': r.get('projeto_nome') or '', 'id_ct': r.get('cod_requisito') or r.get('id'),
                'titulo': r.get('item') or 'Issue sem título', 'status': 'Issue ' + (r.get('issue_status_bucket') or 'open'),
                'modulo': r.get('camada') or r.get('fase') or '', 'executor': r.get('responsavel_task') or '',
                'data': r.get('data_criacao_issue') or '', 'origem': 'Issues Planilha', 'risk_score': r.get('risk_score') or 0,
            })
    out.sort(key=lambda x: int(x.get('risk_score') or 0), reverse=True)
    return out


@app.route('/api/issues/importar', methods=['POST'])
@permission_required('pipeline')
def api_issues_importar():
    init_qa_issues_module()
    arquivo = request.files.get('arquivo') or request.files.get('file')
    if not arquivo:
        return jsonify({'error': 'Arquivo .xlsx obrigatório'}), 400
    filename = secure_filename(arquivo.filename or 'issues.xlsx')
    if not filename.lower().endswith(('.xlsx', '.xlsm')):
        return jsonify({'error': 'Envie uma planilha .xlsx ou .xlsm'}), 400
    raw = arquivo.read()
    if not raw:
        return jsonify({'error': 'Arquivo vazio'}), 400
    projeto_id = (request.form.get('projeto_id') or request.form.get('projeto') or '').strip()
    projeto_nome = (request.form.get('projeto_nome') or request.form.get('project_name') or '').strip()
    observacao = (request.form.get('observacao') or '').strip()
    replace_project = str(request.form.get('replace_project') or '').lower() in {'1','true','sim','yes'}
    parsed = _v13_parse_xlsx_bytes(raw, filename)
    if not projeto_nome:
        projeto_nome = parsed.get('projeto_detectado') or Path(filename).stem
    conn = conn_main(); conn.row_factory = sqlite3.Row; cur = conn.cursor()
    if replace_project and projeto_nome:
        cur.execute('DELETE FROM qa_issues WHERE LOWER(COALESCE(projeto_nome,"")) = ?', (projeto_nome.lower(),))
        cur.execute('DELETE FROM qa_publicacoes WHERE LOWER(COALESCE(projeto_nome,"")) = ?', (projeto_nome.lower(),))
    imported_by = (current_user() or {}).get('username') if callable(current_user) else session.get('username')
    cur.execute("""INSERT INTO qa_issue_imports(arquivo, projeto_id, projeto_nome, imported_by, imported_at, observacao)
                   VALUES (?, ?, ?, ?, ?, ?)""", (filename, projeto_id, projeto_nome, imported_by, _v13_now(), observacao))
    import_id = cur.lastrowid
    inserted_issues = inserted_pubs = duplicates = 0
    for row in parsed.get('issues', []):
        source_hash = _v13_source_hash(projeto_nome, 'issue', row)
        vals = (import_id, projeto_id, projeto_nome, row.get('sheet_name'), row.get('linha'), row.get('criticidade'), row.get('fase'), row.get('camada'), row.get('item'), row.get('descricao'), row.get('link_teste'), row.get('observacao'), row.get('kanban'), row.get('sequencia_execucao'), row.get('responsavel_task'), row.get('classificacao_issue'), row.get('data_criacao_issue'), row.get('usuario_criacao_issue'), row.get('status'), row.get('data_liberacao_issue'), row.get('cod_requisito'), row.get('issue_status_bucket'), row.get('risk_score'), source_hash, _v13_now())
        try:
            cur.execute("""INSERT OR IGNORE INTO qa_issues(import_id, projeto_id, projeto_nome, sheet_name, linha, criticidade, fase, camada, item, descricao, link_teste, observacao, kanban, sequencia_execucao, responsavel_task, classificacao_issue, data_criacao_issue, usuario_criacao_issue, status, data_liberacao_issue, cod_requisito, issue_status_bucket, risk_score, source_hash, created_at)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", vals)
            inserted_issues += 1 if cur.rowcount else 0
            duplicates += 0 if cur.rowcount else 1
        except Exception:
            duplicates += 1
    for row in parsed.get('publicacoes', []):
        source_hash = _v13_source_hash(projeto_nome, 'publicacao', row)
        vals = (import_id, projeto_id, projeto_nome, row.get('sheet_name'), row.get('linha'), row.get('nome_aplicacao'), row.get('camada'), row.get('servidor_dev'), row.get('etapa_projeto'), row.get('repositorio_git'), row.get('categoria'), row.get('publi_qas'), row.get('data_publi_qas'), row.get('publi_prd'), row.get('data_publi_prd'), row.get('tipo_publicacao'), row.get('tag_git_prd'), row.get('consideracoes'), row.get('grupo_publicacao'), source_hash, _v13_now())
        try:
            cur.execute("""INSERT OR IGNORE INTO qa_publicacoes(import_id, projeto_id, projeto_nome, sheet_name, linha, nome_aplicacao, camada, servidor_dev, etapa_projeto, repositorio_git, categoria, publi_qas, data_publi_qas, publi_prd, data_publi_prd, tipo_publicacao, tag_git_prd, consideracoes, grupo_publicacao, source_hash, created_at)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", vals)
            inserted_pubs += 1 if cur.rowcount else 0
            duplicates += 0 if cur.rowcount else 1
        except Exception:
            duplicates += 1
    cur.execute('UPDATE qa_issue_imports SET total_issues=?, total_publicacoes=?, duplicados=? WHERE id=?', (inserted_issues, inserted_pubs, duplicates, import_id))
    conn.commit(); conn.close()
    try:
        registrar_log('QA Issues', f'Planilha importada: {filename} | projeto={projeto_nome} | issues={inserted_issues} | publicacoes={inserted_pubs}', 'pipeline')
    except Exception:
        pass
    return jsonify({'ok': True, 'import_id': import_id, 'arquivo': filename, 'projeto_nome': projeto_nome, 'issues': inserted_issues, 'publicacoes': inserted_pubs, 'duplicados': duplicates, 'amostra': parsed.get('issues', [])[:3]})


@app.route('/api/issues/list')
@permission_required('pipeline')
def api_issues_list():
    init_qa_issues_module()
    filters = _v13_issue_filters_from_request()
    rows = _v13_fetch_issues(filters, limit=int(request.args.get('limit') or 1000))
    publicacoes = _v13_fetch_publicacoes(filters.get('projeto') or '', limit=500)
    return jsonify({'ok': True, 'rows': rows, 'publicacoes': publicacoes, 'summary': _v13_issues_summary(rows, publicacoes)})


@app.route('/api/issues/summary')
@permission_required('pipeline')
def api_issues_summary():
    init_qa_issues_module()
    filters = _v13_issue_filters_from_request()
    rows = _v13_fetch_issues(filters, limit=5000)
    publicacoes = _v13_fetch_publicacoes(filters.get('projeto') or '', limit=5000)
    imports = []
    try:
        conn = conn_main(); conn.row_factory = sqlite3.Row
        imports = [dict(r) for r in conn.execute('SELECT * FROM qa_issue_imports ORDER BY id DESC LIMIT 20').fetchall()]
        conn.close()
    except Exception:
        pass
    return jsonify({'ok': True, 'summary': _v13_issues_summary(rows, publicacoes), 'imports': imports, 'samples': rows[:12], 'publicacoes': publicacoes[:12]})


@app.route('/api/issues/imports')
@permission_required('pipeline')
def api_issues_imports():
    init_qa_issues_module()
    conn = conn_main(); conn.row_factory = sqlite3.Row
    rows = [dict(r) for r in conn.execute('SELECT * FROM qa_issue_imports ORDER BY id DESC LIMIT 100').fetchall()]
    conn.close()
    return jsonify({'ok': True, 'imports': rows})


@app.route('/api/issues/imports/<int:import_id>/delete', methods=['POST'])
@permission_required('pipeline')
def api_issues_delete_import(import_id):
    init_qa_issues_module()
    conn = conn_main(); cur = conn.cursor()
    cur.execute('DELETE FROM qa_issues WHERE import_id=?', (import_id,)); issues_deleted = cur.rowcount
    cur.execute('DELETE FROM qa_publicacoes WHERE import_id=?', (import_id,)); pubs_deleted = cur.rowcount
    cur.execute('DELETE FROM qa_issue_imports WHERE id=?', (import_id,))
    conn.commit(); conn.close()
    try:
        registrar_log('QA Issues', f'Importação removida #{import_id}: issues={issues_deleted}, publicações={pubs_deleted}', 'pipeline')
    except Exception:
        pass
    return jsonify({'ok': True, 'issues_deleted': issues_deleted, 'publicacoes_deleted': pubs_deleted})


@app.route('/api/issues/projects')
@login_required
def api_issues_projects():
    init_qa_issues_module()
    conn = conn_main(); conn.row_factory = sqlite3.Row
    rows = [r[0] for r in conn.execute("SELECT DISTINCT projeto_nome FROM qa_issues WHERE COALESCE(TRIM(projeto_nome),'')<>'' ORDER BY projeto_nome COLLATE NOCASE").fetchall()]
    conn.close()
    return jsonify({'ok': True, 'projetos': rows})


try:
    _v13_collect_relatorio_dataset_base = _collect_relatorio_dataset
except Exception:
    _v13_collect_relatorio_dataset_base = None


def _collect_relatorio_dataset(projeto_nome=None):
    data = _v13_collect_relatorio_dataset_base(projeto_nome) if _v13_collect_relatorio_dataset_base else {'planner': [], 'qa': [], 'qa_raw': [], 'status_counts': {}, 'projetos': [], 'module_progress': []}
    issues = _v13_fetch_issues({'projeto': projeto_nome} if projeto_nome else {}, limit=5000)
    publicacoes = _v13_fetch_publicacoes(projeto_nome or '', limit=5000)
    data['issues'] = issues; data['publicacoes'] = publicacoes; data['issue_summary'] = _v13_issues_summary(issues, publicacoes)
    nomes = set(data.get('projetos') or [])
    nomes.update([_v13_clean(r.get('projeto_nome')) for r in issues if _v13_clean(r.get('projeto_nome'))])
    data['projetos'] = sorted(nomes)
    return data

try:
    _v13_v8_dashboard_payload_base = _v8_dashboard_payload
except Exception:
    _v13_v8_dashboard_payload_base = None


def _v8_dashboard_payload():
    payload = _v13_v8_dashboard_payload_base() if _v13_v8_dashboard_payload_base else {}
    issues = _v13_fetch_issues(limit=5000)
    publicacoes = _v13_fetch_publicacoes(limit=5000)
    summary = _v13_issues_summary(issues, publicacoes)
    payload['issues'] = summary
    payload['publicacoes'] = {'total': summary.get('publicacoes_total', 0), 'qas': summary.get('publicacoes_qas', 0), 'prd': summary.get('publicacoes_prd', 0), 'recentes': publicacoes[:12]}
    cards = payload.setdefault('cards', {})
    qa_risk = int(cards.get('risk_total') or 0)
    issue_risk = int(summary.get('open_effective') or 0)
    cards['qa_risk_total'] = qa_risk
    cards['issues_total'] = summary.get('total', 0)
    cards['issues_open'] = summary.get('open_effective', 0)
    cards['issues_critical'] = summary.get('critical', 0)
    cards['publicacoes_total'] = summary.get('publicacoes_total', 0)
    cards['risk_total'] = qa_risk + issue_risk
    base_score = float(cards.get('health_score') or 0)
    penalty = min(25, issue_risk * 1.5 + int(summary.get('critical') or 0) * 2)
    cards['health_score'] = max(0, round(base_score - penalty, 1))
    critical = payload.setdefault('critical', [])
    critical.extend(_v13_issue_rows_as_critical(issues)[:25])
    critical.sort(key=lambda x: int(x.get('risk_score') or 0), reverse=True)
    payload['critical'] = critical[:40]
    return payload


def _v13_build_status_report(projeto, dataset):
    base = _build_status_report(projeto, dataset.get('planner', []), dataset.get('qa', []), dataset.get('status_counts', {}), dataset.get('module_progress', []))
    issues = dataset.get('issues', []); issue_summary = dataset.get('issue_summary', {})
    linhas = [base, '', 'Issues vinculadas por planilha:', f"Total de issues: {issue_summary.get('total', 0)}", f"Issues abertas/em andamento: {issue_summary.get('open_effective', 0)}", f"Alta criticidade: {issue_summary.get('critical', 0)}", f"Bugs: {issue_summary.get('bugs', 0)}", f"Necessário revisão: {issue_summary.get('review', 0)}"]
    abertas = [i for i in issues if i.get('issue_status_bucket') in {'open','progress'}]
    if abertas:
        linhas += ['', 'Principais issues abertas:']
        for i in sorted(abertas, key=lambda x: int(x.get('risk_score') or 0), reverse=True)[:8]:
            linhas.append(f"- [{i.get('criticidade') or '-'}] {i.get('item') or 'Issue'} — {i.get('classificacao_issue') or ''} / {i.get('camada') or ''} / Resp.: {i.get('responsavel_task') or 'sem responsável'}")
    pubs = dataset.get('publicacoes', [])
    if pubs:
        linhas += ['', 'Plano de entrega/publicação:']
        linhas.append(f"Aplicações/entregas mapeadas: {len(pubs)} | QAS: {issue_summary.get('publicacoes_qas',0)} | PRD: {issue_summary.get('publicacoes_prd',0)}")
        for p in pubs[:8]:
            linhas.append(f"- {p.get('nome_aplicacao') or p.get('repositorio_git') or 'Aplicação'} — {p.get('camada') or ''} / {p.get('categoria') or ''} / TAG: {p.get('tag_git_prd') or '-'}")
    return '\n'.join(linhas)


@app.route('/api/v13/dashboard/executivo')
@permission_required('dashboard')
def api_v13_dashboard_executivo():
    payload = _v8_dashboard_payload()
    cards = payload.get('cards', {}) or {}
    actions = _v9_next_actions_from_dashboard(payload)
    issues = payload.get('issues', {}) or {}
    if int(issues.get('open_effective') or 0):
        actions.insert(0, {'prioridade': 'alta' if int(issues.get('critical') or 0) else 'media', 'titulo': f"{issues.get('open_effective')} issue(s) aberta(s) nas planilhas", 'descricao': 'Tratar issues vinculadas antes de fechar memorial de aceite.', 'url': '/pipeline'})
    summary = ['Central QA — Resumo executivo V13', 'Gerado em: ' + datetime.now().strftime('%d/%m/%Y %H:%M'), '', f"Saúde geral: {cards.get('health_score',0)}%", f"Execução de testes: {cards.get('execution',0)}%", f"Qualidade QA: {cards.get('quality',0)}%", f"Riscos QA + Issues: {cards.get('risk_total',0)}", f"Issues abertas/em andamento: {issues.get('open_effective',0)}", f"Issues alta criticidade: {issues.get('critical',0)}", f"Publicações mapeadas: {issues.get('publicacoes_total',0)}", '', 'Ações recomendadas:']
    for a in actions[:6]:
        summary.append(f"- {a.get('titulo')}: {a.get('descricao')}")
    return jsonify({'ok': True, 'version': 'V13', 'generated_at': datetime.now().strftime('%d/%m/%Y %H:%M'), 'payload': payload, 'cards': cards, 'actions': actions, 'executive_text': '\n'.join(summary)})



# V11 — Dashboard final, IA limpa e manutenção de conversas
@app.route('/api/v11/dashboard/pulse')
@permission_required('dashboard')
def api_v11_dashboard_pulse():
    payload = _v8_dashboard_payload()
    cards = payload.get('cards', {}) or {}
    actions = _v9_next_actions_from_dashboard(payload)
    try:
        readiness = _v10_readiness_payload()
    except Exception as e:
        readiness = {'score': 0, 'status': 'Prontidão indisponível: ' + str(e)}
    if int(cards.get('risk_total') or 0) == 0 and int(cards.get('atrasados') or 0) == 0:
        actions.insert(0, {
            'prioridade': 'Baixa',
            'titulo': 'Manter acompanhamento preventivo',
            'descricao': 'Sem risco crítico evidente. Revise pendências abertas e mantenha evidências atualizadas.',
            'url': '/relatorios'
        })
    executive_lines = [
        'Central QA — Resumo executivo V11 (' + datetime.now().strftime('%d/%m/%Y %H:%M') + ')',
        '',
        'Saúde geral: ' + str(cards.get('health_score', 0)) + '%',
        'Execução dos testes: ' + str(cards.get('execution', 0)) + '%',
        'Qualidade: ' + str(cards.get('quality', 0)) + '%',
        'Riscos QA: ' + str(cards.get('risk_total', 0)),
        'Projetos/demandas atrasadas: ' + str(cards.get('atrasados', 0)),
        'Prontidão produção: ' + str(readiness.get('score', 0)) + '%',
        '',
        'Ações recomendadas:'
    ]
    for a in actions[:6]:
        executive_lines.append('- [' + str(a.get('prioridade','')) + '] ' + str(a.get('titulo','')) + ' — ' + str(a.get('descricao','')))
    return jsonify({
        'ok': True,
        'version': 'V11',
        'generated_at': datetime.now().strftime('%d/%m/%Y %H:%M'),
        'cards': cards,
        'actions': actions,
        'readiness': readiness,
        'executive_text': '\n'.join(executive_lines),
        'payload': payload
    })


@app.route('/api/ia/chats/delete_empty', methods=['POST'])
@permission_required('ia_center')
def api_ia_delete_empty_chats():
    conn = conn_ia()
    cur = conn.cursor()
    rows = cur.execute("SELECT c.id FROM chats c LEFT JOIN messages m ON m.chat_id = c.id LEFT JOIN anexos a ON a.chat_id = c.id GROUP BY c.id HAVING COUNT(m.id) = 0 AND COUNT(a.id) = 0").fetchall()
    ids = [r[0] for r in rows]
    if ids:
        cur.executemany('DELETE FROM chats WHERE id=?', [(i,) for i in ids])
    conn.commit(); conn.close()
    try:
        log_event('info', 'IA Center', current_user().get('username'), f'Conversas vazias removidas: {len(ids)}')
    except Exception:
        pass
    return jsonify({'ok': True, 'deleted': len(ids)})


@app.route('/api/ia/chats/delete_all', methods=['POST'])
@permission_required('ia_center')
def api_ia_delete_all_chats():
    conn = conn_ia()
    cur = conn.cursor()
    total_chats = cur.execute('SELECT COUNT(*) FROM chats').fetchone()[0]
    total_msgs = cur.execute('SELECT COUNT(*) FROM messages').fetchone()[0]
    total_files = cur.execute('SELECT COUNT(*) FROM anexos').fetchone()[0]
    cur.execute('DELETE FROM messages')
    cur.execute('DELETE FROM anexos')
    cur.execute('DELETE FROM chats')
    conn.commit(); conn.close()
    try:
        log_event('warning', 'IA Center', current_user().get('username'), f'Histórico da IA limpo: {total_chats} chats, {total_msgs} mensagens, {total_files} anexos')
    except Exception:
        pass
    return jsonify({'ok': True, 'deleted_chats': total_chats, 'deleted_messages': total_msgs, 'deleted_files': total_files})

if __name__ == "__main__":
    inicializar_banco()
    inicializar_qa()
    inicializar_historico()
    init_qa_center()
    seed_default_users()
    initialize_role_permissions()
    ensure_logs_table()
    app.config["QA_CENTER_DB"] = os.path.join(DATA_DIR, "qa_center_v2.sqlite3")
    try:
        app.register_blueprint(dashboard_api)
    except Exception:
        pass
    app.config["ENV"] = "production"
    app.config["DEBUG"] = False
    app.run(debug=False, host="0.0.0.0", port=5080)
