# Central QA

Plataforma que eu montei quando trabalhava como QA, para tirar a gestão de testes das planilhas e juntar tudo num lugar só: casos de teste, planos, execuções, bugs, planejamento da equipe e os chamados do GLPI.

Apresentei para o meu líder como proposta. O projeto não foi adotado, mas segui evoluindo por conta própria e uso como laboratório.

## Demo online

**https://central-qa.onrender.com** · abre direto como visitante, sem login

Roda no plano gratuito do Render: a primeira abertura pode levar uns 50 segundos enquanto o servidor acorda. O banco volta ao estado original a cada reinício.

O acesso sem login vem da variável `DEMO_AUTOLOGIN=demo` (no `render.yaml`). Sem ela, a plataforma pede login normalmente.

## Por que eu fiz

No dia a dia a gente controlava demanda em planilha, teste no TestRail e chamado no GLPI. Para saber "como está a entrega" era preciso abrir três lugares. Eu queria uma tela que respondesse isso direto.

## O que tem

- **QA Center** (`/qa_center`): projetos, suítes, casos, milestones, planos e runs, no estilo do TestRail. Registro de resultado com evidência (imagem/PDF/ZIP), comentário obrigatório em falha ou bloqueio, defeitos vinculados e histórico de auditoria.
- **Importação de automação**: lê resultados JUnit XML e JSON do Playwright e do Cypress.
- **Planner e alocação**: planejamento de demandas de teste, cronograma e alocação de pessoas.
- **Dashboards e relatórios**: progresso, ranking de falhas, saúde da entrega, ROI e exportação para CSV/PDF.
- **GLPI**: importação de chamados para análise (`data/glpi_dashboard.db`).
- **Perfis**: admin, lead, tester e viewer.

## Stack

Começou em **Python + Flask** (o código original está em `_original_python_reference/`). Depois reescrevi o backend em **Node.js + Express**, mantendo o mesmo banco **SQLite**.

- Node.js, Express, Nunjucks
- SQLite (sqlite3)
- JavaScript, HTML e CSS puros no front, Chart.js
- Playwright (automação da extração do GLPI na versão Python)

## Rodando local

```bash
npm install
cp .env.example .env
npm start
```

Abre em `http://localhost:5080`.

No Windows também dá para usar `instalar_dependencias.bat` e depois `rodar_plataforma_node.bat`.

### Testes de fluxo

Com o servidor rodando:

```bash
npm run validate:all
```

Esse comando percorre login, telas principais e o fluxo completo do QA Center (projeto → caso → plano → run → resultado → defeito) e apaga os dados temporários no fim.

## Estrutura

```
server.js            servidor Express
src/                 banco, autenticação, módulo QA Center
views/               telas
static/              css, js, imagens
data/                bancos SQLite
tools/               scripts de validação
docs/                anotações da migração e dos módulos
```

## Observações

- Projeto pessoal, feito com apoio de IA no desenvolvimento. A parte de regras de teste, fluxos e o que validar veio da minha rotina de QA.
- Não é um produto pronto para produção. Para muitos usuários o caminho seria migrar para PostgreSQL.

---
Jardel Mateus · [LinkedIn](https://linkedin.com/in/jardel-mateus-67a88a125)
