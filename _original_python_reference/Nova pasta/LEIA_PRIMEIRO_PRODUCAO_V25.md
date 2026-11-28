# Central QA Produção V25 — Dashboard GLPI com carteira real

Ajuste focado no Dashboard GLPI.

## Correção principal

O Dashboard GLPI não usa mais "Últimos 30 dias" como padrão. O padrão agora é **Carteira atual / todos**, para bater com o total da listagem/exportação do GLPI.

Antes, se a consulta do GLPI retornava 42 chamados não solucionados, mas só 21 tinham data de abertura nos últimos 30 dias, o dashboard mostrava 21. Agora ele mostra os 42 como carteira atual e deixa os filtros de período apenas para análise opcional.

## Indicadores ajustados

- Total GLPI: total importado da consulta/exportação.
- Na carteira: total analisado no filtro atual.
- Abertos: chamados não solucionados.
- Em atendimento: chamados em atendimento/atribuídos.
- Novos: chamados aguardando triagem.
- Sem técnico: chamados abertos sem responsável.
- SLA vencido: chamados vencidos ou com progresso 100%.
- SLA risco: chamados com progresso acima de 80%.
- Entraram 30d: chamados abertos nos últimos 30 dias.
- Alta prioridade: chamados abertos com prioridade alta/crítica.

## Gráficos ajustados

- Situação da carteira.
- Áreas/módulos mais impactados.
- Carga de atendimento por técnico.
- Antiguidade dos chamados abertos.

