import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import swagger from '@fastify/swagger'
import swaggerUi from '@fastify/swagger-ui'
import type { PrismaClient } from '@remotedesk/database'
import { deviceRoutes } from './routes/devices.js'
import { sessionRoutes } from './routes/sessions.js'
import { mcpRoutes } from './routes/mcp.js'
import { registerIdempotencyHooks } from './plugins/idempotency.js'
import { authPlugin } from './plugins/auth.js'

export interface BuildServerOptions extends FastifyServerOptions {
  prisma?: PrismaClient
}

export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const { prisma, ...fastifyOptions } = options
  const server = Fastify({
    logger: { level: process.env.LOG_LEVEL || 'info' },
    ...fastifyOptions,
  })

  server.addHook('onRequest', async (request, reply) => {
    const id = (request.headers['x-request-id'] as string) || request.id
    request.headers['x-request-id'] = id
    reply.header('x-request-id', id)
  })

  server.register(cors, { origin: process.env.CORS_ORIGIN || false, credentials: true })
  server.register(helmet, {
    contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false,
    hsts: process.env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
  })
  server.register(authPlugin)
  registerIdempotencyHooks(server, prisma)

  server.register(swagger, {
    openapi: {
      openapi: '3.0.0',
      info: { title: 'Domus RemoteDesk API', version: '0.1.0', description: 'Sprint 2 — devices, sessions, MCP-bridge' },
      servers: [{ url: '/api/v1' }],
      components: { securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        apiKey: { type: 'apiKey', name: 'x-api-key', in: 'header' },
      } },
    },
  })
  server.register(swaggerUi, { routePrefix: '/docs' })

  // Rate limiting (in-memory, simple; per-key override for MCP)
  const buckets = new Map<string, { count: number; reset: number }>()
  server.addHook('onRequest', async (request, reply) => {
    const apiKey = request.headers['x-api-key'] as string | undefined
    const key = apiKey ? `key:${apiKey}` : request.ip
    const now = Date.now()
    const windowMs = 60_000
    const limit = 120
    let b = buckets.get(key)
    if (!b || b.reset < now) { b = { count: 0, reset: now + windowMs }; buckets.set(key, b) }
    b.count++
    if (b.count > limit) {
      return reply.status(429).send({
        type: 'https://remotedesk/errors/rate-limited',
        title: 'Too Many Requests', status: 429, code: 'RATE_LIMITED', requestId: request.id,
      })
    }
  })

  server.get('/healthz', async () => ({ status: 'ok', service: 'domus-remotedesk-api', timestamp: new Date().toISOString(), version: '0.1.0' }))
  server.get('/readyz', async (request, reply) => {
    try {
      if (prisma) await prisma.$queryRaw`SELECT 1`
      return { status: 'ready' }
    } catch {
      return reply.status(503).send({ status: 'not-ready' })
    }
  })
  server.get('/health', async () => ({ status: 'ok', service: 'domus-remotedesk-api', timestamp: new Date().toISOString(), version: '0.1.0' }))
  server.get('/openapi.json', async () => server.swagger())

  server.register(deviceRoutes, { prisma, prefix: '/api/v1/devices' })
  server.register(sessionRoutes, { prisma, prefix: '/api/v1/sessions' })
  server.register(mcpRoutes, { prisma, prefix: '/api/v1/mcp' })

  server.setErrorHandler((error, request, reply) => {
    server.log.error(error)
    const err = error as { statusCode?: number; message?: string; code?: string }
    const statusCode = err.statusCode || 500
    const message = err.message || 'Internal Server Error'
    return reply.status(statusCode).send({
      type: `https://remotedesk/errors/${statusCode}`,
      title: message, status: statusCode, code: err.code || 'INTERNAL_ERROR', requestId: request.id,
    })
  })

  return server
}

const server = buildServer()
export { server }
export default server

const isDirectRun =
  !process.env.VITEST && process.env.NODE_ENV !== 'test' &&
  Boolean(process.argv[1] && (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js')))
if (isDirectRun) {
  const start = async () => {
    try {
      const port = Number(process.env.PORT) || 3001
      await server.listen({ port, host: '0.0.0.0' })
      console.log(`🚀 Domus RemoteDesk API rodando na porta ${port}`)
    } catch (err) {
      server.log.error(err)
      process.exit(1)
    }
  }
  start()
}
