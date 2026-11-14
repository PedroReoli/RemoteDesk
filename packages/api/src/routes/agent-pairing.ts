import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify } from 'node:crypto'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { errorSchema } from '../schemas/common.js'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const adminIdentity = async (req: FastifyRequest, reply: FastifyReply) => {
  const user = (req as unknown as { user?: { sub?: string; role?: string } }).user
  if (!user?.sub || user.role !== 'ADMIN') return reply.code(403).send({ error: 'An authenticated administrator is required', code: 'FORBIDDEN' })
}
const responses = { 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema, 409: errorSchema, 503: errorSchema } as const
const identifier = { type: 'string', minLength: 1, maxLength: 128 } as const

export const agentPairingRoutes: FastifyPluginAsync<{ prisma?: PrismaClient }> = async (app, opts) => {
  const db = opts.prisma ?? defaultPrisma
  app.post('/invitations', {
    preHandler: [requireRole('ADMIN', db), adminIdentity],
    schema: { operationId: 'createAgentPairing', summary: 'Create a one-use agent pairing invitation', tags: ['agent pairing'], security: [{ bearerAuth: [] }],
      description: 'Administrator only. Requires an active VIEW grant. Deliver the one-use token securely over TLS; it expires in five minutes.',
      body: { type: 'object', additionalProperties: false, required: ['deviceId', 'operatorId'], properties: { deviceId: identifier, operatorId: identifier } },
      response: { 201: { type: 'object', properties: { invitationId: { type: 'string' }, token: { type: 'string' }, expiresAt: { type: 'string' } } }, ...responses } },
  }, async (request, reply) => {
    const { deviceId, operatorId } = request.body as { deviceId: string; operatorId: string }
    const actor = (request as unknown as { user: { sub: string } }).user.sub
    const token = randomBytes(32).toString('base64url')
    const invitationId = randomUUID()
    const expiresAt = new Date(Date.now() + 300_000)
    const created = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${deviceId} FOR UPDATE`
      await tx.$queryRaw`SELECT "deviceId" FROM device_grants WHERE "deviceId" = ${deviceId} AND "userId" = ${operatorId} AND scope = 'VIEW' FOR UPDATE`
      const [device, operator, grant] = await Promise.all([
        tx.device.findUnique({ where: { id: deviceId } }), tx.user.findUnique({ where: { id: operatorId } }),
        tx.deviceGrant.findUnique({ where: { deviceId_userId_scope: { deviceId, userId: operatorId, scope: 'VIEW' } } }),
      ])
      if (!device || device.deletedAt || !operator?.isActive || operator.deletedAt || !grant || grant.revokedAt) return false
      await tx.agentPairing.create({ data: { id: invitationId, deviceId, operatorId, tokenHash: sha256(token), createdBy: actor, expiresAt } })
      await tx.aiAction.create({ data: { actor, action: 'agent_pairing:invite', target: deviceId, payload: { invitationId, operatorId }, ip: request.ip, correlationId: request.id } })
      return true
    })
    if (!created) return reply.code(404).send({ error: 'Eligible device or VIEW grant not found', code: 'NOT_FOUND' })
    return reply.code(201).header('cache-control', 'no-store').send({ invitationId, token, expiresAt: expiresAt.toISOString() })
  })

  app.post('/accept', {
    schema: { operationId: 'acceptAgentPairing', summary: 'Prove possession of an Ed25519 key and consume an invitation', tags: ['agent pairing'],
      description: 'Requires secure delivery of the invitation and TLS. Identity expires after 30 days. Signature is Ed25519 over UTF-8: remotedesk-pair:v1:<invitationId>:<token>:<publicKey>. Public key is base64url SPKI DER; signature is base64url.',
      body: { type: 'object', additionalProperties: false, required: ['invitationId', 'token', 'publicKey', 'signature'], properties: {
        invitationId: { type: 'string', minLength: 36, maxLength: 36 }, token: { type: 'string', minLength: 43, maxLength: 43, pattern: '^[A-Za-z0-9_-]+$' },
        publicKey: { type: 'string', minLength: 59, maxLength: 59, pattern: '^[A-Za-z0-9_-]+$' }, signature: { type: 'string', minLength: 86, maxLength: 86, pattern: '^[A-Za-z0-9_-]+$' },
      } }, response: { 200: { type: 'object', properties: { status: { type: 'string' } } }, ...responses } },
  }, async (request, reply) => {
    const { invitationId, token, publicKey, signature } = request.body as { invitationId: string; token: string; publicKey: string; signature: string }
    try {
      const keyBytes = Buffer.from(publicKey, 'base64url')
      const signatureBytes = Buffer.from(signature, 'base64url')
      const key = createPublicKey({ key: keyBytes, format: 'der', type: 'spki' })
      if (key.asymmetricKeyType !== 'ed25519' || keyBytes.toString('base64url') !== publicKey || signatureBytes.length !== 64 || signatureBytes.toString('base64url') !== signature ||
        !verify(null, Buffer.from(`remotedesk-pair:v1:${invitationId}:${token}:${publicKey}`), key, signatureBytes)) throw new Error('invalid signature')
    } catch { return reply.code(400).send({ error: 'Invalid pairing proof', code: 'INVALID_PAIRING' }) }
    const result = await db.$transaction(async tx => {
      const first = await tx.agentPairing.findUnique({ where: { id: invitationId } })
      if (!first) return false
      // Serialize all pairings/revocations of the same device, including different invitations.
      await tx.$queryRaw`SELECT id FROM devices WHERE id = ${first.deviceId} FOR UPDATE`
      const invite = await tx.agentPairing.findUnique({ where: { id: invitationId } })
      if (!invite || invite.revokedAt || invite.consumedAt || invite.expiresAt <= new Date()) return false
      const supplied = Buffer.from(sha256(token), 'hex'); const expected = Buffer.from(invite.tokenHash, 'hex')
      if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return false
      await tx.$queryRaw`SELECT "deviceId" FROM device_grants WHERE "deviceId" = ${invite.deviceId} AND "userId" = ${invite.operatorId} AND scope = 'VIEW' FOR UPDATE`
      const [device, operator, grant, identity] = await Promise.all([
        tx.device.findUnique({ where: { id: invite.deviceId } }), tx.user.findUnique({ where: { id: invite.operatorId } }),
        tx.deviceGrant.findUnique({ where: { deviceId_userId_scope: { deviceId: invite.deviceId, userId: invite.operatorId, scope: 'VIEW' } } }),
        tx.agentIdentity.findUnique({ where: { deviceId: invite.deviceId } }),
      ])
      if (!device || device.deletedAt || !operator?.isActive || operator.deletedAt || !grant || grant.revokedAt || (identity && !identity.revokedAt && identity.expiresAt > new Date())) return false
      const consumed = await tx.agentPairing.updateMany({ where: { id: invitationId, consumedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } })
      if (consumed.count !== 1) return false
      const pairedAt = new Date(Math.max(Date.now(), (identity?.pairedAt?.getTime() ?? 0) + 1))
      const expiresAt = new Date(pairedAt.getTime() + 30 * 24 * 60 * 60 * 1000)
      await tx.agentIdentity.upsert({ where: { deviceId: invite.deviceId }, create: { deviceId: invite.deviceId, publicKey, pairedAt, expiresAt }, update: { publicKey, pairedAt, expiresAt, revokedAt: null } })
      await tx.aiAction.create({ data: { actor: `agent:${invite.deviceId}`, action: 'agent_pairing:accept', target: invite.deviceId,
        payload: { invitationId, operatorId: invite.operatorId }, ip: request.ip, correlationId: request.id } })
      return true
    })
    if (!result) return reply.code(400).send({ error: 'Invalid or expired pairing', code: 'INVALID_PAIRING' })
    return reply.header('cache-control', 'no-store').send({ status: 'paired' })
  })

  app.post('/revoke', {
    preHandler: [requireRole('ADMIN', db), adminIdentity],
    schema: { operationId: 'revokeAgentPairing', summary: 'Revoke the paired agent and outstanding invitations', tags: ['agent pairing'], security: [{ bearerAuth: [] }],
      body: { type: 'object', additionalProperties: false, required: ['deviceId'], properties: { deviceId: identifier } },
      response: { 200: { type: 'object', properties: { status: { type: 'string' } } }, ...responses } },
  }, async (request, reply) => {
    const { deviceId } = request.body as { deviceId: string }
    const actor = (request as unknown as { user: { sub: string } }).user.sub
    const result = await db.$transaction(async tx => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM devices WHERE id = ${deviceId} AND "deletedAt" IS NULL FOR UPDATE`
      if (!locked.length) return false
      const now = new Date()
      await tx.agentIdentity.updateMany({ where: { deviceId, revokedAt: null }, data: { revokedAt: now } })
      await tx.agentPairing.updateMany({ where: { deviceId, consumedAt: null, revokedAt: null }, data: { revokedAt: now } })
      await tx.aiAction.create({ data: { actor, action: 'agent_pairing:revoke', target: deviceId, ip: request.ip, correlationId: request.id } })
      return true
    })
    if (!result) return reply.code(404).send({ error: 'Device not found', code: 'NOT_FOUND' })
    return reply.send({ status: 'revoked' })
  })
}
