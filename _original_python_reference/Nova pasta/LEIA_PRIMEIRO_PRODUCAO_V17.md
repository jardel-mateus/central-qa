# Central QA Produção V17

Esta versão foi ajustada em cima da base que estava melhor, com foco nos pontos apontados nos prints:

- Dashboard estava criando áreas brancas/gigantes nos gráficos.
- Algumas telas cresciam demais e exigiam rolagem ruim.
- STARA IA precisava pedir documentação antes de criar casos de teste.
- Anexos da IA precisavam ser enviados de verdade para o backend.
- Plataforma precisava de um polimento final sem quebrar Planner, Alocação e Indicadores.

## Principais correções

### Dashboard

O Dashboard foi refeito para não depender de canvas/Chart.js nos cards principais. Agora os blocos **Status consolidado** e **Carga por responsável** usam HTML/CSS estável, com altura controlada e rolagem interna quando necessário. Isso evita as caixas brancas enormes e travamentos visuais.

### STARA IA

A IA foi ajustada para não inventar casos de teste quando a plataforma só possui nome, data, responsável e status do projeto.

Agora, quando o usuário pede casos de teste sem documentação suficiente, a IA pede:

- PDF/Word da ANS, requisito ou especificação;
- planilha da demanda;
- print das telas;
- descrição do fluxo;
- regras de negócio;
- critérios de aceite;
- bug/erro com evidência.

Os anexos enviados na tela da IA agora são enviados para `/api/ia/upload`, salvos no banco da IA e usados como contexto no `/api/ia/send`.

### Visual e responsividade

Foi adicionada a camada `static/css/v17-ready.css` com ajustes de estabilidade visual, altura máxima, rolagem interna e responsividade. A lógica principal dos Planners, Alocação e Indicadores foi preservada.

## Como validar

Execute:

```bat
python VALIDAR_PRODUCAO_V17.py
python VALIDAR_PRODUCAO.py
INICIAR_PRODUCAO.bat
```

Teste principalmente:

1. Login
2. Dashboard
3. STARA IA com pergunta simples
4. STARA IA pedindo casos de teste sem documento
5. STARA IA anexando PDF/planilha/arquivo
6. Planner QA
7. Planner Projetos
8. Alocação
9. Indicadores QA
10. Relatórios

## Produção

Para ambiente com dados reais, use o **PATCH SEGURO**, pois ele não contém a pasta `data/` e não sobrescreve bancos.
