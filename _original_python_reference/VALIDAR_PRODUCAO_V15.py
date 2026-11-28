from pathlib import Path
import py_compile
import sys

ROOT = Path(__file__).resolve().parent
required = [
    'app.py',
    'templates/base.html',
    'templates/dashboard.html',
    'templates/ia_center.html',
    'static/css/v15-maturity.css',
    'static/js/v15-dashboard.js',
    'core/ia_engine.py',
]
missing = [p for p in required if not (ROOT / p).exists()]
if missing:
    print('ERRO: arquivos obrigatórios ausentes:')
    for p in missing:
        print(' -', p)
    sys.exit(1)

try:
    py_compile.compile(str(ROOT / 'app.py'), doraise=True)
    py_compile.compile(str(ROOT / 'run_producao.py'), doraise=True)
except Exception as exc:
    print('ERRO: falha de sintaxe Python:', exc)
    sys.exit(1)

checks = {
    'dashboard_v15': ('templates/dashboard.html', 'v15-dashboard'),
    'css_v15': ('templates/base.html', 'v15-maturity.css'),
    'ia_excluir_chat': ('templates/ia_center.html', 'excluirChatAtual'),
    'ia_delete_all': ('templates/ia_center.html', 'apagarHistoricoIA'),
    'pollinations_429': ('app.py', 'provider_status'),
}
for name, (file, token) in checks.items():
    content = (ROOT / file).read_text(encoding='utf-8', errors='ignore')
    if token not in content:
        print(f'ERRO: check {name} não encontrado em {file}.')
        sys.exit(1)

print('OK - Central QA V15 validada. Arquivos principais encontrados e Python compilando.')
