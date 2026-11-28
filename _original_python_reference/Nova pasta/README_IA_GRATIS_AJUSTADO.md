# IA Center ajustado — modo grátis + imagem

## O que foi ajustado

- O provider padrão do IA Center agora é **Pollinations grátis**.
- O chat tenta responder usando IA online gratuita.
- Se a IA online falhar, o sistema usa fallback local para a tela não quebrar.
- A geração de imagem foi reforçada com:
  - modelo selecionável;
  - largura e altura;
  - seed de geração;
  - tratamento de erro quando o serviço gratuito estiver indisponível.
- A tela de configuração agora permite testar a IA direto pelo backend.
- O modo `Auto` agora segue a ordem:
  1. Pollinations grátis;
  2. Ollama/LM Studio local, se existir;
  3. fallback local simples.
- O arquivo legado `core/ia_engine.py` também foi ajustado para tentar Pollinations antes de cair no local.

## Como usar

1. Execute o projeto normalmente:

```bash
pip install -r requirements.txt
python app.py
```

2. Entre na plataforma.
3. Abra o menu **STARA IA**.
4. Clique em **⚙ Configurações**.
5. Deixe:
   - Provider: `Pollinations grátis (online)`
   - Model: `llama`
   - API Key: vazio
6. Clique em **🧪 Testar**.
7. Use o chat ou clique em **🖼 Gerar imagem**.

## Observação importante

Serviços gratuitos podem ficar instáveis, lentos ou limitar chamadas. Por isso o módulo agora não trava: quando a IA online não responde, ele cai para uma resposta local simples e informa isso na mensagem.

Se no futuro você conseguir uma chave gratuita/creditada da Pollinations, basta colar no campo **API Key / Token**.
