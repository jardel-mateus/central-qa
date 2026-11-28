# Central QA Produção V20

Esta versão ajusta o Dashboard conforme solicitado:

## O que mudou

1. O menu lateral agora trata o **Dashboard igual ao Planner**:
   - Dashboard QA
   - Dashboard Projetos
   - Dashboard GLPI

2. O Dashboard continua em uma tela única, mas cada item do menu abre a aba correta automaticamente.

3. Dashboard GLPI melhorado:
   - tela para informar URL do GLPI;
   - usuário e senha do GLPI;
   - URL da consulta/listagem de chamados;
   - botão para buscar chamados por trás, baixar CSV e carregar no banco local;
   - mantém opção manual de importar CSV/XLSX.

4. Permissões/acessos mantidos:
   - dashboard_qa
   - dashboard_projetos
   - dashboard_glpi
   - glpi_config

5. Os dados continuam separados:
   - QA = testes, qualidade, riscos de aceite;
   - Projetos = Planner/andamento;
   - GLPI = chamados/suporte.

## GLPI automático

Para o login automático funcionar no servidor, rode uma vez:

```bat
INSTALAR_GLPI_BROWSER.bat
```

Depois acesse:

```text
Dashboard > Dashboard GLPI
```

Preencha:

- URL base do GLPI;
- URL da consulta/listagem de chamados;
- usuário;
- senha.

Clique em **Buscar chamados no GLPI**.

## Aplicação

Se o ambiente já tem dados reais, use o PATCH SEGURO. Ele não leva pasta data/.

Depois rode:

```bat
python VALIDAR_PRODUCAO_V20.py
python VALIDAR_PRODUCAO.py
INICIAR_PRODUCAO.bat
```
