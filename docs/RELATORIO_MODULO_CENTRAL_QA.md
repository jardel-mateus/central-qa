# Relatorio do modulo Central QA

Data do levantamento: 17/05/2026

## 1. Resumo executivo

O modulo Central QA foi refeito como um modulo interno da plataforma, acessado pela rota `/qa_center`, usando a sessao e permissao da plataforma principal.

O objetivo atual do modulo e funcionar como uma central de gestao de testes no estilo TestRail:

```text
Projeto
  -> Repositorio de Casos
     -> Suite
        -> Secao
           -> Caso de Teste
  -> Execucao
     -> Casos executaveis
        -> Resultado
        -> Comentario
        -> Evidencia
        -> Defeito
  -> Plano
  -> Entrega
  -> Relatorios
```

A interface foi ajustada para guiar o usuario pelo fluxo correto:

1. Criar ou selecionar um projeto.
2. Montar a biblioteca de casos no Repositorio de Casos.
3. Criar uma Execucao com os casos que serao testados.
4. Abrir a Execucao e clicar em `Executar agora` para registrar resultado, comentario, evidencia e defeito.

## 2. Como o usuario deve usar hoje

### Fluxo principal recomendado

1. Acesse a plataforma e entre no menu `Central QA`.
2. Na tela `Inicio`, veja o bloco `Como usar sem se perder`.
3. Abra `Projetos` para revisar ou criar o projeto/sistema testado.
4. Abra `Repositorio de Casos`.
5. Crie uma suite, secoes e casos, ou use `Importar CSV`.
6. Abra `Execucoes`.
7. Clique em `Nova execucao`.
8. Escolha os casos que vao entrar nessa execucao.
9. Salve a execucao.
10. Abra a execucao criada.
11. Em cada caso da execucao, clique em `Executar agora`.
12. Selecione o status: `Passed`, `Failed`, `Blocked`, `Skipped` ou `Retest`.
13. Informe comentario, tempo gasto, evidencia e defeito quando necessario.
14. Acompanhe indicadores em `Inicio`, `Execucoes` e `Relatorios`.

### Conceito importante

`Repositorio de Casos` nao e a tela de execucao.

Ele e a biblioteca onde os casos ficam guardados e organizados para reutilizacao.

`Execucoes` e onde o teste realmente acontece. A execucao transforma os casos da biblioteca em itens testaveis com status, comentario, evidencia e defeito.

## 3. Telas existentes

### 3.1 Inicio

Funcao:

- Mostrar indicadores gerais do projeto ativo.
- Mostrar cards de total de casos, execucoes ativas, taxa de aprovacao e bugs abertos.
- Mostrar grafico/lista de status dos testes.
- Mostrar progresso ao longo do tempo.
- Mostrar atividades recentes.
- Orientar o usuario com o bloco `Como usar sem se perder`.

Atalhos:

- Novo projeto.
- Novo plano.
- Nova execucao.
- Abrir execucoes.
- Abrir relatorios.

### 3.2 Projetos

Funcao:

- Listar projetos.
- Criar projeto.
- Editar projeto.
- Arquivar projeto.
- Abrir projeto como projeto ativo.

Campos principais:

- Nome.
- Chave.
- Tipo: `Single Suite` ou `Multi Suite`.
- URL.
- Descricao.
- Anuncio.

Regras:

- Arquivar projeto nao apaga fisicamente.
- Projeto arquivado fica inativo.

### 3.3 Repositorio de Casos

Funcao:

- Organizar suites, secoes, subsecoes e casos reutilizaveis.
- Criar suite.
- Criar secao.
- Selecionar secao.
- Criar caso.
- Editar caso.
- Clonar caso.
- Importar casos por CSV.
- Exportar casos por CSV.
- Filtrar casos por texto, status e prioridade.

Campos do caso:

- Titulo.
- Secao.
- Tipo.
- Prioridade.
- Status.
- Estimativa.
- Referencias.
- Responsavel.
- Pre-condicoes.
- Automatizado: sim/nao.
- Passos estruturados.
- Resultado esperado por passo.

Formatos aceitos no importador CSV:

```text
Section;Title;Template;Type;Priority;Estimate;References;Automation ID;Preconditions;Steps;Expected Result;Status
```

O importador tambem aceita virgula como separador e entende variacoes em portugues como `Titulo`, `Tipo`, `Prioridade`, `Pre-condicoes`, `Passos` e `Resultado Esperado`.

Regras:

