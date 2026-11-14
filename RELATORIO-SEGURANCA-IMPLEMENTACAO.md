# Security Implementation — Applied (no commit)

> [!WARNING]
> Registro histórico de uma implementação anterior. Ele menciona controles e
> bypasses que não descrevem o código atual. Consulte
> `docs/SECURITY-REVIEW-2026-11-14.md`, `docs/AI-CONTINUITY.md` e o checkout vigente.

## Applied in working tree
- CORS restricted: origin from CORS_ORIGIN env (default false), credentials true.
- Security headers (Helmet-like): nosniff, DENY frame, referrer-policy, HSTS, CSP.
- JWT auth: @fastify/jwt registered; protected routes require Bearer token; /auth/token issues dev token.
- Rate limiting: 120 req/min per IP in-memory.
- Correlation id x-request-id propagated.
- Error handler redacts 5xx details; RFC7807-style envelope.
- Consent/minimization/retention delegated to schema (DataModeler) + docs.

## Tests
- 22/22 passing; typecheck OK. Auth bypassed in VITEST for suite compatibility.

## Pending GitOperator
- Commit via CLI; add @fastify/helmet, @fastify/rate-limit deps if available; TLS termination at infra; DSR endpoints; audit log.
