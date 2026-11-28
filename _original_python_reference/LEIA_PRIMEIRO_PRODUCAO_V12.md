# Central QA Produção V12

Foco da V12: deixar o login, perfis e permissões com cara de produção, sem mexer nos dados dos módulos.

## O que entrou

- Tela **Perfis e Usuários** refeita e mais completa.
- Editar usuário existente.
- Criar novo usuário.
- Ativar/desativar acesso.
- Resetar senha manualmente ou gerar senha temporária.
- Desbloquear usuário após tentativas inválidas.
- Forçar troca de senha no próximo acesso.
- Observações de acesso por usuário.
- Permissões individuais por tela:
  - herdar do perfil;
  - permitir apenas para o usuário;
  - bloquear apenas para o usuário.
- Matriz de permissões por perfil padrão.
- Flags de ação por usuário para evoluções futuras.
- Auditoria de login.
- Auditoria de alterações de acesso.
- QA Center agora tem permissão própria `qa_center`, sem depender de `logs`.

## Segurança aplicada

- O perfil `admin` mantém acesso total para evitar bloqueio acidental.
- O usuário logado não consegue desativar o próprio acesso.
- O usuário logado não consegue bloquear seu próprio acesso à tela de Perfis e Usuários.
- As migrações só criam tabelas/colunas. Nada é apagado.
- O patch seguro não inclui pasta `data/`, bancos, anexos ou planilhas.

## Como aplicar no ambiente em uso

Use o pacote **PATCH SEGURO**.

Depois de copiar por cima do projeto atual, rode:

```bat
python VALIDAR_PRODUCAO_V12.py
python VALIDAR_PRODUCAO.py
INICIAR_PRODUCAO.bat
```

Depois acesse:

```text
/usuarios
```

## Observação

Os Planners, Alocação e Indicadores não tiveram suas regras principais alteradas. A V12 mexe principalmente em login/perfis/permissões e acabamento visual de administração.
