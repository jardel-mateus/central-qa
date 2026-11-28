# IA Center - Central QA

O modulo de IA agora usa um roteador automatico de providers. Por padrao, voce nao precisa configurar nada: a plataforma tenta as IAs disponiveis, troca sozinha se uma falhar e cai no fallback local quando necessario.

- `auto`: tenta Pollinations público sem chave, provedores com chave se existirem, serviços locais e mantém a proteção interna.
- `pollinations`: opcao online pública sem chave, sujeita a limite/instabilidade do serviço.
- `ollama`: IA local em `http://127.0.0.1:11434`.
- `lmstudio`: IA local/OpenAI-compatible em `http://127.0.0.1:1234/v1`.
- `openai_compatible`: qualquer endpoint compativel com `/v1/chat/completions`.
- `openrouter`, `groq`, `together`, `deepinfra`, `gemini`, `huggingface`, `openai`: usam API key quando configurada.
- `local`: assistente interno de QA, sem internet e sem chave.

## Configuracao

O padrao recomendado e `auto`. Nesse modo:

- a plataforma testa as rotas disponíveis quando abre o status da IA;
- providers que falham entram em cooldown temporario;
- providers com chave sao usados somente se a chave existir;
- a rota pública sem chave é tentada antes de Ollama e LM Studio;
- o assistente interno sempre fica disponível como última proteção.

## Onde configurar manualmente

Abra `/config`, aba IA automática. O botão de roteamento no `/ia_center` aparece somente para quem possui permissão de Configurações.

Campos principais:

- Provider: escolha a IA.
- Modelo: nome do modelo.
- Endpoint: obrigatorio para endpoint customizado/local quando necessario.
- API Key: opcional; deixe vazio para usar o modo grátis automático sem token.

## IA em toda a plataforma

O botao flutuante `IA` aparece nas telas quando o usuario tem permissao de IA. Ele envia para o servidor:

- modulo atual,
- URL atual,
- titulo/projeto detectado,
- texto visivel da tela,
- prompt escolhido pelo usuario.

O endpoint usado e `/api/ia/modulo`. Se as rotas externas falharem, a resposta usa a proteção interna de QA para a tela não quebrar.

As chaves salvas nunca são devolvidas pelo endpoint de configuração. Um campo de chave vazio preserva a credencial já cadastrada.

## Validacao

Use:

```bash
npm run validate:all
```

A validacao cobre catalogo de providers, teste local, IA por modulo, IA Center e Central QA.

## Uso no chat

- `Enter` envia a mensagem.
- `Shift + Enter` quebra linha.
- O status da IA mostra o provider escolhido pelo modo automatico.

## Quando cair no fallback local

Se aparecer "proteção interna", significa que nenhuma rota pública/local respondeu naquele momento. Causas comuns:

- sem acesso de rede para `text.pollinations.ai`;
- limite temporario do endpoint público gratuito;
- Ollama nao esta aberto em `127.0.0.1:11434`;
- LM Studio nao esta servindo em `127.0.0.1:1234`;
- providers com chave nao possuem API key configurada.

Nessa situação a plataforma não quebra: ela responde com o assistente interno e mostra o estado da rota.