- Todo caso precisa ter titulo.
- Todo caso precisa pertencer a uma secao.
- Exclusao de caso e logica: o caso fica marcado como deletado.
- Caso pode ser clonado.
- Importacao pode criar secoes automaticamente quando a coluna `Section` aponta para uma secao que ainda nao existe.

### 3.4 Execucoes

Funcao:

- Listar execucoes.
- Criar nova execucao.
- Abrir execucao.
- Ver progresso da execucao.
- Executar casos.
- Exportar casos da execucao com status.
- Fechar execucao.

Campos da execucao:

- Nome.
- Plano opcional.
- Suite.
- Entrega.
- Configuracao.
- Responsavel.
- Descricao.
- Casos selecionados.

Ao abrir uma execucao:

- Aparece total de casos.
- Aparece percentual concluido.
- Aparece taxa de aprovacao.
- Aparece quantidade de riscos, somando falhas e bloqueios.
- Cada caso tem botao `Executar agora`.

Ao clicar em `Executar agora`:

- Mostra titulo do caso.
- Mostra pre-condicoes.
- Mostra passos.
- Mostra resultado esperado.
- Permite selecionar status.
- Permite informar tempo gasto.
- Permite comentario.
- Permite informar defeito ou link externo.
- Permite informar titulo de defeito interno.
- Permite registrar evidencia como nome, link ou caminho.

Status aceitos:

- `Passed`.
- `Failed`.
- `Blocked`.
- `Skipped`.
- `Retest`.
- `Untested` e usado como estado inicial.

Regras:

- Resultado nao pode voltar para `Untested`.
- `Failed`, `Blocked` e `Retest` exigem comentario.
- Execucao fechada nao aceita novos resultados.
- Ao fechar uma execucao com casos pendentes, o sistema exige confirmacao.
- A execucao guarda um snapshot do caso no momento da criacao.
- Se o caso original mudar depois, a execucao ja criada preserva o snapshot antigo.

### 3.5 Planos

Funcao:

- Criar plano.
- Listar planos.
- Editar plano.
- Associar entrega.
- Guardar configuracoes em texto, uma por linha.
- Mostrar quantidade de execucoes vinculadas ao plano.

Campos:

- Nome.
- Entrega.
- Descricao.
- Configuracoes.

Estado atual:

- Plano existe como agrupador de execucoes.
- Ainda nao ha tela detalhada completa de plano com abas, matriz e geracao automatica de execucoes por configuracao.

### 3.6 Relatorios

Funcao:

- Mostrar resumo do projeto.
- Mostrar casos por prioridade.
- Mostrar atividade por usuario.
- Exportar casos CSV.

Relatorios atuais:

- Resumo por status de execucao.
- Casos por prioridade.
- Atividade recente.
- Exportacao CSV.

Estado atual:

- Relatorios visuais basicos estao funcionando.
- PDF, Excel e graficos avancados ainda nao estao implementados.

### 3.7 Entregas

Funcao:

- Criar entrega/release/sprint.
- Listar entregas.
- Mostrar inicio.
- Mostrar fim.
- Mostrar quantidade de execucoes vinculadas.
- Mostrar status aberto/fechado.

Campos:

- Nome.
- Inicio.
- Fim.
- Descricao.

### 3.8 Usuarios & Permissoes

Funcao:

- Listar usuarios locais do Central QA.
- Criar usuario local.
- Definir papel local: `Admin`, `Lead`, `Tester`, `Viewer`.

Observacao importante:

- Esses usuarios locais servem hoje principalmente para atribuicao dentro do modulo.
- O login real e a permissao de acesso ao modulo continuam vindo da plataforma principal, pela permissao `qa_center`.

### 3.9 Configuracoes

Funcao:

- Criar campos customizados.
- Criar configuracoes.
- Listar configuracoes cadastradas.
- Listar campos customizados cadastrados.
- Mostrar texto de preparacao para integracoes futuras.

Campos customizados:

- Entidade: `case`, `result`, `run`, `plan`, `defect`.
- Label.
- Tipo: texto, textarea, dropdown, checkbox, data, url, usuario.
- Obrigatorio: sim/nao.
- Opcoes por linha.

Configuracoes:

- Grupo.
- Nome.
- Projeto.

Exemplos:

- Browser / Chrome.
- Browser / Edge.
- Environment / QA.

## 4. Backend e arquitetura

### Arquivos principais

