import sys, py_compile
from pathlib import Path
BASE = Path(__file__).resolve().parent
required = [
    'app.py',
    'templates/base.html',
    'templates/dashboard.html',
    'static/js/v20-dashboard-tree.js',
    'static/css/v19-dashboard-tabs.css',
    'core/glpi_fetcher_optional.py',
    'INSTALAR_GLPI_BROWSER.bat',
    'LEIA_PRIMEIRO_PRODUCAO_V20.md',
]
missing = [p for p in required if not (BASE / p).exists()]
if missing:
    print('ERRO: arquivos ausentes:', missing)
    sys.exit(1)
py_compile.compile(str(BASE / 'app.py'), doraise=True)
checks = {
    'app.py': ['api_v20_glpi_config', 'api_v20_glpi_sync', 'api_v20_dashboard_access'],
    'templates/base.html': ['dashboardToggle', 'submenu-dashboard', 'data-dashboard-tab'],
    'templates/dashboard.html': ['glpiConfigPanel', 'Buscar chamados no GLPI', 'v20-dashboard'],
    'static/js/v20-dashboard-tree.js': ['syncGlpi', '/api/v20/glpi/sync', 'hashchange'],
    'static/css/v19-dashboard-tabs.css': ['V20', 'v20-glpi-config'],
}
for file, tokens in checks.items():
    txt = (BASE/file).read_text(encoding='utf-8', errors='ignore')
    for token in tokens:
        if token not in txt:
            print(f'ERRO: token {token!r} ausente em {file}')
            sys.exit(1)
print('OK - Validação V20 concluída.')
