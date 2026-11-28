# Central QA - Patch V40 Produção

Esta versão é um patch leve para aplicar por cima da V39.

## O que foi incluído

- Painel operacional no topo do Dashboard.
- Indicador de prontidão da plataforma.
- Status rápido na barra superior.
- Backup manual pelo painel operacional.
- Backup automático antes de importação/sincronização GLPI.
- API de resumo operacional: `/api/v40/production/summary`.
- API de backup manual: `/api/v40/backup/create`.
- API de histórico/resumo GLPI: `/api/v40/glpi/imports`.
- Acabamento visual global sem alterar os módulos existentes.
- Carregamento com versionamento `v40` para evitar cache antigo.

## Como aplicar

1. Pare o servidor.
2. Extraia este patch dentro da pasta principal do projeto.
3. Substitua os arquivos quando o Windows perguntar.
4. Rode novamente:

```bat
python -m waitress --host=0.0.0.0 --port=5080 app:app
```

5. No navegador, use `Ctrl + F5`.

## Observação

Este patch não altera bancos de dados diretamente. Ele só adiciona rotas, tela operacional, CSS/JS e backup antes de operações sensíveis do GLPI.
