import py_compile, sys
from pathlib import Path
BASE = Path(__file__).resolve().parent
required = ['app.py','templates/dashboard.html','static/css/v19-dashboard-tabs.css','static/js/v19-dashboard-tabs.js','LEIA_PRIMEIRO_PRODUCAO_V19.md']
missing = [p for p in required if not (BASE/p).exists()]
if missing:
    print('ERRO: arquivos ausentes:', missing); sys.exit(1)
try:
    py_compile.compile(str(BASE/'app.py'), doraise=True)
except Exception as exc:
    print('ERRO: app.py não compilou:', exc); sys.exit(1)
checks = {'app.py':['api_v19_dashboard_qa','dashboard_glpi','init_glpi_dashboard_db'],'templates/dashboard.html':['Dashboard QA','Dashboard Projetos','Chamados GLPI'],'static/js/v19-dashboard-tabs.js':['loadGlpi','renderTree','renderQA'],'static/css/v19-dashboard-tabs.css':['v19-dashboard','v19-tree']}
for file, tokens in checks.items():
    txt = (BASE/file).read_text(encoding='utf-8', errors='ignore')
    for t in tokens:
        if t not in txt:
            print(f'ERRO: token {t!r} ausente em {file}'); sys.exit(1)
print('OK - Validação V19 concluída.')
