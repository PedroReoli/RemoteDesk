# Relatório de Segurança — RemoteDesk (packages/api + packages/shared)

> Auditoria histórica do estado inicial, registrada no commit `dd293d1`. Consulte os [limites atuais da sessão](../packages/api/REMOTE_SESSION_LIMITATIONS.md) e o [inventário de dados e privacidade](DADOS-E-PRIVACIDADE.md) para o estado do fluxo atual.

Escopo: análise estática read-only de `packages/api` e `packages/shared`, com base nas skills `auth-seguranca` e `security`.

## Sumário de bloqueadores

- **S1 (crítico):** 5
- **S2 (alto):** 6
- **S3 (médio):** 5

## S1 — Bloqueadores críticos

1. **CORS totalmente aberto** (`server.ts`): `origin: true` reflete qualquer origem, permitindo CSRF/abuso cross-site. Sem credenciais definidas. Corrigir para allowlist de origens confiáveis e `credentials` apenas se necessário.
2. **Ausência total de autenticação/autorização** (rotas devices/sessions): nenhum middleware `authenticate`/`authorize`; qualquer cliente pode listar/criar dispositivos e sessões, auditar sessões e encerrar sessões de terceiros. Viola "toda ação verifica recurso e tenant no servidor".
3. **Exposição de dados sensíveis / PII**: `GET /devices` retorna lista completa de dispositivos (incl. publicKeyEd25519, clientCompanyId) sem paginação/tenant enforcement; `GET /sessions/:id/audit` expõe trilha completa a qualquer chamador.
4. **IDOR em sessões**: `POST /sessions/:id/end` e `GET /sessions/:id/audit` usam `id` diretamente sem verificar ownership/tenant do operador; possibilidade de encerrar/auditar sessão de terceiros.
5. **Ausência de rate limiting / anti-abuso**: nenhum plugin de rate-limit; endpoints de registro/heartbeat/sessão sujeitos a flood e enumeração.

## S2 — Alto

6. **Validação de input fraca**: casts `as Record<string, unknown>` sem schema (Fastify JSON Schema/Zod). Campos como `ipOrigin`/`ipTarget` não validados; `details` aceito como `Prisma.InputJsonValue` arbitrário (possível injeção de payload não sanitizado).
7. **Enumeração de recursos**: mensagens de erro revelam existência de device/sessão ("Device ... not found", "Session ... not found"); respostas 404/409 diferenciadas permitem probing.
8. **Headers de segurança ausentes**: sem helmet/CSP/HSTS/X-Frame-Options; escuta em `0.0.0.0` sem TLS termination documentada.
9. **Gestão de segredos**: uso de `process.env` sem validação central; `LOG_LEVEL` não validado; default Prisma pode expor conexão; sem `.env` schema.
10. **LGPD**: sem minimização de dados, sem base legal/consentimento explícito, sem retenção/anonimização de auditoria (append-only imutável pode conflitar com direito de exclusão), sem mascaramento de IP em logs.
11. **Erros verbosos**: error handler retorna `err.message` ao cliente (pode vazar detalhes internos/stack).

## S3 — Médio

12. **Falta de paginação/limites** em listagens (`findMany` sem `take`).
13. **Heartbeat sem autenticação do dispositivo**: qualquer um pode marcar device online.
14. **`upsert` de User com operatorId arbitrário** pode criar usuários fantasma.
15. **Falta de testes adversariais** (sem testes de autorização cross-tenant).
16. **Tipos compartilhados**: validadores em `shared` são superficiais (regex de ID aceita espaços; `isValidSessionAuditPayload` não valida formato de IP).

## Recomendações prioritárias

- Implementar auth (JWT/OIDC) + RBAC/ABAC por tenant; middleware `authenticate` + `authorize(action, resource, tenant)`.
- CORS allowlist; helmet; rate-limit por IP/rota.
- Validação com schema (Zod/Fastify schema) em todos os endpoints; sanitização.
- Enforce tenant scoping em todas as queries; ownership check em sessões.
- Padronizar erros genéricos; não vazar mensagens.
- LGPD: política de retenção, anonimização, consentimento, logs sem PII.
- Adicionar testes de autorização e fuzzing.

## Conclusão

API em estágio inicial sem controles de segurança. Bloquear deploy até S1 resolvidos.