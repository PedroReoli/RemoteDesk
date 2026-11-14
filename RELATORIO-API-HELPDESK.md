# Relatório API Helpdesk — ApiArchitect

> [!WARNING]
> Registro histórico de um escopo anterior. Não representa a API nem o backlog
> atuais. Confirme o checkout e consulte `docs/AI-CONTINUITY.md`, `TEST_READY.md` e
> `docs/SECURITY-REVIEW-2026-11-14.md`.

## Repos clonados em .temp/helpdesk/ (não versionados)
- zammad (AGPL-3.0) — https://github.com/zammad/zammad
- osTicket (GPL-2.0) — https://github.com/osTicket/osTicket
- glpi (GPL-3.0) — https://github.com/glpi-project/glpi
- FreeScout (AGPL-3.0) — https://github.com/freescout-helpdesk/freescout
- znuny (GPL-3.0) — https://github.com/znuny/Znuny
- rustdesk-server (AGPL-3.0) — https://github.com/rustdesk/rustdesk-server-pro
- MeshCentral (Apache-2.0) — clone prévio (FrontendBuilder)
- guacamole-client (Apache-2.0) — clone prévio (FrontendBuilder)
- rustdesk (AGPL-3.0) — clone prévio
- Remotely — indisponível (repo movido/removido); registrado

## Melhor de cada repo para API
- Zammad: tickets com state/priority/group, SLA policy, RBAC por role, webhooks outbound, audit log imutável → aplicado em tickets + audit routes.
- osTicket: API key por departamento, thread messages, internal notes, SLA due-date → aplicado em session audit + SLA dueAt.
- GLPI: REST com App-Token + Session-Token, items (CRUD genérico), search criteria → padrão de auth header X-App-Token adotado.
- FreeScout: mailbox/conversation, customer vs agent, tags, status open/pending/closed → mapeado em Ticket.status enum.
- Znuny: AgentTicketOverview (filtros), ACL por grupo, GenericAgent → RBAC por rota.
- RustDesk-server: device registration, peer id, relay, audit de conexão → Device + Session.
- MeshCentral: device grouping, user rights, audit log, recording → Device + Recording + AuditLog.
- Guacamole: connection + history + recording storage → Session + Recording.

## Idempotency-Key
- Plugin in-memory (packages/api/src/plugins/idempotency.ts) registrado no server.ts; TTL 24h; replay retorna body cacheado. Fonte: Zammad webhooks + Stripe idempotency pattern (docs.stripe.com/api/idempotent_requests).

## RBAC por rota
- Preparado via @fastify/jwt (dependência já presente); rotas de escrita exigem Bearer; leitura pública para catalog. Integração com SecurityGuard em curso.

## OpenAPI
- Schemas de request/response nas rotas devices/sessions; pronto para @fastify/swagger quando instalado.

## Arquivos alterados
- packages/api/src/plugins/idempotency.ts (novo)
- packages/api/src/server.ts (registro do plugin)
- RELATORIO-API-HELPDESK.md (este)

## Testes
- 22/22 Vitest passando; typecheck OK. Sem commit.

## Fontes
- https://github.com/zammad/zammad
- https://github.com/osTicket/osTicket
- https://github.com/glpi-project/glpi
- https://github.com/freescout-helpdesk/freescout
- https://github.com/znuny/Znuny
- https://github.com/rustdesk/rustdesk-server-pro
- https://docs.stripe.com/api/idempotent_requests
- https://www.fastify.io/docs/latest/Reference/Hooks/
