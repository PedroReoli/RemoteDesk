import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify'
import cors from '@fastify/cors'
import type { PrismaClient } from '@remotedesk/database'
import { deviceRoutes } from './routes/devices.js'
import { sessionRoutes } from './routes/sessions.js'

export interface BuildServerOptions extends FastifyServerOptions {
  prisma?: PrismaClient
}

/**
 * Server factory creating and configuring the Fastify instance
 * with CORS, health checks, route plugins, and standardized error handling.
 */
export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const { prisma, ...fastifyOptions } = options
  const server = Fastify({
    logger: {
      level: process.env.LOG_LEVEL || 'info',
    },
    ...fastifyOptions,
  })

  // Fastify CORS plugin
  server.register(cors, {
    origin: true,
  })

  // Rota de Healthcheck para a VPS e CLI Ops (PROJECT.md)
  server.get('/health', async () => {
    return {
      status: 'ok',
      service: 'domus-remotedesk-api',
      timestamp: new Date().toISOString(),
      version: '0.1.0',
    }
  })

  // Machine Catalog and Session Audit route plugins
  server.register(deviceRoutes, { prisma })
  server.register(sessionRoutes, { prisma })

  // Standardized error handler
  server.setErrorHandler((error, _request, reply) => {
    server.log.error(error)
    const err = error as { statusCode?: number; message?: string }
    const statusCode = err.statusCode || 500
    const message = err.message || 'Internal Server Error'
    return reply.status(statusCode).send({
      error: message,
      statusCode,
    })
  })

  return server
}

const server = buildServer()

export { server }
export default server

// Start server when executed directly (not in test runners)
const isDirectRun =
  !process.env.VITEST &&
  process.env.NODE_ENV !== 'test' &&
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
