import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient, type Prisma } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { deviceSchema, errorSchema } from '../schemas/common.js'

export interface DeviceRoutesOptions {
  prisma?: PrismaClient
}

/**
 * Machine Catalog Routes (FEAT-011 & FEAT-012) — RBAC + schemas.
 * Reads: CLIENT_VIEWER+ | Writes: OPERATOR+
 */
export const deviceRoutes: FastifyPluginAsync<DeviceRoutesOptions> = async (fastify, opts) => {
  const db = opts.prisma ?? defaultPrisma
  const isPrefixed = Boolean(fastify.prefix && fastify.prefix !== '')
  const rootPath = '/'
  const idPath = '/:id'
  const heartbeatPath = '/:id/heartbeat'

  fastify.get(rootPath, {
    preHandler: requireRole('CLIENT_VIEWER'),
    schema: {
      description: 'List devices', tags: ['devices'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      querystring: { type: 'object', properties: {
        clientCompanyId: { type: 'string' }, isOnline: { type: 'string', enum: ['true', 'false'] },
      } },
      response: { 200: { type: 'array', items: deviceSchema }, 401: errorSchema, 403: errorSchema },
    },
  }, async (request, reply) => {
    const query = request.query as { clientCompanyId?: string; isOnline?: string }
    const where: Prisma.DeviceWhereInput = {}
    if (query.clientCompanyId) where.clientCompanyId = query.clientCompanyId
    if (query.isOnline !== undefined) where.isOnline = query.isOnline === 'true'
    const devices = await db.device.findMany({ where, orderBy: { createdAt: 'desc' } })
    return reply.status(200).send(devices)
  })

  fastify.post(rootPath, {
    preHandler: requireRole('OPERATOR'),
    schema: {
      description: 'Enroll device', tags: ['devices'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object', properties: {
          id: { type: 'string' }, clientCompanyId: { type: 'string' }, clientCompanyName: { type: 'string' },
          hostname: { type: 'string' }, osName: { type: 'string' }, osVersion: { type: 'string' },
          publicKeyEd25519: { type: 'string' }, targetFps: { type: 'number' },
          codec: { type: 'string' }, scaleFilter: { type: 'string' },
        } },
      response: { 201: deviceSchema, 400: errorSchema, 401: errorSchema, 403: errorSchema, 409: errorSchema },
    },
  }, async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined
    if (!body || typeof body !== 'object') return reply.status(400).send({ error: 'Payload body is required' })
    const { id, clientCompanyId, hostname, osName, osVersion, publicKeyEd25519 } = body as Record<string, string>
    if (!id || !clientCompanyId || !hostname || !osName || !osVersion || !publicKeyEd25519) {
      return reply.status(400).send({ error: 'Missing required fields: id, clientCompanyId, hostname, osName, osVersion, publicKeyEd25519' })
    }
    if (!/^\d{3}\s?\d{3}\s?\d{3}$/.test(id.trim())) {
      return reply.status(400).send({ error: 'Device ID must be a valid 9-digit identifier' })
    }
    const existing = await db.device.findUnique({ where: { id: id.trim() } })
    if (existing) return reply.status(409).send({ error: `Device with ID ${id} already exists in catalog` })
    const clientCompanyName = (body.clientCompanyName as string) || 'Empresa Cliente'
    await db.clientCompany.upsert({
      where: { id: clientCompanyId }, update: {},
      create: { id: clientCompanyId, cnpj: `cnpj-${clientCompanyId}`, corporateName: clientCompanyName, tradeName: clientCompanyName, contractStatus: 'ACTIVE' },
    })
    const targetFps = typeof body.targetFps === 'number' ? body.targetFps : 30
    const codec = typeof body.codec === 'string' ? body.codec : 'h264'
    const scaleFilter = typeof body.scaleFilter === 'string' ? body.scaleFilter : 'bilinear'
    const created = await db.device.create({
      data: { id: id.trim(), clientCompanyId, hostname, osName, osVersion, publicKeyEd25519, targetFps, codec, scaleFilter, isOnline: false, lastSeenAt: new Date() },
    })
    return reply.status(201).send(created)
  })

  fastify.get(idPath, {
    preHandler: requireRole('CLIENT_VIEWER'),
    schema: {
      description: 'Get device', tags: ['devices'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      response: { 200: deviceSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema },
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const device = await db.device.findUnique({ where: { id: id.trim() } })
    if (!device) return reply.status(404).send({ error: `Device ${id} not found` })
    return reply.status(200).send(device)
  })

  fastify.post(heartbeatPath, {
    preHandler: requireRole('OPERATOR'),
    schema: {
      description: 'Device heartbeat', tags: ['devices'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      response: { 200: { type: 'object', properties: { acknowledged: { type: 'boolean' }, timestamp: { type: 'string' } } },
        401: errorSchema, 403: errorSchema, 404: errorSchema },
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const device = await db.device.findUnique({ where: { id: id.trim() } })
    if (!device) return reply.status(404).send({ error: `Device ${id} not found for heartbeat` })
    const now = new Date()
    await db.device.update({ where: { id: id.trim() }, data: { isOnline: true, lastSeenAt: now } })
    return reply.status(200).send({ acknowledged: true, timestamp: now.toISOString() })
  })
  void isPrefixed
}

export default deviceRoutes
