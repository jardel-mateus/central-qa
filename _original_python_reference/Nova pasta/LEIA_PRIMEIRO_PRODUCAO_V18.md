# Central QA Produção V18

Versão ajustada para corrigir os pontos apontados:

- Dashboard com carga por responsável mais correta.
- "Sem responsável" não aparece mais como barra principal de carga.
- Carga do dashboard considera somente demandas ativas do Planner.
- Módulos sem informação não dominam o ranking; aparecem como aviso de qualidade de cadastro.
- Blocos grandes usam rolagem interna e altura controlada.
- Alocação preserva a lógica de distribuição por equipe, mas melhora leitura, cards e barras.
- Barras de carga da Alocação não estouram largura quando passam de 100%.
- IA continua orientada a pedir documentação antes de gerar casos de teste.

Aplicação recomendada:
1. Faça backup da pasta atual.
2. Se já existe ambiente com dados reais, use o PATCH SEGURO.
3. Rode:
   python VALIDAR_PRODUCAO_V18.py
   python VALIDAR_PRODUCAO.py
4. Inicie:
   INICIAR_PRODUCAO.bat
