# RemoteDesk — Plano de Sprints Backend/API/Dados

Task: `MAD-DOC-BACKEND`  
Projeto: RemoteDesk  
Repositório: `PedroReoli/RemoteDesk`  
Base obrigatória: `master @ 27ae59517fb662352eb60adbb3d0c39c48ebc54e`  
Data do plano: 2026-11-24  
Status do documento: pronto para revisão pela Arquitetura, QA, Segurança, DevOps e Maestro.

## 1. Objetivo

Transformar as pendências de backend/API/dados em oito frentes ordenadas, executáveis contra o `master` atual, com arquivos-alvo, comandos reais do monorepo, código de saída esperado, evidência mínima e gates de segurança.

Este documento **não autoriza implementação, push, merge, deploy, migração real, leitura de segredos nem alteração de branches, PRs ou permissões**. Ele define o que os Montadores deverão executar depois que o Maestro distribuir as tarefas.

## 2. Regras de execução

1. Toda frente deve ser recriada a partir de `27ae59517fb662352eb60adbb3d0c39c48ebc54e`.
2. Não reabrir, restaurar nem reaproveitar cegamente PRs antigos. Se uma mudança antiga ainda for necessária, ela deve ser reimplementada e validada no SHA atual.
3. `master` permanece como única branch final padrão. Não criar `main`.
4. Cada frente de implementação deve usar worktree/branch local isolada; `master` não deve receber alterações diretas.
5. Antes de qualquer merge, a frente precisa de diff revisado, comandos executados, horários UTC, `exit code`, saídas relevantes e links de execução.
6. Migrations reais, deploy, restore sobre banco existente, rotação de segredos e mudanças de permissão exigem autorização humana específica.
7. Nenhum comando deste plano deve expor valores de `DATABASE_URL`, `JWT_SECRET`, tokens, senhas ou chaves. Em logs, manter somente Presença/ausência, formato, contagem ou hash quando seguro.
8. Um sprint só entra no próximo estágio quando o anterior tiver evidência suficiente. Teste pulado por ambiente faltante não conta como aprovado.

## 3. Ordem das sprints

```mermaid
flowchart LR
  BE-CI-01 --> BE-API-02
  BE-API-02 --> BE-SEC-03
  BE-API-02 --> BE-RELAY-04
  BE-API-02 --> BE-DATA-05
  BE-DATA-05 --> BE-DATA-06
  BE-DATA-06 --> BE-DATA-07
  BE-SEC-03 --> BE-E2E-08
  BE-RELAY-04 --> BE-E2E-08
  BE-DATA-05 --> BE-E2E-08
```

| ID | Frente | Dependência | Gate de saída |
|---|---|---|---|
| `BE-CI-01` | Baseline CI/API no HEAD | Nenhuma | CI atual executado e falhas determinísticas registradas |
| `BE-API-02` | Contratos API/landing/nonce/OpenAPI | `BE-CI-01` | Contrato estável, nonce e rotas públicas provados |
| `BE-SEC-03` | Auth, papéis e fail-closed | `BE-API-02` | `x-test-role` rejeitado fora de teste; papéis e revogação provados |
| `BE-RELAY-04` | Relay TLS e autorização de transporte | `BE-API-02` | Handshake, nonce, revogação e fail-closed provados |
| `BE-DATA-05` | Migrations do zero e upgrade | `BE-API-02` | Schema em sincronia; migração limpa e upgrade validados |
| `BE-DATA-06` | Backup, restore e rollback | `BE-DATA-05` | Backup e restore isolado executados; runbook de rollback revisado |
| `BE-DATA-07` | Postgres 16 → 19 | `BE-DATA-06` | Decisão formal com ensaio, restore e rollback antes de adoção |
| `BE-E2E-08` | E2E de login, pareamento, grants, relay, landing/download | `BE-SEC-03`, `BE-RELAY-04`, `BE-DATA-05` | Fluxos automatizados e/ou piloto com evidência, sem segredos em logs |

## 4. Mapa de responsabilidades por tipo de arquivo

| Tipo | Caminhos-alvo no `27ae595` | Regra |
|---|---|---|
| Código da API | `packages/api/src/server.ts`, `packages/api/src/plugins/**`, `packages/api/src/services/**` | Regras de autenticação, autorização, relay e runtime; não concentrar regra de negócio em rota longa. |
| Rotas HTTP | `packages/api/src/routes/**`, `packages/api/src/routes/landing/**`, `packages/api/src/schemas/**` | Rotas declaram contrato e delegam serviços. Não duplicar validação divergente. |
| Services | `packages/api/src/services/runtime-config.ts`, `signaling-relay.ts`, `transport-authorization.ts`, `transport-nonce.ts`, `download-service.ts`, `db-hygiene.ts` | Lógica reutilizável, transações e integrações. |
| Contracts/types | `packages/shared/src/index.ts`, `packages/shared/src/types.ts`, `packages/api/src/schemas/common.ts`, `/openapi.json` | Alteração quebra cliente deve passar por versão/contrato e teste de consumidor. |
| Persistência/migrations | `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/**`, `packages/database/prisma/seed/**`, `packages/database/scripts/**` | Nenhuma migration real em produção sem autorização. Sempre gerar plano de rollback. |
| Testes | `packages/api/src/test/**`, `packages/shared/src/test/**`, `packages/database/scripts/*.test.js`, `scripts/e2e/**` | Unit/integration/E2E separados. Teste com Postgres real deve usar banco isolado. |
| CI e qualidade | `.github/workflows/database.yml`, `.github/workflows/security.yml`, `.github/workflows/windows.yml`, `scripts/quality/**` | Ajustar somente após reproduzir a falha no HEAD. |
| Documentação | `docs/01-ROADMAP-ENTREGAS.md`, `docs/02-PADROES-ARQUITETURA.md`, `docs/DADOS-E-RETENCAO.md`, `docs/ROTEIRO-TESTES-APLICACAO.md`, `docs/E2E-CLI.md`, runbooks locais da sprint | Documentar decisão, comando, evidência, risco e próximo passo. |

