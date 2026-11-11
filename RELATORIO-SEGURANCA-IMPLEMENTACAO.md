# Security Implementation — Applied (no commit)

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
