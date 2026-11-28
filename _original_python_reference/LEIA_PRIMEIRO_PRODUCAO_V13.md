# Central QA Produção V13

Versão focada em integrar planilhas de Issues/Publicação aos Indicadores, Dashboard e Relatórios.

## Onde fica

- Indicadores QA: nova aba **Issues & Publicação**.
- Dashboard: considera issues abertas como risco.
- Relatórios: memorial inclui issues e plano de entrega/publicação.

## Segurança dos dados

O patch seguro não contém a pasta `data/`. A V13 cria somente tabelas novas no banco existente:

- `qa_issue_imports`
- `qa_issues`
- `qa_publicacoes`

Nenhuma tabela antiga é apagada ou recriada.

## Como aplicar

1. Faça backup da pasta atual.
2. Extraia o patch seguro por cima do projeto.
3. Rode `python VALIDAR_PRODUCAO_V13.py`.
4. Inicie o sistema.
5. Vá em Indicadores QA > Issues & Publicação e importe a planilha `.xlsx`.

## Regra de cálculo

Casos de teste continuam medindo execução/qualidade. Issues importadas entram como risco e pendência da entrega. Publicações entram como contexto do relatório e do projeto.
