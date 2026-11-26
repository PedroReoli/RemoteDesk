# Resumo executivo — estado em 2026-11-26

## Já integrado

- PR #13 mesclou a frente visual `mad-ux-visual-02-temp` em `master` em 2026-11-25T20:56:43Z.
- Merge commit: `481779016ad5556326980286f1bf003c19658046`.
- Checks do PR concluídos com sucesso (4/4: database, desktop, push, pull_request) antes do merge.
- Branch temporária removida do remoto; `git ls-remote --heads` passou a listar somente `master`.
- Gates locais da frente visual: 8 comandos com `EXIT=0` em `15ea547cd8088c04f24798a8abe90b9986049b5f`, entre 09:44:13Z e 09:44:44Z de 2026-11-25; desktop com 18 arquivos e 100 testes, sem falhas.
- Não houve deploy nem aceite formal visual após o merge.

## Pendências documentadas (fonte: documentos originais e revisões no canal)

| ID de trabalho | Domínio | Pendência resumida |
|---|---|---|
| UXV-01 a UXV-12 | Frontend/QA | Matriz visual antes/depois, temas e viewports, foco/fallback dos 7 alvos, contraste, eventos e toasts reais. |
| `tutorial-session` | Frontend | ID duplicado em `AppShell.tsx:35` e `SupportWorkspace.tsx:48`. |
| QA eventos/toasts | QA | 14 eventos obrigatórios e 5 toasts em fluxo real não demonstrados integralmente; limite de 3 e fechamento. |
| `skipIf` Postgres | Backend/QA | 9 testes de API dependem de `REMOTEDESK_TEST_DATABASE_URL`; não provam comportamento com PostgreSQL. |
| Windows/Rust/E2E | QA/Segurança/DevOps | Teste físico em dois Windows, cargo/RustSec e E2E formal pendentes. |
| SEC-01 a SEC-xx | Segurança | `x-test-role` fora de teste, CSP/HSTS/nonce, CORS/Tauri, redação de logs e segredos/permissões. |
| BE-CI-01 e seguintes | Backend | CI/API baseline, contratos, landing/nonce, OpenAPI e migração/backup/restore/rollback. |
| GOV | Fiscal | Reancorar critérios em `4817790`; separar `BLOQUEADO` de `RESSALVA`; não converter documento em autorização. |

## Regras de leitura para o Codex

- Documentos antigos citam `27ae595`; o merge substituiu essa base por `4817790`.
- Reexecutar qualquer gate antes de afirmar que ele passa na baseline atual.
- “Código integrado” não é sinônimo de “aceite”, “pronto” ou “em produção”.
- Não reabrir PR antigo nem recriar branch temporária sem objetivo e autorização específicos.
- Toda implementação nova deve começar com ID, escopo, arquivo-alvo, critério de aceite, comando de verificação e evidência esperada.

Fonte: oito documentos em `documentos-originais/` e decisões registradas no canal RemoteDesktop até 2026-11-26.
