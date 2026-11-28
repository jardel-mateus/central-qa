import os, py_compile, sys
required = [
    'app.py',
    'templates/base.html',
    'templates/dashboard.html',
    'templates/ia_center_v2.html',
    'static/css/v11-ready.css',
    'static/js/v11-dashboard.js',
    'static/js/v11-platform.js',
]
missing = [p for p in required if not os.path.exists(p)]
if missing:
    print('Arquivos faltando:', missing)
    sys.exit(1)
for p in ['app.py', 'run_producao.py', 'VALIDAR_PRODUCAO.py']:
    if os.path.exists(p):
        py_compile.compile(p, doraise=True)
print('Central QA V11 validado: arquivos principais encontrados e Python compilando.')
