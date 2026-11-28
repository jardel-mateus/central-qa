
PACOTE QACENTER_V2 REFATORADO

Substitua somente:
- pasta qacenter_v2/
- arquivo sql/qa_center_schema.sql

Este pacote foi montado para funcionar com o restante da plataforma já existente.
Ele mantém:
- blueprint qacenter_v2
- prefixo /qa-center
- uso da configuração app.config["QA_CENTER_DB"]
- integração com base do Planner QA via centralqa.db
- telas: projects, overview, repository, cases, runs, run mode, plans, milestones, reports, admin

OBSERVAÇÃO IMPORTANTE:
Se o seu app.py já tiver o import + config + init do qacenter_v2, não precisa mexer nele.
Se não tiver, use o arquivo SNIPPET_APP_PY_QACENTER.txt.
