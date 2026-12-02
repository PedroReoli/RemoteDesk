import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { errorSchema } from '../schemas/common.js'
import { readRequestAudit, transportCloseReasons } from '../services/request-audit.js'

export const adminDiagnosticsRoutes: FastifyPluginAsync<{ prisma?: PrismaClient }> = async (app, opts) => {
  const db = opts.prisma ?? defaultPrisma
  app.get('/requests/:id', {
    preHandler: requireRole('ADMIN', db),
    schema: {
      operationId: 'getAdminRequestDiagnostic',
      summary: 'Read and audit an administrator lookup of a support request',
      tags: ['admin diagnostics'],
      security: [{ bearerAuth: [] }],
      params: { type: 'object', required: ['id'], properties: { id: {
        type: 'string', pattern: '^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$',
      } } },
      response: {
        200: { type: 'object', properties: {
          requestId: { type: 'string' },
          status: { type: 'string' },
          scope: { type: 'string', enum: ['VIEW', 'CONTROL'] },
          expiresAt: { type: 'string', format: 'date-time' },
          events: { type: 'array', items: { type: 'object', properties: {
            action: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
            reason: { type: 'string', enum: transportCloseReasons },
          } } },
        } },
        400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema,
      },
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const administratorId = (request.user as { sub?: unknown }).sub
    if (typeof administratorId !== 'string' || !administratorId) {
      return reply.code(403).send({ error: 'Authenticated administrator required', code: 'FORBIDDEN' })
    }
    const diagnostic = await db.$transaction(async tx => {
      const entry = await tx.sessionRequest.findUnique({ where: { id }, select: {
        deviceId: true, status: true, scope: true, expiresAt: true,
      } })
      if (!entry) return null
      const events = await readRequestAudit(tx, id, entry.deviceId)
      await tx.aiAction.create({ data: {
        actor: administratorId, action: 'diagnostics:read', target: entry.deviceId,
        payload: { requestId: id }, correlationId: id,
      } })
      const expired = entry.expiresAt <= new Date() && ['PENDING', 'APPROVED'].includes(entry.status)
      return { requestId: id, status: expired ? 'EXPIRED' : entry.status, scope: entry.scope, expiresAt: entry.expiresAt,
        events: events.map(event => ({ action: event.action, createdAt: event.createdAt, reason: 'reason' in event ? event.reason : undefined })) }
    })
    if (!diagnostic) return reply.code(404).send({ error: 'Request not found', code: 'NOT_FOUND' })
    return reply.header('cache-control', 'no-store').send(diagnostic)
  })
}
