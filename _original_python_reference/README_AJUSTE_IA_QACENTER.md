# Ajustes IA Center e QA Center

## O que foi ajustado

### IA Center
- Tela IA Center alinhada com o backend real (`/api/ia/chat`) usando chat, histórico e streaming.
- Corrigida compatibilidade com a rota antiga `/api/ia/send`.
- Banco da IA centralizado em `data/ia_center.db`, evitando divisão entre `ia.db` e `ia_center.db`.
- Migração automática de colunas antigas da configuração da IA.
- Upload de anexos corrigido com colunas explícitas (`chat_id`, `filename`, `mime`, `size`, `content_base64`, `extracted`, `created_at`).
- Prompts salvos funcionando (`/api/ia/prompts` e `/api/ia/prompts/salvar`).
- Análise de código funcionando (`/api/ia/analisar_codigo`).
- Configuração da IA com provider, modelo, API key, endpoint, temperatura e system prompt.
- Fallback local mantido para quando nenhum provider externo responder.

### QA Center
- Corrigido erro de Jinja: `block 'qa_content' defined twice`.
- QA Center mantido no fluxo novo via `/qa-center/projects`.
- Menu antigo `/qa_center` redireciona para o QA Center novo.
- Link público de execução liberado sem login: `/qa-center/share/run/<token>`.
- CSS do QA Center ajustado para o tema escuro da plataforma.
- Navegação do QA Center ajustada para português.

## Como executar

```bash
pip install -r requirements.txt
python app.py
```

Acesse:

- Plataforma: `http://localhost:5080`
- Usuário admin padrão: `admin`
- Senha admin padrão: `admin123`

## Módulos principais

- IA Center: menu `STARA IA`
- QA Center: menu `QA Center`

## Observação

O IA Center funciona mesmo sem API externa usando fallback local simples. Para usar provider online ou local, configure em `STARA IA > Configurações`.
