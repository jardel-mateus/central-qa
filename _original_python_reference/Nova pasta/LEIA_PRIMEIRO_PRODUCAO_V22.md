# Central QA Produção V22 — Correção GLPI Sync + Dashboard

## O que foi corrigido

1. **Erro 500 no `/api/v20/glpi/sync`**
   - A sincronização do GLPI agora tenta primeiro baixar o CSV usando `requests`, sem depender de navegador/Playwright.
   - Isso evita falha em computadores corporativos onde Chromium/Playwright pode ser bloqueado por política de grupo.
   - Se o GLPI exigir navegador, ainda existe fallback para Playwright.
   - A API agora retorna detalhe claro do erro quando a sincronização falha, em vez de apenas 500 genérico.

2. **Mensagem de erro no dashboard**
   - O JavaScript agora exibe `error + detail` quando a API retorna erro.
   - O botão de sincronização não continua usando configuração antiga se o salvamento da configuração falhar.

3. **Ajuste técnico de data UTC**
   - Troca de `datetime.utcnow()` por chamada compatível com versões novas do Python.

## Como testar

1. Pare o servidor.
2. Substitua os arquivos pelo conteúdo desta versão.
3. Inicie novamente:

```bat
python -m waitress --host=0.0.0.0 --port=5080 app:app
```

4. Acesse:

```text
http://192.168.95.153:5080/dashboard
```

5. Vá na aba GLPI, salve URL, URL da consulta, usuário e senha, e clique em **Buscar chamados no GLPI**.

## Se ainda falhar

Agora a tela deve mostrar o detalhe real. Os erros mais prováveis são:

- usuário ou senha inválidos;
- URL da consulta GLPI não é a tela/listagem de tickets;
- GLPI redirecionou para login ao tentar exportar CSV;
- GLPI exige autenticação interativa que bloqueia download via servidor;
- o usuário usado não tem permissão para exportar a consulta.

Neste caso, copie a mensagem completa que aparece no toast ou no log da rota `/api/v20/glpi/sync`.
