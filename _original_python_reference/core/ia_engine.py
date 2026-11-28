# -*- coding: utf-8 -*-
"""Motor simples de IA para usos legados do Central QA.

O backend principal do IA Center fica no app.py, mas este arquivo ainda pode ser
usado por telas antigas. Por isso ele agora tenta uma IA grátis via Pollinations
antes de cair para a resposta local.
"""

import os
import time
import requests
from core.config_user import carregar_config


def _resposta_local(prompt):
    p = (prompt or '').strip()
    low = p.lower()
    if 'caso' in low and 'teste' in low:
        return (
            "Caso de teste sugerido\n"
            "Título: Validar fluxo principal\n"
            "Pré-condições: Usuário autenticado e dados mínimos disponíveis.\n"
            "Passos: 1. Acessar o módulo. 2. Executar o fluxo informado. 3. Validar mensagem e persistência.\n"
            "Resultado esperado: O sistema conclui o fluxo sem erro e apresenta os dados corretos."
        )
    return f"(IA local) Não consegui acessar a IA online agora. Prompt recebido: {p[:180]}"


def gerar_resposta(prompt):
    cfg = carregar_config()
    api_key = (cfg.get('chave_api') or cfg.get('api_key') or os.environ.get('POLLINATIONS_API_KEY') or '').strip()
    texto = (prompt or '').strip()
    if not texto:
        return "Informe um prompt para a IA."

    headers = {'User-Agent': 'CentralQA/IA-Legacy'}
    if api_key:
        headers['Authorization'] = f'Bearer {api_key}'

    params = {'model': 'openai-fast'}
    if api_key:
        params['key'] = api_key

    # V14: tenta endpoint atual primeiro e trata limite 429 sem mostrar erro técnico.
    urls = [
        'https://gen.pollinations.ai/text/' + requests.utils.quote(texto[:3500], safe=''),
        'https://text.pollinations.ai/' + requests.utils.quote(texto[:3500], safe='')
    ]
    for url in urls:
        try:
            r = requests.get(url, params=params, headers=headers, timeout=45)
            if r.status_code == 429:
                # serviço gratuito limitou; cai para local silenciosamente
                break
            r.raise_for_status()
            if r.text.strip():
                return r.text.strip()
        except Exception:
            continue

    return _resposta_local(prompt)
