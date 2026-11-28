# Central QA - Backend Node.js + SQLite

Este pacote é a versão adaptada do projeto para **Backend Node.js**, mantendo o **mesmo banco SQLite** dentro da pasta `data`.

## Como rodar

1. Instale o Node.js LTS.
2. Dê dois cliques em `instalar_dependencias.bat`.
3. Depois rode `rodar_plataforma_node.bat`.
4. Acesse: `http://localhost:5080` ou `http://IP_DO_SERVIDOR:5080`.

## O que foi convertido

- Servidor Flask/Python trocado por Express/Node.js.
- Templates e visual atual mantidos.
- Bancos `.db`/`.sqlite3` mantidos em `data`.
- Login, permissões, usuários, dashboards, planner, planner clássico, QA Center, GLPI por banco/importação, logs, ROI e IA local foram recriados em Node.js.
- O IA Center usa um roteador de providers com opções locais, online sem chave, endpoints OpenAI-compatible e fallback local. Veja `README_IA_CENTER.md`.

## Observações importantes

- A estrutura de banco foi mantida em SQLite para facilitar a troca sem mudar os dados atuais.
- O código Python original foi mantido em `_original_python_reference` apenas como referência técnica.
- A sincronização automática do GLPI via navegador do Python foi substituída por configuração + importação CSV/XLSX no Node.js. O banco GLPI continua sendo o mesmo `data/glpi_dashboard.db`.
- Para produção oficial com muitos usuários, o próximo passo recomendado é migrar o banco para PostgreSQL, mas essa entrega mantém o banco atual conforme solicitado.

## Estrutura

```txt
server.js                 Servidor principal Node/Express
src/db.js                 Acesso SQLite
src/auth.js               Login, hash e permissões
src/helpers.js            Funções utilitárias
views/                    Telas HTML atuais adaptadas para Nunjucks
static/                   CSS/JS/imagens atuais
data/                     Bancos SQLite atuais
```

## Operação atual

- A rota `/` abre a Central de Trabalho, a entrada operacional da plataforma.
- `/trabalho` oferece backlog, issues, sprints, comentarios, vinculos e historico usando a mesma base do Planner existente.
- A Central QA reune projetos, membros por projeto, casos, milestones, planos, runs, resultados, evidencias, defeitos, relatorios e campos customizados.
- Os planners, dashboards, alocacao, ROI, pipeline, relatorios e IA Center continuam disponiveis e usando as bases existentes.
- Escritas criticas usam transacoes, chaves estrangeiras, WAL e espera de concorrencia.
- Sessoes ficam persistidas no SQLite; uploads de evidencia exigem login e permissao.
- Backups consistentes podem ser criados em Configuracoes e ficam em `data/backups`.
- A interface usa tema escuro único em login, shell, módulos administrativos, IA e Central QA.
- A administração da IA não expõe chaves salvas no navegador; alterações de provedor exigem permissão de Configurações.
- Usuários novos exigem senha inicial com pelo menos 10 caracteres e não podem se desativar ou rebaixar o próprio perfil.

Use os valores adequados de `.env.example`. Em producao, defina uma chave de sessao propria, mantenha `ALLOW_PASSWORD_BYPASS=false`, use `NODE_ENV=production` e revise a retencao de backups.

Os dados de demonstracao da Central QA so sao carregados quando `CQA_LOAD_SAMPLE_DATA=true`. Com a plataforma rodando, use `npm run validate:all` para testar os fluxos principais de ponta a ponta.

## Critério de liberação

A entrega é considerada pronta quando `npm run validate:all` conclui sem erro. A suíte valida páginas principais, trabalho, planners, relatórios, usuários, IA e o fluxo completo do QA Center: projeto, suíte, seção, caso, milestone, plano, execução, resultado, defeito, configurações e limpeza dos dados temporários.
