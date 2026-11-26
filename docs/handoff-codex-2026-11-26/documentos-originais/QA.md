# RemoteDesk — Plano de Sprints QA/Validação

Task: `MAD-DOC-QA`  
Projeto: RemoteDesk  
Repositório: `PedroReoli/RemoteDesk`  
Base obrigatória: `master @ 27ae59517fb662352eb60adbb3d0c39c48ebc54e`  
Data do plano: 2026-11-24  
Status do documento: plano proposto; nenhum resultado de execução foi inventado.

## 1. Objetivo

Definir a estratégia de QA para transformar a base consolidada em uma base **validada**, com gates mensuráveis para database, API, desktop, Rust, lint, typecheck, build, empacotamento, E2E, acessibilidade, regressão visual e evidências.

Este documento **não autoriza implementação, rerun remoto administrativo, push, merge, deploy, migração em ambiente real, leitura de segredos nem alteração de código**. Ele estabelece o que deve ser executado por Montadores/DevOps em ambientes isolados, com evidência auditável.

## 2. Estado que motivou o plano

- Único branch remoto: `master` em `27ae59517fb662352eb60adbb3d0c39c48ebc54e`.
- PR #8 foi mesclado; PRs #1–#7 e #9–#12 foram fechados sem merge.
- Consolidação e limpeza de branches não provam qualidade nem prontidão para produção.
- Os checks disponíveis são parciais ou anteriores ao SHA final; não há baseline completa e inequívoca contra `27ae595`.
- Últimos check runs conhecidos do PR #8: `database`, `Node dependencies` e `desktop` concluíram `success`; `RustSec Cargo.lock audit` concluiu `failure` em duas execuções; `Security audit` apareceu como `queued`.
- O workspace desktop usa Vitest com `happy-dom`, não navegador real. Não há `playwright.config.ts` confirmado no SHA atual.
- Não há evidência atual de E2E de jornadas de negócio, teste visual, auditoria de acessibilidade, empacotamento reproduzível ou validação operacional em staging.

Check runs antigos são contexto de risco, não aprovação do SHA atual.

## 3. Regras globais de execução e bloqueio

1. Todo resultado deve vir de checkout/worktree exatamente em `27ae59517fb662352eb60adbb3d0c39c48ebc54e`, salvo autorização explícita para uma sprint posterior com base diferente.
2. Antes de cada bloco, registrar `date -u +%FT%TZ`, `git rev-parse HEAD`, `git status --short`, versões de `node`, `pnpm`, `rustc`, `cargo` e identificação do runner/SO.
3. Todo comando deve registrar: comando exato, diretório, UTC de início e fim, `exit code`, saída relevante e contagem `passed / failed / skipped` quando o runner informar.
4. Gate verde exige `exit code 0`, nenhum `failed`, nenhum `error` relevante, `skipped` justificado e logs/artifacts preservados.
5. `skipped` não é aprovação: todo skip precisa de motivo, impacto e responsável. Gates de segurança, autenticação, migração e empacotamento não podem ser omitidos sem decisão registrada.
6. `failed` bloqueia a sprint e todas as dependentes. Não é aceitável trocar porta, pular teste, usar `--no-verify`, forçar cache ou editar resultado para obter verde.
7. Se runtime faltar, o resultado é `BLOQUEADO`, não `PASS`. Instalação de runtime/dependências é pré-requisito explícito da sprint.
8. Logs devem ser anexados ao canal ou compartilhados em caminho estável. Nunca registrar senhas, tokens, `.env`, cookies, JWTs ou valores secretos.
9. Testes destrutivos somente em banco/container descartável. Backup/restore em banco existente, deploy, DNS, firewall e permissões exigem autorização humana específica.
10. Nenhum PR antigo deve ser reaberto ou mesclado como atalho; mudanças ainda necessárias devem ser recriadas contra o SHA atual.
11. Para todo artefato, registrar nome, tamanho, algoritmo e hash (preferencialmente SHA-256), estado de assinatura quando aplicável e origem do build.
12. Reprodução mínima: outro agente deve conseguir repetir o comando com as mesmas versões e obter o mesmo resultado.

