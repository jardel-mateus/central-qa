# Ajuste v30 — Dashboard Suporte GLPI

## O que foi ajustado

- Removido o marcador/foto decorativo vazio do topo do dashboard.
- Dashboard GLPI ficou menos poluído e com textos mais claros.
- Importação CSV do GLPI agora identifica corretamente:
  - Data de abertura
  - Data da solução
  - Data de fechamento
  - Solução - Última data
- A média de finalizados por dia agora usa a data de solução/fechamento, não a data de abertura.
- A carteira atual continua sendo calculada pela última carga/importação do GLPI.
- O histórico continua salvo e deduplicado pelo ID do chamado, evitando soma duplicada quando importar novamente.

## Regra dos filtros

- Entradas no período: usa Data de abertura.
- Finalizados no período: usa Data da solução / fechamento.
- Carteira atual: mostra chamados não solucionados/fechados da última carga.
- Importar novamente o CSV atualiza os chamados pelo ID, sem duplicar.

## Validação feita com o CSV enviado

Arquivo analisado: glpi (37).csv

- Total de registros no CSV: 4720
- Chamados abertos atuais: 40
- Fechados: 4617
- Solucionados: 63
- Finalizados no total: 4680

