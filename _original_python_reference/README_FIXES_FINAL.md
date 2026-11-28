
Correções finais aplicadas nesta entrega

- corrigido erro de inicialização do app (`ensure_logs_table` chamado antes da definição)
- tema claro reforçado para sobrescrever blocos escuros herdados
- módulo IA refeito para usar as rotas reais da plataforma
- gerador rápido de casos para TestRail mantido e integrado
- módulo Relatórios corrigido para listar projetos corretamente
- importação CSV QA melhorada para detectar projeto pelo formulário ou pelo próprio CSV
- provider padrão da IA ajustado para `auto`, com fallback local quando nenhum provedor online responder

Observações
- a IA continua funcional mesmo sem chave externa, usando fallback local estruturado
- para provedores online gratuitos, configure as chaves na tela de configuração ou por variáveis de ambiente
