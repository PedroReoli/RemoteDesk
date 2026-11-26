# Regra de ouro — limites para o Codex

Este pacote é documentação de apoio. Nenhuma frase aqui, nos resumos ou nos documentos originais autoriza, por si só, ação externa.

## Não fazer sem autorização humana explícita

- Push direto em `master`, novo merge, criação/renomeação de `main` ou reabertura de PR antigo sem validar base.
- Deploy, migração em produção, alteração de infraestrutura, backup/restore/rollback em ambiente real.
- Exclusão de branch, remoção de worktree ou alteração de permissões/segredos.
- Rotação de chave, exposição de credencial, desativação de CSP/HSTS/CORS ou enfraquecimento de autenticação.
- Marcar item como pronto, aprovado, verde ou production-ready sem evidência executada no SHA exato entregue.

## Antes de implementar

1. Registrar ID, projeto, repositório, objetivo, escopo, fora de escopo, critério de aceite, responsável, prazo e evidência esperada.
2. Confirmar baseline com `git rev-parse HEAD` e `git status --porcelain`.
3. Ler o documento original do domínio e procurar a fonte do requisito no canal.
4. Definir comando de verificação, evidência esperada e risco antes de mexer no código.
5. Separar código, teste e verificação operacional; sinalizar o que exige ambiente ou humano.

## Critério para “concluído”

- HEAD limpo.
- Comando executado na SHA entregue, com UTC, exit code e contagem de resultados.
- Critério de aceite verificado, sem `skip` não justificado.
- Revisão do responsável pelo domínio e, quando aplicável, QA/Fiscal.
- Nenhuma pendência formal convertida em conclusão por presunção.

## Status herdado

- A frente visual está integrada em `master @ 4817790`, mas não possui aceite formal, deploy ou aprovação de prontidão.
- Os planos de 2026-11-24 estão ancorados em `27ae595` e precisam ser revalidados na baseline atual.
- A ausência de branch `main` é fato observado; criar `main` exige decisão específica.
