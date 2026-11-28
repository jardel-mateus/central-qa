from __future__ import annotations

import csv
import glob
import json
import os
import re
import sqlite3
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Iterable, List, Dict, Any
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse

from bs4 import BeautifulSoup
import requests
try:
    requests.packages.urllib3.disable_warnings()
except Exception:
    pass

try:
    from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeoutError
except Exception:  # Playwright é opcional; primeiro tentamos via requests.
    sync_playwright = None
    class PlaywrightTimeoutError(Exception):
        pass

DB = "glpi_dashboard.db"
CONFIG_FILE = "config.json"
CSV_GLOBS = ["glpi*.csv", "*.csv"]

STATUS_MAP = {
    "novo": "novo",
    "em atendimento (atribuído)": "andamento",
    "em atendimento": "andamento",
    "processando (atribuído)": "andamento",
    "pendente": "pendente",
    "solucionado": "resolvido",
    "solucionado (atribuído)": "resolvido",
    "fechado": "fechado",
}


def config_path(base_dir: str = ".") -> str:
    return os.path.join(base_dir, CONFIG_FILE)


def load_config(base_dir: str = ".") -> Dict[str, Any]:
    path = config_path(base_dir)
    if not os.path.exists(path):
        return {}
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def connect_db(db_path: str = DB) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: str = DB) -> None:
    conn = connect_db(db_path)
    cur = conn.cursor()
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS tickets (
            ticket_id TEXT PRIMARY KEY,
            title TEXT,
            title_short TEXT,
            entity TEXT,
            status TEXT,
            status_bucket TEXT,
            pending_reason TEXT,
            opening_date TEXT,
            opened_at TEXT,
            last_update TEXT,
            updated_at TEXT,
            sla_due_date TEXT,
            observer_group TEXT,
            category TEXT,
            category_short TEXT,
            progress_due TEXT,
            observer_user TEXT,
            last_editor TEXT,
            ticket_type TEXT,
            technician TEXT,
            requester TEXT,
            priority TEXT,
            system_name TEXT,
            lead_hours REAL,
            snapshot_source TEXT,
            imported_at TEXT
        )
        """
    )
    cur.execute("CREATE INDEX IF NOT EXISTS idx_tickets_opening_date ON tickets(opening_date)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_tickets_status_bucket ON tickets(status_bucket)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_tickets_technician ON tickets(technician)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_tickets_system_name ON tickets(system_name)")
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS snapshots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_name TEXT NOT NULL,
            row_count INTEGER NOT NULL,
            imported_at TEXT NOT NULL
        )
        """
    )
    conn.commit()
    conn.close()



def normalize_glpi_base_url(value: Any) -> str:
    """Normaliza a URL base do GLPI.

    Aceita tanto a raiz do GLPI quanto URLs como:
    - https://servidor/glpi/front/login.php
    - https://servidor/front/login.php

    A sincronização precisa da raiz para montar /front/login.php e /front/report.dynamic.php.
    """
    text = normalize_text(value).rstrip("/")
    if not text:
        return ""
    try:
        parsed = urlparse(text)
        if parsed.scheme and parsed.netloc:
            path = parsed.path or ""
            lower_path = path.lower()
            if "/front/" in lower_path:
                idx = lower_path.index("/front/")
                root_path = path[:idx]
                return f"{parsed.scheme}://{parsed.netloc}{root_path}".rstrip("/")
            if lower_path.endswith("/front"):
                root_path = path[:-len("/front")]
                return f"{parsed.scheme}://{parsed.netloc}{root_path}".rstrip("/")
            if lower_path.endswith(".php"):
                root_path = path.rsplit("/", 1)[0]
                return f"{parsed.scheme}://{parsed.netloc}{root_path}".rstrip("/")
    except Exception:
        pass
    return text

def normalize_text(value: Any, default: str = "") -> str:
    if value is None:
        return default
    text = str(value).strip().strip('"')
    if text.lower() in {"nan", "none"}:
        return default
    return text


