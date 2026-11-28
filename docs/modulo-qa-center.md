# Central QA - Modulo QA Center

Modulo acessivel pela rota `/qa_center`, integrado a sessao e permissao da plataforma principal.

## Fluxo principal

1. Selecione ou crie um projeto.
2. Monte o repositorio de casos em suites e secoes.
3. Crie uma milestone para representar sprint, release ou pacote de entrega.
4. Crie um plano para definir a estrategia da milestone e agrupar ambientes/configuracoes.
5. Crie uma ou mais runs dentro desse plano; cada run representa uma execucao real em uma configuracao.
6. Abra a execucao e use "Executar agora" para registrar status, comentario, evidencia e defeito.
7. Acompanhe relatorios, rastreabilidade, ranking de falhas e saude da entrega.

O botao "Criar fluxo completo" cria milestone, plano e run vinculados entre si e abre a run diretamente para execucao. O dashboard tambem mostra um checklist de prontidao do projeto para deixar claro o que ainda falta cadastrar.

Em resumo: o projeto e o produto; a milestone e a entrega; o plano e a estrategia; a run e onde os testes sao executados.

## Perfis locais

- Admin: acesso total, usuarios, configuracoes e cadastros.
- Lead: projetos, suites, casos, planos, execucoes e fechamento de execucao.
- Tester: execucao de testes, resultados, comentarios, defeitos e evidencias.
- Viewer: consulta.

## Funcionalidades incluidas

- Upload real de evidencias em imagem, PDF ou ZIP ate 20 MB.
- Evidencias salvas em `uploads/centralqa/evidencias/<run_id>/<case_id>/`.
- Registro de resultado com bloqueio para execucao fechada.
- Comentario obrigatorio para Failed, Blocked e Retest.
- Detalhe de plano com visao geral, execucoes e matriz de configuracoes.
- CRUD de projetos, suites, secoes, casos, planos, runs, milestones, defeitos e usuarios locais.
- Membros e papeis por projeto; projetos com equipe cadastrada ficam restritos aos membros ativos.
- Cadastro de configuracoes de ambiente/browser, campos customizados, status, templates e dados de integracao.
- Campos customizados funcionais em casos, planos, runs, resultados e defeitos, incluindo obrigatoriedade, dropdown e URL.
- Detalhe de caso com passos, historico de resultados, defeitos e auditoria.
- Workflow de revisao: Draft, Review, Approved, Needs Update e Obsolete.
- Importacao e exportacao CSV de casos em formato compativel com uso tipo TestRail.
- Importacao de automacao por XML JUnit e JSON Playwright/Cypress.
- Notificacoes internas para falhas, defeitos e execucoes fechadas.
- Auditoria campo a campo para casos, planos, execucoes e transicoes de revisao.
- Reordenacao drag-and-drop de secoes e casos quando SortableJS estiver disponivel.
- Relatorios executivos: progresso, saude da entrega, ranking de falhas, produtividade e rastreabilidade.
- Exportacao de relatorio por impressao/PDF e CSV compativel com Excel.
- Tema escuro único e ajustes responsivos para mobile.

## Dados iniciais

O modulo garante a estrutura minima necessaria. A base completa de demonstracao e opcional e so e carregada com `CQA_LOAD_SAMPLE_DATA=true`, sem remover dados existentes.

## Arquivos principais

- `src/centralqa_module.js`: schema, seeds, endpoints, regras e integracoes locais.
- `views/centralqa_app.html`: shell do SPA.
- `static/js/centralqa-rail.js`: interface SPA e fluxos.
- `static/css/centralqa-rail.css`: tema, tabelas, modais, responsividade e impressao.
