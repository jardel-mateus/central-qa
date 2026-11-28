MÓDULO AJUSTADO — Indicadores de Qualidade – QA

Arquivos alterados:
1) templates/pipeline.html
   - Tela refeita no padrão de dashboard de QA usado no mercado.
   - Mantida a mesma lógica base: leitura de CSV importado em qa_execucoes + vínculo com projetos do Planner.
   - Adicionados filtros de projeto, mês, status, módulo e busca rápida.
   - Adicionadas métricas separadas:
     • Escopo total
     • Execução = tudo que saiu de Untested / total
     • Qualidade = Pass / (Pass + Fail + Retest)
     • Falhas
     • Bloqueios
     • Reteste
     • Pendentes
   - Adicionados gráficos:
     • Distribuição dos status
     • Tendência mensal de execução x qualidade
     • Top módulos em risco
   - Adicionadas abas:
     • Dashboard
     • Módulos
     • Falhas & Reteste
     • Execuções
   - Adicionado botão de exportação da visão filtrada em CSV.

2) templates/pipeline_old_esboco.html
   - Backup da tela anterior.

3) app.py
   - Proteção de permissão nas APIs /api/qa/reset e /api/qa/indicadores.
   - Ajuste na importação CSV para aceitar nome de projeto manual, projeto vinculado ao Planner ou projeto vindo do próprio CSV.

Como aplicar manualmente em outro projeto:
- Copiar templates/pipeline.html para a pasta templates do projeto.
- Copiar os pequenos ajustes do app.py caso o seu app.py seja diferente.
- Reiniciar o Flask.

Observação:
O módulo continua usando Chart.js pelo base.html, então não foi adicionada dependência nova.
