ENTREGA REAL — QA CENTER REFEITO DO ZERO

O pacote foi criado para rodar DENTRO da base da plataforma, usando templates do módulo qacenter_v2 que estendem o base.html existente.

O QUE TROCAR
1. Substituir a pasta qacenter_v2 inteira.
2. Substituir o arquivo sql/qa_center_schema.sql.
3. Aplicar o ajuste mínimo no app.py para liberar a rota pública do compartilhamento de run.

AJUSTE NO APP.PY
No método protect_routes(), troque:
allowed = {'login', 'logout', 'static'}

por:
allowed = {'login', 'logout', 'static', 'qacenter_v2.shared_run_public'}

Se preferir por path, também funciona adicionar antes do redirect:
if request.path.startswith('/qa-center/share/run/'):
    return

IMPORTANTE
- O módulo usa o mesmo app.py/base.html da plataforma.
- A rota principal continua /qa_center redirecionando para o blueprint qacenter_v2.
- O compartilhamento público de run depende do patch acima.
- O SQLite foi tratado para não quebrar com ALTER TABLE + CURRENT_TIMESTAMP.

RECURSOS ENTREGUES
- Dashboard de projetos
- Overview do projeto
- Repository de casos com suites, seções e filtros
- Criação, edição, clonagem e exclusão de casos
- Importação CSV de casos
- Exportação CSV de casos
- Case detail com histórico, resultados, links e anexos de caso
- Runs com criação, execução e modo focado
- Run detail em 3 painéis
- Link público por token para compartilhar run
- Plans e detalhe de plan
- Milestones e detalhe de milestone
- Reports com gráficos
- Admin com membros, custom fields, statuses, templates e configurações
