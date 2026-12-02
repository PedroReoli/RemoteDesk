import { randomUUID } from 'node:crypto'
import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient, type Prisma, type SupportCode } from '@remotedesk/database'
import { readAgentClaims, isAgentValid } from '../plugins/agent-identity.js'
import { requireRole } from '../plugins/auth.js'
import { digest, hostDeviceId, parseSupportCode, verifyHostProof, sessionAccess } from '../services/support-access.js'
import { errorSchema } from '../schemas/common.js'

const id = { type: 'string', minLength: 1, maxLength: 128 } as const
const errors = { 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema, 409: errorSchema, 429: errorSchema, 503: errorSchema }
const scopeSchema = { type: 'string', enum: ['VIEW', 'CONTROL'] } as const
const string = { type: 'string' } as const
const date = { type: 'string', format: 'date-time' } as const
const nullableString = { ...string, nullable: true } as const
const nullableDate = { ...date, nullable: true } as const
const mode = { type: 'string', enum: ['ONCE', 'RECURRING'] } as const
const codeFields = {
  id, deviceId: id, mode, scope: scopeSchema, expiresAt: nullableDate, consumedAt: nullableDate,
  revokedAt: nullableDate, operatorId: { ...id, nullable: true }, operatorName: nullableString,
}
function object(properties: Record<string, unknown>, additionalProperties = false) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties }
}
const codeRecord = object(codeFields)
const supportRequest = object({
  request: object({
    id, deviceId: id, operatorId: id, scope: scopeSchema, status: string, expiresAt: date,
    decidedAt: nullableDate, createdAt: date, supportCodeId: { ...id, nullable: true },
  }, true),
  hostPublicKey: string, hostname: string, mode,
})
const revoked = object({ status: { type: 'string', enum: ['revoked'] } })
const idParams = { type: 'object', required: ['id'], properties: { id } } as const
const actor = (request: FastifyRequest) => (request.user as { sub?: string } | undefined)?.sub
const denied = (reply: FastifyReply, code = 'SUPPORT_UNAVAILABLE', error = 'Support authorization unavailable') =>
  reply.code(403).send({ error, code })
const codeView = (code: SupportCode, name?: string) => ({ id: code.id, deviceId: code.deviceId, mode: code.mode, scope: code.scope,
  expiresAt: code.expiresAt?.toISOString() ?? null, consumedAt: code.consumedAt?.toISOString() ?? null,
  revokedAt: code.revokedAt?.toISOString() ?? null, operatorId: code.operatorId, operatorName: name ?? null })

async function revokeRequests(tx: Prisma.TransactionClient, codeId: string, actor: string) {
  const requests = await tx.sessionRequest.findMany({ where: { supportCodeId: codeId, status: { in: ['PENDING', 'APPROVED'] } } })
  await tx.sessionRequest.updateMany({ where: { supportCodeId: codeId, status: { in: ['PENDING', 'APPROVED'] } }, data: { status: 'REVOKED', decidedAt: new Date() } })
  for (const entry of requests) await tx.aiAction.create({ data: { actor, action: 'session_request:revoked', target: entry.deviceId,
    payload: { requestId: entry.id, scope: entry.scope, supportCodeId: codeId } } })
}

async function newRequest(tx: Prisma.TransactionClient, code: SupportCode, operatorId: string) {
  const entry = await tx.sessionRequest.create({ data: { id: randomUUID(), deviceId: code.deviceId, operatorId, scope: code.scope,
    supportCodeId: code.id, expiresAt: new Date(Math.min(Date.now() + 120_000, code.expiresAt?.getTime() ?? Infinity)) } })
  await tx.aiAction.create({ data: { actor: operatorId, action: 'session_request:create', target: code.deviceId,
    payload: { requestId: entry.id, scope: entry.scope, supportCodeId: code.id } } })
  return entry
}