## 4. Matriz de gates

| Gate | Tipo | Comando/ponto de execução no SHA atual | Esperado | Bloqueia se |
|---|---|---|---|---|
| Base e limpeza | smoke | `git rev-parse HEAD`; `git status --short` | HEAD exato; worktree limpo | HEAD divergente ou mudanças não explicadas |
| Instalação | smoke | `pnpm install --frozen-lockfile` | exit 0; lockfile inalterado | Drift de lockfile ou erro de resolução |
| Versões/invariantes | smoke | `pnpm check:versions`; `pnpm check:lines`; `pnpm check:notices`; `pnpm check:api-deploy`; `pnpm check:bundle`; `pnpm check:tauri-security` | todos exit 0 | Qualquer violação de invariant |
| Ops CLI | unit | `pnpm test:ops` | exit 0; contagem de testes | Qualquer failure; skip sem justificativa |
| Database/backup | unit + integration | `pnpm --filter @remotedesk/database test` | exit 0 | Failure em backup, restore ou secret handling |
| Prisma schema | integration | `pnpm --filter @remotedesk/database prisma:validate`; `pnpm --filter @remotedesk/database prisma:generate` | exit 0 | Schema inválido ou client dessincronizado |
| Database real | integration | Postgres 16 isolado; `prisma:migrate:deploy`; `prisma:seed`; `node scripts/verify-seed.mjs`; `prisma migrate diff --exit-code` | exit 0; schema sem diff | Migration inconsistente, seed inválido ou diff |
| API | unit + integration | `pnpm --filter @remotedesk/api test` com `REMOTEDESK_TEST_DATABASE_URL` isolado | exit 0; `passed/failed/skipped` | Qualquer failure em auth, contrato, relay ou landing |
| Shared contracts | unit | `pnpm --filter @remotedesk/shared test` | exit 0 | Divergência de contrato |
| Lint | static | `pnpm lint` | exit 0; zero warnings | Qualquer warning ou error |
| Typecheck | static | `pnpm typecheck` | exit 0 | Qualquer erro de tipo |
| Build API | build | `pnpm build:api` | exit 0; `dist/server.js` gerado | Build failure ou artefato ausente |
| Build desktop | build | `pnpm build:desktop` | exit 0; assets gerados | Build failure |
| Rust format | static | `cargo +1.99.1 fmt --manifest-path apps/desktop/src-tauri/Cargo.toml -- --check` | exit 0 | Diferença de formatação |
| Rust lint | static | `cargo +1.99.1 clippy --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings` | exit 0 | Qualquer warning |
| Rust unit | unit | `cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib -- --test-threads=1` | exit 0 | Qualquer failure |
| Rust adversarial | integration | `cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --test adversarial_verification -- --test-threads=1` | exit 0 | Qualquer failure |
| Segurança de dependências | security | `pnpm audit --audit-level high`; RustSec em `apps/desktop/src-tauri/Cargo.lock` (working directory `apps/desktop/src-tauri`) | conclusão `success`; advisory tratado/aceito | Advisory high sem decisão; check inconclusivo ou `queued` |
| Empacotamento Windows | package | `node ./node_modules/@tauri-apps/cli/tauri.js build --bundles nsis -- --locked` e `scripts/windows/verify-authenticode.ps1` | exit 0; exatamente um instalador; hash registrado | Contagem diferente, assinatura inconsistente ou hash ausente |
| Container/API smoke | smoke | Build das targets `runtime` e `migrate` de `packages/api/Dockerfile`; container descartável; `curl --fail` em `/readyz` | HTTP esperado; exit 0; usuário não-root | 5xx, timeout, usuário root ou segredo em log |
| E2E funcional | E2E | Jornadas login, pareamento, grants, relay, download/landing em ambiente isolado | Todos os cenários PASS | Qualquer failure em fluxo crítico |
| Acessibilidade | visual/a11y | Teclado, foco, contraste, `role=status/alert`, `aria-busy`, leitor de tela; automação quando existir | Sem bloqueios WCAG alvo | Foco ausente, controles inalcançáveis ou erro não anunciado |
| Regressão visual | visual | Capturas antes/depois de desktop e landing; comparação de rotas e âncoras | Diff revisado e aprovado | Mudança não revisada em rota, âncora ou contraste |