- `src/centralqa_module.js`: backend, schema, regras e endpoints.
- `views/centralqa_app.html`: shell da interface.
- `static/js/centralqa-rail.js`: aplicacao SPA do modulo.
- `static/css/centralqa-rail.css`: estilo visual do modulo.

### Rota principal

```text
/qa_center
```

### API principal

```text
/api/centralqa
```

### Autenticacao

O modulo usa:

- Sessao da plataforma principal.
- Middleware de permissao `requirePermission('qa_center')`.

Isso significa que o usuario precisa estar logado na plataforma e ter acesso ao modulo `qa_center`.

### Protecao de dados sensiveis

O endpoint de bootstrap do modulo retorna apenas dados publicos do usuario logado:

- id.
- nome.
- username.
- email.
- role.

Ele nao deve retornar `password_hash`.

## 5. Banco de dados do modulo

Tabelas criadas pelo modulo:

| Tabela | Funcao |
|---|---|
| `cqa_users` | Usuarios locais para atribuicao e papeis do Central QA |
| `cqa_projects` | Projetos/sistemas/produtos |
| `cqa_suites` | Suites de testes dentro do projeto |
| `cqa_sections` | Secoes e subsecoes da suite |
| `cqa_test_cases` | Casos de teste |
| `cqa_steps` | Passos estruturados dos casos |
| `cqa_milestones` | Entregas, releases ou sprints |
| `cqa_plans` | Planos de teste |
| `cqa_runs` | Execucoes de teste |
| `cqa_run_cases` | Casos executaveis dentro de uma execucao |
| `cqa_results` | Resultados registrados |
| `cqa_defects` | Defeitos internos |
| `cqa_configurations` | Configuracoes como browser, ambiente e SO |
| `cqa_custom_fields` | Campos customizados |
| `cqa_settings` | Configuracoes internas do modulo |
| `cqa_activity` | Atividades recentes/auditoria leve |

## 6. Estado atual do banco

Contagem atual encontrada:

| Item | Quantidade |
|---|---:|
| Projetos | 1 |
| Suites | 1 |
| Secoes | 5 |
| Casos de teste | 1 |
| Passos | 1 |
| Planos | 0 |
| Execucoes | 1 |
| Casos dentro de execucoes | 0 |
| Resultados | 0 |
| Defeitos | 0 |
| Entregas | 1 |
| Usuarios locais | 3 |
| Campos customizados | 1 |
| Configuracoes | 3 |
| Atividades | 6 |

Dados principais atuais:

### Projeto

| ID | Nome | Chave | Tipo | Ativo |
|---:|---|---|---|---:|
| 1 | Projeto Principal | MAIN | Multi Suite | Sim |

### Suite

| ID | Nome |
|---:|---|
| 1 | Repositorio Principal |

### Secoes

| ID | Nome | Profundidade |
|---:|---|---:|
| 1 | Autenticacao | 0 |
| 2 | Projetos | 0 |
| 3 | Repositorio de Casos | 0 |
| 4 | Runs & Results | 0 |
| 5 | Relatorios | 0 |

### Caso cadastrado atualmente

| ID | Titulo | Status | Prioridade | Tipo |
|---:|---|---|---|---|
| 26 | fvbcfvb | Draft | Medium | Functional |

### Execucao cadastrada atualmente

| ID | Nome | Status |
|---:|---|---|
| 3 | Run 13/05/2026 | Closed |

Observacao:

- A execucao atual esta fechada e nao possui casos executaveis vinculados no momento.
- Para testar o fluxo completo visualmente, e recomendado criar uma nova execucao com o caso existente ou criar/importar casos reais antes.

### Entrega

| ID | Nome | Prazo | Concluida |
|---:|---|---|---|
| 1 | Release 1.0 | 2026-05-31 | Nao |

### Usuarios locais

| ID | Nome | Papel |
|---:|---|---|
| 1 | Administrador Central QA | Admin |
| 2 | Lider QA | Lead |
| 3 | Analista QA | Tester |

### Configuracoes

| Grupo | Nome |
|---|---|
| Browser | Chrome |
| Browser | Edge |
| Environment | QA |

## 7. Endpoints existentes

### Autenticacao e bootstrap

```text
GET /api/centralqa/auth/me
GET /api/centralqa/bootstrap
GET /api/centralqa/dashboard
```

### Projetos

```text
GET    /api/centralqa/projects
POST   /api/centralqa/projects
GET    /api/centralqa/projects/:id
PUT    /api/centralqa/projects/:id
DELETE /api/centralqa/projects/:id
```

