# Central QA - Versão Produção V6

Esta versão foi ajustada para melhorar a plataforma atual sem apagar dados e sem remover os módulos existentes.

## O que foi melhorado

- Login redesenhado e mais seguro.
- Auditoria de tentativas de login em `login_audit`.
- Bloqueio temporário após tentativas inválidas.
- Sessão com cookies `HttpOnly` e `SameSite`.
- Headers básicos de segurança.
- Backup diário automático dos bancos SQLite em `data/backups`.
- Layout base responsivo com menu mobile real.
- Relatórios refeitos para deixar de parecer mockup.
- Memorial usando dados reais de Planner, QA importado e QA Center v2.
- IA contextual preservada nos módulos existentes pelo botão flutuante.
- Inicializador `run_producao.py` com Waitress.

## Aplicação em ambiente já em uso

Para ambiente que já possui dados reais, use o pacote PATCH SEGURO, pois ele não sobrescreve a pasta `data/`.

1. Pare o sistema.
2. Faça backup da pasta atual.
3. Extraia o patch por cima do projeto.
4. Rode `python VALIDAR_PRODUCAO.py`.
5. Inicie com `INICIAR_PRODUCAO.bat` ou `python run_producao.py`.

## Instalação completa/teste

Use o pacote completo apenas para homologar separado ou criar uma instalação nova. Ele contém a estrutura completa do projeto recebido.

## Variáveis recomendadas

- `CENTRAL_QA_SECRET`: chave secreta forte para sessão.
- `CENTRAL_QA_PORT`: porta do sistema. Padrão: `8080`.
- `CENTRAL_QA_HOST`: host. Padrão: `0.0.0.0`.
- `CENTRAL_QA_COOKIE_SECURE`: use `1` quando estiver com HTTPS.
- `CENTRAL_QA_LOGIN_MAX_ATTEMPTS`: padrão `5`.
- `CENTRAL_QA_LOCK_MINUTES`: padrão `10`.

## Importante

A migração criada só adiciona tabelas/colunas quando necessário. Ela não apaga projetos, execuções, casos de teste, usuários ou históricos.