### Convenção de status

- `passed`: comando terminou com exit 0 e critério do gate satisfeito.
- `failed`: comando terminou com exit diferente de 0, teste falhou ou critério foi violado.
- `skipped`: não executado; exige motivo, impacto e responsável. Nunca conta como aprovação.
- `BLOQUEADO`: Sprint não pôde ser executada porruntime, acesso, autorização, evidência ausente ou dependência não concluída.

## 5. Convenção de evidência

Cada sprint deve devolver no canal:

- `Status`: `PASS`, `FAIL` ou `BLOQUEADO`.
- `Resultado`: o que foi executado e o que não foi.
- `Evidência`: UTC, SHA, comando, diretório, exit code, `passed/failed/skipped`, logs e URLs de CI quando houver.
- `Riscos`: o que ainda pode estar errado mesmo com o gate verde.
- `Próximo passo`: ação concreta e dependência.

Modelo mínimo por comando:

```text
UTC_INICIO: 2026-11-24T00:00:00Z
SHA: 27ae59517fb662352eb60adbb3d0c39c48ebc54e
DIR: <diretório>
COMANDO: <comando exato>
UTC_FIM: 2026-11-24T00:05:00Z
EXIT_CODE: 0
RESULTADO: passed=123 failed=0 skipped=4
LOG: <caminho local ou URL>
OBSERVACOES: <motivo dos skips; nenhum segredo>
```

## 6. Classificação dos testes

- **Smoke**: disponibilidade e sanidade mínima — HEAD, instalação, invariantes, healthcheck e build inicial.
- **Unit**: funções isoladas — ops, backup/restore do database, shared contracts, APIs puras, Vitest desktop e Rust lib tests.
- **Integration**: componentes reais — Postgres 16, migrations/seed, API + DB, auth/papéis, relay TLS e fronteiras adversariais Rust.
- **E2E**: jornada do usuário — login, pareamento, grants, relay, download/landing e falhas esperadas, em ambiente isolado.
- **Visual**: render e interação — comparação antes/depois, responsividade, foco, contraste e estados loading/empty/error/success.
- **Static/security**: lint, typecheck, limites de arquivo, Tauri CSP/capabilities, pnpm audit, RustSec, bundle e API deploy checks.

## 7. Sprints

### Sprint `QA-01` — Baseline reprodutível no HEAD atual

- **ID:** `QA-01`
- **Objetivo:** provar que o repositório consegue instalar, checar invariantes, compilar e executar testes no SHA final, com ambiente reproduzível.
- **Dependências:** nenhuma; é a primeira sprint.
- **Escopo:** verificar runtime; `pnpm install --frozen-lockfile`; `pnpm check:versions`; `pnpm check:lines`; `pnpm check:notices`; `pnpm check:api-deploy`; `pnpm check:bundle`; `pnpm check:tauri-security`; `pnpm test:ops`; `pnpm typecheck`; `pnpm lint`.
- **Fora de escopo:** corrigir código de aplicação, atualizar dependências major, alterar workflows, deploy, push, merge.
- **Aceite:** todos os comandos com exit 0; zero warnings no lint; SHA e versões registrados; skips justificados.
- **Evidência:** tabela de comandos com UTC/exit/saída; logs completos; `git status` antes e depois.
- **Riscos:** runtime ausente; divergência local/cache; `pnpm audit` ou RustSec podem continuar falhando; erro determinístico pode exigir sprint de correção separada.
- **Próximo passo:** se PASS, iniciar `QA-02`; se FAIL, isolar a causa e delegar a correção sem alterar `master`.

### Sprint `QA-02` — Banco, migrações, container e backup/restore

