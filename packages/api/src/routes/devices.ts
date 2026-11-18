import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient, type Prisma } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { deviceSchema, errorSchema } from '../schemas/common.js'

const codecs = ['H264', 'VP8', 'VP9', 'AV1'] as const
type Codec = (typeof codecs)[number]
export const DEVICE_PRESENCE_TTL_MS = 5 * 60 * 1000

function withEffectivePresence<T extends { isOnline: boolean; lastSeenAt?: Date | string | null }>(device: T): T {
  const seenAt = device.lastSeenAt ? new Date(device.lastSeenAt).getTime() : NaN
  const fresh = Number.isFinite(seenAt) && Date.now() - seenAt <= DEVICE_PRESENCE_TTL_MS
  return { ...device, isOnline: Boolean(device.isOnline && fresh) }
}

function catalogAccount(request: FastifyRequest) {
  return request.user as { sub?: string; role?: string } | undefined
}

function catalogScope(request: FastifyRequest): Prisma.DeviceWhereInput | null {
  const user = catalogAccount(request)
  if (!user?.sub) return null
  return user.role === 'ADMIN'
    ? { deletedAt: null }
    : { deletedAt: null, grants: { some: { userId: user.sub, revokedAt: null } } }
}

export interface DeviceRoutesOptions {
  prisma?: PrismaClient
}

/**
 * Machine Catalog Routes (FEAT-011 & FEAT-012) — RBAC + schemas.
 * Reads: authenticated accounts with grants, or administrators. Writes: administrators.
 */
export const deviceRoutes: FastifyPluginAsync<DeviceRoutesOptions> = async (fastify, opts) => {
  const db = opts.prisma ?? defaultPrisma
  const isPrefixed = Boolean(fastify.prefix && fastify.prefix !== '')
  const rootPath = '/'
  const idPath = '/:id'
  const heartbeatPath = '/:id/heartbeat'

  fastify.get(rootPath, {
    preHandler: requireRole('CLIENT_VIEWER', db),
    schema: {
      operationId: 'listDevices', summary: 'List devices', description: 'Lists active catalog devices visible to the authenticated account. Non-admin accounts need an active device grant.', tags: ['devices'],
      security: [{ bearerAuth: [] }],
      querystring: { type: 'object', properties: {
        clientCompanyId: { type: 'string' }, isOnline: { type: 'string', enum: ['true', 'false'] },
      } },
      response: { 200: { type: 'array', items: deviceSchema }, 401: errorSchema, 403: errorSchema },
    },
  }, async (request, reply) => {
    const query = request.query as { clientCompanyId?: string; isOnline?: string }
    const where = catalogScope(request)
    if (!where) return reply.status(403).send({ error: 'An authenticated account is required', code: 'FORBIDDEN' })
    if (query.clientCompanyId) where.clientCompanyId = query.clientCompanyId
    const devices = (await db.device.findMany({ where, orderBy: { createdAt: 'desc' } })).map(withEffectivePresence)
    const filtered = query.isOnline !== undefined ? devices.filter(d => d.isOnline === (query.isOnline === 'true')) : devices
    return reply.header('cache-control', 'no-store').send(filtered)
  })

  fastify.post(rootPath, {
    preHandler: requireRole('OPERATOR', db),
    schema: {
      operationId: 'enrollDevice', summary: 'Enroll device', description: 'Register a device in the catalog. This does not establish device identity or pairing.', tags: ['devices'],
      security: [{ bearerAuth: [] }],
      body: { type: 'object', required: ['id', 'clientCompanyId', 'hostname', 'osName', 'osVersion', 'publicKeyEd25519'], properties: {
          id: { type: 'string' }, clientCompanyId: { type: 'string' }, clientCompanyName: { type: 'string' },
          hostname: { type: 'string' }, osName: { type: 'string' }, osVersion: { type: 'string' },
          publicKeyEd25519: { type: 'string' }, targetFps: { type: 'number' },
          codec: { type: 'string', enum: [...codecs, ...codecs.map((codec) => codec.toLowerCase())] }, scaleFilter: { type: 'string' },
        } },
      response: { 201: deviceSchema, 400: errorSchema, 401: errorSchema, 403: errorSchema, 409: errorSchema },
    },
  }, async (request, reply) => {
    const account = catalogAccount(request)
    if (!account?.sub || account.role !== 'ADMIN') return reply.status(403).send({ error: 'An authenticated administrator is required', code: 'FORBIDDEN' })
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
    const codecValue = typeof body.codec === 'string' ? body.codec.toUpperCase() : 'H264'
    if (!codecs.some((codec) => codec === codecValue)) return reply.status(400).send({ error: 'Unsupported codec' })
    const codec = codecValue as Codec
    const scaleFilter = typeof body.scaleFilter === 'string' ? body.scaleFilter : 'bilinear'
    const created = await db.device.create({
      data: { id: id.trim(), clientCompanyId, hostname, osName, osVersion, publicKeyEd25519, targetFps, codec, scaleFilter, isOnline: false, lastSeenAt: new Date() },
    })
    return reply.status(201).send(created)
  })

  fastify.get(idPath, {
    preHandler: requireRole('CLIENT_VIEWER', db),
    schema: {
      operationId: 'getDevice', summary: 'Get device', tags: ['devices'],
      security: [{ bearerAuth: [] }],
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      response: { 200: deviceSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema },
    },
  }, async (request, reply) => {
    const { id } = request.params as { id: string }
    const where = catalogScope(request)
    if (!where) return reply.status(403).send({ error: 'An authenticated account is required', code: 'FORBIDDEN' })
    const device = await db.device.findFirst({ where: { ...where, id: id.trim() } })
    if (!device) return reply.status(404).send({ error: `Device ${id} not found` })
    return reply.header('cache-control', 'no-store').send(withEffectivePresence(device))
  })

  fastify.post(heartbeatPath, {
    preHandler: requireRole('OPERATOR', db),
    schema: {
      operationId: 'deviceHeartbeat', summary: 'Record administrative device status', description: 'Marks a catalog device online as an administrator. This is not proof of device presence.', tags: ['devices'],
      security: [{ bearerAuth: [] }],
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      response: { 200: { type: 'object', properties: { acknowledged: { type: 'boolean' }, timestamp: { type: 'string' } } },
        401: errorSchema, 403: errorSchema, 404: errorSchema },
    },
  }, async (request, reply) => {
    const account = catalogAccount(request)
    if (!account?.sub || account.role !== 'ADMIN') return reply.status(403).send({ error: 'An authenticated administrator is required', code: 'FORBIDDEN' })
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
