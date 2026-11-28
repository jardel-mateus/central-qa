# -*- coding: utf-8 -*-
import os
import py_compile

arquivos = [
    'app.py',
    os.path.join('core', 'ia_engine.py'),
    os.path.join('templates', 'ia_center_v2.html'),
]

print('Validando Central QA V14 IA...')
for arq in arquivos:
    if not os.path.exists(arq):
        raise SystemExit(f'ERRO: arquivo não encontrado: {arq}')

py_compile.compile('app.py', doraise=True)
py_compile.compile(os.path.join('core', 'ia_engine.py'), doraise=True)

with open('app.py', 'r', encoding='utf-8') as f:
    app = f.read()

checagens = [
    'AI_PROVIDER_STATE',
    '_pollinations_cooldown_remaining',
    '_set_pollinations_cooldown',
    '/api/ia/provider_status',
    'POLLINATIONS_COOLDOWN',
]

faltando = [c for c in checagens if c not in app]
if faltando:
    raise SystemExit('ERRO: itens V14 ausentes: ' + ', '.join(faltando))

print('OK - V14 IA aplicada. Sintaxe e arquivos principais validados.')
