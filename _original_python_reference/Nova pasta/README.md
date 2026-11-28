# Central QA

Versão ajustada da plataforma em Flask, mantendo a base existente e adicionando:

- login funcional
- perfis de acesso por usuário
- tela de perfis e usuários
- proteção de páginas e APIs por permissão
- melhorias de robustez no módulo de IA
- layout base revisado
- fallback quando o provedor de IA não estiver disponível

## Perfis padrão

- admin / admin123
- qa / qa123
- gestor / gestor123
- dev / dev123

## Como rodar

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

A aplicação sobe em:

```text
http://localhost:5080
```

## Observações

- O projeto já cria a tabela `users` automaticamente no banco principal.
- Se o LM Studio ou provedor online não estiver ativo, a IA retorna uma resposta de fallback em vez de quebrar.
- As pastas `LocalAI` e `lsia/LM Studio` foram mantidas fora da entrega final para deixar o projeto mais limpo.