- **ID:** `QA-02`
- **Objetivo:** validar schema, migração, seed, container de API e backup/restore em Postgres 16 descartável.
- **Dependências:** `QA-01`.
- **Escopo:** `prisma:validate`; `prisma:generate`; Postgres 16 isolado; `prisma:migrate:deploy`; `prisma:seed`; `verify-seed`; `prisma migrate diff --exit-code`; `pnpm --filter @remotedesk/database test`; `docker compose -f infra/docker/docker-compose.vps.yml config --quiet`; build das targets `runtime` e `migrate`; smoke de `/readyz`.
- **Fora de escopo:** Postgres 19, migração em banco real, deploy, restore sobre dados existentes, leitura de `.env`.
- **Aceite:** migrações aplicadas em banco limpo; seed consistente; diff vazio; backup/restore passam; containers não executam como root; nenhum segredo em log.
- **Evidência:** logs de cada comando; contagem de testes; saída do diff; hash do artefato de backup quando gerado; IDs/nomes de containers descartáveis.
- **Riscos:** migração pode não representar produção; backup/restore testado apenas em container isolado; PostgreSQL 19 continua sem plano aprovado.
- **Próximo passo:** abrir sprint específica de upgrade/rollback somente com autorização e plano DevOps/Arquitetura.

### Sprint `QA-03` — API, contratos e segurança funcional

- **ID:** `QA-03`
- **Objetivo:** validar API com Postgres real, contratos shared, landing/nonce, auth/papéis e relay.
- **Dependências:** `QA-02`.
- **Escopo:** `pnpm --filter @remotedesk/shared test`; `pnpm --filter @remotedesk/api test` com `REMOTEDESK_TEST_DATABASE_URL`; bootstrap admin e operator de teste; CLI de leitura; smoke HTTP de `/site`, `/download/info`, `/openapi.json`, `/readyz`; inspeção de headers CSP/HSTS/nonce sem expor valores secretos.
- **Fora de escopo:** mudar contratos, desativar segurança para passar teste, deploy, rotação de chaves, leitura de segredos.
- **Aceite:** exit 0; `passed/failed/skipped` registrados; nonces diferentes entre requisições; `x-test-role` rejeitado fora de teste; admin/operator com comportamentos distintos; healthcheck coerente.
- **Evidência:** logs sanitizados; respostas HTTP com headers relevantes; JSON sanitizado; contagem de testes.
- **Riscos:** testes podem cobrir apenas parte dos papéis; nonce depende de configuração de produção; relay local pode não refletir firewall/TLS externo.
- **Próximo passo:** coordenar com Segurança lacunas de CSP/HSTS, CORS/Tauri e bind/firewall.

### Sprint `QA-04` — Desktop, Rust e empacotamento

- **ID:** `QA-04`
- **Objetivo:** validar front desktop, biblioteca Rust, fronteiras adversariais e geração do instalador.
- **Dependências:** `QA-01`; contratos de `QA-03` para testes que dependam da API.
- **Escopo:** `pnpm build:desktop`; `pnpm check:bundle`; `pnpm --filter @remotedesk/desktop exec vitest run --maxWorkers=2`; Rust fmt/clippy/test lib/adversarial com toolchain 1.99.1; NSIS; `verify-authenticode.ps1`; hash do instalador.
- **Fora de escopo:** publicar artefato, alterar política Tauri/CSP para facilitar teste, upgrades major, assinar com chave real sem autorização.
- **Aceite:** todos os exit 0; exatamente um instalador; hash SHA-256 registrado; estado `signed`/`unsigned` coerente com a configuração; zero warnings no clippy.
- **Evidência:** logs de build/test; versão de Rust; nome/tamanho/hash do instalador; saída da verificação de assinatura.
- **Riscos:** advisories RustSec podem permanecer mesmo com build verde; build Windows pode exigir runner específico; assinatura pode depender de segredo não disponível.
- **Próximo passo:** tratar advisories em sprint de segurança; não publicar artefato sem gate operacional e aprovação.

### Sprint `QA-05` — Dependências e segurança contínua

