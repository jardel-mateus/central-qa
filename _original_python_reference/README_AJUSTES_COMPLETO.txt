PACOTE QA CENTER — VERSÃO COMPLETA COM FLUXO MAIS CLARO

Esta versão foi ajustada em cima do qacenter_v2 enviado, mantendo a base mais completa e reorganizando o módulo para ficar mais coerente, em português e dentro da base da plataforma.

O que foi melhorado:
- integração dentro do base.html da plataforma
- navegação mais clara entre Visão geral, Casos de teste, Execuções, Planos, Marcos, Relatórios e Administração
- textos principais em português
- labels de status, prioridade, tipo, template, automação e modo em português
- importação CSV aceitando cabeçalhos em português e inglês
- exportação CSV com cabeçalhos em português
- telas principais reescritas para fluxo mais claro:
  - Central de Testes / projetos
  - Visão geral do projeto
  - Repositório de casos
  - Detalhe do caso
  - Execuções
  - Detalhe da execução
  - Modo rápido de execução
  - Planos
  - Marcos
  - Relatórios
  - Administração
- página compartilhada da execução em português
- correções de template para evitar erro com location.hash

Como aplicar:
1. Faça backup da pasta atual qacenter_v2
2. Substitua a pasta qacenter_v2 pela deste pacote
3. Substitua sql/qa_center_schema.sql se quiser manter o schema junto ao pacote
4. Reinicie a aplicação

Observação:
- O app.py continua igual, desde que o qacenter_v2 já esteja registrado.
- O pacote foi validado com py_compile nos arquivos Python e parse Jinja nos templates.
