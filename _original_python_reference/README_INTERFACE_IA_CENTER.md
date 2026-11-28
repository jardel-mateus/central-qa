# Ajuste da interface do IA Center

Interface refeita em tema escuro, com layout profissional em 3 áreas:

1. Histórico de conversas à esquerda.
2. Chat principal no centro.
3. Ferramentas de QA e geração de imagem à direita.

Arquivos atualizados:
- templates/ia_center.html
- templates/ia_casos.html

Motivo de atualizar os dois: em algumas versões do projeto a rota /ia_center renderiza ia_casos.html, então os dois foram deixados iguais para evitar que a tela continue antiga.

Endpoints usados pela interface:
- /api/ia/send
- /api/ia/chats
- /api/ia/chats/create
- /api/ia/messages/<chat_id>
- /api/ia/upload
- /api/ia/anexos/<chat_id>
- /api/ia/gerar_imagem
- /api/config/get
- /api/config/save
- /api/config/test

Se a tela não mudar depois de substituir, limpe cache do navegador com Ctrl + F5.