export const supportRoutes: FastifyPluginAsync<{ prisma?: PrismaClient }> = async (app, opts) => {
  const db = opts.prisma ?? defaultPrisma
  const user = [requireRole('OPERATOR', db), async (request: FastifyRequest, reply: FastifyReply) => {
    if (!actor(request)) return denied(reply)
  }]
  const host = async (request: FastifyRequest, reply: FastifyReply) => {
    const claims = await readAgentClaims(request)
    if (!claims || !(await db.$transaction(tx => isAgentValid(tx, claims)))) return reply.code(401).send({ error: 'Host identity required', code: 'INVALID_AGENT' })
  }
  // Bounded per-process limit in addition to the server-wide limit; secrets never form keys.
  const attempts = new Map<string, { count: number; until: number }>()
  const limit = (key: string, max: number) => {
    const now = Date.now()
    for (const [id, value] of attempts) if (value.until <= now) attempts.delete(id)
    if (attempts.size >= 10000 && !attempts.has(key)) return false
    const value = attempts.get(key) ?? { count: 0, until: now + 60_000 }
    attempts.set(key, value); return ++value.count <= max
  }

  app.get('/me', { preHandler: user, schema: { operationId: 'supportOperatorProfile', summary: 'Consultar perfil e chave pública do operador autenticado', tags: ['support'], security: [{ bearerAuth: [] }], response: {
    200: object({ userId: id, name: string, publicKey: nullableString, version: { type: 'integer', minimum: 0 } }), ...errors,
  } } }, async (request, reply) => {
    const account = await db.user.findUniqueOrThrow({ where: { id: actor(request)! }, select: { id: true, name: true } })
    const identity = await db.operatorIdentity.findUnique({ where: { userId: account.id } })
    return reply.send({ userId: account.id, name: account.name, publicKey: identity && !identity.revokedAt ? identity.publicKey : null,
      version: identity?.version ?? 0 })
  })

  app.post('/enroll', { schema: { operationId: 'enrollSupportHost', summary: 'Cadastrar um host com prova de posse da chave', tags: ['support'],
    description: 'Passwordless host enrollment with fresh proof of possession. Never restores a revoked identity or authorizes media.',
    body: { type: 'object', additionalProperties: false, required: ['publicKey', 'signature', 'timestamp', 'nonce', 'hostname'], properties: {
      publicKey: { type: 'string', minLength: 59, maxLength: 59 }, signature: { type: 'string', minLength: 86, maxLength: 86 },
      timestamp: { type: 'integer', minimum: 0 }, nonce: { type: 'string', minLength: 43, maxLength: 43, pattern: '^[A-Za-z0-9_-]+$' },
      hostname: { type: 'string', minLength: 1, maxLength: 128, pattern: '^[^\\u0000-\\u001f\\u007f]+$' },
    } }, response: { 200: object({ deviceId: id, publicKey: string }), ...errors } } }, async (request, reply) => {
    if (!limit(`enroll:${request.ip}`, 10)) return reply.code(429).send({ error: 'Try later', code: 'RATE_LIMITED' })
    const b = request.body as { publicKey: string; signature: string; timestamp: number; nonce: string; hostname: string }
    if (!Number.isSafeInteger(b.timestamp) || Math.abs(Date.now() - b.timestamp) > 30000 ||
      Buffer.from(b.nonce, 'base64url').toString('base64url') !== b.nonce ||
      !verifyHostProof(b.publicKey, b.signature, ['remotedesk-host:v1', b.publicKey, b.timestamp, b.nonce, b.hostname])) return denied(reply)
    const deviceId = hostDeviceId(b.publicKey)
    const ok = await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BigInt.asIntN(64, BigInt(`0x${digest('support-enrollment:v1').slice(0, 16)}`))}::bigint)`
      const existing = await tx.device.findUnique({ where: { id: deviceId } })
      if (existing) {
        const identity = await tx.agentIdentity.findUnique({ where: { deviceId } })
        if (existing.deletedAt || !existing.selfManaged || !identity || identity.revokedAt || identity.publicKey !== b.publicKey) return false
        await tx.agentIdentity.update({ where: { deviceId }, data: { expiresAt: new Date(Date.now() + 30 * 86400000) } })
        return true
      }
      // Public registration is deliberately bounded; operators cannot gain access by registration.
      if (await tx.device.count({ where: { selfManaged: true } }) >= 10000) return false
      await tx.device.create({ data: { id: deviceId, selfManaged: true, hostname: b.hostname, osName: 'Windows', osVersion: 'Windows', publicKeyEd25519: b.publicKey } })
      await tx.agentIdentity.create({ data: { deviceId, publicKey: b.publicKey, expiresAt: new Date(Date.now() + 30 * 86400000) } })
      await tx.aiAction.create({ data: { actor: `agent:${deviceId}`, action: 'support:enroll', target: deviceId } })
      return true
    })
    return ok ? reply.send({ deviceId, publicKey: b.publicKey }) : denied(reply)
  })

  app.post('/host/codes', { preHandler: host, schema: { operationId: 'createSupportCode', summary: 'Registrar um convite gerado pelo host', description: 'Requer JWT do agente. Convites iniciais expiram em dez minutos e apenas permitem solicitar consentimento.', tags: ['support'], security: [{ bearerAuth: [] }],
    body: { type: 'object', additionalProperties: false, required: ['code', 'mode', 'scope', 'acknowledged'], properties: {
      code: { type: 'string', minLength: 86, maxLength: 86 }, mode: { type: 'string', enum: ['ONCE', 'RECURRING'] }, scope: scopeSchema, acknowledged: { type: 'boolean' },
      clientVersion: { type: 'string', minLength: 1, maxLength: 32 },
    } }, response: { 201: codeRecord, ...errors } } }, async (request, reply) => {
    const claims = await readAgentClaims(request); if (!claims) return denied(reply)
    const b = request.body as { code: string; mode: 'ONCE' | 'RECURRING'; scope: 'VIEW' | 'CONTROL'; acknowledged: boolean; clientVersion?: string }
    const parsed = parseSupportCode(b.code)
    if (!parsed || (b.mode === 'RECURRING' && !b.acknowledged)) return denied(reply)
    const entry = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${claims.sub} FOR UPDATE`
      if (!(await isAgentValid(tx, claims))) return null
      const identity = await tx.agentIdentity.findUnique({ where: { deviceId: claims.sub } })
      if (identity?.publicKey !== parsed.publicKey) return null
      if (await tx.supportCode.count({ where: { deviceId: claims.sub, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } }) >= 20) return null
      const code = await tx.supportCode.create({ data: { deviceId: claims.sub, tokenHash: parsed.hash, mode: b.mode, scope: b.scope,
        // Both invitations expire. A recurring authorization becomes durable only once bound.
        expiresAt: new Date(Date.now() + 600000) } })
      await tx.aiAction.create({ data: { actor: `agent:${claims.sub}`, action: 'support:code_created', target: claims.sub, payload: { codeId: code.id, mode: code.mode, scope: code.scope, clientVersion: b.clientVersion } } })
      return code
    })
    return entry ? reply.code(201).send(codeView(entry)) : denied(reply)
  })

  app.get('/host', { preHandler: host, schema: { operationId: 'getHostSupport', summary: 'Listar convites e eventos do próprio host', description: 'Requer JWT do agente. Retorna até 50 convites e 50 eventos recentes.', tags: ['support'], security: [{ bearerAuth: [] }], response: {
    200: object({ deviceId: id, codes: { type: 'array', items: codeRecord }, events: { type: 'array', items: object({ id: string, action: string, createdAt: date }) } }),
    ...errors,
  } } }, async (request, reply) => {
    const claims = await readAgentClaims(request); if (!claims) return denied(reply)
    const [codes, events] = await Promise.all([
      db.supportCode.findMany({ where: { deviceId: claims.sub }, include: { operator: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 50 }),
      db.aiAction.findMany({ where: { target: claims.sub, OR: [{ action: { startsWith: 'support:' } }, { action: { startsWith: 'session_request:' } }, { action: { startsWith: 'native:' } }] }, select: { id: true, action: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ])
    return reply.send({ deviceId: claims.sub, codes: codes.map(c => codeView(c, c.operator?.name)), events })
  })

  app.post('/host/codes/:id/revoke', { preHandler: host, schema: { operationId: 'revokeSupportCode', summary: 'Revogar um convite do próprio host', description: 'Requer JWT do agente. Revoga também pedidos pendentes ou aprovados associados ao convite.', tags: ['support'], params: idParams,
    security: [{ bearerAuth: [] }], response: { 200: revoked, ...errors } } }, async (request, reply) => {
    const claims = await readAgentClaims(request); if (!claims) return denied(reply)
    const { id: codeId } = request.params as { id: string }
    const ok = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${claims.sub} FOR UPDATE`
      if (!(await isAgentValid(tx, claims))) return false
      const code = await tx.supportCode.findFirst({ where: { id: codeId, deviceId: claims.sub } }); if (!code) return false
      await tx.supportCode.update({ where: { id: codeId }, data: { revokedAt: code.revokedAt ?? new Date() } })
      await revokeRequests(tx, codeId, `agent:${claims.sub}`)
      await tx.aiAction.create({ data: { actor: `agent:${claims.sub}`, action: 'support:revoked', target: claims.sub, payload: { codeId } } })
      return true
    })
    return ok ? reply.send({ status: 'revoked' }) : denied(reply)
  })

  app.post('/redeem', { preHandler: user, schema: { operationId: 'redeemSupportCode', summary: 'Resgatar convite e abrir pedido de consentimento', description: 'Requer JWT do operador e identidade ativa. Se houver versões informadas pelo host e pelo operador, elas devem coincidir. O pedido expira em até dois minutos.', tags: ['support'], security: [{ bearerAuth: [] }],
    body: { type: 'object', additionalProperties: false, required: ['code'], properties: {
      code: { type: 'string', minLength: 86, maxLength: 86 },
      clientVersion: { type: 'string', minLength: 1, maxLength: 32 },
    } }, response: { 201: supportRequest, ...errors } } }, async (request, reply) => {
    const operatorId = actor(request)!; const body = request.body as { code: string; clientVersion?: string }; const parsed = parseSupportCode(body.code)
    if (!limit(`redeem:${operatorId}`, 10)) return reply.code(429).send({ error: 'Try later', code: 'RATE_LIMITED' })
    if (!parsed) return denied(reply)
    const first = await db.supportCode.findUnique({ where: { tokenHash: parsed.hash } }); if (!first) return denied(reply, 'CODE_NOT_FOUND', 'Support code not found')
    const creation = body.clientVersion ? await db.aiAction.findFirst({
      where: { target: first.deviceId, action: 'support:code_created', payload: { path: ['codeId'], equals: first.id } },
      select: { payload: true },
    }) : null
    const hostVersion = (creation?.payload as { clientVersion?: string } | null)?.clientVersion
    if (hostVersion && body.clientVersion && hostVersion !== body.clientVersion) {
      return reply.code(403).send({
        error: `Incompatibilidade de versão: Host na v${hostVersion} e Operador na v${body.clientVersion}. Atualize ambos para a mesma versão.`,
        code: 'VERSION_MISMATCH',
      })
    }
    const outcome = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${first.deviceId} FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${operatorId} FOR UPDATE`
      const code = await tx.supportCode.findUnique({ where: { id: first.id } })
      const [device, identity, operator, operatorKey] = await Promise.all([
        tx.device.findUnique({ where: { id: first.deviceId } }), tx.agentIdentity.findUnique({ where: { deviceId: first.deviceId } }),
        tx.user.findUnique({ where: { id: operatorId } }), tx.operatorIdentity.findUnique({ where: { userId: operatorId } }),
      ])
      if (!code) return { error: 'CODE_NOT_FOUND' as const }
      if (code.revokedAt || code.consumedAt) return { error: 'CODE_CONSUMED' as const }
      if (!code.expiresAt || code.expiresAt <= new Date()) return { error: 'CODE_EXPIRED' as const }
      if (!operator?.isActive || operator.deletedAt || !['ADMIN', 'OPERATOR'].includes(operator.role)) return { error: 'SUPPORT_UNAVAILABLE' as const }
      if (!operatorKey || operatorKey.revokedAt) return { error: 'OPERATOR_IDENTITY_REQUIRED' as const }
      if (!device || device.deletedAt || !identity || identity.revokedAt || identity.expiresAt <= new Date() || identity.publicKey !== parsed.publicKey) {
        return { error: 'HOST_IDENTITY_INVALID' as const }
      }
      const bound = await tx.supportCode.update({ where: { id: code.id }, data: { consumedAt: new Date(), operatorId, operatorKey: operatorKey.publicKey } })
      const entry = await newRequest(tx, bound, operatorId)
      await tx.aiAction.create({ data: { actor: operatorId, action: 'support:redeemed', target: code.deviceId, payload: { codeId: code.id, requestId: entry.id } } })
      return { ok: { request: entry, hostPublicKey: parsed.publicKey, hostname: device.hostname, mode: code.mode } }
    })
    return 'ok' in outcome ? reply.code(201).send(outcome.ok) : denied(reply, outcome.error)
  })

  app.get('/connections', { preHandler: user, schema: { operationId: 'listTrustedSupportConnections', summary: 'Listar vínculos recorrentes ativos do operador', tags: ['support'], security: [{ bearerAuth: [] }], response: { 200: { type: 'array', items: object({ ...codeFields, hostname: string }) }, ...errors } } }, async (request, reply) => {
    const codes = await db.supportCode.findMany({ where: { operatorId: actor(request)!, mode: 'RECURRING', consumedAt: { not: null }, expiresAt: null, revokedAt: null }, include: { device: { select: { hostname: true } } }, take: 100, orderBy: { createdAt: 'desc' } })
    return reply.send(codes.map(c => ({ ...codeView(c), hostname: c.device.hostname })))
  })

  app.post('/connections/:id/request', { preHandler: user, schema: { operationId: 'requestTrustedSupport', summary: 'Pedir consentimento usando um vínculo recorrente', tags: ['support'], params: idParams, security: [{ bearerAuth: [] }], response: { 201: supportRequest, ...errors } } }, async (request, reply) => {
    const { id: codeId } = request.params as { id: string }; const operatorId = actor(request)!
    const first = await db.supportCode.findFirst({ where: { id: codeId, operatorId } }); if (!first) return denied(reply, 'CONNECTION_REVOKED')
    const outcome = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${first.deviceId} FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${operatorId} FOR UPDATE`
      const code = await tx.supportCode.findUnique({ where: { id: codeId } })
      const [identity, device, operator] = await Promise.all([tx.agentIdentity.findUnique({ where: { deviceId: first.deviceId } }), tx.device.findUnique({ where: { id: first.deviceId } }), tx.user.findUnique({ where: { id: operatorId } })])
      if (!code || code.mode !== 'RECURRING' || code.expiresAt || !operator?.isActive || operator.deletedAt || !['ADMIN', 'OPERATOR'].includes(operator.role)) return { error: 'CONNECTION_REVOKED' as const }
      if (!device || device.deletedAt || !identity || identity.revokedAt || identity.expiresAt <= new Date()) return { error: 'HOST_IDENTITY_INVALID' as const }
      if (!(await sessionAccess(tx, { deviceId: code.deviceId, operatorId, scope: code.scope, supportCodeId: code.id }))) return { error: 'CONNECTION_REVOKED' as const }
      if (await tx.sessionRequest.count({ where: { deviceId: code.deviceId, operatorId, status: { in: ['PENDING', 'APPROVED'] }, expiresAt: { gt: new Date() } } })) return { error: 'ACTIVE_REQUEST_EXISTS' as const }
      return { ok: { request: await newRequest(tx, code, operatorId), hostPublicKey: identity.publicKey, hostname: device.hostname, mode: code.mode } }
    })
    return 'ok' in outcome ? reply.code(201).send(outcome.ok) : denied(reply, outcome.error)
  })

  app.post('/connections/:id/revoke', { preHandler: user, schema: { operationId: 'revokeOwnSupportConnection', summary: 'Revogar um vínculo do operador e seus pedidos ativos', tags: ['support'], params: idParams, security: [{ bearerAuth: [] }], response: { 200: revoked, ...errors } } }, async (request, reply) => {
    const { id: codeId } = request.params as { id: string }; const operatorId = actor(request)!
    const first = await db.supportCode.findFirst({ where: { id: codeId, operatorId } }); if (!first) return denied(reply)
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${first.deviceId} FOR UPDATE`
      const changed = await tx.supportCode.updateMany({ where: { id: codeId, operatorId }, data: { revokedAt: new Date() } })
      if (changed.count !== 1) throw new Error('Support binding changed')
      await revokeRequests(tx, codeId, operatorId)
      await tx.aiAction.create({ data: { actor: operatorId, action: 'support:revoked', target: first.deviceId, payload: { codeId } } })
    })
    return reply.send({ status: 'revoked' })
  })

  for (const role of ['host', 'mine'] as const) app.get(`/${role}/requests/:id/peer`, {
    preHandler: role === 'host' ? host : user,
    schema: { operationId: `supportPeer${role}`, summary: role === 'host' ? 'Conferir a chave do operador como host' : 'Conferir a chave do host como operador',
      tags: ['support'], params: idParams, security: [{ bearerAuth: [] }],
      response: { 200: object({ publicKey: string, operatorName: string, requestId: id, recurringPending: { type: 'boolean' } }), ...errors } },
  }, async (request, reply) => {
    const { id: requestId } = request.params as { id: string }
    const owner = role === 'host' ? (await readAgentClaims(request))?.sub : actor(request)
    const entry = await db.sessionRequest.findFirst({ where: { id: requestId, ...(role === 'host' ? { deviceId: owner } : { operatorId: owner }) } })
    if (!owner || !entry || !['PENDING', 'APPROVED'].includes(entry.status) || entry.expiresAt <= new Date() ||
      !(await db.$transaction(tx => sessionAccess(tx, entry)))) return denied(reply)
    const [operator, hostIdentity, operatorIdentity] = await Promise.all([
      db.user.findUnique({ where: { id: entry.operatorId }, select: { name: true, isActive: true, deletedAt: true } }),
      db.agentIdentity.findUnique({ where: { deviceId: entry.deviceId } }), db.operatorIdentity.findUnique({ where: { userId: entry.operatorId } }),
    ])
    if (!operator?.isActive || operator.deletedAt || !hostIdentity || hostIdentity.revokedAt || hostIdentity.expiresAt <= new Date() || !operatorIdentity || operatorIdentity.revokedAt) return denied(reply)
    const code = entry.supportCodeId ? await db.supportCode.findUnique({ where: { id: entry.supportCodeId } }) : null
    return reply.send({ publicKey: role === 'host' ? operatorIdentity.publicKey : hostIdentity.publicKey, operatorName: operator.name, requestId,
      recurringPending: code?.mode === 'RECURRING' && code.expiresAt !== null })
  })
}
