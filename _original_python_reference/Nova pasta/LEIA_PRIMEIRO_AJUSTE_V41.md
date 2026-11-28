Ajuste V41 Produção

Objetivo:
- Deixar a plataforma mais robusta e com cara de sistema interno profissional, sem espalhar textos ou blocos grandes na tela.

O que mudou:
- O resumo operacional saiu do corpo da página e virou um modal discreto no canto superior.
- Adicionado botão "Operação" no topo com status da plataforma.
- Modal operacional com Resumo, Checklist, GLPI, Backups e Logs.
- Botão de backup manual dentro do modal.
- Checklist de produção gerado com base nos usuários, bancos, GLPI, backups e logs.
- Histórico de cargas GLPI visível no modal.
- Lista dos backups recentes visível no modal.
- Atalho Ctrl+K para buscar e abrir módulos rapidamente.
- Login mais profissional, com textos reais e acabamento melhor.
- Acabamento visual global em cards, tabelas, estados vazios e dashboards.
- O painel operacional antigo V40 foi ocultado/removido da tela principal.

Como aplicar:
1. Pare o servidor.
2. Extraia este ZIP na pasta principal do projeto.
3. Substitua os arquivos quando o Windows pedir.
4. Rode novamente:
   python -m waitress --host=0.0.0.0 --port=5080 app:app
5. No navegador, use Ctrl + F5.

Observação:
- O patch não altera bancos de dados.
- O backup manual copia os bancos para data/backups.
