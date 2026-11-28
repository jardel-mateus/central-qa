# Central QA Produção V15 — Maturidade Final

Esta versão é uma melhoria incremental e segura sobre a V13/V14.

## Objetivo
Melhorar a plataforma inteira sem alterar dados reais, com foco em:

- Dashboard menos poluído e mais executivo;
- IA Center mais limpo e gerenciável;
- opção de excluir conversas da IA;
- tratamento melhor de provider/cooldown da IA;
- acabamento visual geral mais consistente;
- manter Planner, Alocação e Indicadores sem mudança de regra de negócio.

## O que mudou

### Dashboard
- Novo visual executivo V15.
- Cards mais claros.
- Fila de atenção recomendada.
- Gráficos mais limpos.
- Tabela de projetos mais útil.
- Issues e publicações continuam entrando no cálculo de risco.

### IA Center
- Histórico de chats agora pode ser gerenciado.
- Excluir conversa individual.
- Excluir conversa atual.
- Remover conversas vazias.
- Apagar todo histórico da IA com confirmação digitando `LIMPAR`.
- Status do provider aparece na tela.
- Mensagem inicial mais profissional.

### Segurança dos dados
O patch seguro não inclui a pasta `data/`.
Ele não sobrescreve bancos, anexos, planilhas ou configurações reais.

## Como aplicar em produção

1. Faça backup da pasta atual.
2. Extraia o PATCH SEGURO por cima do projeto.
3. Rode:

```bat
python VALIDAR_PRODUCAO_V15.py
python VALIDAR_PRODUCAO.py
INICIAR_PRODUCAO.bat
```

## Telas para validar

- `/dashboard`
- `/ia_center`
- `/pipeline`
- `/relatorios`
- `/usuarios`
- Planner QA
- Planner Projetos
- Alocação
- Indicadores

## Observação
A V15 não muda a regra dos módulos críticos. Ela melhora acabamento, dashboard, IA e manutenção/suporte.
