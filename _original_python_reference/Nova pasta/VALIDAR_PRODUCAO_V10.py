from pathlib import Path
import py_compile, sys
root = Path(__file__).resolve().parent
required = ['app.py','templates/base.html','templates/dashboard.html','templates/relatorios.html','templates/config.html','templates/logs.html','static/css/v10-final.css','static/js/v10-final.js','static/js/v10-dashboard.js','static/js/v10-admin.js','static/js/v10-qacenter.js','static/js/v10-relatorios.js','static/js/v10-support.js']
missing = [p for p in required if not (root/p).exists()]
print('Central QA V10 - validação local')
if missing:
    print('Arquivos ausentes:')
    for m in missing: print(' -', m)
    sys.exit(1)
for p in ['app.py','run_producao.py','VALIDAR_PRODUCAO.py']:
    fp = root/p
    if fp.exists():
        py_compile.compile(str(fp), doraise=True)
        print('OK sintaxe:', p)
print('OK: arquivos V10 presentes e sintaxe Python validada.')
print('Observação: este validador não altera bancos nem dados.')
