import os, py_compile, sys
BASE=os.path.dirname(os.path.abspath(__file__))
required=[
 'app.py','templates/base.html','templates/dashboard.html','templates/ia_center_v2.html',
 'static/css/v16-final.css','static/js/v16-dashboard.js','static/js/v16-ia-center.js','static/js/v16-platform.js',
 'LEIA_PRIMEIRO_PRODUCAO_V16.md'
]
missing=[p for p in required if not os.path.exists(os.path.join(BASE,p))]
if missing:
    print('❌ Arquivos ausentes:')
    for p in missing: print(' -',p)
    sys.exit(1)
try:
    py_compile.compile(os.path.join(BASE,'app.py'), doraise=True)
    if os.path.exists(os.path.join(BASE,'run_producao.py')):
        py_compile.compile(os.path.join(BASE,'run_producao.py'), doraise=True)
except Exception as e:
    print('❌ Erro de sintaxe Python:', e)
    sys.exit(1)
print('✅ Validação V16 OK')
print('Arquivos principais encontrados e app.py compilou corretamente.')
