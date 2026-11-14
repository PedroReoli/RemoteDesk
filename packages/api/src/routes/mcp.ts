import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { remoteAccessUnavailable } from '../plugins/remoteAccessUnavailable.js'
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
    preHandler: [requireRole('OPERATOR', db), remoteAccessUnavailable],
    schema: {
      operationId: 'enqueueMcpCommand', summary: 'Submit MCP command', description: 'Unavailable: returns 503.',
      tags: ['mcp'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object', required: ['deviceId', 'command'], properties: {
        deviceId: { type: 'string' }, command: { type: 'string' },
        args: { type: 'object', additionalProperties: true },
      } },
      response: { 200: { type: 'object', additionalProperties: true }, 400: errorSchema, 401: errorSchema, 403: errorSchema, 503: errorSchema },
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
    preHandler: [requireRole('CLIENT_VIEWER', db), remoteAccessUnavailable],
    schema: {
      operationId: 'getMcpState', summary: 'Get MCP state', description: 'Unavailable: returns 503.', tags: ['mcp'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      querystring: { type: 'object', required: ['deviceId'], properties: { deviceId: { type: 'string' } } },
      response: { 200: { type: 'object', additionalProperties: true }, 400: errorSchema, 401: errorSchema, 403: errorSchema, 503: errorSchema },
    },
  }, async (request, reply) => {
    const q = request.query as { deviceId?: string }
    if (!q.deviceId) return reply.status(400).send({ error: 'deviceId is required' })
    const s = state.get(`state:${q.deviceId}`) ?? { deviceId: q.deviceId, state: {}, updatedAt: new Date().toISOString() }
    audit(db, request as never, 'state', q.deviceId, q)
    return reply.status(200).send({ deviceId: q.deviceId, state: s.state as Record<string, unknown>, updatedAt: s.updatedAt })
  })

  fastify.post('/screenshot', {
    preHandler: [requireRole('OPERATOR', db), remoteAccessUnavailable],
    schema: {
      operationId: 'requestMcpScreenshot', summary: 'Request a screenshot', description: 'Unavailable: returns 503.', tags: ['mcp'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object', required: ['deviceId'], properties: { deviceId: { type: 'string' } } },
      response: { 200: { type: 'object', additionalProperties: true }, 400: errorSchema, 401: errorSchema, 403: errorSchema, 503: errorSchema },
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