### Suites e secoes

```text
GET    /api/centralqa/projects/:id/suites
POST   /api/centralqa/projects/:id/suites
GET    /api/centralqa/suites/:id/sections
POST   /api/centralqa/suites/:id/sections
PUT    /api/centralqa/sections/:id
DELETE /api/centralqa/sections/:id
GET    /api/centralqa/sections/:id/cases
```

### Casos

```text
GET    /api/centralqa/cases
POST   /api/centralqa/cases
GET    /api/centralqa/cases/:id
PUT    /api/centralqa/cases/:id
DELETE /api/centralqa/cases/:id
POST   /api/centralqa/cases/:id/clone
POST   /api/centralqa/cases/import
GET    /api/centralqa/cases/export
GET    /api/centralqa/cases/:id/results
```

### Planos

```text
GET    /api/centralqa/plans
POST   /api/centralqa/plans
GET    /api/centralqa/plans/:id
PUT    /api/centralqa/plans/:id
DELETE /api/centralqa/plans/:id
```

### Execucoes

```text
GET    /api/centralqa/projects/:id/runs
POST   /api/centralqa/runs
GET    /api/centralqa/runs/:id
PUT    /api/centralqa/runs/:id
DELETE /api/centralqa/runs/:id
GET    /api/centralqa/runs/:id/tests
POST   /api/centralqa/runs/:id/close
GET    /api/centralqa/runs/:id/results
POST   /api/centralqa/tests/:id/results
```

### Entregas

```text
GET    /api/centralqa/milestones
POST   /api/centralqa/milestones
PUT    /api/centralqa/milestones/:id
DELETE /api/centralqa/milestones/:id
```

### Defeitos

```text
GET  /api/centralqa/defects
POST /api/centralqa/defects
PUT  /api/centralqa/defects/:id
```

### Relatorios

```text
GET /api/centralqa/reports/run/:id
GET /api/centralqa/reports/project/:id
GET /api/centralqa/reports/activity
```

### Usuarios locais

```text
GET    /api/centralqa/users
POST   /api/centralqa/users
PUT    /api/centralqa/users/:id
DELETE /api/centralqa/users/:id
```

### Configuracoes

```text
GET  /api/centralqa/settings
POST /api/centralqa/settings/custom-fields
POST /api/centralqa/settings/configurations
```

## 8. Importacao e exportacao

### Importacao de casos

Endpoint:

```text
POST /api/centralqa/cases/import
```

Colunas aceitas:

```text
Section
Title
Template
Type
Priority
Estimate
References
Automation ID
Preconditions
Steps
Expected Result
Status
```

Comportamentos:

- Aceita `;` ou `,`.
- Suporta campos com aspas.
- Suporta passos separados por linha ou por `|`.
- Cria secao automaticamente quando `Section` nao existe.
- Guarda `Template` e `Automation ID` em campos customizados JSON do caso.
- Marca o caso como automatizado quando existe `Automation ID`.

### Exportacao de casos

Endpoint:

```text
GET /api/centralqa/cases/export?project_id=1
```

Gera CSV com:

- ID.
- Section.
- Title.
- Template.
- Type.
- Priority.
- Status.
- Estimate.
- References.
- Automation ID.
- Automated.
- Preconditions.
- Steps.
- Expected Result.

### Exportacao de casos de uma execucao

Endpoint:

```text
GET /api/centralqa/cases/export?project_id=1&run_id=ID_DA_EXECUCAO
```

Inclui tambem:

- Run.
- Run Status.
- Assigned To.
- Last Comment.
- Defects.

## 9. Regras de negocio ja implementadas

- Projeto pode ser arquivado sem apagar fisicamente.
- Caso precisa ter titulo.
- Caso precisa pertencer a uma secao.
- Caso pode ser clonado.
- Caso deletado fica marcado como `is_deleted=1`.
- Execucao pode ser criada com casos selecionados.
- Se nenhum caso for selecionado, a execucao tenta incluir todos os casos do projeto ou suite.
- Cada caso dentro da execucao guarda snapshot do caso original.
- Resultado nao pode ser salvo como `Untested`.
- Falha, bloqueio e reteste exigem comentario.
- Execucao fechada nao aceita novos resultados.
- Execucao fechada nao pode ser editada por rota comum.
- Fechamento de execucao com pendencias exige confirmacao.
- Resultado `Failed` pode criar defeito interno se for informado titulo ou referencia de defeito.
- Atividades importantes sao registradas em `cqa_activity`.

