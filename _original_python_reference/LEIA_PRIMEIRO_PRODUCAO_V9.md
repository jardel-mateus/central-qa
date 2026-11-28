# Central QA Produção V9

Versão focada em acabamento premium e operação real, preservando os módulos que já estavam bons de uso.

## O que entrou

1. Dashboard principal mais forte com Centro de Ação automático.
2. QA Center com visual mais próximo de ferramenta profissional de gestão de testes.
3. Relatórios com atalhos de modelos: status GP, memorial, pendências e mensagem Teams.
4. Indicadores preservados, com camada visual herdada da V7/V8.
5. Administração/configuração com snapshot de suporte e exportação de pacote.
6. IA com prompts prontos por módulo pela rota `/api/v9/ia/prompts`.
7. Logs e suporte com snapshot e pacote `centralqa_suporte_v9.zip`.

## Segurança para produção

O PATCH SEGURO não contém pasta `data/` e não sobrescreve bancos existentes.

## Como aplicar

1. Faça backup da pasta atual.
2. Extraia o PATCH SEGURO por cima da raiz do projeto.
3. Rode `python VALIDAR_PRODUCAO.py`.
4. Inicie com `INICIAR_PRODUCAO.bat` ou `python run_producao.py`.

## Observação

Planner QA, Planner Projetos, Alocação e Indicadores não tiveram regras de negócio refatoradas. A melhoria foi visual, suporte, IA, dashboard, relatórios e QA Center.