def parse_datetime(value: Any) -> str:
    text = normalize_text(value)
    if not text:
        return ""
    text = text.replace("/", "-")
    for fmt in (
        "%d-%m-%Y %H:%M",
        "%d-%m-%Y %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%d %H:%M:%S",
        "%d-%m-%Y",
        "%Y-%m-%d",
    ):
        try:
            return datetime.strptime(text, fmt).strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            pass
    return text


def only_date(value: str) -> str:
    return value[:10] if value else ""


def normalize_name(value: Any, fallback: str) -> str:
    text = normalize_text(value)
    if not text:
        return fallback
    for sep in ("|", ";", " / ", " - "):
        if sep in text:
            text = text.split(sep)[0]
    text = re.sub(r"\(.*?\)", "", text)
    if "@" in text:
        text = text.split("@")[0]
    text = re.sub(r"[._-]", " ", text)
    parts = [p for p in text.split() if p]
    uniq: List[str] = []
    for p in parts:
        lower = p.lower()
        if lower not in uniq:
            uniq.append(lower)
    final = " ".join(uniq[:3]).title().strip()
    return final or fallback


def normalize_category(category: Any) -> str:
    text = normalize_text(category)
    if not text:
        return "Outros"
    parts = [p.strip() for p in text.split(">") if p.strip()]
    if len(parts) >= 2:
        return parts[-1]
    return text


def detect_system(category: Any, title: Any) -> str:
    text = f"{normalize_text(category)} {normalize_text(title)}".lower()
    if "sequor" in text:
        return "Sequor"
    if "qms" in text:
        return "QMS"
    if "aps" in text:
        return "APS"
    if "coleta" in text:
        return "Coleta"
    if "tableau" in text:
        return "Tableau"
    if "acess" in text:
        return "Acessos"
    if "sap" in text:
        return "SAP"
    return "Outros"


def normalize_status_bucket(status: Any) -> str:
    return STATUS_MAP.get(normalize_text(status).lower(), "outros")


def parse_id(value: Any) -> str:
    return re.sub(r"\D", "", normalize_text(value))


