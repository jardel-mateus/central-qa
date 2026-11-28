# Correção IA grátis — Pollinations 404

Este pacote corrige o erro:

```text
Pollinations não respondeu agora: 404 Client Error: Not Found for url: https://text.pollinations.ai/...
```

## O que foi corrigido

1. O modelo padrão do IA Center foi alterado de `llama` para `openai-fast`.
2. O backend agora usa primeiro o endpoint correto de chat:

```text
POST https://text.pollinations.ai/openai
```

3. O endpoint simples GET continua como fallback, mas agora usando modelos aceitos pelo Pollinations.
4. O banco `data/ia_center.db` já foi atualizado para usar:

```text
provider = pollinations
model = openai-fast
```

5. Se um banco antigo ainda estiver com `llama`, o `init_ia_db()` corrige automaticamente para `openai-fast` quando o projeto iniciar.

## Como validar

1. Inicie o projeto normalmente.
2. Entre no módulo **STARA IA**.
3. Abra as configurações.
4. Deixe assim:

```text
Provider: Pollinations grátis (online)
Modelo: openai-fast
Temperatura: 0.35
```

5. Clique em **Testar**.

Se o serviço gratuito estiver instável, o sistema ainda cai para o modo local de segurança, mas não deve mais falhar por causa do modelo `llama` ou do endpoint errado.
