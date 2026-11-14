import { createHash, randomUUID } from 'node:crypto'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { isAgentValid, readAgentClaims } from '../plugins/agent-identity.js'
import { errorSchema } from '../schemas/common.js'

const id = { type: 'string', minLength: 1, maxLength: 128 } as const
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const params = { type: 'object', required: ['id'], properties: { id } } as const
const recordSchema = { type: 'object', properties: { id: { type: 'string' }, deviceId: { type: 'string' }, operatorId: { type: 'string' }, scope: { type: 'string' }, status: { type: 'string', description: 'APPROVED is an agent attestation only and does not authorize remote access.' }, expiresAt: { type: 'string', format: 'date-time' } } } as const
const errors = { 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema, 409: errorSchema, 503: errorSchema } as const
const userOnly = async (req: FastifyRequest, reply: FastifyReply) => {
  const sub = (req as unknown as { user?: { sub?: unknown } }).user?.sub
  if (typeof sub !== 'string' || !sub) return reply.code(403).send({ error: 'Authenticated operator required', code: 'FORBIDDEN' })
}
const view = (entry: { id: string; deviceId: string; operatorId: string; scope: string; status: string; expiresAt: Date }) => ({
  id: entry.id, deviceId: entry.deviceId, operatorId: entry.operatorId, scope: entry.scope,
  status: entry.expiresAt <= new Date() && (entry.status === 'PENDING' || entry.status === 'APPROVED') ? 'EXPIRED' : entry.status,
  expiresAt: entry.expiresAt.toISOString(),
})

