# Central QA Produção V8

Versão focada em deixar a plataforma mais pronta para produção sem alterar a lógica principal dos módulos já em uso.

## O que foi feito

1. **Dashboard principal mais forte**
   - Nova tela executiva em `/dashboard`.
   - Consolidação de Planner QA, Planner Projetos, Indicadores e QA Center.
   - Saúde geral, riscos, atrasos, status dos testes, tendência, responsáveis e portfólio.

2. **QA Center mais parecido com TestRail**
   - Visual do QA Center foi refeito para ficar mais profissional.
   - Mantém fluxo de projetos, suítes, casos, runs, milestones, planos e relatórios.
   - Não recria dados e não altera a estrutura de uso do módulo.

3. **Relatórios com filtros melhores**
   - Projeto, tipo de relatório, status, módulo e busca.
   - Memorial, status report, copiar, exportar `.md` e imprimir/PDF.

4. **Indicadores com gráficos mais bonitos**
   - A lógica do módulo foi preservada.
   - O acabamento visual geral foi reforçado pela camada V8.

5. **Administração/configuração mais organizada**
   - `/config` agora virou uma central com abas: IA, Saúde, Prompts, Permissões e Suporte.
   - Mostra bancos, backups, usuários, auditoria de login e erros recentes.

6. **IA com prompts prontos por módulo**
   - Botão flutuante 🤖 agora carrega prompts por módulo.
   - Exemplos: resumo executivo, riscos, casos de teste, regressão, memorial, análise de falhas.

7. **Logs e tratamento de erro para suporte**
   - `/system_logs` agora tem filtros, resumo por tipo/módulo e erros recentes.
   - Erros de tela/API são registrados nos logs e exibidos de forma mais clara.

## Como aplicar com segurança

Use o pacote **PATCH SEGURO** quando a plataforma já estiver em uso:

1. Pare o sistema.
2. Faça backup da pasta atual.
3. Extraia o ZIP por cima da pasta do projeto.
4. Não substitua a pasta `data/`.
5. Rode:

```bat
python VALIDAR_PRODUCAO.py
```

6. Inicie:

```bat
INICIAR_PRODUCAO.bat
```

## Observação importante

A V8 melhora o visual, relatórios, dashboard, suporte, QA Center e IA contextual. A lógica dos módulos sensíveis como Planner, Alocação e Indicadores foi preservada para reduzir risco de quebrar o uso atual.
