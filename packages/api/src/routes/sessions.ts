import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { remoteAccessUnavailable } from '../plugins/remoteAccessUnavailable.js'
import { sessionSchema, errorSchema } from '../schemas/common.js'

const sessionEventTypes = ['CONNECTED', 'RECONNECTED', 'PACKET_LOSS', 'CONSENT_DENIED', 'CONSENT_GRANTED', 'TERMINATED', 'QUALITY_REDUCED', 'QUALITY_RESTORED'] as const

export interface SessionRoutesOptions { prisma?: PrismaClient }

/** Sessions: create/end/audit = OPERATOR+, read audit = CLIENT_VIEWER+ */
export const sessionRoutes: FastifyPluginAsync<SessionRoutesOptions> = async (fastify, opts) => {
  const db = opts.prisma ?? defaultPrisma
  const rootPath = '/'
  const auditPath = '/audit'
  const endPath = '/:id/end'
  const getAuditPath = '/:id/audit'

  fastify.post(rootPath, {
    preHandler: [requireRole('OPERATOR', db), remoteAccessUnavailable],
    schema: {
      operationId: 'createSession', summary: 'Create session record', description: 'Unavailable: returns 503 until device authorization and consent are implemented.', tags: ['sessions'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object', required: ['deviceId', 'ipOrigin', 'ipTarget'],
        properties: { deviceId: { type: 'string' }, ipOrigin: { type: 'string' }, ipTarget: { type: 'string' } } },
      response: { 201: sessionSchema, 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema, 503: errorSchema },
    },
  }, async (request, reply) => remoteAccessUnavailable(request, reply))

  fastify.post(auditPath, {
    preHandler: [requireRole('OPERATOR', db), remoteAccessUnavailable],
    schema: {
      operationId: 'appendSessionEvent', summary: 'Append session event', description: 'Unavailable: returns 503.', tags: ['sessions'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object', required: ['sessionId', 'deviceId', 'operatorId', 'eventType', 'ipOrigin', 'ipTarget'],
        properties: { sessionId: { type: 'string' }, deviceId: { type: 'string' }, operatorId: { type: 'string' },
          eventType: { type: 'string', enum: sessionEventTypes }, ipOrigin: { type: 'string' }, ipTarget: { type: 'string' },
          timestamp: { type: 'string' }, details: { type: 'object', additionalProperties: true } } },
      response: { 201: { type: 'object', additionalProperties: true }, 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema, 503: errorSchema },
    },
  }, async (request, reply) => remoteAccessUnavailable(request, reply))

  fastify.patch(endPath, {
    preHandler: [requireRole('OPERATOR', db), remoteAccessUnavailable],
    schema: {
      operationId: 'endSession', summary: 'End session record', description: 'Unavailable: returns 503.', tags: ['sessions'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      response: { 200: sessionSchema, 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema, 503: errorSchema },
    },
  }, async (request, reply) => remoteAccessUnavailable(request, reply))

  fastify.get(getAuditPath, {
    preHandler: [requireRole('CLIENT_VIEWER', db), remoteAccessUnavailable],
    schema: {
      operationId: 'getSessionAudit', summary: 'Get session audit trail', description: 'Unavailable: returns 503.', tags: ['sessions'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      response: { 200: { type: 'object', additionalProperties: true }, 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema, 503: errorSchema },
    },
  }, async (request, reply) => remoteAccessUnavailable(request, reply))
}

export default sessionRoutes
