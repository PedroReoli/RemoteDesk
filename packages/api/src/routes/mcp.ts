import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { errorSchema } from '../schemas/common.js'

export interface McpRoutesOptions { prisma?: PrismaClient }

function audit(prisma: PrismaClient | undefined, req: { ip?: string; headers: Record<string, unknown>; id: string }, action: string, target: string | undefined, payload: unknown, status = 'ok') {
  try {
    const p = (prisma as unknown as { aiAction?: { create: (a: unknown) => Promise<unknown> } } | undefined)?.aiAction
    if (!p) return
    void p.create({ data: {
      actor: 'api', action: `mcp:${action}`, target: target ?? null,
      payload: { payload: payload ?? null, ip: req.ip ?? null, ua: String(req.headers['user-agent'] ?? ''), requestId: req.id },
      ip: req.ip ?? null, userAgent: String(req.headers['user-agent'] ?? ''), status,
    } })
  } catch { /* best-effort */ }
}

export const mcpRoutes: FastifyPluginAsync<McpRoutesOptions> = async (fastify, opts) => {
  const db = opts.prisma ?? defaultPrisma
  const state = new Map<string, { deviceId: string; state: unknown; updatedAt: string }>()

  fastify.post('/commands', {
    preHandler: requireRole('OPERATOR'),
    schema: {
      description: 'Enqueue an MCP command for a device',
      tags: ['mcp'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object', required: ['deviceId', 'command'], properties: {
        deviceId: { type: 'string' }, command: { type: 'string' },
        args: { type: 'object', additionalProperties: true },
      } },
      response: { 200: { type: 'object', properties: {
        accepted: { type: 'boolean' }, commandId: { type: 'string' }, deviceId: { type: 'string' },
      } }, 400: errorSchema, 401: errorSchema, 403: errorSchema },
    },
  }, async (request, reply) => {
    const body = (request.body ?? {}) as { deviceId?: string; command?: string; args?: unknown }
    if (!body.deviceId || !body.command) return reply.status(400).send({ error: 'deviceId and command are required' })
    const commandId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    state.set(`cmd:${commandId}`, { deviceId: body.deviceId, state: { command: body.command, args: body.args ?? {} }, updatedAt: new Date().toISOString() })
    audit(db, request as never, 'command', body.deviceId, { commandId, ...body })
    return reply.status(200).send({ accepted: true, commandId, deviceId: body.deviceId })
  })

  fastify.get('/state', {
    preHandler: requireRole('CLIENT_VIEWER'),
    schema: {
      description: 'Current MCP state for a device', tags: ['mcp'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      querystring: { type: 'object', required: ['deviceId'], properties: { deviceId: { type: 'string' } } },
      response: { 200: { type: 'object', properties: {
        deviceId: { type: 'string' }, state: { type: 'object', additionalProperties: true }, updatedAt: { type: 'string' },
      } }, 400: errorSchema, 401: errorSchema, 403: errorSchema },
    },
  }, async (request, reply) => {
    const q = request.query as { deviceId?: string }
    if (!q.deviceId) return reply.status(400).send({ error: 'deviceId is required' })
    const s = state.get(`state:${q.deviceId}`) ?? { deviceId: q.deviceId, state: {}, updatedAt: new Date().toISOString() }
    audit(db, request as never, 'state', q.deviceId, q)
    return reply.status(200).send({ deviceId: q.deviceId, state: s.state as Record<string, unknown>, updatedAt: s.updatedAt })
  })

  fastify.post('/screenshot', {
    preHandler: requireRole('OPERATOR'),
    schema: {
      description: 'Request a screenshot from a device', tags: ['mcp'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object', required: ['deviceId'], properties: { deviceId: { type: 'string' } } },
      response: { 200: { type: 'object', properties: {
        deviceId: { type: 'string' }, imageBase64: { type: 'string' }, real: { type: 'boolean' }, capturedAt: { type: 'string' },
      } }, 400: errorSchema, 401: errorSchema, 403: errorSchema },
    },
  }, async (request, reply) => {
    const body = (request.body ?? {}) as { deviceId?: string }
    if (!body.deviceId) return reply.status(400).send({ error: 'deviceId is required' })
    audit(db, request as never, 'screenshot', body.deviceId, body)
    // Honest placeholder: no real capture pipeline in API; flagged as not real
    return reply.status(200).send({ deviceId: body.deviceId, imageBase64: '', real: false, capturedAt: new Date().toISOString() })
  })
}

export default mcpRoutes
