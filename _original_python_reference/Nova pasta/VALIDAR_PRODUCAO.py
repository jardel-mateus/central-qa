import py_compile
from pathlib import Path

required = [
    'app.py',
    'templates/base.html',
    'templates/login.html',
    'templates/dashboard.html',
    'templates/relatorios.html',
    'templates/config.html',
    'templates/logs.html',
    'templates/erro_suporte.html',
    'static/css/app-polish.css',
    'static/css/module_ai.css',
    'static/css/v7-platform-polish.css',
    'static/css/v8-production.css',
    'static/js/module_ai.js',
    'static/js/v7_platform.js',
    'static/js/v8-production.js',
    'static/js/v8-dashboard.js',
    'static/js/v8-relatorios.js',
    'static/js/v8-admin.js',
    'static/js/v8-logs.js',
    'qacenter_v2/routes.py',
    'qacenter_v2/db.py',
    'qacenter_v2/static/qacenter/style.css',
    'run_producao.py',
]
missing = [p for p in required if not Path(p).exists()]
if missing:
    raise SystemExit('Arquivos ausentes: ' + ', '.join(missing))
for file in ['app.py', 'run_producao.py', 'qacenter_v2/routes.py', 'qacenter_v2/db.py', 'dashboard_api.py']:
    py_compile.compile(file, doraise=True)
print('OK - Central QA Produção V8 validada: sintaxe Python e arquivos principais encontrados.')

print('V9: assets esperados:', ['static/css/v9-premium.css','static/js/v9-premium.js','static/js/v9-dashboard.js'])
