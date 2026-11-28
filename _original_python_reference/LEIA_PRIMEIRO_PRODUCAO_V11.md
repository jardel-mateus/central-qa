# Central QA Produção V11

Versão focada nos pontos pedidos:

1. Dashboard principal refeito para ficar menos estranho e mais executivo.
2. Plataforma com acabamento geral V11, preservando fluxos atuais.
3. IA Center mais limpo, com abas em vez de excesso de informação na tela.
4. Agora é possível excluir conversa individual, excluir conversa atual, remover conversas vazias e apagar todo o histórico da IA.
5. Novos endpoints seguros:
   - `/api/v11/dashboard/pulse`
   - `/api/ia/chats/delete_empty`
   - `/api/ia/chats/delete_all`
6. Patch seguro não contém pasta `data/`, bancos SQLite nem planilhas.

## Como aplicar em produção

1. Faça backup da pasta atual.
2. Extraia o PATCH SEGURO por cima do projeto.
3. Rode:

```bat
python VALIDAR_PRODUCAO_V11.py
python VALIDAR_PRODUCAO.py
INICIAR_PRODUCAO.bat
```

## Observação

Planner, Alocação e Indicadores foram preservados. A melhoria é visual/UX e integração, sem recriar tabelas e sem apagar dados.
