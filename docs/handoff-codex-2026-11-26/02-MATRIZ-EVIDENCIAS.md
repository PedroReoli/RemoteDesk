# Matriz de evidências e comandos

Baseline de referência: `master @ 481779016ad5556326980286f1bf003c19658046`.

## Evidências já registradas

| Fato | Comando/fonte | Resultado registrado | Limite |
|---|---|---|---|
| Merge na `master` | PR #13, `pull_request_read(method="get")` | `state closed`, `merged true`, `merged_at 2026-11-25T20:56:43Z`, base `master` | Não é deploy nem aceite formal |
| Commit resultante | `merge_pull_request` / `git ls-remote --heads` | `481779016ad5556326980286f1bf003c19658046` | SHA remoto; `master` local divergente não foi alterada |
| Checks do PR | `get_check_runs` / `/pull/13/checks` | 4/4 sucesso antes do merge | Não substitui reexecução local na baseline |
| Integração da frente visual | `git merge-base --is-ancestor refs/heads/mad-ux-visual-02-temp FETCH_HEAD` e `git rev-list --left-right --count` | `exit=0`, `0 1` | Comando executado antes da remoção da branch |
| Gates locais da frente | `formal_gates_20261125T094413Z.txt` | 8 gates `EXIT=0` em `15ea547cd8088c04f24798a8abe90b9986049b5f`, 09:44:13Z–09:44:44Z | SHA anterior ao merge; não prova a baseline atual |
| Testes desktop | relatório QA no canal, sequência 1275 | 18 arquivos, 100 testes, 0 falhas, sem `skip`/`skipIf`/`todo` | SHA `15ea547`; não cobre Postgres/Windows |
| Remoto após limpeza | `git ls-remote --heads https://github.com/PedroReoli/RemoteDesk.git` | somente `refs/heads/master @ 481779...`, `exit=0` | Não cria nem confirma branch `main` |

## Comandos citados nos planos originais

Confirmados nos planos e no `package.json` inspecionado em 2026-11-24; precisam ser reconfirmados antes de qualquer execução na baseline atual:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm test:ops`
- `pnpm build`
- `pnpm build:api`
- `pnpm build:desktop`
- `pnpm check:versions`
- `pnpm check:lines`
- `pnpm check:bundle`
- `pnpm check:tauri-security`
- `pnpm check:notices`
- `pnpm check:api-deploy`

Evidência mínima por execução: UTC, `git rev-parse HEAD`, diretório, comando exato, exit code, contagem `passed/failed/skipped`, log/artefato e SHA-256 quando aplicável.

## Lacunas de evidência

- Matriz visual antes/depois em 1280×800, 1024×768 e 900×600, temas claro e escuro.
- Tabela formal de contraste com ferramenta, versão, comando e resultados 4.5:1/3:1.
- Foco e fallback dos sete alvos do tutorial.
- 14 eventos obrigatórios e 5 toasts em fluxo real, incluindo limite de 3 e fechamento.
- Um `correlationId` único e redação de segredos em logs/toasts.
- 9 testes Postgres com `skipIf`; dependem de `REMOTEDESK_TEST_DATABASE_URL`.
- Teste físico em dois Windows; cargo/RustSec; E2E formal.
- Reauditoria de rotas, âncoras, nonce, CSP/HSTS/CORS/Tauri e contratos API-desktop-relay-banco.
- Migração, backup, restore e rollback com ambiente isolado e autorização humana.

Nenhuma lacuna desta tabela foi marcada como concluída pela publicação deste pacote.
