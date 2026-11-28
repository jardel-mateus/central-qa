import py_compile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REQUIRED = [
    'app.py',
    'templates/base.html',
    'templates/usuarios.html',
    'static/css/v12-access.css',
    'static/js/v12-access.js',
    'qacenter_v2/routes.py',
]
print('Central QA V12 - validação rápida')
for rel in REQUIRED:
    p = ROOT / rel
    status = 'OK  ' if p.exists() else 'ERRO'
    print(status, rel)
    if not p.exists():
        raise SystemExit(1)
for rel in ['app.py', 'qacenter_v2/routes.py', 'run_producao.py']:
    p = ROOT / rel
    if p.exists():
        py_compile.compile(str(p), doraise=True)
        print('PY OK', rel)
print('Validação V12 concluída. Acesse /usuarios para configurar perfis e permissões.')
