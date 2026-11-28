# Central QA - V24 Dashboard GLPI ajustado

Ajuste focado em corrigir os cálculos e gráficos do dashboard GLPI.

## O que mudou

- O card de Backlog deixou de aparecer como 100% quando o filtro "somente abertos" está ligado.
- Os KPIs agora são calculados sobre o período selecionado, enquanto o filtro de abertos afeta apenas a tabela/listagem.
- Foram adicionados indicadores mais úteis:
  - Total no período
  - Chamados visíveis na tabela
  - Abertos
  - Triagem sem técnico
  - Sem técnico
  - SLA em risco
  - SLA vencido
  - Taxa de resolução
- O gráfico "Sistemas" foi trocado para "Módulos/áreas mais impactadas", porque no GLPI quase tudo vinha como Sequor e isso não ajudava na análise.
- A carga por técnico agora considera chamados abertos atribuídos, deixando "Sem técnico" como KPI de triagem.
- A tabela agora mostra módulo e SLA.
- O banco GLPI recebeu evolução segura de colunas sem apagar dados existentes.

## Como testar

1. Substitua os arquivos pelo conteúdo desta versão.
2. Rode:

```bat
python -m waitress --host=0.0.0.0 --port=5080 app:app
```

3. Acesse:

```text
http://192.168.95.153:5080/dashboard#glpi
```

4. Importe/sincronize os chamados novamente para preencher as novas colunas de SLA, módulo e idade.

