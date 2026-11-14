import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { errorSchema } from '../schemas/common.js'

type GrantBody = { deviceId: string; userId: string; scope: 'VIEW' | 'CONTROL' }

export const deviceGrantRoutes: FastifyPluginAsync<{ prisma?: PrismaClient }> = async (app, opts) => {
  const db = opts.prisma ?? defaultPrisma
  const requireHumanAdmin = async (request: FastifyRequest, reply: FastifyReply) => {
    const user = (request as unknown as { user?: { sub?: string; role?: string } }).user
    if (!user?.sub || user.role !== 'ADMIN') return reply.code(403).send({ error: 'An authenticated administrator is required', code: 'FORBIDDEN' })
  }
  const bodySchema = { type: 'object', additionalProperties: false, required: ['deviceId', 'userId', 'scope'], properties: {
    deviceId: { type: 'string', minLength: 1, maxLength: 128 },
    userId: { type: 'string', minLength: 1, maxLength: 128 },
    scope: { type: 'string', enum: ['VIEW', 'CONTROL'] },
  } } as const
  const response = { 200: { type: 'object', properties: { status: { type: 'string' } } }, 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema, 503: errorSchema } as const

  for (const operation of ['grant', 'revoke'] as const) {
    app.post(`/${operation}`, {
      preHandler: [requireRole('ADMIN', db), requireHumanAdmin],
      schema: { operationId: `${operation}DeviceAccess`, summary: `${operation === 'grant' ? 'Grant' : 'Revoke'} device authorization`,
        description: 'Administrative grant only; it does not establish pairing, host consent, or a remote session.',
        tags: ['device access'], security: [{ bearerAuth: [] }], body: bodySchema, response },
    }, async (request, reply) => {
      const body = request.body as GrantBody
      const actor = (request as unknown as { user: { sub: string } }).user.sub
      const outcome = await db.$transaction(async (tx) => {
        const [device, user] = await Promise.all([
          tx.device.findUnique({ where: { id: body.deviceId }, select: { id: true, deletedAt: true } }),
          tx.user.findUnique({ where: { id: body.userId }, select: { id: true, isActive: true, deletedAt: true } }),
        ])
        if (!device || device.deletedAt || !user || user.deletedAt || !user.isActive) return false
        const key = { deviceId: body.deviceId, userId: body.userId, scope: body.scope }
        if (operation === 'grant') {
          await tx.deviceGrant.upsert({ where: { deviceId_userId_scope: key }, create: key, update: { revokedAt: null, grantedAt: new Date() } })
        } else {
          const revokedAt = new Date()
          const result = await tx.deviceGrant.updateMany({ where: { ...key, revokedAt: null }, data: { revokedAt } })
          if (!result.count) return false
          const revokedRequests = await tx.sessionRequest.updateManyAndReturn({
            where: { deviceId: body.deviceId, operatorId: body.userId, scope: body.scope, status: { in: ['PENDING', 'APPROVED'] } },
            data: { status: 'REVOKED', decidedAt: revokedAt },
            select: { id: true },
          })
          if (revokedRequests.length) {
            await tx.aiAction.createMany({ data: revokedRequests.map(({ id }) => ({
              actor, action: 'session_request:revoked', target: body.deviceId,
              payload: { requestId: id, scope: body.scope, reason: 'device_grant_revoked' },
              ip: request.ip, correlationId: request.id, status: 'ok',
            })) })
          }
        }
        await tx.aiAction.create({ data: { actor, action: `device_access:${operation}`, target: body.deviceId,
          payload: { userId: body.userId, scope: body.scope }, ip: request.ip, correlationId: request.id, status: 'ok' } })
        return true
      })
      if (!outcome) return reply.code(404).send({ error: 'Device, active user or grant not found', code: 'NOT_FOUND' })
      return reply.send({ status: operation === 'grant' ? 'granted' : 'revoked' })
    })
  }
}
