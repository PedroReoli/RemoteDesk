import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient, type Prisma } from '@remotedesk/database'

export interface SessionRoutesOptions {
  prisma?: PrismaClient
}

/**
 * Session Lifecycle & Structured Audit Routes (FEAT-013)
 * Implements session authorization, append-only immutable audit logging,
 * and complete chronological forensics retrieval.
 */
export const sessionRoutes: FastifyPluginAsync<SessionRoutesOptions> = async (fastify, opts) => {
  const db = opts.prisma ?? defaultPrisma

  const isPrefixed = Boolean(fastify.prefix && fastify.prefix !== '')
  const rootPath = isPrefixed ? '/' : '/sessions'
  const auditPath = isPrefixed ? '/audit' : '/sessions/audit'
  const endPath = isPrefixed ? '/:id/end' : '/sessions/:id/end'
  const getAuditPath = isPrefixed ? '/:id/audit' : '/sessions/:id/audit'

  // POST /sessions: Initialize authorized access session
  fastify.post(rootPath, async (request, reply) => {
    const body = request.body as {
      deviceId?: string
      operatorId?: string
      ipOrigin?: string
      ipTarget?: string
    } | undefined

    if (!body || !body.deviceId || !body.operatorId || !body.ipOrigin || !body.ipTarget) {
      return reply.status(400).send({
        error: 'Missing required session parameters: deviceId, operatorId, ipOrigin, ipTarget',
      })
    }

    const device = await db.device.findUnique({
      where: { id: body.deviceId.trim() },
    })

    if (!device) {
      return reply.status(404).send({
        error: `Target device ${body.deviceId} does not exist`,
      })
    }

    // Ensure operator User exists to satisfy foreign key relation
    await db.user.upsert({
      where: { id: body.operatorId },
      update: {},
      create: {
        id: body.operatorId,
        email: `${body.operatorId}@remotedesk.local`,
        name: body.operatorId,
        passwordHash: 'dummy-hash-for-relation',
        role: 'OPERATOR',
        isActive: true,
      },
    })

    const now = new Date()
    const session = await db.accessSession.create({
      data: {
        deviceId: body.deviceId.trim(),
        operatorId: body.operatorId,
        status: 'ACTIVE',
        ipOrigin: body.ipOrigin,
        ipTarget: body.ipTarget,
        startedAt: now,
        endedAt: null,
        events: {
          create: {
            eventType: 'CONNECTED',
            details: { ipOrigin: body.ipOrigin, ipTarget: body.ipTarget },
            createdAt: now,
          },
        },
      },
    })

    return reply.status(201).send(session)
  })

  // POST /sessions/audit: Append-only structured audit logger
  fastify.post(auditPath, async (request, reply) => {
    const body = request.body as {
      sessionId?: string
      deviceId?: string
      operatorId?: string
      eventType?: string
      ipOrigin?: string
      ipTarget?: string
      timestamp?: string
      details?: Record<string, unknown>
    } | undefined

    if (
      !body ||
      !body.sessionId ||
      !body.deviceId ||
      !body.operatorId ||
      !body.eventType ||
      !body.ipOrigin ||
      !body.ipTarget
    ) {
      return reply.status(400).send({
        error: 'Missing required audit event parameters',
      })
    }

    const session = await db.accessSession.findUnique({
      where: { id: body.sessionId },
    })

    if (!session) {
      return reply.status(404).send({
        error: `Session ${body.sessionId} not found`,
      })
    }

    const createdAt = body.timestamp ? new Date(body.timestamp) : new Date()

    const eventRecord = await db.sessionEvent.create({
      data: {
        sessionId: body.sessionId,
        eventType: body.eventType,
        details: (body.details as Prisma.InputJsonValue) ?? undefined,
        createdAt,
      },
    })

    return reply.status(201).send({
      recorded: true,
      eventId: eventRecord.id,
      timestamp: body.timestamp || createdAt.toISOString(),
    })
  })

  // PATCH /sessions/:id/end: Close active session, update endedAt, and log TERMINATED event
  fastify.patch(endPath, async (request, reply) => {
    const { id } = request.params as { id: string }
    const session = await db.accessSession.findUnique({
      where: { id },
    })

    if (!session) {
      return reply.status(404).send({
        error: `Session ${id} not found`,
      })
    }

    if (session.status === 'ENDED') {
      return reply.status(400).send({
        error: `Session ${id} is already ended`,
      })
    }

    const now = new Date()
    const updated = await db.accessSession.update({
      where: { id },
      data: {
        status: 'ENDED',
        endedAt: now,
      },
    })

    // Append immutable TERMINATED event
    await db.sessionEvent.create({
      data: {
        sessionId: id,
        eventType: 'TERMINATED',
        details: (request.body as Prisma.InputJsonValue) ?? undefined,
        createdAt: now,
      },
    })

    return reply.status(200).send(updated)
  })

  // GET /sessions/:id/audit: Retrieve complete chronological audit trail
  fastify.get(getAuditPath, async (request, reply) => {
    const { id } = request.params as { id: string }
    const sessionWithEvents = await db.accessSession.findUnique({
      where: { id },
      include: {
        events: {
          orderBy: { createdAt: 'asc' },
        },
      },
    })

    if (!sessionWithEvents) {
      return reply.status(404).send({
        error: `Session ${id} not found`,
      })
    }

    const { events, ...session } = sessionWithEvents

    return reply.status(200).send({
      session,
      events: events ?? [],
    })
  })
}

export default sessionRoutes
