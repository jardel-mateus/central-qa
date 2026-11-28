import py_compile, sys
from pathlib import Path
BASE = Path(__file__).resolve().parent
required = [
    "app.py",
    "templates/dashboard.html",
    "templates/alocacao.html",
    "static/js/v17-dashboard.js",
    "static/css/v17-ready.css",
    "LEIA_PRIMEIRO_PRODUCAO_V18.md",
]
missing = [p for p in required if not (BASE / p).exists()]
if missing:
    print("ERRO: arquivos ausentes:", missing)
    sys.exit(1)
try:
    py_compile.compile(str(BASE / "app.py"), doraise=True)
except Exception as exc:
    print("ERRO: app.py não compilou:", exc)
    sys.exit(1)
checks = {
    "app.py": ["_v18_dashboard_payload", "_v18_is_active_planner_status"],
    "static/js/v17-dashboard.js": ["renderOwnerVisual", "responsaveis_meta", "module_progress_meta"],
    "static/css/v17-ready.css": ["V18 refinamento dashboard", "aloc-v18-note"],
    "templates/alocacao.html": ["totalSobreCarga", "mediaCargaEquipe", "pctVisual"],
}
for file, tokens in checks.items():
    txt = (BASE / file).read_text(encoding="utf-8", errors="ignore")
    for token in tokens:
        if token not in txt:
            print(f"ERRO: token {token!r} não encontrado em {file}")
            sys.exit(1)
print("OK - Validação V18 concluída.")
