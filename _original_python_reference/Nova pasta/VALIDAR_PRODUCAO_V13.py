from pathlib import Path
import py_compile
required = [
    'app.py',
    'templates/dashboard.html',
    'templates/pipeline.html',
    'templates/relatorios.html',
    'static/css/v13-issues.css',
    'static/js/v13-dashboard.js',
    'static/js/v13-issues.js',
    'static/js/v13-relatorios.js',
]
missing = [p for p in required if not Path(p).exists()]
if missing:
    print('ERRO: arquivos ausentes:', missing)
    raise SystemExit(1)
py_compile.compile('app.py', doraise=True)
print('OK - V13 validada: arquivos principais encontrados e app.py compilou.')
