import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { errorSchema } from '../schemas/common.js'

export const sessionAuthorizationRoutes: FastifyPluginAsync<{ prisma?: PrismaClient }> = async (app, opts) => {
  const db = opts.prisma ?? defaultPrisma
  const requireUser = async (req: FastifyRequest, reply: FastifyReply) => {
    const user = (req as unknown as { user?: { sub?: unknown } }).user
    if (typeof user?.sub !== 'string' || !user.sub) return reply.code(403).send({ error: 'Authenticated operator required', code: 'FORBIDDEN' })
  }
  app.post('/check', {
    preHandler: [requireRole('OPERATOR', db), requireUser],
    schema: { operationId: 'checkSessionAuthorization', summary: 'Check prerequisites for a future session', tags: ['session authorization'], security: [{ bearerAuth: [] }],
      description: 'Checks the authenticated operator grant and agent identity. Does not start a session or assert host consent; authorization remains false.',
      body: { type: 'object', additionalProperties: false, required: ['deviceId', 'scope'], properties: {
        deviceId: { type: 'string', minLength: 1, maxLength: 128 }, scope: { type: 'string', enum: ['VIEW', 'CONTROL'] },
      } }, response: { 200: { type: 'object', properties: { authorized: { type: 'boolean' }, reason: { type: 'string' } } },
        400: errorSchema, 401: errorSchema, 403: errorSchema, 503: errorSchema } },
  }, async (request, reply) => {
    const { deviceId, scope } = request.body as { deviceId: string; scope: 'VIEW' | 'CONTROL' }
    const actor = (request as unknown as { user: { sub: string } }).user.sub
    const [device, identity, grant] = await Promise.all([
      db.device.findUnique({ where: { id: deviceId } }), db.agentIdentity.findUnique({ where: { deviceId } }),
      db.deviceGrant.findUnique({ where: { deviceId_userId_scope: { deviceId, userId: actor, scope } } }),
    ])
    if (!device || device.deletedAt || !grant || grant.revokedAt) return reply.code(403).send({ error: 'Device access denied', code: 'FORBIDDEN' })
    if (!identity || identity.revokedAt || identity.expiresAt <= new Date()) return reply.send({ authorized: false, reason: 'AGENT_IDENTITY_UNAVAILABLE' })
    return reply.send({ authorized: false, reason: 'HOST_CONSENT_AND_TRANSPORT_REQUIRED' })
  })
}