export const sessionRequestRoutes: FastifyPluginAsync<{ prisma?: PrismaClient }> = async (app, opts) => {
  const db = opts.prisma ?? defaultPrisma
  const userGuards = [requireRole('OPERATOR', db), userOnly]
  app.post('/', {
    preHandler: userGuards,
    schema: { operationId: 'createSessionRequest', summary: 'Request host consent', tags: ['session requests'], security: [{ bearerAuth: [] }],
      description: 'Creates a two-minute request only; it does not establish a remote session. Optional Idempotency-Key is scoped to the authenticated operator and revalidated against current authorization.',
      headers: { type: 'object', properties: { 'idempotency-key': { type: 'string', minLength: 16, maxLength: 128, pattern: '^[A-Za-z0-9._~-]+$' } } },
      body: { type: 'object', required: ['deviceId', 'scope'], additionalProperties: false, properties: { deviceId: id, scope: { type: 'string', enum: ['VIEW', 'CONTROL'] } } }, response: { 201: recordSchema, ...errors } },
  }, async (request, reply) => {
    const { deviceId, scope } = request.body as { deviceId: string; scope: 'VIEW' | 'CONTROL' }
    const operatorId = (request as unknown as { user: { sub: string } }).user.sub
    const suppliedKey = request.headers['idempotency-key'] as string | undefined
    const key = suppliedKey ? digest(JSON.stringify(['session-request:v1', operatorId, suppliedKey])) : null
    const bodyHash = digest(JSON.stringify([deviceId, scope]))
    const result = await db.$transaction(async tx => {
      if (key) {
        const lockId = BigInt.asIntN(64, BigInt(`0x${key.slice(0, 16)}`))
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockId}::bigint)`
      }
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${deviceId} FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${operatorId} FOR UPDATE`
      await tx.$queryRaw`SELECT "deviceId" FROM device_grants WHERE "deviceId" = ${deviceId} AND "userId" = ${operatorId} AND scope = ${scope} FOR UPDATE`
      const [device, operator, identity, grant] = await Promise.all([
        tx.device.findUnique({ where: { id: deviceId } }), tx.user.findUnique({ where: { id: operatorId } }),
        tx.agentIdentity.findUnique({ where: { deviceId } }), tx.deviceGrant.findUnique({ where: { deviceId_userId_scope: { deviceId, userId: operatorId, scope } } }),
      ])
      if (!device || device.deletedAt || !operator?.isActive || operator.deletedAt || (operator.role !== 'ADMIN' && operator.role !== 'OPERATOR') || !identity || identity.revokedAt || identity.expiresAt <= new Date() || !grant || grant.revokedAt) return { kind: 'forbidden' as const }
      if (key) {
        const previous = await tx.idempotencyKey.findUnique({ where: { key } })
        if (previous && previous.createdAt.getTime() > Date.now() - 24 * 60 * 60 * 1000) {
          if (previous.bodyHash !== bodyHash) return { kind: 'conflict' as const }
          const previousId = previous.body && typeof previous.body === 'object' && !Array.isArray(previous.body) ? previous.body.requestId : null
          if (typeof previousId !== 'string') return { kind: 'conflict' as const }
          const entry = await tx.sessionRequest.findFirst({ where: { id: previousId, operatorId, deviceId, scope, status: 'PENDING', expiresAt: { gt: new Date() } } })
          if (!entry) return { kind: 'conflict' as const }
          return { kind: 'ok' as const, entry, replayed: true }
        }
      }
      const entry = await tx.sessionRequest.create({ data: { id: randomUUID(), deviceId, operatorId, scope, expiresAt: new Date(Date.now() + 120_000) } })
      await tx.aiAction.create({ data: { actor: operatorId, action: 'session_request:create', target: deviceId, payload: { requestId: entry.id, scope }, ip: request.ip, correlationId: request.id } })
      if (key) await tx.idempotencyKey.upsert({ where: { key }, create: { key, bodyHash, status: 201, body: { requestId: entry.id }, requestId: request.id },
        update: { bodyHash, status: 201, body: { requestId: entry.id }, requestId: request.id, createdAt: new Date() } })
      return { kind: 'ok' as const, entry, replayed: false }
    })
    if (result.kind === 'forbidden') return reply.code(403).send({ error: 'Session prerequisites not met', code: 'FORBIDDEN' })
    if (result.kind === 'conflict') return reply.code(409).send({ error: 'Idempotency key conflicts with a prior or closed request', code: 'IDEMPOTENCY_CONFLICT' })
    if (result.replayed) reply.header('x-idempotent-replayed', 'true')
    return reply.code(201).send(view(result.entry))
  })

  app.get('/mine/:id', {
    preHandler: userGuards,
    schema: { operationId: 'getOwnSessionRequest', summary: 'Read an operator request', tags: ['session requests'], security: [{ bearerAuth: [] }], params, response: { 200: recordSchema, ...errors } },
  }, async (request, reply) => {
    const { id: requestId } = request.params as { id: string }
    const operatorId = (request as unknown as { user: { sub: string } }).user.sub
    const entry = await db.sessionRequest.findFirst({ where: { id: requestId, operatorId } })
    if (!entry) return reply.code(404).send({ error: 'Request not found', code: 'NOT_FOUND' })
    return reply.send(view(entry))
  })

  app.get('/mine/:id/audit', {
    preHandler: userGuards,
    schema: { operationId: 'getOwnSessionRequestAudit', summary: 'Read the audit for an operator-owned request', tags: ['session requests'], security: [{ bearerAuth: [] }], params,
      description: 'Returns up to 100 request lifecycle events; it is not an audit of a remote connection.',
      response: { 200: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, actor: { type: 'string' }, action: { type: 'string' }, createdAt: { type: 'string', format: 'date-time' } } } }, ...errors } },
  }, async (request, reply) => {
    const { id: requestId } = request.params as { id: string }
    const operatorId = (request as unknown as { user: { sub: string } }).user.sub
    const entry = await db.sessionRequest.findFirst({ where: { id: requestId, operatorId } })
    if (!entry) return reply.code(404).send({ error: 'Request not found', code: 'NOT_FOUND' })
    const events = await db.aiAction.findMany({ where: { target: entry.deviceId, action: { in: ['session_request:create', 'session_request:approved', 'session_request:denied', 'session_request:revoked'] }, payload: { path: ['requestId'], equals: requestId } },
      select: { id: true, actor: true, action: true, createdAt: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 100 })
    return reply.header('cache-control', 'no-store').send(events)
  })

  app.get('/pending', {
    schema: { operationId: 'listAgentSessionRequests', summary: 'List pending requests for this agent', tags: ['session requests'], security: [{ bearerAuth: [] }],
      description: 'Agent identity is revalidated against the database. The host handles local consent; the API records only the agent-attested decision.', response: { 200: { type: 'array', items: recordSchema }, ...errors } },
  }, async (request, reply) => {
    const claims = await readAgentClaims(request)
    if (!claims || !(await isAgentValid(db, claims))) return reply.code(401).send({ error: 'Invalid agent credentials', code: 'INVALID_AGENT' })
    const entries = await db.sessionRequest.findMany({ where: { deviceId: claims.sub, status: 'PENDING', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'asc' }, take: 50 })
    return reply.header('cache-control', 'no-store').send(entries.map(view))
  })

  app.post('/mine/:id/revoke', {
    preHandler: userGuards,
    schema: { operationId: 'revokeOwnSessionRequest', summary: 'Revoke an operator request', tags: ['session requests'], security: [{ bearerAuth: [] }], params, response: { 200: recordSchema, ...errors } },
  }, async (request, reply) => {
    const { id: requestId } = request.params as { id: string }
    const operatorId = (request as unknown as { user: { sub: string } }).user.sub
    const result = await db.$transaction(async tx => {
      const entry = await tx.sessionRequest.findFirst({ where: { id: requestId, operatorId } })
      if (!entry) return { kind: 'missing' as const }
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${entry.deviceId} FOR UPDATE`
      const changed = await tx.sessionRequest.updateMany({ where: { id: requestId, operatorId, status: { in: ['PENDING', 'APPROVED'] } }, data: { status: 'REVOKED', decidedAt: new Date() } })
      if (changed.count !== 1) return { kind: 'conflict' as const }
      await tx.aiAction.create({ data: { actor: operatorId, action: 'session_request:revoked', target: entry.deviceId, payload: { requestId, scope: entry.scope }, ip: request.ip, correlationId: request.id } })
      return { kind: 'ok' as const, entry: { ...entry, status: 'REVOKED' } }
    })
    if (result.kind === 'missing') return reply.code(404).send({ error: 'Request not found', code: 'NOT_FOUND' })
    if (result.kind === 'conflict') return reply.code(409).send({ error: 'Request already closed', code: 'CONFLICT' })
    return reply.send(view(result.entry))
  })

  app.post('/:id/decision', {
    schema: { operationId: 'decideSessionRequest', summary: 'Record the paired agent decision', tags: ['session requests'], security: [{ bearerAuth: [] }], params,
      description: 'Decision is attested by the agent. It does not establish transport or prove that a local human prompt was shown.',
      body: { type: 'object', required: ['decision'], additionalProperties: false, properties: { decision: { type: 'string', enum: ['APPROVE', 'DENY', 'REVOKE'] } } }, response: { 200: recordSchema, ...errors } },
  }, async (request, reply) => {
    const claims = await readAgentClaims(request)
    if (!claims) return reply.code(401).send({ error: 'Invalid agent credentials', code: 'INVALID_AGENT' })
    const { id: requestId } = request.params as { id: string }
    const { decision } = request.body as { decision: 'APPROVE' | 'DENY' | 'REVOKE' }
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${claims.sub} FOR UPDATE`
      if (!(await isAgentValid(tx, claims))) return { kind: 'invalid' as const }
      const entry = await tx.sessionRequest.findFirst({ where: { id: requestId, deviceId: claims.sub } })
      if (!entry) return { kind: 'missing' as const }
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${entry.operatorId} FOR UPDATE`
      await tx.$queryRaw`SELECT "deviceId" FROM device_grants WHERE "deviceId" = ${entry.deviceId} AND "userId" = ${entry.operatorId} AND scope = ${entry.scope} FOR UPDATE`
      if (decision !== 'REVOKE') {
        const [operator, grant] = await Promise.all([tx.user.findUnique({ where: { id: entry.operatorId } }), tx.deviceGrant.findUnique({ where: { deviceId_userId_scope: { deviceId: entry.deviceId, userId: entry.operatorId, scope: entry.scope } } })])
        if (!operator?.isActive || operator.deletedAt || (operator.role !== 'OPERATOR' && operator.role !== 'ADMIN') || !grant || grant.revokedAt) return { kind: 'forbidden' as const }
      }
      const status = decision === 'APPROVE' ? 'APPROVED' : decision === 'DENY' ? 'DENIED' : 'REVOKED'
      const from = decision === 'REVOKE' ? ['PENDING', 'APPROVED'] : ['PENDING']
      const changed = await tx.sessionRequest.updateMany({ where: { id: requestId, deviceId: claims.sub, status: { in: from }, expiresAt: { gt: new Date() } }, data: { status, decidedAt: new Date() } })
      if (changed.count !== 1) return { kind: 'conflict' as const }
      await tx.aiAction.create({ data: { actor: `agent:${claims.sub}`, action: `session_request:${status.toLowerCase()}`, target: claims.sub, payload: { requestId, operatorId: entry.operatorId, scope: entry.scope }, ip: request.ip, correlationId: request.id } })
      return { kind: 'ok' as const, entry: { ...entry, status } }
    })
    if (result.kind === 'invalid') return reply.code(401).send({ error: 'Invalid agent credentials', code: 'INVALID_AGENT' })
    if (result.kind === 'missing') return reply.code(404).send({ error: 'Request not found', code: 'NOT_FOUND' })
    if (result.kind === 'forbidden') return reply.code(403).send({ error: 'Session grant unavailable', code: 'FORBIDDEN' })
    if (result.kind === 'conflict') return reply.code(409).send({ error: 'Request expired or already decided', code: 'CONFLICT' })
    return reply.send(view(result.entry))
  })
}
