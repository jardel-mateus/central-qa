# Validador Central QA V17
# Executa checagens simples antes de subir a versão.
from pathlib import Path
import py_compile
import sys

BASE = Path(__file__).resolve().parent
required = [
    'app.py',
    'templates/base.html',
    'templates/dashboard.html',
    'templates/ia_center_v2.html',
    'static/css/v17-ready.css',
    'static/js/v17-dashboard.js',
    'static/js/v16-ia-center.js',
]
missing = [p for p in required if not (BASE / p).exists()]
if missing:
    print('ERRO: arquivos ausentes:')
    for p in missing:
        print(' -', p)
    sys.exit(1)

try:
    py_compile.compile(str(BASE / 'app.py'), doraise=True)
    print('OK: app.py compilou sem erro de sintaxe.')
except Exception as exc:
    print('ERRO: app.py com erro de sintaxe:')
    print(exc)
    sys.exit(1)

base_html = (BASE / 'templates/base.html').read_text(encoding='utf-8', errors='ignore')
if 'v17-ready.css' not in base_html:
    print('ERRO: v17-ready.css não está referenciado no base.html')
    sys.exit(1)

dashboard = (BASE / 'templates/dashboard.html').read_text(encoding='utf-8', errors='ignore')
if 'v17-dashboard.js' not in dashboard or '<canvas' in dashboard:
    print('ERRO: dashboard não está usando a versão V17 sem canvas externo.')
    sys.exit(1)

ia_js = (BASE / 'static/js/v16-ia-center.js').read_text(encoding='utf-8', errors='ignore')
if '/api/ia/upload' not in ia_js or 'documentação' not in ia_js:
    print('ERRO: IA Center não recebeu o ajuste de upload/documentação.')
    sys.exit(1)

print('OK: Central QA V17 validada.')
print('Atenção: teste login, dashboard, IA Center, Planner, Indicadores e Relatórios em uma cópia antes de aplicar em produção.')
