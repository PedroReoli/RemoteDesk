import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient, type Prisma } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { sessionSchema, errorSchema } from '../schemas/common.js'

export interface SessionRoutesOptions { prisma?: PrismaClient }

/** Sessions: create/end/audit = OPERATOR+, read audit = CLIENT_VIEWER+ */
export const sessionRoutes: FastifyPluginAsync<SessionRoutesOptions> = async (fastify, opts) => {
  const db = opts.prisma ?? defaultPrisma
  const rootPath = '/'
  const auditPath = '/audit'
  const endPath = '/:id/end'
  const getAuditPath = '/:id/audit'

  fastify.post(rootPath, {
    preHandler: requireRole('OPERATOR'),
    schema: {
      description: 'Create session', tags: ['sessions'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object',
        properties: { deviceId: { type: 'string' }, operatorId: { type: 'string' }, ipOrigin: { type: 'string' }, ipTarget: { type: 'string' } } },
      response: { 201: sessionSchema, 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema },
    },
  }, async (request, reply) => {
    const body = request.body as { deviceId?: string; operatorId?: string; ipOrigin?: string; ipTarget?: string } | undefined
    if (!body || !body.deviceId || !body.operatorId || !body.ipOrigin || !body.ipTarget) {
      return reply.status(400).send({ error: 'Missing required session parameters: deviceId, operatorId, ipOrigin, ipTarget' })
    }
    const device = await db.device.findUnique({ where: { id: body.deviceId.trim() } })
    if (!device) return reply.status(404).send({ error: `Target device ${body.deviceId} does not exist` })
    await db.user.upsert({ where: { id: body.operatorId }, update: {},
      create: { id: body.operatorId, email: `${body.operatorId}@remotedesk.local`, name: body.operatorId, passwordHash: 'dummy-hash-for-relation', role: 'OPERATOR', isActive: true } })
    const now = new Date()
    const session = await db.accessSession.create({ data: {
      deviceId: body.deviceId.trim(), operatorId: body.operatorId, status: 'ACTIVE',
      ipOrigin: body.ipOrigin, ipTarget: body.ipTarget, startedAt: now, endedAt: null,
      events: { create: { eventType: 'CONNECTED', details: { ipOrigin: body.ipOrigin, ipTarget: body.ipTarget }, createdAt: now } },
    } })
    return reply.status(201).send(session)
  })

  fastify.post(auditPath, {
    preHandler: requireRole('OPERATOR'),
    schema: {
      description: 'Append audit event', tags: ['sessions'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object',
        properties: { sessionId: { type: 'string' }, deviceId: { type: 'string' }, operatorId: { type: 'string' },
          eventType: { type: 'string' }, ipOrigin: { type: 'string' }, ipTarget: { type: 'string' },
          timestamp: { type: 'string' }, details: { type: 'object', additionalProperties: true } } },
      response: { 201: { type: 'object', properties: { recorded: { type: 'boolean' }, eventId: { type: 'string' }, timestamp: { type: 'string' } } },
        400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema },
    },
  }, async (request, reply) => {
    const body = request.body as { sessionId?: string; deviceId?: string; operatorId?: string; eventType?: string; ipOrigin?: string; ipTarget?: string; timestamp?: string; details?: Record<string, unknown> } | undefined
    if (!body || !body.sessionId || !body.deviceId || !body.operatorId || !body.eventType || !body.ipOrigin || !body.ipTarget) {
      return reply.status(400).send({ error: 'Missing required audit event parameters' })
    }
    const session = await db.accessSession.findUnique({ where: { id: body.sessionId } })
    if (!session) return reply.status(404).send({ error: `Session ${body.sessionId} not found` })
    const createdAt = body.timestamp ? new Date(body.timestamp) : new Date()
    const eventRecord = await db.sessionEvent.create({ data: {
      sessionId: body.sessionId, eventType: body.eventType,
      details: (body.details as Prisma.InputJsonValue) ?? undefined, createdAt } })
    return reply.status(201).send({ recorded: true, eventId: eventRecord.id, timestamp: body.timestamp || createdAt.toISOString() })
  })

  fastify.patch(endPath, {
    preHandler: requireRole('OPERATOR'),
    schema: {
      description: 'End session', tags: ['sessions'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      response: { 200: sessionSchema, 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema },
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const session = await db.accessSession.findUnique({ where: { id } })
    if (!session) return reply.status(404).send({ error: `Session ${id} not found` })
    if (session.status === 'ENDED') return reply.status(400).send({ error: `Session ${id} is already ended` })
    const now = new Date()
    const updated = await db.accessSession.update({ where: { id }, data: { status: 'ENDED', endedAt: now } })
    await db.sessionEvent.create({ data: { sessionId: id, eventType: 'TERMINATED', details: (request.body as Prisma.InputJsonValue) ?? undefined, createdAt: now } })
    return reply.status(200).send(updated)
  })

  fastify.get(getAuditPath, {
    preHandler: requireRole('CLIENT_VIEWER'),
    schema: {
      description: 'Session audit trail', tags: ['sessions'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      response: { 200: { type: 'object', properties: {
        session: sessionSchema,
        events: { type: 'array', items: { type: 'object', additionalProperties: true } } } },
        401: errorSchema, 403: errorSchema, 404: errorSchema },
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const sessionWithEvents = await db.accessSession.findUnique({ where: { id }, include: { events: { orderBy: { createdAt: 'asc' } } } })
    if (!sessionWithEvents) return reply.status(404).send({ error: `Session ${id} not found` })
    const { events, ...session } = sessionWithEvents
    return reply.status(200).send({ session, events: events ?? [] })
  })
}

export default sessionRoutes
