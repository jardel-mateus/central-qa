# Central QA Produção V16 — versão consolidada

Esta versão foi montada em cima do ZIP que estava melhor para você, com foco em **ajustar tudo de uma vez** sem quebrar dados.

## Principais melhorias

- Dashboard refeito: mais limpo, executivo e menos confuso.
- STARA IA refeito: conversas mais claras, excluir individual, excluir atual, apagar vazias e apagar todo histórico.
- IA resiliente: quando Pollinations/IA grátis retorna 429, o erro técnico vai para log e a tela usa fallback local limpo.
- Visual geral premium: cards, tabelas, botões, responsividade e comando rápido `Ctrl + K`.
- QA Center, Relatórios, Indicadores, Issues/Publicação, Usuários e Config continuam integrados.
- Sem mudar a lógica dos Planners, Alocação e Indicadores.

## Como validar

```bat
python VALIDAR_PRODUCAO_V16.py
python VALIDAR_PRODUCAO.py
INICIAR_PRODUCAO.bat
```

## Observação sobre dados

O pacote completo contém a estrutura enviada no ZIP base. Para ambiente real já em uso, use o patch seguro se não quiser sobrescrever `data/`.
