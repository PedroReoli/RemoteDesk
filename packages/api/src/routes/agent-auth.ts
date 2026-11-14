import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { errorSchema } from '../schemas/common.js'
import { readAgentClaims, isAgentValid } from '../plugins/agent-identity.js'

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const invalid = { error: 'Invalid agent credentials', code: 'INVALID_AGENT' }
const deviceIdSchema = { type: 'string', minLength: 1, maxLength: 128 } as const
const errors = { 400: errorSchema, 401: errorSchema, 429: errorSchema, 503: errorSchema } as const

export const agentAuthRoutes: FastifyPluginAsync<{ prisma?: PrismaClient }> = async (app, opts) => {
  const db = opts.prisma ?? defaultPrisma
  app.post('/challenge', {
    schema: { operationId: 'createAgentChallenge', summary: 'Create a one-use agent challenge', tags: ['agent auth'],
      description: 'Requires TLS and an active paired key. Sign UTF-8 remotedesk-agent-challenge:v1:<deviceId>:<timestamp>:<clientNonce> using Ed25519; timestamp is Unix milliseconds within 30 seconds of server time. clientNonce is 32 random bytes in base64url and must not be reused. At most three challenges per device can be pending.',
      body: { type: 'object', additionalProperties: false, required: ['deviceId', 'timestamp', 'clientNonce', 'signature'], properties: {
        deviceId: deviceIdSchema, timestamp: { type: 'integer', minimum: 0, maximum: 9007199254740991 },
        clientNonce: { type: 'string', minLength: 43, maxLength: 43, pattern: '^[A-Za-z0-9_-]+$' },
        signature: { type: 'string', minLength: 86, maxLength: 86, pattern: '^[A-Za-z0-9_-]+$' },
      } },
      response: { 200: { type: 'object', properties: { challengeId: { type: 'string' }, nonce: { type: 'string' }, expiresAt: { type: 'string' } } }, ...errors } },
  }, async (request, reply) => {
    const { deviceId, timestamp, clientNonce, signature } = request.body as { deviceId: string; timestamp: number; clientNonce: string; signature: string }
    const challengeId = randomUUID(); const nonce = randomBytes(32).toString('base64url'); const now = new Date()
    if (!Number.isSafeInteger(timestamp) || Math.abs(now.getTime() - timestamp) > 30_000) return reply.code(401).send(invalid)
    const expiresAt = new Date(now.getTime() + 60_000)
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${deviceId} FOR UPDATE`
      const [device, identity] = await Promise.all([tx.device.findUnique({ where: { id: deviceId } }), tx.agentIdentity.findUnique({ where: { deviceId } })])
      if (!device || device.deletedAt || !identity || identity.revokedAt || identity.expiresAt <= now) return 'invalid' as const
      try {
        const sig = Buffer.from(signature, 'base64url'); const clientBytes = Buffer.from(clientNonce, 'base64url')
        const key = createPublicKey({ key: Buffer.from(identity.publicKey, 'base64url'), format: 'der', type: 'spki' })
        if (clientBytes.length !== 32 || clientBytes.toString('base64url') !== clientNonce || sig.length !== 64 || sig.toString('base64url') !== signature || key.asymmetricKeyType !== 'ed25519' || !verify(null, Buffer.from(`remotedesk-agent-challenge:v1:${deviceId}:${timestamp}:${clientNonce}`), key, sig)) return 'invalid' as const
      } catch { return 'invalid' as const }
      if (Math.abs(Date.now() - timestamp) > 30_000) return 'invalid' as const
      const proofHash = hash(`${deviceId}:${clientNonce}`)
      if (await tx.agentChallenge.findUnique({ where: { proofHash } })) return 'invalid' as const
      const count = await tx.agentChallenge.count({ where: { deviceId, consumedAt: null, expiresAt: { gt: now } } })
      if (count >= 3) return 'limit' as const
      // Keep consumed challenges beyond their two-minute token lifetime; delete at most 100 old rows.
      const cutoff = new Date(now.getTime() - 180_000)
      await tx.$executeRaw`DELETE FROM agent_challenges WHERE id IN (SELECT id FROM agent_challenges WHERE "expiresAt" < ${cutoff} ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED)`
      await tx.agentChallenge.create({ data: { id: challengeId, deviceId, nonceHash: hash(nonce), proofHash, keyHash: hash(identity.publicKey), pairedAt: identity.pairedAt, expiresAt } })
      return 'ok' as const
    })
    if (result === 'invalid') return reply.code(401).send(invalid)
    if (result === 'limit') return reply.code(429).send({ error: 'Too many active challenges', code: 'CHALLENGE_LIMIT' })
    return reply.header('cache-control', 'no-store').send({ challengeId, nonce, expiresAt: expiresAt.toISOString() })
  })

  app.post('/verify', {
    schema: { operationId: 'verifyAgentChallenge', summary: 'Authenticate the paired agent', tags: ['agent auth'],
      description: 'Ed25519 signs UTF-8 remotedesk-agent-auth:v1:<deviceId>:<challengeId>:<nonce>. Nonce and signature are base64url. Returns a two-minute agent token; it does not grant remote control.',
      body: { type: 'object', additionalProperties: false, required: ['deviceId', 'challengeId', 'nonce', 'signature'], properties: {
        deviceId: deviceIdSchema, challengeId: { type: 'string', minLength: 36, maxLength: 36 },
        nonce: { type: 'string', minLength: 43, maxLength: 43, pattern: '^[A-Za-z0-9_-]+$' },
        signature: { type: 'string', minLength: 86, maxLength: 86, pattern: '^[A-Za-z0-9_-]+$' },
      } }, response: { 200: { type: 'object', properties: { accessToken: { type: 'string' }, expiresIn: { type: 'number' } } }, ...errors } },
  }, async (request, reply) => {
    const { deviceId, challengeId, nonce, signature } = request.body as { deviceId: string; challengeId: string; nonce: string; signature: string }
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${deviceId} FOR UPDATE`
      const [device, identity, challenge] = await Promise.all([
        tx.device.findUnique({ where: { id: deviceId } }), tx.agentIdentity.findUnique({ where: { deviceId } }),
        tx.agentChallenge.findUnique({ where: { id: challengeId } }),
      ])
      const now = new Date()
      if (!device || device.deletedAt || !identity || identity.revokedAt || identity.expiresAt <= now || !challenge || challenge.deviceId !== deviceId || challenge.consumedAt || challenge.expiresAt <= now || challenge.pairedAt.getTime() !== identity.pairedAt.getTime() || challenge.keyHash !== hash(identity.publicKey)) return null
      const expected = Buffer.from(challenge.nonceHash, 'hex'); const received = Buffer.from(hash(nonce), 'hex')
      if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null
      try {
        const sig = Buffer.from(signature, 'base64url')
        const key = createPublicKey({ key: Buffer.from(identity.publicKey, 'base64url'), format: 'der', type: 'spki' })
        if (key.asymmetricKeyType !== 'ed25519' || sig.length !== 64 || sig.toString('base64url') !== signature || !verify(null, Buffer.from(`remotedesk-agent-auth:v1:${deviceId}:${challengeId}:${nonce}`), key, sig)) return null
      } catch { return null }
      const consumed = await tx.agentChallenge.updateMany({ where: { id: challengeId, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } })
      if (consumed.count !== 1) return null
      await tx.aiAction.create({ data: { actor: `agent:${deviceId}`, action: 'agent_auth:verified', target: deviceId, ip: request.ip, correlationId: request.id } })
      return { keyHash: challenge.keyHash, pairedAt: challenge.pairedAt.toISOString() }
    })
    if (!result) return reply.code(401).send(invalid)
    const accessToken = await reply.jwtSign({ kind: 'agent', sub: deviceId, challengeId, ...result }, { expiresIn: '2m' })
    return reply.header('cache-control', 'no-store').send({ accessToken, expiresIn: 120 })
  })

  app.get('/me', {
    schema: { operationId: 'getAgentIdentity', summary: 'Check the current paired agent identity', tags: ['agent auth'], security: [{ bearerAuth: [] }],
      response: { 200: { type: 'object', properties: { deviceId: { type: 'string' } } }, ...errors } },
  }, async (request, reply) => {
    const claims = await readAgentClaims(request)
    if (!claims || !(await isAgentValid(db, claims))) return reply.code(401).send(invalid)
    return reply.header('cache-control', 'no-store').send({ deviceId: claims.sub })
  })
}