## 10. O que funciona bem agora

- Estrutura base do modulo.
- Interface propria Central QA.
- Menu lateral em portugues.
- Guia visual de uso no Inicio.
- Selecao de projeto ativo.
- Criacao e edicao de projetos.
- Criacao de suites.
- Criacao de secoes.
- Criacao, edicao e clonagem de casos.
- Passos estruturados por caso.
- Importacao CSV em formato parecido com TestRail.
- Exportacao CSV de casos.
- Criacao de execucoes.
- Execucao de caso dentro da execucao.
- Registro de resultado.
- Validacao de comentario para falha/bloqueio/reteste.
- Criacao automatica de defeito interno em falha, quando informado.
- Exportacao CSV da execucao com status.
- Entregas.
- Planos basicos.
- Usuarios locais para atribuicao.
- Campos customizados.
- Configuracoes.
- Relatorios basicos.
- Tema claro/escuro.
- Modais corrigidos e legiveis.

## 11. Pontos que ainda sao evolucao

Estes pontos nao estao completos como produto final avancado:

1. Upload fisico de evidencia.
   - Hoje a evidencia e registrada como nome, link ou caminho.
   - Ainda falta upload real de arquivo com armazenamento.

2. Permissoes finas por projeto/objeto.
   - Hoje o acesso ao modulo vem da permissao geral `qa_center`.
   - Usuarios locais ainda nao bloqueiam/permitem acoes dentro do modulo.

3. Tela detalhada completa de plano.
   - Plano existe e agrupa execucoes.
   - Ainda falta tela rica com abas, matriz e geracao automatica por configuracao.

4. Relatorios avancados.
   - Existem relatorios basicos.
   - Falta PDF, Excel, matriz de rastreabilidade, ranking de falhas, produtividade e saude de release.

5. Integracoes externas.
   - Defeito interno existe.
   - Jira, GitHub, Azure DevOps, GLPI etc ainda estao previstos, nao integrados de ponta a ponta.

6. Automacao.
   - Estrutura para `Automation ID` existe no import/export.
   - Ainda falta endpoint dedicado para receber JUnit, Playwright, Cypress, Robot, Pytest etc.

7. Reordenacao drag-and-drop.
   - A arvore visual existe.
   - Ainda falta persistir drag-and-drop de secoes/casos.

8. Auditoria completa campo a campo.
   - Existe `cqa_activity`.
   - Ainda falta historico detalhado com antes/depois por campo.

9. Workflow de revisao de caso.
   - Status como `Draft`, `Review`, `Approved`, `Needs Update`, `Obsolete` existem.
   - Ainda falta tela formal de aprovacao/reprovacao com checklist.

10. UX de onboarding com dados reais.
   - Ja existe guia visual.
   - Pode melhorar com assistente de primeiro uso e botoes contextuais em cada tela.

## 12. Sugestao de fluxo para demonstracao

Para ver o modulo funcionando do jeito certo:

1. Abra `Central QA`.
2. Entre em `Repositorio de Casos`.
3. Clique em `Novo caso`.
4. Crie um caso simples com pelo menos um passo.
5. Volte para `Execucoes`.
6. Clique em `Nova execucao`.
7. Selecione o caso criado.
8. Salve.
9. Abra a execucao.
10. Clique em `Executar agora`.
11. Marque `Passed` e salve.
12. Volte para `Inicio` e veja os indicadores.
13. Entre em `Relatorios` e veja o resumo.
14. Use `Exportar casos da execucao` para gerar CSV com status.

## 13. Diagnostico final

O modulo esta funcional como uma primeira versao real de gestao de testes:

- Ele ja permite criar biblioteca de casos.
- Ja permite transformar casos em execucao.
- Ja permite executar e registrar resultado.
- Ja permite exportar e importar CSV.
- Ja possui modelo de dados coerente.
- Ja esta integrado ao login/permissao da plataforma.

O principal ponto de melhoria agora nao e refazer tudo novamente. O mais importante e evoluir em cima desta base:

1. Melhorar dados reais de exemplo ou criar assistente de primeiro uso.
2. Completar evidencia com upload real.
3. Completar tela de detalhe de caso e detalhe de plano.
4. Completar relatorios executivos.
5. Completar permissoes por projeto.
6. Completar integracoes externas.

O modulo esta em um bom caminho, mas para ficar totalmente equivalente a uma ferramenta madura tipo TestRail ainda precisa dessas camadas avancadas.
