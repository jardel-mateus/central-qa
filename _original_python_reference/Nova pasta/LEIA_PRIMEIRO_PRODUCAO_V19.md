# Central QA Produção V19

Mudança principal desta versão:

- Dashboard dividido em 3 abas: QA, Projetos e Chamados GLPI.
- Aba QA separa execução, qualidade, riscos, QA Center e issues.
- Aba Projetos mostra o Planner em árvore: Status > Responsável > Projeto.
- Aba GLPI integra o indicador de chamados, separado dos indicadores de QA.
- Permissões novas por tela/aba:
  - dashboard_qa
  - dashboard_projetos
  - dashboard_glpi
  - glpi_config
- Importação de CSV/XLSX do GLPI pela aba GLPI para quem tiver permissão glpi_config.
- O banco GLPI fica em data/glpi_dashboard.db.

Importante:
- Chamados GLPI não viram caso de teste.
- GLPI entra como indicador de suporte/operação.
- QA continua medindo execução/qualidade de teste.
- Projetos continua medindo planejamento/andamento.

Aplicação:
1. Faça backup da pasta atual.
2. Para ambiente real, use o PATCH SEGURO.
3. Rode:
   python VALIDAR_PRODUCAO_V19.py
   python VALIDAR_PRODUCAO.py
4. Inicie:
   INICIAR_PRODUCAO.bat
