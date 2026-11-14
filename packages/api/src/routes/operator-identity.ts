import { createPublicKey, verify } from 'node:crypto'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { verifyPassword } from '../plugins/password.js'
import { errorSchema } from '../schemas/common.js'
import { allowOperatorPasswordAttempt } from '../services/operator-password-limit.js'

const responses = { 400: errorSchema, 401: errorSchema, 403: errorSchema, 409: errorSchema, 429: errorSchema } as const
const failure = { error: 'Invalid identity request or credentials', code: 'INVALID_IDENTITY' }
type Identity = { publicKey: string; version: number; revokedAt: Date | null }
const accountId = (request: FastifyRequest): string | null => {
  const user = request.user as unknown
  if (!user || typeof user !== 'object' || Array.isArray(user)) return null
  const sub = (user as Record<string, unknown>).sub
  return typeof sub === 'string' && sub ? sub : null
}
export const operatorIdentityRoutes: FastifyPluginAsync<{ prisma?: PrismaClient }> = async (app, opts) => {
  const db = opts.prisma ?? defaultPrisma
  app.post('/', { preHandler: [requireRole('OPERATOR', db)], schema: {
    operationId: 'registerOperatorIdentity', summary: 'Register or rotate the authenticated operator key', tags: ['auth'], security: [{ bearerAuth: [] }],
    description: 'Requires password confirmation, proof of possession, and the current version (zero for initial registration). HTTPS is required.',
    body: { type: 'object', required: ['password', 'publicKey', 'signature', 'expectedVersion'], additionalProperties: false, properties: {
      password: { type: 'string', minLength: 1, maxLength: 256 }, publicKey: { type: 'string', minLength: 59, maxLength: 59 }, signature: { type: 'string', minLength: 86, maxLength: 86 }, expectedVersion: { type: 'integer', minimum: 0, maximum: 2147483646 },
    } }, response: { 200: { type: 'object', properties: { version: { type: 'integer' } } }, ...responses },
  } }, async (request, reply) => {
    const actor = accountId(request)
    if (!actor) return reply.code(401).send({ error: 'Account JWT required', code: 'UNAUTHORIZED' })
    const { password, publicKey, signature, expectedVersion } = request.body as { password: string; publicKey: string; signature: string; expectedVersion: number }
    try {
      const raw = Buffer.from(publicKey, 'base64url'); const sig = Buffer.from(signature, 'base64url')
      const key = createPublicKey({ key: raw, format: 'der', type: 'spki' })
      const message = Buffer.from(JSON.stringify(['remotedesk-operator-key:v1', actor, expectedVersion, publicKey]))
      if (raw.toString('base64url') !== publicKey || sig.length !== 64 || sig.toString('base64url') !== signature || key.asymmetricKeyType !== 'ed25519' || !verify(null, message, key, sig)) return reply.code(400).send(failure)
    } catch { return reply.code(400).send(failure) }
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${actor} FOR UPDATE`
      const user = await tx.user.findUnique({ where: { id: actor } })
      if (!user?.isActive || user.deletedAt || !['ADMIN', 'OPERATOR'].includes(user.role)) return null
      if (!(await allowOperatorPasswordAttempt(tx, actor))) return -2
      if (!(await verifyPassword(password, user.passwordHash))) return null
      const rows = await tx.$queryRaw<Identity[]>`SELECT "publicKey", version, "revokedAt" FROM operator_identities WHERE "userId" = ${actor} FOR UPDATE`
      if ((rows[0]?.version ?? 0) !== expectedVersion) return -1
      const version = expectedVersion + 1
      await tx.$executeRaw`INSERT INTO operator_identities ("userId", "publicKey", version, "revokedAt", "updatedAt") VALUES (${actor}, ${publicKey}, ${version}, NULL, CURRENT_TIMESTAMP) ON CONFLICT ("userId") DO UPDATE SET "publicKey" = EXCLUDED."publicKey", version = EXCLUDED.version, "revokedAt" = NULL, "updatedAt" = CURRENT_TIMESTAMP`
      await tx.aiAction.create({ data: { actor, action: 'operator_identity:register', target: actor, payload: { version }, ip: request.ip, correlationId: request.id } })
      return version
    })
    if (result === null) return reply.code(403).send(failure)
    if (result === -1) return reply.code(409).send({ error: 'Identity version changed', code: 'CONFLICT' })
    if (result === -2) return reply.code(429).send({ error: 'Too many attempts', code: 'RATE_LIMITED' })
    return reply.header('cache-control', 'no-store').send({ version: result })
  })
  app.post('/revoke', { preHandler: [requireRole('OPERATOR', db)], schema: {
    operationId: 'revokeOperatorIdentity', summary: 'Revoke the authenticated operator key', tags: ['auth'], security: [{ bearerAuth: [] }],
    body: { type: 'object', required: ['password'], additionalProperties: false, properties: { password: { type: 'string', minLength: 1, maxLength: 256 } } },
    response: { 200: { type: 'object', properties: { status: { type: 'string' } } }, ...responses },
  } }, async (request, reply) => {
    const actor = accountId(request)
    if (!actor) return reply.code(401).send({ error: 'Account JWT required', code: 'UNAUTHORIZED' })
    const { password } = request.body as { password: string }
    const ok = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${actor} FOR UPDATE`
      const user = await tx.user.findUnique({ where: { id: actor } })
      if (!user?.isActive || user.deletedAt || !['ADMIN', 'OPERATOR'].includes(user.role)) return false
      if (!(await allowOperatorPasswordAttempt(tx, actor))) return 'limited' as const
      if (!(await verifyPassword(password, user.passwordHash))) return false
      const changed = await tx.$executeRaw`UPDATE operator_identities SET "revokedAt" = CURRENT_TIMESTAMP, version = version + 1, "updatedAt" = CURRENT_TIMESTAMP WHERE "userId" = ${actor} AND "revokedAt" IS NULL AND version < 2147483647`
      if (changed !== 1) return false
      await tx.aiAction.create({ data: { actor, action: 'operator_identity:revoke', target: actor, payload: {}, ip: request.ip, correlationId: request.id } })
      return true
    })
    if (ok === 'limited') return reply.code(429).send({ error: 'Too many attempts', code: 'RATE_LIMITED' })
    if (!ok) return reply.code(403).send(failure)
    return reply.header('cache-control', 'no-store').send({ status: 'revoked' })
  })
}
