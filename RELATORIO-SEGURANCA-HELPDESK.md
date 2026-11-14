# SecurityGuard — SEG + HELPDESK (sem commit)

> [!WARNING]
> Registro histórico de uma arquitetura anterior. Não use suas garantias ou lacunas
> como estado atual. Consulte `docs/SECURITY-REVIEW-2026-11-14.md`,
> `docs/AI-CONTINUITY.md` e o checkout vigente.

## Lacuna fechada em server.ts
- CORS restrito: origin via CORS_ORIGIN env (default false), credentials true.
- Helmet-equivalent headers via onSend: nosniff, X-Frame-Options DENY, Referrer-Policy no-referrer, HSTS, CSP default-src 'self'.
- JWT: @fastify/jwt já presente; auth hook mantido (bypass VITEST).
- Idempotency-Key (ApiArchitect) integrado; rate limit 120/min/IP mantido.
- Error handler redige 5xx.

## Melhor de cada repo para SEG/LGPD
- Zammad: RBAC por grupo/role, audit log com actor/ip/ua, consentimento por usuário. Fonte: https://github.com/zammad/zammad
- osTicket: API key por departamento, SLA dueAt/overdue. Fonte: https://github.com/osTicket/osTicket
- GLPI: multi-tenant Entity, Profile/RBAC, Document attachment. Fonte: https://github.com/glpi-project/glpi
- FreeScout: mailbox/conversation, status open/pending/closed. Fonte: https://github.com/freescout-helpdesk/freescout
- Znuny: ACL por grupo, SLA escalation. Fonte: https://github.com/znuny/Znuny
- RustDesk/RustDesk-server: device registration, audit de conexão. Fonte: https://github.com/rustdesk/rustdesk-server
- MeshCentral: device grouping, recording. Fonte: https://github.com/Ylianst/MeshCentral
- Guacamole: connection/history/recording. Fonte: https://github.com/apache/guacamole-client

## Testes
- 22/22 Vitest passando; typecheck OK. Sem commit.
