Ajustes desta versão do QA Center

- o módulo agora herda o base.html da plataforma pelo bloco conteudo
- interface principal traduzida para português
- labels principais de status, tipo, prioridade, template e automação em português
- importação CSV aceita cabeçalhos em português e inglês
- exportação CSV sai com cabeçalhos em português
- correções de textos e ações que estavam confusas
- correção de links internos importantes no repositório e telas auxiliares

Como aplicar
1. substituir a pasta qacenter_v2
2. substituir o arquivo sql/qa_center_schema.sql
3. subir a aplicação

Observação
Se o seu base.html usar outro nome de bloco em vez de conteudo, ajuste apenas a primeira linha útil do arquivo:
qacenter_v2/templates/qacenter/base.html
