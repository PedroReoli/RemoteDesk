import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient, type Prisma } from '@remotedesk/database'

export interface DeviceRoutesOptions {
  prisma?: PrismaClient
}

/**
 * Machine Catalog Routes (FEAT-011 & FEAT-012)
 * Handles machine registration, tenant-isolated queries, and presence heartbeats.
 */
export const deviceRoutes: FastifyPluginAsync<DeviceRoutesOptions> = async (fastify, opts) => {
  const db = opts.prisma ?? defaultPrisma

  const isPrefixed = Boolean(fastify.prefix && fastify.prefix !== '')
  const rootPath = isPrefixed ? '/' : '/devices'
  const idPath = isPrefixed ? '/:id' : '/devices/:id'
  const heartbeatPath = isPrefixed ? '/:id/heartbeat' : '/devices/:id/heartbeat'

  // GET /devices: Query machines with tenant filtering (clientCompanyId) and online presence (isOnline)
  fastify.get(rootPath, async (request, reply) => {
    const query = request.query as { clientCompanyId?: string; isOnline?: string }
    const where: Prisma.DeviceWhereInput = {}

    if (query.clientCompanyId) {
      where.clientCompanyId = query.clientCompanyId
    }

    if (query.isOnline !== undefined) {
      where.isOnline = query.isOnline === 'true'
    }

    const devices = await db.device.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    })

    return reply.status(200).send(devices)
  })

  // POST /devices: Enroll new machine with validation
  fastify.post(rootPath, async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined

    if (!body || typeof body !== 'object') {
      return reply.status(400).send({ error: 'Payload body is required' })
    }

    const { id, clientCompanyId, hostname, osName, osVersion, publicKeyEd25519 } = body as {
      id?: string
      clientCompanyId?: string
      hostname?: string
      osName?: string
      osVersion?: string
      publicKeyEd25519?: string
    }

    if (!id || !clientCompanyId || !hostname || !osName || !osVersion || !publicKeyEd25519) {
      return reply.status(400).send({
        error: 'Missing required fields: id, clientCompanyId, hostname, osName, osVersion, publicKeyEd25519',
      })
    }

    // 9-digit machine ID validation (e.g. "849 201 394" or "849201394")
    if (!/^\d{3}\s?\d{3}\s?\d{3}$/.test(id.trim())) {
      return reply.status(400).send({ error: 'Device ID must be a valid 9-digit identifier' })
    }

    // Check duplicate ID (409 Conflict)
    const existing = await db.device.findUnique({
      where: { id: id.trim() },
    })

    if (existing) {
      return reply.status(409).send({ error: `Device with ID ${id} already exists in catalog` })
    }

    // Ensure company exists or create placeholder to satisfy foreign key
    const clientCompanyName = (body.clientCompanyName as string) || 'Empresa Cliente'
    await db.clientCompany.upsert({
      where: { id: clientCompanyId },
      update: {},
      create: {
        id: clientCompanyId,
        cnpj: `cnpj-${clientCompanyId}`,
        corporateName: clientCompanyName,
        tradeName: clientCompanyName,
        contractStatus: 'ACTIVE',
      },
    })

    const targetFps = typeof body.targetFps === 'number' ? body.targetFps : 30
    const codec = typeof body.codec === 'string' ? body.codec : 'h264'
    const scaleFilter = typeof body.scaleFilter === 'string' ? body.scaleFilter : 'bilinear'

    const created = await db.device.create({
      data: {
        id: id.trim(),
        clientCompanyId,
        hostname,
        osName,
        osVersion,
        publicKeyEd25519,
        targetFps,
        codec,
        scaleFilter,
        isOnline: false,
        lastSeenAt: new Date(),
      },
    })

    return reply.status(201).send(created)
  })

  // GET /devices/:id: Retrieve single machine record by 9-digit ID
  fastify.get(idPath, async (request, reply) => {
    const { id } = request.params as { id: string }
    const device = await db.device.findUnique({
      where: { id: id.trim() },
    })

    if (!device) {
      return reply.status(404).send({ error: `Device ${id} not found` })
    }

    return reply.status(200).send(device)
  })

  // POST /devices/:id/heartbeat: Update lastSeenAt timestamp and set isOnline = true
  fastify.post(heartbeatPath, async (request, reply) => {
    const { id } = request.params as { id: string }
    const device = await db.device.findUnique({
      where: { id: id.trim() },
    })

    if (!device) {
      return reply.status(404).send({ error: `Device ${id} not found for heartbeat` })
    }

    const now = new Date()
    await db.device.update({
      where: { id: id.trim() },
      data: {
        isOnline: true,
        lastSeenAt: now,
      },
    })

    return reply.status(200).send({
      acknowledged: true,
      timestamp: now.toISOString(),
    })
  })
}

export default deviceRoutes
