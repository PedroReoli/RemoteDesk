# E2E CLI — RemoteDesk
CLI de navegação/teste para IAs validarem a app completa (frontend Tauri/React, API Fastify, auth, captura, fluxos).

## Uso
```
node scripts/e2e/cli.js navigate frontend
node scripts/e2e/cli.js scenario health
node scripts/e2e/cli.js scenario rbac --json
node scripts/e2e/cli.js scenario crud --json
node scripts/e2e/cli.js run --json
node scripts/e2e/cli.js exec 111222333 ping
node scripts/e2e/cli.js state 111222333 --json
node scripts/e2e/cli.js click 111222333 100 200 --json
node scripts/e2e/cli.js type 111222333 hello --json
node scripts/e2e/cli.js validate api-up
node scripts/e2e/cli.js screenshot .temp/shot.json
node scripts/e2e/cli.js screenshot .temp/real.png --real   # exige Playwright
node scripts/e2e/cli.js perf 10
```
Env: `REMOTEDESK_API` (default http://localhost:3000), `REMOTEDESK_FRONTEND` (default http://localhost:5173).
Auth: `REMOTEDESK_TOKEN` (JWT Bearer), `REMOTEDESK_API_KEY` (x-api-key → role OPERATOR),
`REMOTEDESK_TEST_ROLE` (só funciona com API em `NODE_ENV=test`/`VITEST`), `REMOTEDESK_IDEMPOTENCY_KEY`.

## Comandos
- `navigate [frontend|api|url]` — verifica alcançabilidade (HTTP status).
- `scenario <health|crud|rbac|devices>` — cenários E2E:
  - `health`: GET /healthz (fallback /api/v1/healthz).
  - `crud`: device create (201 ou 409 se já existe) → heartbeat → session create → mcp command → mcp state.
  - `rbac`: 401 sem credencial; 403 viewer em escrita. Exige API no ar.
  - `devices`: GET /api/v1/devices (legado/compat).
- `run` — runner completo: health + rbac + crud, com resumo JSON.
- `exec|state|click|type` — comandos MCP-like via `POST /api/v1/mcp/commands` e `GET /api/v1/mcp/state`.
  Saída estável com `--json`: `{ ok, command, data?, error?, ms }`.
- `validate <api-up|frontend-up>` — valida serviço no ar.
- `screenshot [out]` — **placeholder honesto por padrão**: grava JSON com `real:false`
  (a API também retorna `real:false` em `POST /api/v1/mcp/screenshot` — sem pipeline real).
  Com `--real` exige Playwright instalado; falha com erro objetivo se indisponível.
- `perf [n]` — latência em /healthz (avg/min/max).
- Flags: `--json` (uma linha JSON por resultado), `--real` (só screenshot).

## Pré-requisitos p/ E2E real (bloqueios objetivos se ausentes)
- API rodando: `pnpm dev:api` (ou `pnpm --filter @remotedesk/api dev`) em http://localhost:3000.
- DB rodando: `DATABASE_URL` apontando p/ Postgres acessível + migrations aplicadas
  (`packages/database`). Sem isso, `scenario crud` falha em `device.create/session.create`.
- Auth: `JWT_SECRET` (obrigatório em produção; dev usa fallback), ou `MCP_API_KEYS`/`API_KEYS`
  p/ `x-api-key`, ou `CORS_ORIGIN` liberando o frontend.
- Frontend: `pnpm dev:desktop` em http://localhost:5173 p/ `navigate frontend` / `validate frontend-up`.
- Screenshot real: `npx playwright install` + harness de browser (pendente) — sem isso, só placeholder `real:false`.

## Fontes
- Playwright: https://playwright.dev/docs/intro
- Tauri testing: https://tauri.app/develop/tests/
- Commander.js: https://github.com/tj/commander.js
- WebdriverIO Tauri: https://webdriver.io/docs/tauri-testing/
## .temp
Pasta `.temp/` é gitignored (regra única). Screenshots e clones ficam lá. Sem commit.
