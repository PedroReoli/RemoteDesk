# E2E CLI — RemoteDesk

CLI de navegação/teste para IAs validarem a app completa (frontend Tauri/React, API Fastify, auth, captura, fluxos).

## Uso
```
node scripts/e2e/cli.js navigate frontend
node scripts/e2e/cli.js scenario health
node scripts/e2e/cli.js validate api-up
node scripts/e2e/cli.js screenshot .temp/shot.png
node scripts/e2e/cli.js perf 10
```
Env: `REMOTEDESK_API` (default http://localhost:3000), `REMOTEDESK_FRONTEND` (default http://localhost:5173).

## Comandos
- `navigate [frontend|api|url]` — verifica alcançabilidade.
- `scenario <name>` — cenários E2E: `health`, `auth-token`, `devices`.
- `validate <state>` — `api-up`, `frontend-up`.
- `screenshot [out]` — placeholder; captura real via Playwright.
- `perf [n]` — métricas de latência (n requests).

## Fontes
- Playwright: https://playwright.dev/docs/intro
- Tauri testing: https://tauri.app/develop/tests/
- Commander.js: https://github.com/tj/commander.js
- WebdriverIO Tauri: https://webdriver.io/docs/tauri-testing/

## .temp
Pasta `.temp/` é gitignored (regra única). Screenshots e clones ficam lá. Sem commit.