## 5. Ambiente e comandos base

Executar na raiz do monorepo, com Node `>=24`, pnpm `>=10` (`packageManager: pnpm@10.33.0`) e dependências instaladas com lockfile congelado.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm check:versions
pnpm check:lines
pnpm check:notices
pnpm check:api-deploy
pnpm build:api
pnpm --filter @remotedesk/database prisma:validate
pnpm --filter @remotedesk/database prisma:generate
pnpm --filter @remotedesk/database test
pnpm --filter @remotedesk/shared test
pnpm --filter @remotedesk/api test
```

Exit code esperado para todos os comandos de gate: `0`.

Os arquivos em `master @ 27ae595` confirmam estes scripts e gates:

- `package.json` expõe `lint`, `typecheck`, `test`, `test:ops`, `check:versions`, `check:lines`, `check:notices`, `check:api-deploy` e `build:api`.
- `packages/api/package.json` expõe `build`, `typecheck`, `lint` e `test` com Vitest.
- `packages/database/package.json` expõe `prisma:validate`, `prisma:generate`, `prisma:migrate:deploy`, `typecheck`, `lint` e `test`.
- `.github/workflows/database.yml` usa Postgres 16 em CI, executa migrations, seed, suíte API com `REMOTEDESK_TEST_DATABASE_URL`, CLI de prontidão e backup/restore isolado.
- `.github/workflows/security.yml` executa `pnpm audit --audit-level high` e auditoria RustSec via `rustsec/audit-check`.

---

## Sprint `BE-CI-01` — Baseline CI/API no HEAD

### ID e objetivo

`BE-CI-01`: estabelecer uma baseline executável e auditável de lint, typecheck, testes, build, checagens de qualidade e workflows no SHA exato `27ae595`, sem esconder falhas.

### Dependências

- Nenhuma dependência técnica anterior.
- Dependência de governança: Maestro deve autorizar a criação da worktree isolada e a execução local/CI.

### Arquivos permitidos/alvo

- Permitidos para leitura: todos os arquivos do repositório no SHA atual.
- Alvo de alteração somente se houver falha determinística e pequena: `.github/workflows/**`, `scripts/quality/**`, `package.json`, manifests dos pacotes e harness de teste.
- Não alterar regra de negócio, contrato, schema, migration, segredo ou configuração de ambiente nesta sprint.

### Fora de escopo

- Upgrades major de Node, Postgres, Tailwind, Actions ou crates.
- Correções profundas de API/dados descobertas pela baseline.
- Push, merge, deploy, dispatch remoto administrativo, segredos ou permissões.
- Marcar CI como verde quando houver teste pulado por falta de runtime.

### Critério de aceite

- Commit exato verificado e registrado.
- Todos os comandos da Seção 5 executados no SHA atual, ou cada não execução explicada com motivo real.
- Cada comando registrado com UTC inicial/final, `exit code`, resumo de `passed/failed/skipped` e link de log quando executado em CI.
- Falhas classificadas em: determinística pequena, bloqueio de runtime, falha de contrato, falha de dados, falha de dependência ou indeterminada.
- Nenhuma falha alterada ou silenciada sem diff revisável e justificativa.

### Testes/comandos e exit code esperado

```sh
git rev-parse HEAD
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm check:versions
pnpm check:lines
pnpm check:notices
pnpm check:api-deploy
pnpm build:api
pnpm --filter @remotedesk/database prisma:validate
pnpm --filter @remotedesk/database prisma:generate
pnpm --filter @remotedesk/database test
pnpm --filter @remotedesk/shared test
pnpm --filter @remotedesk/api test
```

Exit code esperado: `0` para cada gate aplicável. `git rev-parse HEAD` deve devolver exatamente `27ae59517fb662352eb60adbb3d0c39c48ebc54e`.

### Evidência

- Tabela com comando, data/hora UTC, duração, `exit code`, contagem de testes e link do log.
- Diff revisado de qualquer ajuste de CI/harness, com antes/depois e causa raiz.
- Para workflows: link para a execução específica, não apenas nome do workflow.
- Lista explícita de gates `skipped` e por quê.

### Riscos

- O checkout local observado durante o planejamento estava em outro SHA; isto não é evidência contra `27ae595` e reforça a necessidade de confirmar `git rev-parse HEAD` na execução.
- Testes PostgreSQL-dependentes podem ser ignorados quando `REMOTEDESK_TEST_DATABASE_URL` não aponta para o banco isolado esperado.
- Cache do `setup-node` e advisories RustSec já foram apontados como pendências; não devem ser dados como resolvidos sem evidência.

### Próximo passo

Se a baseline estiver verde, seguir para `BE-API-02`. Se houver falha maior, o Maestro deve abrir frente corretiva específica antes de avançar.

---

## Sprint `BE-API-02` — Contratos API, landing/nonce e OpenAPI

### ID e objetivo

`BE-API-02`: fixar o contrato observável da API e da landing — rotas públicas, `/site`, `/download`, `/download/info`, `/download/latest`, `/docs`, `/healthz`, `/readyz`, `/openapi.json` — com nonce CSP e metadados verificáveis, sem alterar comportamento de autorização.

### Dependências

- `BE-CI-01`.
- Coordenação com Designer para tokens visuais da landing e com Segurança para CSP/HSTS.
- Coordenação com QA para cenários de contrato.

### Arquivos permitidos/alvo

- Código/rotas: `packages/api/src/routes/landing.ts`, `packages/api/src/routes/landing/constants.ts`, `packages/api/src/routes/landing/styles.ts`, `packages/api/src/routes/landing/assets.ts`, `packages/api/src/routes/download.ts`, `packages/api/src/services/download-service.ts`, `packages/api/src/schemas/common.ts`, `packages/api/src/server.ts`.
- Services: somente ajustes necessários em `packages/api/src/services/runtime-config.ts` e `download-service.ts`.
- Contracts/types: `packages/shared/src/types.ts`, `packages/shared/src/index.ts`, schema OpenAPI gerado em `/openapi.json`.
- Testes: `packages/api/src/test/download-and-landing.test.ts`, `packages/api/src/test/openapi.test.ts`, `packages/api/src/test/readiness.test.ts`, novos testes de contrato em `packages/api/src/test/**`.
- Documentação: `docs/ROTEIRO-TESTES-APLICACAO.md`, `docs/E2E-CLI.md` e nota curta de contrato na documentação da sprint.

### Fora de escopo

- Reforma visual ampla da landing; isto pertence ao plano de UX/Frontend.
- Mudança de papéis, JWT, CORS ou regras de autorização; isto pertence a `BE-SEC-03`.
- Upload de instalador, deploy ou alteração de `DOWNLOADS_DIR` em produção.
- Publicar segredos ou tokens em documentação/teste.

### Critério de aceite

- `/site` continua respondendo HTML com `<html lang>`, título, descrição, canonical, `theme-color`, Open Graph, estilos e âncoras `#como-funciona`, `#seguranca`, `#comparativo`, `#faq`.
- Links `/download`, `/download/info`, `/docs` e `/readyz` permanecem presentes; `/` continua redirecionando para `/site`.
- Script `/assets/landing.js` é veiculado com `nonce` não vazio e diferente entre requisições; CSP em produção não é desativada.
- `/download/info` devolve metadados de versão/nome/download; ausência de instalador gera `404` com `code=INSTALLER_NOT_FOUND`, não erro 500.
- `/healthz`, `/health` e `/readyz` preservam contrato; `/readyz` devolve `503` quando o banco não está pronto.
- `/openapi.json` contém `operationId` para rotas públicas e autenticadas, `security`where aplicável e versão igual a `API_VERSION`.
- Contratos compartilhados e schemas não divergem sem adaptação explícita e teste de consumidor.

### Testes/comandos e exit code esperado

```sh
pnpm --filter @remotedesk/api test -- download-and-landing.test.ts
pnpm --filter @remotedesk/api test -- openapi.test.ts
pnpm --filter @remotedesk/api test -- readiness.test.ts
pnpm --filter @remotedesk/shared test
pnpm --filter @remotedesk/api typecheck
pnpm lint
pnpm build:api
```

Exit code esperado: `0`.

Verificação adicional de runtime local, quando autorizada e sem segredos reais:

```sh
curl --fail --silent --show-error --max-time 5 http://127.0.0.1:3001/site
curl --fail --silent --show-error --max-time 5 http://127.0.0.1:3001/download/info
curl --silent --show-error --max-time 5 -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3001/readyz
curl --fail --silent --show-error --max-time 5 http://127.0.0.1:3001/openapi.json
```

Exit code esperado dos `curl --fail`: `0`; `/readyz` deve ser `200` somente com banco pronto.

### Evidência

- Saída dos testes com contagem de passed/failed/skipped.
- Duas respostas de `/site` com nonces diferentes, sem expor cookies ou tokens.
- Captura dos headers relevantes de CSP/HSTS/Cache-Control/Content-Type de `/site`.
- JSON sanitizado de `/download/info`, `/openapi.json` e `/readyz`.
- Diff revisado separando código, services, contracts/types, testes e documentação.

### Riscos

- `landing.ts` é um arquivo grande; alterações visuais inadvertidas podem reintroduzir HTML/CSS duplicado.
- Nonce gerado no reply depende da configuração do Helmet; desativar CSP em produção mascararia o problema.
- Mudança de schema OpenAPI sem coordenação com desktop quebra consumidor antes do deploy.

### Próximo passo

Abrir `BE-SEC-03` e `BE-RELAY-04` em paralelo lógico, ambas a partir do contrato validado aqui.

---

## Sprint `BE-SEC-03` — Auth, papéis e fail-closed

### ID e objetivo

`BE-SEC-03`: provar que autenticação JWT, papéis `ADMIN`/`OPERATOR`/`CLIENT_VIEWER`, API key de teste, revogação de identidade e o atalho `x-test-role` respeitam o ambiente, com rejeição fora de teste.

### Dependências

- `BE-CI-01` e `BE-API-02`.
- Revisão conjunta com o plano de Segurança (`SECURITY.md`) e QA.

### Arquivos permitidos/alvo

- Código/services: `packages/api/src/plugins/auth.ts`, `packages/api/src/plugins/agent-identity.ts`, `packages/api/src/plugins/password.ts`, `packages/api/src/routes/login.ts`, `packages/api/src/routes/agent-auth.ts`, `packages/api/src/routes/agent-pairing.ts`, `packages/api/src/routes/device-grants.ts`, `packages/api/src/routes/operator-identity.ts`, `packages/api/src/routes/session-authorization.ts`, `packages/api/src/services/operator-password-limit.ts`.
- Contracts/types: `packages/shared/src/types.ts`, schemas Fastify/JSON Schema das rotas afetadas e `/openapi.json`.
- Testes: `packages/api/src/test/login.test.ts`, `agent-auth.test.ts`, `agent-pairing.test.ts`, `device-grants.test.ts`, `session-authorization.test.ts`, `operator-identity` quando aplicável, `security-fail-closed.test.ts`, `postgres-integration.test.ts` e `postgres-operator-identity.test.ts`.
- Documentação: plano de papéis e matriz de autorização em documentação da sprint; alinhar `docs/SECURITY-REVIEW-2026-11-14.md` e `docs/security-report.md` quando a decisão mudar.

### Fora de escopo

- Implementar relay TLS; isto é `BE-RELAY-04`.
- Migrations de dados; isto é `BE-DATA-05`.
- Ler valores reais de segredos, rotacionar chaves, alterar usuários em produção ou permissões de repositório.
- Aceitar `x-test-role` em staging/produção como “facilidade operacional”.

### Critério de aceite

- `roleFromRequest` e `requireRole` aceitam `x-test-role` ou API key de teste somente quando `VITEST` ou `NODE_ENV=test`.
- Com `NODE_ENV=production` e `JWT_SECRET` válido apenas como variável de ambiente sem exibir valor, requisição com `x-test-role: ADMIN` e sem JWT é rejeitada antes de qualquer mutação.
- Papel insuficiente devolve `403` com `code=FORBIDDEN`; token inválido/ausente devolve `401`/fail-closed conforme rota.
- Login de conta inativa, senha inviável e limite de tentativas permanecem bloqueados; resposta não revela qual parte falhou além do contrato definido.
- Concessão `VIEW`/`CONTROL`, convite de pareamento one-use, aceite com assinatura Ed25519 e revogação permanecem coerentes em transação.
- Falha de auditoria `aiAction` aborta operação sensível e não deixa efeito parcial, conforme padrão já testado em `postgres-integration.test.ts`.
- Não há log com token, senha, nonce em claro, segredo ou URL completa com credenciais.

### Testes/comandos e exit code esperado

```sh
pnpm --filter @remotedesk/api test -- login.test.ts
pnpm --filter @remotedesk/api test -- agent-auth.test.ts
pnpm --filter @remotedesk/api test -- agent-pairing.test.ts
pnpm --filter @remotedesk/api test -- device-grants.test.ts
pnpm --filter @remotedesk/api test -- session-authorization.test.ts
pnpm --filter @remotedesk/api test -- security-fail-closed.test.ts
pnpm --filter @remotedesk/api test -- postgres-integration.test.ts
pnpm --filter @remotedesk/api test -- postgres-operator-identity.test.ts
pnpm --filter @remotedesk/api test -- postgres-login-limit.test.ts
pnpm --filter @remotedesk/api typecheck
pnpm lint
```

Exit code esperado: `0`.

Teste explícito de fail-closed em runtime local sem segredos reais deve usar valores descartáveis de CI e registrar somente status HTTP/código de erro:

```sh
curl --silent --show-error --max-time 5 -o /dev/null -w '%{http_code}\n' \
  -H 'x-test-role: ADMIN' \
  http://127.0.0.1:3001/api/v1/devices/
```

Resultado esperado fora de teste: `401` ou `403`, nunca `200`.

### Evidência

- Matriz papel × rota × resultado esperado/observado.
- Saída dos testes com `passed/failed/skipped`.
- Prova de que testes PostgreSQL não foram `skipped`; se estiverem, anexar configuração do banco isolado e repetir.
- Diff revisado separando auth/services, contracts, testes e documentação.
- Revisão de logs sanitizada demonstrando ausência de segredos.

### Riscos

- `NODE_ENV` pode herdar valor de teste em ambiente errado e reativar o atalho.
- Testes com Mock Prisma podem passar enquanto transação real falha; exigir integração PostgreSQL.
- Regras de API key e papel podem divergir entre OpenAPI e runtime.

### Próximo passo

Enviar resultado ao especialista de Segurança para revisão e, se aprovado, alimentar `BE-E2E-08`.

---

## Sprint `BE-RELAY-04` — Relay TLS e autorização de transporte

### ID e objetivo

`BE-RELAY-04`: validar o relay como canal TLS separado, com autorização dependente de grant ativo, pedido aprovado/não expirado, identidade do agente, nonce de transporte, chaves X25519 e fechamento imediato em revogação ou falha.

### Dependências

- `BE-CI-01` e `BE-API-02`.
- Revisão de Segurança para bind, TLS, firewall e exposição de rede.
- Banco isolado para testes PostgreSQL de handshake.

### Arquivos permitidos/alvo

- Código/services: `packages/api/src/services/signaling-relay.ts`, `transport-authorization.ts`, `transport-nonce.ts`, `experimental-agent-proof.ts`, `experimental-mutual-proof.ts`, `experimental-e2e.ts`, `session-data.ts`, `db-hygiene.ts`, `graceful-shutdown.ts`.
- Rotas que preparam autorização: `packages/api/src/routes/session-requests.ts`, `session-authorization.ts`, `agent-auth.ts`, `device-grants.ts`, `support.ts`.
- Contracts/types: mensagens do protocolo relay, `AccessPermission`/`ConnectionState` em `packages/shared/src/types.ts`, documentação do protocolo e/OpenAPI.
- Testes: `packages/api/src/test/signaling-relay.test.ts`, `transport-authorization.test.ts`, `postgres-relay-handshake.test.ts`, `postgres-transport-nonce.test.ts`, novos testes de limites e revogação.
- Documentação: runbook de operação do relay, requisitos de TLS/bind e matriz de eventos operacionais.

### Fora de escopo

- Teste físico de captura/streaming em máquina de usuário real sem autorização específica.
- Deploy, abertura de firewall, DNS, certificado público ou bind em interface pública.
- Alterar modelo de consentimento para permitir mídia sem aprovação.
- Reutilizar nonce, token de agente ou chave de par de outra sessão.

### Critério de aceite

- Relay exige certificado e chave TLS; `minVersion` TLS 1.2 ou superior.
- `SIGNALING_LISTEN_HOST` usa IP explícito, com padrão local; `LOCALHOST` ou hostname não é aceito onde a validação exige IP.
- `join` só sucede com pedido `APPROVED`, não expirado, mesmo `requestId`, `operatorId`, `deviceId`, `scope`, grant ativo e identidade de agente válida.
- Handshake X25519, challenge e prova mútua são obrigatórios; replay de nonce é rejeitado e `consumeTransportNonce` permanece atômico inclusive em rollback.
- Revogação de grant, falha de auditoria, timeout, erro de protocolo, capacity e limite de conexões não autenticadas fecham canal e registram evento operacional.
- Sinalização e envelopes cifrados respeitam limites de tamanho; fila de escrita e linha não crescem sem limite.
- `closeRelay` fecha salas e soquetes e registra `relay_shutdown`.
- Nenhum token, chave privada, nonce em claro ou payload de mídia aparece em log compartilhado.

### Testes/comandos e exit code esperado

```sh
pnpm --filter @remotedesk/api test -- signaling-relay.test.ts
pnpm --filter @remotedesk/api test -- transport-authorization.test.ts
pnpm --filter @remotedesk/api test -- postgres-relay-handshake.test.ts
pnpm --filter @remotedesk/api test -- postgres-transport-nonce.test.ts
pnpm --filter @remotedesk/api test -- postgres-support.test.ts
pnpm --filter @remotedesk/api typecheck
pnpm lint
pnpm check:tauri-security
pnpm build:api
```

Exit code esperado: `0`.

Para `postgres-relay-handshake.test.ts` e `postgres-transport-nonce.test.ts`, o teste usa `it.skipIf(!safe)` e exige URL local de validação; não aceitar `skipped` como aprovação.

### Evidência

- Lista de cenários com resultado: handshake válido, grant revogado, nonce repetido, certificado inválido, escopo divergente, operador inativo, agente revogado, expiração, capacidade e desligamento.
- Eventos operacionais sanitizados com `type`, `reason`, contagens de soquetes/salas.
- Confirmação de que os testes PostgreSQL não foram pulados.
- Diff revisado separando services, contracts/types, testes e documentação.

### Riscos

- Relay é TLS, mas criptografia de envelope/captura é responsabilidade do bridge desktop; não confundir camadas.
- O protocolo é identificado como experimental no código/OpenAPI; rotular evidência como prova de protocolo, não como prontidão de produção.
- Bind público sem firewall e TLS correto exposição indevida; exigir revisão de Segurança/DevOps antes de qualquer ensaio operacional.

### Próximo passo

Após revisão de Segurança, enviar os cenários automatizados e o runbook para `BE-E2E-08`.

---

## Sprint `BE-DATA-05` — Migrations do zero e upgrade

### ID e objetivo

`BE-DATA-05`: provar que o schema Prisma e as 12 migrations versionadas em `27ae595` constroem um banco limpo, permanecem em sincronia com o modelo e atualizam um banco representativo sem perda ou efeito parcial.

### Dependências

- `BE-CI-01` e `BE-API-02`.
- Banco PostgreSQL isolado descartável.
- Revisão de dados/privacidade para tabelas de auditoria e retenção.

### Arquivos permitidos/alvo

- Código de persistência: `packages/database/src/**`, `packages/database/prisma/seed/**`, `packages/database/scripts/bootstrap-admin.mjs`, `create-operator.mjs`, `verify-seed.mjs`.
- Migrations: `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/**`, `migration_lock.toml`.
- Services que consomem banco: `packages/api/src/services/db-hygiene.ts`, `transport-nonce.ts`, `transport-authorization.ts`, `operator-password-limit.ts` e rotas transacionais afetadas.
- Testes: `packages/database/scripts/*.test.js`, `packages/api/src/test/postgres-integration.test.ts`, `postgres-audit-immutability.test.ts`, `postgres-session-requests.test.ts`, `postgres-support.test.ts`, `postgres-transport-nonce.test.ts`, `postgres-relay-handshake.test.ts`.
- Documentação: plano de migração, checklist de upgrade e notas de retenção em `docs/DADOS-E-RETENCAO.md` / `docs/DADOS-E-PRIVACIDADE.md`.

### Fora de escopo

- Aplicar migration em banco de produção ou compartilhado.
- Alterar regras de negócio da API sem santidade de contrato.
- Apagar dados, reescrever histórico de auditoria ou desabilitar trigger/constraint de imutabilidade.
- Postgres 19; isto é `BE-DATA-07`.

### Critério de aceite

- `prisma validate` e `prisma generate` passam no HEAD.
- Banco limpo recebe todas as migrations em ordem e `prisma migrate diff --from-url ... --to-schema-datamodel ... --exit-code` não encontra divergência.
- Seed e `verify-seed.mjs` passam; bootstrap admin e criação de operador funcionam uma vez e falham em duplicata conforme contrato.
- Upgrade de um banco representativo da versão anterior ao schema atual é executado em ambiente isolado com registro de antes/depois.
- Audit logs append-only, nonce consumption e transações concorrentes continuam corretos após migração.
- Toda migration nova, se necessária, é revisada quanto a bloqueio de tabela, backfill, reversibilidade e tempo estimado; não é aplicada fora do laboratório.
- Nenhuma URL com credenciais, senha ou dado pessoal real aparece em evidência.

### Testes/comandos e exit code esperado

```sh
pnpm --filter @remotedesk/database prisma:validate
pnpm --filter @remotedesk/database prisma:generate
pnpm --filter @remotedesk/database test
pnpm --filter @remotedesk/database typecheck
pnpm --filter @remotedesk/database lint
pnpm --filter @remotedesk/database prisma:migrate:deploy
pnpm --filter @remotedesk/database prisma:seed
pnpm --filter @remotedesk/database exec node scripts/verify-seed.mjs
pnpm --filter @remotedesk/database exec prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
pnpm --filter @remotedesk/api test
```

Exit code esperado: `0`.

O comando `prisma:migrate:deploy` só é permitido contra banco isolado criado para esta sprint. Antes de executar, a evidência deve conter confirmação de que o alvo não é produção.

### Evidência

- Lista ordenada das migrations aplicadas e hashes/IDs do banco limpo, sem credenciais.
- Saída de `migrate diff` com `exit code`.
- Resultado de seed, bootstrap e duplicata de operador.
- Resultado dos testes PostgreSQL com `passed/failed/skipped` e confirmação de que não houve `skip`.
- Plano escrito de execução e reversão para qualquer migration nova.

### Riscos

- Tabelas de auditoria e nonce usam transações e constraints sensíveis; uma migration ingênua pode quebrar atomicidade.
- `migrate dev` pode gerar mudanças divergentes se executado sobre banco sujo; usar banco descartável.
- Migração sem análise de lock/backfill pode causar indisponibilidade em produção.

### Próximo passo

Somente após migrations validadas, executar `BE-DATA-06`.

---

## Sprint `BE-DATA-06` — Backup, restore e rollback

### ID e objetivo

`BE-DATA-06`: transformar os scripts já existentes de backup e verificação de restore em um ensaio completo, com banco isolado, prova de integridade, runbook de rollback e decisão explícita sobre o que fazer se a restauração falhar.

### Dependências

- `BE-DATA-05`.
- Autorização específica para criar banco temporário e instalar/versionar cliente `pg_dump`/`pg_restore` no ambiente de ensaio.
- DevOps para alinhar volumes, retenção e runbook.

### Arquivos permitidos/alvo

- Código: `packages/database/scripts/backup.js`, `verify-restore.js`.
- Testes: `packages/database/scripts/backup.test.js`, `verify-restore.test.js`, novos testes de falha de ferramenta, dump vazio, nome inválido e banco existente.
- CI: `.github/workflows/database.yml`, somente para ampliar cobertura do ensaio de backup/restore existente.
- Documentação: runbook de backup/restore/rollback em `docs/`, incluindo pré-condições, variáveis necessárias por nome, comandos, verificação e abort.

### Fora de escopo

- Restaurar sobre banco de produção ou banco existente.
- Exibir ou reutilizar senhas de dump em logs.
- Trocar local de backup, retenção em nuvem ou política de criptografia sem aprovação.
- Declarar rollback disponível em produção sem ensaio bem-sucedido.

### Critério de aceite

- `backup.js` produz dump custom não vazio, usa `pg_dump` do PATH, remove parâmetro `schema` inválido para libpq e aplica permissão restritiva em sistemas POSIX.
- Falta de `pg_dump`, credenciais ausentes, URL inválida ou dump vazio gera erro e `exit code 1`, sem arquivo `.partial` considerado válido.
- `verify-restore.js` aceita somente nome `remotedesk_restore_*`, não reutiliza banco existente, cria banco isolado com `template0`, usa `pg_restore --exit-on-error --single-transaction --no-owner --no-acl` e valida tabelas/migrations concluídas.
- Restore de teste recupera papel `OPERATOR` e contém `_prisma_migrations` concluídas, conforme gate já previsto em `.github/workflows/database.yml`.
- Runbook define: ponto de decisão, cópia de segurança antes de mudança, passo de abort, verificação pós-restore, responsável e critério para não promover banco restaurado.
- Nenhuma variável sensível é impressa; evidência mostra somente presença, nome sanitizado e resultado.

### Testes/comandos e exit code esperado

```sh
pnpm --filter @remotedesk/database test
pnpm --filter @remotedesk/database lint
pnpm --filter @remotedesk/database typecheck
node packages/database/scripts/backup.js
RESTORE_DUMP_FILE="$dump" RESTORE_DATABASE_NAME=remotedesk_restore_validation \
  node packages/database/scripts/verify-restore.js
```

Exit code esperado: `0` no sucesso e `1` nos cenários negativos previstos.

O fluxo completo de CI deve ser validado pelo job `Back up and restore the isolated database` de `.github/workflows/database.yml`, com `postgresql-client-16` e `PATH` ajustado.

### Evidência

- Caminho do dump sem conteúdo sensível, tamanho, timestamp UTC e resultado do `pg_restore`.
- Nome do banco restaurado e contagens verificadas de migrations/usuário operador.
- Saída dos testes de falha com `exit code`.
- Runbook revisado com diff e aprovação de DevOps/Segurança.

### Riscos

- `restore` sobre banco errado é destrutivo; a validação de nome e a criação de banco novo são barreiras essenciais.
- Diferença de versão entre `pg_dump` e servidor pode gerar dump incompatível.
- Backup lógico não substitui teste de restore nem define RPO/RTO sem aprovação operacional.

### Próximo passo

Somente com backup/restore/rollback provados, iniciar a avaliação de Postgres 19 em `BE-DATA-07`.

---

## Sprint `BE-DATA-07` — Postgres 16 → 19

### ID e objetivo

`BE-DATA-07`: produzir uma decisão formal e um plano de upgrade seguro de Postgres 16 para 19, sem adotar a versão nova antes de compatibilidade de driver/schema, ensaio de dados, restore e rollback estarem provados.

### Dependências

- `BE-DATA-05` e `BE-DATA-06`.
- Decisão de governança sobre necessidade real da mudança; nenhuma reabertura cega de PR antigo.
- DevOps/Segurança para imagem, TLS, parâmetros, observabilidade e janela de manutenção.

### Arquivos permitidos/alvo

- Infraestrutura/versão: workflows, Docker Compose, Dockerfiles e documentação de deploy que fixam `postgres:16` e versão do cliente.
- Persistência: `packages/database/prisma/schema.prisma`, migrations, scripts de seed/backup/restore.
- Código de compatibilidade: somente ajustes mínimos em queries SQL cruas, tipos e services do banco.
- Testes: todos os testes PostgreSQL de API/database, backup/restore e smoke de runtime.
- Documentação: ADR/decisão, matriz de compatibilidade, plano de upgrade, critérios de abort e rollback.

### Fora de escopo

- Aplicar upgrade em produção ou alterar instância gerenciada sem autorização humana expressa.
- Usar PR antigo de upgrade como base sem recriar contra `27ae595`.
- Mudar versão de Node, Prisma ou outros componentes major depois de “aproveitar” o mesmo PR.
- Declarar Postgres 19 obrigatório sem evidência de ganho/risco aceito.

### Critério de aceite

- Decisão registrada em ADR: adotar, adiar ou descartar Postgres 19, com dono, motivo, prazo e riscos.
- Matriz de compatibilidade cobre Prisma 6.4.0, `@prisma/client`, driver/CLI do Postgres, SQL cru, triggers, tipos, índices e recursos usados pelas migrations atuais.
- Ambiente isolado Postgres 19 recebe dump/schema e executa migrations, seed e suíte API/database completa sem degradar contrato.
- Consultas e constraints usadas por audit append-only, nonce, grants, sessões e transporte são verificadas na versão nova.
- Backup feito no 16 é restaurado no 19 em banco isolado e vice-versa quando aplicável; resultado é documentado.
- Plano de rollback define versão anterior, restore validado, janela, responsável e condição de abort.
- CI continua com Postgres 16 até que a decisão Formal autorize troca; mudar o service image sem o resto do plano é bloqueado.

### Testes/comandos e exit code esperado

```sh
pnpm --filter @remotedesk/database prisma:validate
pnpm --filter @remotedesk/database prisma:generate
pnpm --filter @remotedesk/database prisma:migrate:deploy
pnpm --filter @remotedesk/database test
pnpm --filter @remotedesk/api test
pnpm --filter @remotedesk/database exec prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
node packages/database/scripts/backup.js
RESTORE_DUMP_FILE="$dump" RESTORE_DATABASE_NAME=remotedesk_restore_pg19 \
  node packages/database/scripts/verify-restore.js
pnpm lint
pnpm typecheck
pnpm build:api
```

Exit code esperado: `0` em todos os gates aplicáveis ao ambiente isolado autorizado. A URL deve ser substituída pelo ambiente; nunca colar valor real no comando documentado ou em log.

### Evidência

- ADR assinado/revisado com data UTC e SHA avaliado.
- Versões exatas de servidor, cliente, Prisma e imagem usadas no ensaio.
- Resultado completo de migrations/seed/testes em Postgres 19 isolado.
- Resultado de restore e verificação de integridade.
- Plano de rollback com ensaio realizado, não apenas descrito.

### Riscos

- Prisma 6.4.0 e tipos nativos podem apresentar diferenças não previstas.
- `pg_dump` mais novo nem sempre é compatível com servidor antigo; combinações devem ser testadas.
- Update major sem restore/rollback comprovado pode transformar upgrade em perda ou indisponibilidade.
- Trocar apenas a tag da imagem em CI criaria falsa sensação de prontidão.

### Próximo passo

Se a decisão for adotar, o Maestro deve autorizar uma frente operacional separada com DevOps; se for adiar/descartar, registrar decisão e manter Postgres 16 como baseline.

---

## Sprint `BE-E2E-08` — E2E de login, pareamento, grants, relay, landing e download

### ID e objetivo

`BE-E2E-08`: fechar a cadeia ponta a ponta do backend com testes reproduzíveis e, onde exigido, ensaio assistido em duas máquinas, sem transformar diagnóstico somente leitura em falso teste de sessão remota.

### Dependências

- `BE-SEC-03`, `BE-RELAY-04` e `BE-DATA-05`.
- `BE-DATA-06` para evidência de backup/restore antes de qualquer ensaio operacional.
- QA para matriz de gates; Segurança para rotina de pareamento/chaves; Design para landing; DevOps para runtime local/staging.

### Arquivos permitidos/alvo

- Testes E2E/CLI: `scripts/e2e/cli.js`, `scripts/e2e/cli.test.js`, `docs/E2E-CLI.md`.
- Testes API: `packages/api/src/test/**` para orquestrar login, grants, pareamento, pedido, decisão e relay.
- Contratos: `packages/shared/src/types.ts`, schemas e `/openapi.json` quando o E2E revelar divergência real.
- Documentação: `docs/ROTEIRO-TESTES-APLICACAO.md`, `docs/PILOTO-WINDOWS.md`, plano de evidências sem segredos.

### Fora de escopo

- Transformar CLI somente leitura em ferramenta de captura, clique, digitação ou sessão.
- Rodar testes físicos `ignored` em máquina de uso sem host autorizado e ocioso.
- Deploy, abertura de portas, exposição de certificado público ou credenciais reais.
- Declarar prontidão de produção apenas porque E2E local passou.

### Critério de aceite

- E2E cobre, no mínimo: login com conta ativa, falha de login, `401/403`, grants `VIEW`/`CONTROL`, revogação, convite one-use, pareamento Ed25519, identidade do operador, criação/decisão/expiração de pedido, handshake relay, nonce replay, revogação em sessão, `/site`, nonce CSP e download encontrado/não encontrado.
- Testes PostgreSQL-dependentes executam com banco isolado e não aparecem como `skipped`.
- CLI permanece somente leitura: `help`, `health`, `run`, `devices`, `navigate`, `perf` conforme contrato atual; comandos inválidos/não autenticados falham com `exit code 1`.
- Ensaio manual em duas máquinas, quando autorizado, segue o roteiro: consentimento `VIEW` primeiro, negação sem mídia, aprovação, observação física, parada local, revogação e `CONTROL` somente após `VIEW` aprovado.
- Evidência não contém token, senha, chave privada, nonce em claro, IP público ou dados de tela do usuário.
- Cada cenário termina com `APROVADO`, `REPROVADO` ou `NÃO EXECUTADO`; bloqueios são explícitos.

### Testes/comandos e exit code esperado

```sh
pnpm test:ops
pnpm --filter @remotedesk/api test
pnpm --filter @remotedesk/shared test
pnpm --filter @remotedesk/database test
node scripts/e2e/cli.js help
node scripts/e2e/cli.js scenario health
node scripts/e2e/cli.js run --json
pnpm build:api
pnpm check:api-deploy
```

Exit code esperado: `0` para comandos válidos; `1` para comandos inválidos/não autenticados no CLI.

O comando `run --json` depende de API ativa, banco pronto e `REMOTEDESK_TOKEN` de conta de teste configurado como variável de ambiente; o valor nunca deve ser impresso.

### Evidência

- Matrizes automatizada e manual com cenário, comando, UTC, `exit code`, resultado e link de log.
- Confirmação de que PostgreSQL integration e handshake tests não foram pulados.
- JSON `run --json` sanitizado com status dos passos e contagem de dispositivos.
- Para ensaio assistido: formulário do roteiro com commit/instalador, versão Windows, resultado observado, horários e bloqueios, sem segredos ou dados privados.
- Diff revisado separando testes, contratos e documentação.

### Riscos

- `scripts/e2e/cli.js` é deliberadamente somente leitura; usá-lo como prova de sessão geraria evidência inválida.
- Duas janelas locais não provam captura/streaming entre máquinas.
- Teste físico exige consentimento real, máquina ociosa e autorização; sem isso, deve ser marcado como `NÃO EXECUTADO`.
- Ausência de SLO de produção aprovado impede concluir desempenho; registrar medições, não inventar metas.

### Próximo passo

Enviar pacote completo a QA e Fiscal para validação; Maestro consolida a decisão final. Nenhuma sprint autoriza merge, deploy ou produção sem essa aceitação e autorização humana.

## 6. Evidência transversal obrigatória antes de qualquer revisão final

Cada Montador deve devolver ao especialista responsável:

- `Status`: `CONCLUÍDO`, `PARCIAL`, `BLOQUEADO` ou `NÃO EXECUTADO`.
- `Resultado`: o que mudou ou foi validado, com SHAs e escopo real.
- `Evidência`: comandos, horários UTC, `exit code`, logs/links, diff e contagem de testes.
- `Riscos`: o que ficou sem prova, o que foi pulado e o que pode quebrar consumidores.
- `Próximo passo`: sprint seguinte ou bloqueio que exige decisão humana.

Regra final: sem evidência no SHA atual, o trabalho não é “pronto”; no máximo está “draftado”, “parcial” ou “bloqueado”.
