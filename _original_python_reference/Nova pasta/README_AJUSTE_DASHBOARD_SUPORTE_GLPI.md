# Ajuste Dashboard Suporte GLPI — v29

Arquivos ajustados:

- `app.py`
- `templates/dashboard.html`
- `static/js/v21-dashboard.js`
- `static/css/v21-dashboard.css`

## O que foi ajustado

- Dashboard GLPI mais limpo, com menos cartões e menos informação repetida.
- KPIs principais reduzidos para:
  - Carteira atual
  - Abertos no filtro
  - Finalizados
  - Média finalizados/dia
  - Sem técnico
  - SLA
- Adicionada média de chamados finalizados por dia conforme o filtro selecionado.
- Total atual do GLPI agora considera a última carga/sincronização como fotografia da carteira atual.
- Histórico continua salvo para filtros de 7, 30, 90 e 365 dias.
- Filtros contam para trás a partir da última data importada do GLPI.
- Removido o excesso visual de requerentes/prioridade e mantidos os gráficos mais úteis:
  - Status dos chamados abertos
  - Categorias impactadas
  - Atribuídos por técnico
  - Fechados/solucionados por técnico
  - Abertos x finalizados
- A tabela continua podendo mostrar somente chamados em aberto ou todos os chamados do período.

## Validação técnica feita

- `python -m py_compile app.py`
- `node --check static/js/v21-dashboard.js`