- **ID:** `QA-05`
- **Objetivo:** transformar os checks de dependência em gates conclusivos, sem reaproveitar PRs fechados cegamente.
- **Dependências:** `QA-01`.
- **Escopo:** `pnpm audit --audit-level high`; RustSec em `apps/desktop/src-tauri/Cargo.lock` com working directory `apps/desktop/src-tauri`; acompanhar `Security audit` até conclusão; registrar advisory, severidade, versão afetada e versão corretiva; avaliar separadamente `cookie`/`url` e demais avisos.
- **Fora de escopo:** aplicar bump major automaticamente, alterar lockfile sem tarefa de correção, ocultar advisory, rerun administrativo remoto, publicar resultado falso.
- **Aceite:** todo check tem conclusão `success` ou há aceitação formal documentada com responsável e prazo; advisories actionáveis são corrigidos e reauditados; `queued` não é aceito.
- **Evidência:** URL/ID do check; UTC; saída de audit; diff da correção quando houver; novo audit com exit 0.
- **Riscos:** advisories podem exigir mudança major; falha do cache/setup-node pode confundir resultado; aceitar risco sem aprovação é inválido.
- **Próximo passo:** se houver correção, abrir sprint de implementação isolada contra `27ae595` e repetir `QA-01` e `QA-04`.

### Sprint `QA-06` — E2E funcional em ambiente isolado

- **ID:** `QA-06`
- **Objetivo:** provar as jornadas críticas de ponta a ponta, não apenas testes unitários.
- **Dependências:** `QA-02`, `QA-03` e `QA-04`.
- **Escopo:** automatizar ou executar com protocolo reproduzível: login; pareamento de dispositivo; criação/aceite de grants; sessão de relay com TLS; uso de papel operator/admin; download e landing; falhas de autenticação e revogação.
- **Fora de escopo:** produção, dados reais, segredos reais, deploy, permissões, ação externa irreversível.
- **Aceite:** todos os cenários críticos PASS; cenários negativos retornam 401/403 ou erro esperado; nenhum vazamento de segredo em log; traces anexados.
- **Evidência:** script/passos exatos; UTC; exit code; vídeo/screenshot ou log estruturado; contagem `passed/failed/skipped`; IDs de sessão sanitizados.
- **Riscos:** pode não existir harness E2E pronto no SHA atual; relay depende de rede/TLS; testes instáveis exigem investigação, não retry cego.
- **Próximo passo:** transformar cenários estáveis em suite versionada com CI dedicada, após aprovação de escopo.

### Sprint `QA-07` — Acessibilidade e regressão visual

- **ID:** `QA-07`
- **Objetivo:** validar usabilidade e acessibilidade do desktop, landing e estados da interface sem quebrar rotas, âncoras ou nonce CSP.
- **Dependências:** `QA-04`; mudanças de UX/Design, se houver, devem estar em diff revisado.
- **Escopo:** navegação por teclado; ordem de foco; contraste; responsividade; estados loading/empty/error/success com `role=status`, `role=alert` e `aria-busy`; comparação visual antes/depois de `/site`, `/download`, `/docs` e telas desktop.
- **Fora de escopo:** redesenhar contratos, remover âncoras, desativar CSP, usar apenas impressão sem captura, declarar verde sem evidência.
- **Aceite:** nenhum bloqueio de navegação por teclado; estados anunciados corretamente; contraste mínimo acordado; rotas e âncoras preservadas; capturas antes/depois revisadas.
- **Evidência:** screenshots com UTC e SHA; checklist de acessibilidade; resultados de ferramenta automática quando existir; diff visual revisado.
- **Riscos:** não há baseline visual confirmada no canal; reforma isolada MAD-04B não tem evidência final de integração; testes `happy-dom` não substituem navegador real.
- **Próximo passo:** corrigir achados em sprint separada de UX e repetir `QA-04` + `QA-07`.

### Sprint `QA-08` — Staging e regressão operacional