def calc_lead_hours(opened_at: str, updated_at: str, status_bucket: str, progress_due: str) -> float:
    if not opened_at:
        return 0.0
    try:
        start = datetime.strptime(opened_at, "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return 0.0

    if status_bucket not in {"resolvido", "fechado"}:
        end = datetime.now()
    else:
        end_text = updated_at or progress_due
        try:
            end = datetime.strptime(end_text, "%Y-%m-%d %H:%M:%S") if end_text else datetime.now()
        except ValueError:
            end = datetime.now()

    diff = (end - start).total_seconds() / 3600.0
    return round(max(diff, 0.0), 2)


def normalize_row(row: Dict[str, Any], source_name: str) -> Dict[str, Any]:
    ticket_id = parse_id(row.get("ID") or row.get('"ID"') or row.get('\ufeff"ID"'))
    title = normalize_text(row.get("Título"))
    status = normalize_text(row.get("Status"))
    category = normalize_text(row.get("Categoria"))
    opened_at = parse_datetime(row.get("Data de abertura"))
    updated_at = parse_datetime(row.get("Última atualização"))
    progress_due = parse_datetime(row.get("Tempo para solução + Progresso"))
    technician = normalize_name(row.get("Atribuído - Técnico"), "Sem técnico")
    requester = normalize_name(row.get("Requerente - Requerente"), "Sem requerente")
    status_bucket = normalize_status_bucket(status)

    return {
        "ticket_id": ticket_id,
        "title": title,
        "title_short": title[:95] + "…" if len(title) > 96 else title,
        "entity": normalize_text(row.get("Entidade")),
        "status": status,
        "status_bucket": status_bucket,
        "pending_reason": normalize_text(row.get("Motivo de pendência")),
        "opening_date": only_date(opened_at),
        "opened_at": opened_at,
        "last_update": only_date(updated_at),
        "updated_at": updated_at,
        "sla_due_date": parse_datetime(row.get("SLA - SLA Nível de escalação")),
        "observer_group": normalize_text(row.get("Observador - Grupo observador")),
        "category": category,
        "category_short": normalize_category(category),
        "progress_due": progress_due,
        "observer_user": normalize_name(row.get("Observador - Observador"), ""),
        "last_editor": normalize_name(row.get("Última edição por"), ""),
        "ticket_type": normalize_text(row.get("Tipo")),
        "technician": technician,
        "requester": requester,
        "priority": normalize_text(row.get("Prioridade")),
        "system_name": detect_system(category, title),
        "lead_hours": calc_lead_hours(opened_at, updated_at, status_bucket, progress_due),
        "snapshot_source": source_name,
        "imported_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    }


def read_csv_rows(csv_path: str) -> List[Dict[str, Any]]:
    with open(csv_path, "r", encoding="utf-8-sig", newline="") as f:
        sample = f.read(4096)
        f.seek(0)
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=";,")
            delimiter = dialect.delimiter
        except csv.Error:
            delimiter = ","
        reader = csv.DictReader(f, delimiter=delimiter)
        rows: List[Dict[str, Any]] = []
        for raw in reader:
            fixed = {}
            for k, v in raw.items():
                if k is None:
                    continue
                key = k.replace("\ufeff", "").strip().strip('"')
                fixed[key] = v
            rows.append(fixed)
        return rows


def upsert_tickets(tickets: Iterable[Dict[str, Any]], db_path: str = DB) -> int:
    conn = connect_db(db_path)
    cur = conn.cursor()
    total = 0
    for t in tickets:
        if not t.get("ticket_id"):
            continue
        cur.execute(
            """
            INSERT INTO tickets (
                ticket_id, title, title_short, entity, status, status_bucket,
                pending_reason, opening_date, opened_at, last_update, updated_at,
                sla_due_date, observer_group, category, category_short, progress_due,
                observer_user, last_editor, ticket_type, technician, requester,
                priority, system_name, lead_hours, snapshot_source, imported_at
            ) VALUES (
                :ticket_id, :title, :title_short, :entity, :status, :status_bucket,
                :pending_reason, :opening_date, :opened_at, :last_update, :updated_at,
                :sla_due_date, :observer_group, :category, :category_short, :progress_due,
                :observer_user, :last_editor, :ticket_type, :technician, :requester,
                :priority, :system_name, :lead_hours, :snapshot_source, :imported_at
            )
            ON CONFLICT(ticket_id) DO UPDATE SET
                title=excluded.title,
                title_short=excluded.title_short,
                entity=excluded.entity,
                status=excluded.status,
                status_bucket=excluded.status_bucket,
                pending_reason=excluded.pending_reason,
                opening_date=excluded.opening_date,
                opened_at=excluded.opened_at,
                last_update=excluded.last_update,
                updated_at=excluded.updated_at,
                sla_due_date=excluded.sla_due_date,
                observer_group=excluded.observer_group,
                category=excluded.category,
                category_short=excluded.category_short,
                progress_due=excluded.progress_due,
                observer_user=excluded.observer_user,
                last_editor=excluded.last_editor,
                ticket_type=excluded.ticket_type,
                technician=excluded.technician,
                requester=excluded.requester,
                priority=excluded.priority,
                system_name=excluded.system_name,
                lead_hours=excluded.lead_hours,
                snapshot_source=excluded.snapshot_source,
                imported_at=excluded.imported_at
            """,
            t,
        )
        total += 1
    conn.commit()
    conn.close()
    return total


def register_snapshot(source_name: str, row_count: int, db_path: str = DB) -> None:
    conn = connect_db(db_path)
    conn.execute(
        "INSERT INTO snapshots(source_name, row_count, imported_at) VALUES (?, ?, ?)",
        (source_name, row_count, datetime.now().strftime("%Y-%m-%d %H:%M:%S")),
    )
    conn.commit()
    conn.close()


def import_rows(rows: List[Dict[str, Any]], source_name: str, db_path: str = DB) -> int:
    tickets = [normalize_row(row, source_name) for row in rows]
    count = upsert_tickets(tickets, db_path=db_path)
    register_snapshot(source_name, count, db_path=db_path)
    return count


def import_csv(csv_path: str, db_path: str = DB) -> int:
    source_name = Path(csv_path).name
    rows = read_csv_rows(csv_path)
    return import_rows(rows, source_name, db_path=db_path)


def discover_csv_files(base_dir: str = ".") -> List[str]:
    found = []
    for pattern in CSV_GLOBS:
        found.extend(glob.glob(os.path.join(base_dir, pattern)))
    files = []
    for path in found:
        name = os.path.basename(path).lower()
        if name.endswith(".csv") and "glpi" in name:
            files.append(path)
    return sorted(set(files), key=lambda p: (os.path.getmtime(p), p), reverse=True)


def _guess_login_fields(page) -> tuple[str | None, str | None, str | None]:
    html = page.content()
    soup = BeautifulSoup(html, "html.parser")
    user_field = None
    pass_field = None
    remember_field = None
    for inp in soup.find_all("input"):
        name = (inp.get("name") or "").strip()
        itype = (inp.get("type") or "").lower()
        if not name:
            continue
        if itype in {"text", "email"} and user_field is None:
            user_field = name
        elif itype == "password" and pass_field is None:
            pass_field = name
        elif itype == "checkbox" and remember_field is None:
            remember_field = name
    if not user_field:
        for inp in soup.find_all("input"):
            name = (inp.get("name") or "").strip()
            if name.startswith("fielda"):
                user_field = name
                break
    if not pass_field:
        for inp in soup.find_all("input"):
            name = (inp.get("name") or "").strip()
            if name.startswith("fieldb"):
                pass_field = name
                break
    if not remember_field:
        for inp in soup.find_all("input"):
            name = (inp.get("name") or "").strip()
            if name.startswith("fieldc"):
                remember_field = name
                break
    return user_field, pass_field, remember_field


def _is_detail_url(url: str) -> bool:
    """Retorna True quando a URL parece ser tela individual, não listagem.

    Ex.: /front/ticket.form.php?id=123 não possui exportação de lista.
    """
    parsed = urlparse(normalize_text(url))
    path = (parsed.path or "").lower()
    params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    if any(x in path for x in ["ticket.form.php", "problem.form.php", "change.form.php", "knowbaseitem.form.php"]):
        return True
    # Muitas telas .form.php com id são páginas de detalhe.
    if path.endswith(".form.php") and params.get("id") and not any(k.startswith("criteria") for k in params):
        return True
    return False


def _detail_url_error(source_url: str) -> RuntimeError:
    return RuntimeError(
        "A URL configurada é de um chamado/tela individual do GLPI, não de uma listagem exportável. "
        "Abra o GLPI em Assistência > Chamados, aplique o filtro que deseja ver no dashboard, "
        "copie a URL da tela de lista/pesquisa ou use o link direto de exportação CSV. "
        f"URL recebida: {source_url}"
    )


def _looks_like_html_detail(html: str, url: str = "") -> bool:
    lower = (html or "")[:3000].lower()
    if _is_detail_url(url):
        return True
    # GLPI em pt costuma mostrar <title>Chamado (#123) ...</title> na tela individual.
    if "<title>chamado (#" in lower or "<h1" in lower and "chamado" in lower and "#" in lower:
        return True
    return False


def _absolute_url(base_url: str, href: str) -> str:
    href = normalize_text(href)
    if not href:
        return ""
    return urljoin(base_url.rstrip("/") + "/", href)


def _find_export_links_from_html(html: str, current_url: str, base_url: str) -> List[str]:
    """Procura links de exportação CSV no HTML da listagem do GLPI."""
    links: List[str] = []
    try:
        soup = BeautifulSoup(html or "", "html.parser")
        for tag in soup.find_all(["a", "link", "form"]):
            href = tag.get("href") or tag.get("action") or ""
            if not href:
                continue
            full = _absolute_url(current_url or base_url, href)
            low = full.lower()
            text = " ".join(tag.stripped_strings).lower() if hasattr(tag, "stripped_strings") else ""
            if "report.dynamic.php" in low or "display_type" in low or "csv" in low or "export" in text:
                if full not in links:
                    links.append(full)
    except Exception:
        pass
    return links


def _candidate_report_urls(cfg: Dict[str, Any], source_html: str = "") -> List[str]:
    """Monta URLs candidatas para baixar CSV.

    Aceita três cenários:
    1. Usuário colou o link direto de exportação/report.dynamic.php;
    2. Usuário colou a URL da listagem de chamados com filtros;
    3. A página da listagem contém links de exportação no HTML.
    """
    base_url = normalize_glpi_base_url(cfg.get("glpi_url"))
    source_url = normalize_text(cfg.get("source_query_url"))
    if source_url and not urlparse(source_url).scheme:
        source_url = urljoin(base_url.rstrip("/") + "/", source_url.lstrip("/"))
    if not base_url or not source_url:
        raise RuntimeError("glpi_url ou source_query_url não configurada.")
    if _is_detail_url(source_url):
        raise _detail_url_error(source_url)

    candidates: List[str] = []
    for u in _find_export_links_from_html(source_html, source_url, base_url):
        if u not in candidates:
            candidates.append(u)

    parsed = urlparse(source_url)
    params = dict(parse_qsl(parsed.query, keep_blank_values=True))

    # Link já é de exportação/relatório.
    if "report.dynamic.php" in (parsed.path or "").lower() or "display_type" in params:
        for display_type in [params.get("display_type") or "4", "4", "-3", "2", "1"]:
            p = dict(params)
            p.pop("_glpi_csrf_token", None)
            p["display_type"] = str(display_type)
            p.setdefault("start", "0")
            q = urlencode(p, doseq=True)
            url = f"{parsed.scheme}://{parsed.netloc}{parsed.path}?{q}" if parsed.scheme else urljoin(base_url + "/", f"front/report.dynamic.php?{q}")
            if url not in candidates:
                candidates.append(url)
        if source_url not in candidates:
            candidates.insert(0, source_url)
        return candidates

    # URL da listagem/pesquisa: transforma em report.dynamic.php.
    params.pop("_glpi_csrf_token", None)
    params.pop("browse", None)
    params.pop("is_deleted", None)
    params["item_type"] = params.get("itemtype", params.get("item_type", "Ticket"))
    params.pop("itemtype", None)
    params.setdefault("start", "0")
    if "sort[]" in params and "sort[0]" not in params:
        params["sort[0]"] = params.pop("sort[]")
    if "order[]" in params and "order[0]" not in params:
        params["order[0]"] = params.pop("order[]")

    for display_type in ["4", "-3", "2", "1"]:
        p = dict(params)
        p["display_type"] = display_type
        query = urlencode(p, doseq=True)
        url = f"{base_url}/front/report.dynamic.php?{query}"
        if url not in candidates:
            candidates.append(url)
    return candidates


# Mantém compatibilidade com versões anteriores do projeto.
def _build_report_url(cfg: Dict[str, Any]) -> str:
    return _candidate_report_urls(cfg)[0]


def _guess_login_fields_from_soup(soup: BeautifulSoup) -> tuple[str | None, str | None, str | None, Dict[str, str], str]:
    """Identifica campos de login GLPI em HTML sem depender de browser.

    GLPI costuma usar fielda/fieldb/fieldc e token CSRF, mas algumas versões
    ou temas mudam os nomes. Por isso a leitura é genérica.
    """
    forms = soup.find_all("form") or []
    selected = None
    for form in forms:
        if form.find("input", {"type": "password"}):
            selected = form
            break
    if selected is None:
        selected = forms[0] if forms else soup

    data: Dict[str, str] = {}
    user_field = None
    pass_field = None
    remember_field = None
    for inp in selected.find_all("input"):
        name = (inp.get("name") or "").strip()
        if not name:
            continue
        itype = (inp.get("type") or "text").lower()
        value = inp.get("value") or ""
        if itype not in {"submit", "button", "image", "file"}:
            data[name] = value
        lname = name.lower()
        marker_text = " ".join(str(x or "").lower() for x in [name, inp.get("id"), inp.get("placeholder"), inp.get("aria-label")])
        if itype in {"text", "email"} and user_field is None:
            user_field = name
        if any(k in marker_text for k in ["login", "user", "usuario", "usuário", "name"]) and itype != "password" and user_field is None:
            user_field = name
        if itype == "password" and pass_field is None:
            pass_field = name
        if itype == "checkbox" and remember_field is None:
            remember_field = name
        if lname.startswith("fielda") and user_field is None:
            user_field = name
        if lname.startswith("fieldb") and pass_field is None:
            pass_field = name
        if lname.startswith("fieldc") and remember_field is None:
            remember_field = name

    action = selected.get("action") if hasattr(selected, "get") else ""
    return user_field, pass_field, remember_field, data, action or ""


def _looks_like_csv(content: bytes, content_type: str = "") -> bool:
    if not content:
        return False
    ctype = (content_type or "").lower()
    head = content[:4096].decode("utf-8", errors="ignore").lstrip("\ufeff\r\n\t ")
    lower = head.lower()
    if lower.startswith("<!doctype") or lower.startswith("<html") or "<input" in lower and "password" in lower:
        return False
    if "text/csv" in ctype or "application/csv" in ctype or "octet-stream" in ctype:
        return True
    first_line = head.splitlines()[0] if head.splitlines() else ""
    # Exportações GLPI geralmente trazem ID, Título, Status e Data de abertura.
    score = 0
    for token in ["id", "título", "titulo", "status", "data de abertura", "categoria"]:
        if token in first_line.lower():
            score += 1
    return score >= 2 and (";" in first_line or "," in first_line)


def _save_csv_response(resp, prefix: str = "glpi_csv_") -> str:
    download_dir = tempfile.mkdtemp(prefix=prefix)
    filename = "glpi_export.csv"
    cd = resp.headers.get("Content-Disposition", "")
    m = re.search(r'filename\*?=(?:UTF-8\'\')?"?([^";]+)', cd, re.I)
    if m:
        filename = os.path.basename(m.group(1).strip()) or filename
    if not filename.lower().endswith(".csv"):
        filename += ".csv"
    target = os.path.join(download_dir, filename)
    with open(target, "wb") as f:
        f.write(resp.content)
    return target


def _download_csv_via_requests(cfg: Dict[str, Any]) -> str:
    """Baixa CSV do GLPI sem Playwright/Chromium.

    Fluxo robusto:
    - faz login via requests;
    - abre a URL da listagem/filtro para preservar sessão;
    - procura links reais de exportação na página;
    - tenta report.dynamic.php com display_type comum do GLPI;
    - se a URL for de um chamado individual, retorna erro direto e explicativo.
    """
    base_url = normalize_glpi_base_url(cfg.get("glpi_url"))
    login_url = urljoin(base_url + "/", "front/login.php")
    source_url = normalize_text(cfg.get("source_query_url"))
    if source_url and not urlparse(source_url).scheme:
        source_url = urljoin(base_url.rstrip("/") + "/", source_url.lstrip("/"))
    username = normalize_text(cfg.get("username"))
    password = normalize_text(cfg.get("password"))
    if not base_url or not source_url or not username or not password:
        raise RuntimeError("Configuração do GLPI incompleta.")
    if _is_detail_url(source_url):
        raise _detail_url_error(source_url)

    session = requests.Session()
    session.headers.update({
        "User-Agent": "Mozilla/5.0 CentralQA GLPI Sync",
        "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
    })

    resp = session.get(login_url, timeout=60, verify=False)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    user_field, pass_field, remember_field, data, action = _guess_login_fields_from_soup(soup)
    if not user_field or not pass_field:
        raise RuntimeError("Não foi possível identificar os campos de login do GLPI.")

    data[user_field] = username
    data[pass_field] = password
    if remember_field:
        data[remember_field] = data.get(remember_field) or "on"
    data.setdefault("submit", "Entrar")

    post_url = urljoin(login_url, action) if action else login_url
    login_resp = session.post(post_url, data=data, headers={"Referer": login_url}, allow_redirects=True, timeout=60, verify=False)
    login_resp.raise_for_status()
    login_html = login_resp.text.lower()
    if "login.php" in login_resp.url.lower() and "password" in login_html:
        raise RuntimeError("Usuário ou senha inválidos no GLPI, ou o GLPI exigiu autenticação interativa.")

    source_html = ""
    try:
        source_resp = session.get(source_url, headers={"Referer": login_resp.url}, allow_redirects=True, timeout=90, verify=False)
        source_resp.raise_for_status()
        source_html = source_resp.text or ""
        if _looks_like_html_detail(source_html, source_resp.url):
            raise _detail_url_error(source_url)
        # Caso a própria URL já baixe CSV.
        if _looks_like_csv(source_resp.content, source_resp.headers.get("Content-Type", "")):
            return _save_csv_response(source_resp, prefix="glpi_csv_source_")
    except RuntimeError:
        raise
    except Exception:
        # Continua tentando montar o report.dynamic.php pelo endereço informado.
        source_html = ""

    errors: List[str] = []
    for report_url in _candidate_report_urls(cfg, source_html=source_html):
        try:
            csv_resp = session.get(report_url, headers={"Referer": source_url}, allow_redirects=True, timeout=120, verify=False)
            csv_resp.raise_for_status()
            if _looks_like_csv(csv_resp.content, csv_resp.headers.get("Content-Type", "")):
                return _save_csv_response(csv_resp, prefix="glpi_csv_requests_")
            preview = csv_resp.text[:220].replace("\n", " ").replace("\r", " ")
            if _looks_like_html_detail(csv_resp.text, csv_resp.url):
                raise _detail_url_error(source_url)
            if "login" in csv_resp.url.lower() or "password" in preview.lower():
                errors.append("GLPI redirecionou para login ao tentar exportar.")
            else:
                errors.append(f"{report_url} -> resposta não CSV: {preview}")
        except RuntimeError:
            raise
        except Exception as exc:
            errors.append(f"{report_url} -> {exc}")

    joined = " | ".join(errors[-4:]) if errors else "sem detalhe"
    raise RuntimeError(
        "O GLPI respondeu, mas não retornou CSV válido. "
        "Confira se a URL configurada é da listagem/pesquisa de chamados, não de um chamado individual. "
        f"Detalhes: {joined}"
    )


def _download_csv_via_browser(cfg: Dict[str, Any]) -> str:
    if sync_playwright is None:
        raise RuntimeError("Playwright não está instalado ou não pôde ser carregado.")
    base_url = normalize_glpi_base_url(cfg.get("glpi_url"))
    login_url = urljoin(base_url + "/", "front/login.php")
    source_url = normalize_text(cfg.get("source_query_url"))
    if source_url and not urlparse(source_url).scheme:
        source_url = urljoin(base_url.rstrip("/") + "/", source_url.lstrip("/"))
    username = normalize_text(cfg.get("username"))
    password = normalize_text(cfg.get("password"))
    if not base_url or not source_url or not username or not password:
        raise RuntimeError("Configuração do GLPI incompleta.")
    if _is_detail_url(source_url):
        raise _detail_url_error(source_url)

    download_dir = tempfile.mkdtemp(prefix="glpi_csv_")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(accept_downloads=True)
        page = context.new_page()
        try:
            page.goto(login_url, wait_until="domcontentloaded", timeout=60000)
            user_field, pass_field, remember_field = _guess_login_fields(page)
            if not user_field or not pass_field:
                raise RuntimeError("Não foi possível identificar os campos de login do GLPI.")

            page.locator(f'input[name="{user_field}"]').fill(username)
            page.locator(f'input[name="{pass_field}"]').fill(password)
            if remember_field:
                try:
                    page.locator(f'input[name="{remember_field}"]').check(force=True)
                except Exception:
                    pass

            submit = page.locator('button[type="submit"], input[type="submit"]')
            if submit.count() == 0:
                raise RuntimeError("Botão de login não encontrado no GLPI.")
            submit.first.click()
            page.wait_for_load_state("networkidle", timeout=60000)

            if "login.php" in page.url.lower():
                raise RuntimeError("Usuário ou senha inválidos no GLPI.")

            page.goto(source_url, wait_until="networkidle", timeout=60000)
            source_html = page.content()
            if _looks_like_html_detail(source_html, page.url):
                raise _detail_url_error(source_url)

            # Primeiro tenta clicar em exportação visível.
            export_selectors = [
                'a[href*="report.dynamic.php"][href*="display_type"]',
                'a[href*="display_type=4"]',
                'a:has-text("CSV")',
                'a:has-text("Exportar")',
                'button:has-text("CSV")',
                'button:has-text("Exportar")',
            ]
            for sel in export_selectors:
                try:
                    loc = page.locator(sel)
                    if loc.count() > 0:
                        with page.expect_download(timeout=15000) as dl_info:
                            loc.first.click()
                        download = dl_info.value
                        filename = download.suggested_filename or "glpi_export.csv"
                        target = os.path.join(download_dir, filename)
                        download.save_as(target)
                        return target
                except Exception:
                    pass

            errors: List[str] = []
            for report_url in _candidate_report_urls(cfg, source_html=source_html):
                try:
                    with page.expect_download(timeout=20000) as dl_info:
                        page.goto(report_url, wait_until="domcontentloaded", timeout=60000)
                    download = dl_info.value
                    filename = download.suggested_filename or "glpi_export.csv"
                    target = os.path.join(download_dir, filename)
                    download.save_as(target)
                    return target
                except Exception as exc:
                    errors.append(str(exc).splitlines()[0])
            raise RuntimeError("Nenhuma URL de exportação gerou download. " + " | ".join(errors[-3:]))
        except PlaywrightTimeoutError as exc:
            raise RuntimeError(f"Tempo excedido ao acessar o GLPI: {exc}") from exc
        finally:
            context.close()
            browser.close()


def fetch_and_store(base_dir: str = ".", db_path: str = DB) -> Dict[str, Any]:
    init_db(db_path)

    errors: List[str] = []
    cfg = load_config(base_dir)
    username = normalize_text(cfg.get("username"))
    password = normalize_text(cfg.get("password"))

    if username and password:
        for mode, downloader in (("requests", _download_csv_via_requests), ("browser", _download_csv_via_browser)):
            try:
                csv_path = downloader(cfg)
                count = import_csv(csv_path, db_path=db_path)
                return {
                    "status": "ok",
                    "source": "web_csv_" + mode,
                    "row_count": count,
                    "file": os.path.basename(csv_path),
                    "message": f"{count} chamado(s) importado(s) do GLPI.",
                }
            except Exception as exc:
                err_text = str(exc)
                errors.append(f"Falha integração web ({mode}): {err_text}")
                # Quando a URL informada é de chamado individual, não adianta tentar browser.
                if "URL configurada é de um chamado/tela individual" in err_text:
                    break

    csv_files = discover_csv_files(base_dir)
    if csv_files:
        imported = []
        total_rows = 0
        for csv_path in sorted(csv_files):
            count = import_csv(csv_path, db_path=db_path)
            imported.append({"file": os.path.basename(csv_path), "rows": count})
            total_rows += count
        return {
            "status": "ok",
            "source": "csv",
            "files": imported,
            "total_rows": total_rows,
            "message": f"{len(imported)} arquivo(s) importado(s) para o banco.",
            "warnings": errors,
        }

    if errors:
        raise RuntimeError(" | ".join(errors))
    raise FileNotFoundError("Nenhum CSV do GLPI encontrado e a integração web não pôde ser usada.")


if __name__ == "__main__":
    result = fetch_and_store('.')
    print(result)
