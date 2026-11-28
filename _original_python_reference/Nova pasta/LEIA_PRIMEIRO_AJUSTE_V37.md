# Ajuste V37 — Dashboard GLPI isolado e Perfis/Login melhorados

## O que foi corrigido

1. **Dashboard GLPI aparecendo dentro das outras abas**
   - Corrigida a estrutura HTML da aba `Dashboard Suporte GLPI`.
   - Removidos fechamentos de `div` fora do lugar que faziam o conteúdo do GLPI escapar da própria aba.
   - Agora as abas diretas do dashboard ficam separadas: `QA`, `Projetos` e `GLPI`.

2. **Permissões do dashboard**
   - Ajustado o endpoint `/api/v20/dashboard/access` para funcionar com usuário logado mesmo quando ele tem apenas uma aba do dashboard liberada.
   - Ações de integração/importação GLPI só aparecem para quem tem permissão `glpi_config`.

3. **Perfis e Usuários**
   - Tela ficou mais organizada com cards explicando cada perfil.
   - Incluído resumo do perfil selecionado ao criar/editar usuário.
   - Permissões por usuário agora têm busca e botões rápidos para liberar dashboards, liberar GLPI ou bloquear GLPI.
   - Matriz de perfis ficou agrupada por área: Dashboard, GLPI, Planner, QA Center, IA e Administração.
   - Removida duplicidade visual de flags no catálogo de acessos.

## Arquivos alterados

- `templates/dashboard.html`
- `static/js/v21-dashboard.js`
- `app.py`
- `templates/usuarios.html`
- `static/js/v12-access.js`
- `static/css/v12-access.css`

## Como usar

Execute normalmente:

```bat
python -m waitress --host=0.0.0.0 --port=5080 app:app
```

Depois acesse:

```text
http://SEU_IP:5080/dashboard
```

Se o navegador tiver cache, use `Ctrl + F5`.
