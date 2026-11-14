import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { requireRole } from '../plugins/auth.js'
import { remoteAccessUnavailable } from '../plugins/remoteAccessUnavailable.js'
import { errorSchema } from '../schemas/common.js'

export interface McpRoutesOptions { prisma?: PrismaClient }

export const mcpRoutes: FastifyPluginAsync<McpRoutesOptions> = async (fastify, opts) => {
  const db = opts.prisma ?? defaultPrisma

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
      response: { 400: errorSchema, 401: errorSchema, 403: errorSchema, 503: errorSchema },
    },
  }, remoteAccessUnavailable)

  fastify.get('/state', {
    preHandler: [requireRole('CLIENT_VIEWER', db), remoteAccessUnavailable],
    schema: {
      operationId: 'getMcpState', summary: 'Get MCP state', description: 'Unavailable: returns 503.', tags: ['mcp'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      querystring: { type: 'object', required: ['deviceId'], properties: { deviceId: { type: 'string' } } },
      response: { 400: errorSchema, 401: errorSchema, 403: errorSchema, 503: errorSchema },
    },
  }, remoteAccessUnavailable)

  fastify.post('/screenshot', {
    preHandler: [requireRole('OPERATOR', db), remoteAccessUnavailable],
    schema: {
      operationId: 'requestMcpScreenshot', summary: 'Request a screenshot', description: 'Unavailable: returns 503.', tags: ['mcp'],
      security: [{ bearerAuth: [] }, { apiKey: [] }],
      body: { type: 'object', required: ['deviceId'], properties: { deviceId: { type: 'string' } } },
      response: { 400: errorSchema, 401: errorSchema, 403: errorSchema, 503: errorSchema },
    },
  }, remoteAccessUnavailable)
}

export default mcpRoutes
