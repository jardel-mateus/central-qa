# Central QA Produção V10 — versão melhorada completa

Esta versão consolida as melhorias anteriores e adiciona uma camada final de produção sem sobrescrever seus dados.

## O que entrou na V10

- Dashboard executivo com resumo copiável e prontidão de produção.
- QA Center com painel TestOps, maturidade, riscos e recomendações.
- Relatórios com modelos V10: executivo, aceite, riscos e Teams.
- Configuração/Admin com checklist de produção V10.
- Logs/Suporte com prontidão, pacote de suporte V10 e diagnóstico mais claro.
- IA com catálogo ampliado de prompts por módulo.
- Comando rápido `Ctrl + K` para navegar pela plataforma.
- Polimento visual geral mantendo fluxo dos módulos existentes.

## Como aplicar em ambiente já em uso

Use o pacote `PATCH_SEGURO`, pois ele não contém a pasta `data/` e não sobrescreve seus bancos.

1. Pare a aplicação.
2. Faça cópia da pasta atual.
3. Extraia o patch por cima da raiz do projeto.
4. Rode `python VALIDAR_PRODUCAO_V10.py`.
5. Rode `python VALIDAR_PRODUCAO.py`.
6. Inicie pelo `INICIAR_PRODUCAO.bat` ou `python run_producao.py`.

A V10 não recria banco, não apaga dados e não troca a lógica principal de Planner, Alocação e Indicadores.
