# Central QA Produção V7 — Acabamento seguro da plataforma

Esta versão foi preparada para melhorar a plataforma inteira sem mexer na regra de negócio dos módulos que já estão em uso.

## Foco da V7

- Melhorar visual geral da plataforma.
- Deixar telas mais responsivas.
- Padronizar cards, botões, tabelas, filtros e modais.
- Preservar Planner QA, Planner Projetos, Alocação e Indicadores sem alterar fluxo, campos, APIs ou comportamento.
- Manter IA integrada nos módulos.
- Manter melhorias de produção da V6: login, auditoria, backup, relatórios reais e execução com Waitress.

## O que foi alterado

Arquivos principais alterados/adicionados:

```text
app.py
templates/base.html
templates/login.html
templates/relatorios.html
static/css/app-polish.css
static/css/module_ai.css
static/css/v7-platform-polish.css
static/js/module_ai.js
static/js/v7_platform.js
run_producao.py
VALIDAR_PRODUCAO.py
```

## O que NÃO foi alterado propositalmente

Para não quebrar o uso atual, a V7 não troca a lógica dos módulos abaixo:

```text
Planner QA
Planner Projetos
Alocação
Indicadores QA
QA Center
```

A melhoria nesses módulos é visual e de usabilidade leve: responsividade, acabamento, modais, cards e tabelas.

## Como aplicar em produção com dados reais

Use o pacote PATCH SEGURO se o ambiente já está em uso.

1. Pare a aplicação.
2. Faça backup da pasta atual.
3. Extraia o PATCH SEGURO por cima do projeto.
4. Não substitua a pasta `data/`.
5. Rode:

```bat
python VALIDAR_PRODUCAO.py
```

6. Inicie:

```bat
INICIAR_PRODUCAO.bat
```

## Observação

A V7 foi pensada como camada de acabamento seguro. Se alguma tela antiga tiver CSS próprio muito forte, a camada `v7-platform-polish.css` corrige o visual sem mexer no HTML/JS funcional da tela.
