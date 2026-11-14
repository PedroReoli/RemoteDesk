# RELATORIO-PERFECCIONISMO — Revisão Crítica (sem alterar código)

> [!WARNING]
> Registro histórico de uma revisão anterior. Não use seus achados ou vereditos como
> backlog atual: parte foi corrigida e parte descreve protótipos removidos. Confirme o
> checkout e consulte `docs/AI-CONTINUITY.md`, `TEST_READY.md` e
> `docs/SECURITY-REVIEW-2026-11-14.md` para o estado vigente.

Revisor: CodePerfectionist (Perfeccionismo). Regras master respeitadas: sem commit, fontes citadas, nenhuma alteração de código. Escopo: implementações recentes da maratona (API, Prisma, segurança, frontend/helpdesk, motion, CLI).

## Fontes consultadas (oficiais + concorrentes helpdesk)
- Fastify docs (hooks, plugins, CORS, rate-limit): https://fastify.dev/docs/latest/ ; @fastify/cors, @fastify/jwt, @fastify/helmet
- Zammad (AGPL) — ticket/SLA/RBAC/webhooks/audit; osTicket — API key por dept; GLPI — REST App/Session Token; FreeScout — mailbox/conversation; Znuny — ACL por grupo; MeshCentral/Guacamole/RustDesk — device/recording.
- Prisma docs (migrate, indexes, FKs, timestamptz): https://www.prisma.io/docs
- OWASP ASVS / Helmet; LGPD (ANPD).
- WCAG 2.2, prefers-reduced-motion, MDN.
- Playwright/Tauri testing, Commander.

## 1. API (packages/api/src) — ApiArchitect

Implementação: idempotency in-memory plugin + CORS restrito + security headers + rate limit + OpenAPI schemas.

Achados:
- P0: idempotency store em memória de processo único — não compartilhado entre instâncias, sem persistência, sem dedup por (key + request body hash). Concorrentes (Zammad webhooks) exigem idempotência durável. Bloquear até store em DB/Redis ou ao menos hash do body + 409 em conflito.
- P0: RBAC "preparado via JWT" mas não aplicado nas rotas (devices/sessions sem preHandler de role). Bloquear.
- P1: OpenAPI apenas schemas inline; sem @fastify/swagger registrado → docs não servidas. Bloquear entrega de "OpenAPI" até rota /docs.
- P1: CORS origin false quando env ausente quebra dev; recomendado lista de origins.
- P1: idempotency onSend parseia payload como JSON sempre; pode falhar em stream/binary.
- P2: rate limit 120/min/IP in-memory, sem headers Retry-After padronizados.

Veredito: BLOQUEADO (P0 RBAC + idempotência durável).

## 2. Prisma / DataModeler

Implementação: 21 entidades, RBAC, tickets, SLA, recording, consentimento; migrations não geradas.

Achados:
- P0: sem migrations versionadas (prisma migrate dev não rodou por ausência de DB). Bloquear deploy.
- P0: Prisma CLI v7 incompatível com schema v6 (relatado). Decidir versão e travar.
- P1: índices/FKs/onDeletes parcialmente aplicados — validar com `prisma validate` em v6.
- P1: timestamptz e enums OK, mas falta seed/migration de RBAC inicial.
- P2: sem testes de integração de DB.

Veredito: BLOQUEADO (migrations + versão Prisma).

## 3. Segurança — SecurityGuard

Implementação: CORS restrito, headers Helmet-equivalent, JWT, rate limit, correlation id, redaction.

Achados:
- P0: JWT auth bypassed em VITEST; verificar que não vaze para prod (env guard). Bloquear sem guard explícito NODE_ENV/APP_ENV.
- P0: HSTS em dev (http) quebra local; condicionar a HTTPS.
- P1: CSP default-src 'self' pode quebrar frontend Vite (HMR) — diferenciar dev/prod.
- P1: sem rotação/refresh de token; sem logout/revoke.
- P1: LGPD: consentimento gravado mas sem exportação/exclusão (direitos do titular).
- P2: logs com requestId ok, mas revisar PII em payload de erro.

Veredito: BLOQUEADO (JWT env guard + HSTS condicional).

## 4. Frontend / Helpdesk (FrontendRadar, FrontendBuilder)

Implementação: TicketList, TicketKanban, DeviceGrid, SessionHistory, helpdeskTypes.

Achados:
- P1: componentes novos não importados no App/launcher (pendência declarada) → feature inacessível. Bloquear entrega até wiring.
- P1: testes 5 novos, mas sem E2E via CLI; data-testid apenas sugerido.
- P2: hex restante como fallback em RemoteCanvasViewer/useRemoteViewer documentado — aceitável se tokenizado, mas garantir fallback não vira default.
- P2: acessibilidade: drag-and-drop HTML5 não é acessível por teclado além de setas (ok), mas falta anúncio de movimento.
- P2: densidades (Znuny) ok.

Veredito: BLOQUEADO (wiring no App + E2E).

## 5. Motion (MotionAuditor)

Implementação: pipeline unificado, reduced-motion, wheel accumulator, aria-live.

Achados (do relatório anterior):
- P1: validar que zombie rAF removido (diff não disponível) — exigir evidência de diff.
- P1: FPS label deve medir (requestAnimationFrame delta) não estimar.
- P1: wheel /30 sensibilidade; validar com dispositivos reais.
- P2: aria-live 8 estados ok.

Veredito: BLOQUEADO (evidência de diff + FPS real).

## 6. CLI (CliMaker)

Implementação: scripts/e2e/cli.js com navigate/scenario/validate/screenshot/perf.

Achados:
- P1: screenshot é placeholder (não captura) — rotular claramente ou integrar Playwright.
- P1: cenários limitados (health/auth/devices); falta CRUD tickets, kanban, RBAC.
- P2: sem exit codes consistentes (alguns retornam boolean mas process.exitCode setado só em err).
- P2: sem documentação de como rodar API+frontend.

Veredito: BLOQUEADO (screenshot real ou rotulação; cenários CRUD).

## Lista de bloqueios para GitOperator (não commitar até resolver)
1. API: RBAC aplicado nas rotas + idempotência durável/hash.
2. API: @fastify/swagger + /docs.
3. Data: migrations versionadas + versão Prisma travada + validate.
4. Security: JWT guard por env + HSTS condicional + CSP por env.
5. Frontend: wiring dos componentes helpdesk no App + data-testid.
6. Motion: evidência de diff + FPS real.
7. CLI: screenshot real ou rotulação; cenários CRUD.

Nenhuma alteração de código foi feita por este revisor. Testes atuais: API 22/22, desktop 29/29 — verdes, mas não cobrem bloqueios acima.
