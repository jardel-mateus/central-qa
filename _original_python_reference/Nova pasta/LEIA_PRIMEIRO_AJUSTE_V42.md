Central QA - Patch V42 Produção Completo

Objetivo:
Transformar a plataforma em uma central mais robusta para apresentação e uso interno, sem apagar bancos e sem refazer a regra dos módulos existentes.

Principais entregas:
1. Home executiva (/home e /)
- Atalhos principais por permissão: Dashboard, Planner, QA Center, GLPI, Relatórios e Perfis.
- Cards de prontidão, projetos, testes, GLPI e usuários.
- Últimos projetos/demandas movimentados.
- Últimos testes registrados.
- Últimos chamados importados do GLPI.
- Alertas recentes de logs.
- Checklist rápido de produção.

2. Login e perfil
- A tela de login corporativa da V41 foi mantida.
- A entrada padrão após login passa a ser a Home Executiva.
- Novo menu Meu perfil.
- Nova tela /perfil.
- Troca de senha pelo próprio usuário.
- Consulta das permissões efetivas do usuário.

3. Travas de importação
- Confirmação antes de importar planejamento.
- Validação de extensão de arquivo antes de enviar.
- Confirmação especial quando limpar base GLPI estiver marcado.
- Botão Validar arquivo no importador GLPI.
- API para validar colunas principais do arquivo GLPI antes de importar.

4. GLPI mais confiável
- Painel de qualidade da base GLPI no dashboard.
- Contagem de registros incompletos recentes.
- Amostras de chamados com dados ausentes.
- API /api/v42/glpi/quality.
- API /api/v42/glpi/validate-upload.

5. Dashboards mais executivos
- Barra Cockpit executivo no topo dos dashboards.
- Botão atualizar.
- Exportar PDF usando impressão do navegador.
- Seletor Top 5 / Top 10 para listas/rankings.
- Estilo de impressão para relatório.

6. Logs, backup e governança
- Mantém o modal Operação da V41.
- Nova API /api/v42/logs/audit.
- Nova API /api/v42/backups com instrução resumida de restauração.
- Backup manual continua disponível pelo modal Operação.

Como aplicar:
1. Pare o servidor.
2. Extraia este patch na pasta principal do projeto.
3. Substitua os arquivos quando solicitado.
4. Rode novamente:
   python -m waitress --host=0.0.0.0 --port=5080 app:app
5. No navegador use Ctrl + F5.

Observação:
Este patch adiciona camada visual, APIs de resumo, perfil, proteções e governança. Não apaga bancos e não altera a estrutura principal dos módulos antigos.
