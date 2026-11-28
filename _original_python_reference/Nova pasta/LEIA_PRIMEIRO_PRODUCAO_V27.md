# Central QA v27 — GLPI histórico + carteira aberta

Ajustes desta versão:

- A importação GLPI agora salva no banco local e deduplica pelo ID do chamado.
- Por padrão, importar CSV/XLSX NÃO apaga a base anterior. Isso permite carregar CSV de 365 dias e manter histórico para filtros.
- Existe a opção "limpar base antes de importar". Use somente quando quiser refazer a base inteira com um CSV completo.
- O dashboard GLPI foi reorganizado para separar:
  - Base GLPI histórica;
  - Carteira aberta atual;
  - Chamados no período selecionado;
  - Registros visíveis na tabela;
  - Status, categorias, técnicos, requerentes, prioridade, evolução mensal e fila crítica.
- Os filtros de 7/30/90/365 dias contam para trás a partir da última data encontrada na base importada do GLPI.

Recomendado para refazer a base corretamente:

1. Exporte no GLPI um CSV completo de 1 ano ou do período desejado.
2. No dashboard GLPI, marque "limpar base antes de importar" somente nessa primeira importação de correção.
3. Importe o CSV.
4. Depois disso, nas próximas importações, deixe a opção desmarcada para atualizar o histórico sem perder períodos antigos.