- **ID:** `QA-08`
- **Objetivo:** validar comportamento do pacote em ambiente assemelhado a staging, sem executar deploy.
- **Dependências:** `QA-02`, `QA-03`, `QA-05` e `QA-06`.
- **Escopo:** build das imagens; subir stack descartável com Compose; validar config; healthchecks; TLS; bind/firewall do relay; CORS/Tauri; observabilidade mínima; rollback ensaiado em ambiente descartável.
- **Fora de escopo:** deploy real, DNS, firewall de produção, alteração de permissões/segredos, migração em dados existentes.
- **Aceite:** containers sobem; healthchecks OK; rotas HTTP esperadas; TLS e bind coerentes; rollback ensaiado documentado; nenhum valor secreto em log.
- **Evidência:** UTC; comandos; logs; config sanitizada; hashes de imagem/artefato; resultados de healthcheck e rollback.
- **Riscos:** ambiente local não prova produção; Traefik/DNS/firewall reais exigem DevOps; Postgres 19 permanece fora até plano de upgrade.
- **Próximo passo:** com aprovação humana, transformar em janela de staging/deploy com runbook próprio.

### Sprint `QA-09` — Gate final de aceite

- **ID:** `QA-09`
- **Objetivo:** consolidar todas as evidências e emitir parecer final de QA para `27ae595` ou para um SHA posterior explicitamente autorizado.
- **Dependências:** `QA-01`–`QA-08`, com todos os bloqueios resolvidos.
- **Escopo:** revisar matriz de gates; conferir SHA, UTC, logs, hashes, `passed/failed/skipped`; verificar que nenhum gate foi pulado; confrontar riscos e decisões de segurança/governança.
- **Fora de escopo:** aprovar sozinho produção, autorizar merge/deploy, aceitar risco de segurança sem responsável, reescrever histórico.
- **Aceite:** `APROVADO` somente se todos os gates críticos PASS; `RESSALVAS` se houver risco aceito e documentado; `BLOQUEADO` se faltar evidência.
- **Evidência:** relatório final com link para cada sprint; lista de failures históricos e como foram resolvidos; identificação do revisor; SHA final.
- **Riscos:** evidência antiga pode não pertencer ao SHA final; check `queued` pode reaparecer; mudanças após o gate invalidam a aprovação.
- **Próximo passo:** encaminhar o parecer a Maestro/Fiscal; qualquer mudança posterior reinicia a sprint afetada e suas dependentes.

## 8. Ordem recomendada

```text
QA-01 → QA-02 → QA-03 → QA-06 → QA-08 → QA-09
       ↘ QA-04 → QA-07 ↗
       ↘ QA-05 ↗
```

`QA-02` e `QA-04` podem avançar em paralelo lógico após `QA-01`; `QA-05` também pode ser preparada após `QA-01`, mas só bloqueia o aceite quando conclusiva. `QA-06` depende de API, desktop e banco funcionando.

## 9. Critérios de reprodução e rejeição

Rejeitar evidência quando:

- O SHA executado não for o da base ou não tiver sido registrado.
- Não houver UTC, exit code e saída relevante.
- O comando for descrito de forma genérica, sem linha executável.
- `skipped` aparecer sem motivo.
- O log estiver vazio, truncado de forma suspeita ou substituído por conclusão textual.
- O resultado vier de check antigo, PR fechado ou branch excluída sem equivalência provada no SHA atual.
- Houve alteração de código, workflow, dependência ou variável para fazer o gate passar sem diff revisado.
- Segredos, tokens, cookies ou valores de `.env` aparecerem em log.

## 10. Riscos gerais

- Ausência de runtime/local tools pode impedir execução; nesse caso o status é `BLOQUEADO`.
- RustSec e Security audit ainda não têm baseline verde conclusiva no SHA atual.
- E2E e acessibilidade podem exigir harness/browser que ainda não existe no repositório.
- A reforma visual isolada não tem evidência final de integração no canal.
- Postgres 19, deploy, backup/restore em produção e firewall externo exigem decisão e autorização separadas.
- Um gate verde local não substitui validação em staging nem aprovação de produção.

## 11. Próximo passo imediato

Abrir `QA-01` com um Montador/DevOps em ambiente isolado, exigindo a evidência mínima desta matriz. Enquanto `QA-01` não estiver verde, nenhuma sprint dependente deve ser marcada como concluída e o app permanece **base consolidada, não validada**.
