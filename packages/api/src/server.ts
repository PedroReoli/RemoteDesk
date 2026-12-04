import Fastify, { LogController, type FastifyInstance, type FastifyServerOptions } from 'fastify'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import swagger from '@fastify/swagger'
import swaggerUi from '@fastify/swagger-ui'
import type { PrismaClient } from '@remotedesk/database'
import { deviceRoutes } from './routes/devices.js'
import { sessionRoutes } from './routes/sessions.js'
import { mcpRoutes } from './routes/mcp.js'
import { adminDiagnosticsRoutes } from './routes/admin-diagnostics.js'
import { registerIdempotencyHooks } from './plugins/idempotency.js'
import jwt from '@fastify/jwt'
import { loginRoutes } from './routes/login.js'
import { deviceGrantRoutes } from './routes/device-grants.js'
import { agentPairingRoutes } from './routes/agent-pairing.js'
import { agentAuthRoutes } from './routes/agent-auth.js'
import { sessionAuthorizationRoutes } from './routes/session-authorization.js'
import { sessionRequestRoutes } from './routes/session-requests.js'
import { operatorIdentityRoutes } from './routes/operator-identity.js'
import { supportRoutes } from './routes/support.js'
import { downloadRoutes } from './routes/download.js'
import { landingRoutes } from './routes/landing.js'
import { createSignalingRelay } from './services/signaling-relay.js'
import { prisma as defaultPrisma } from '@remotedesk/database'
import { isIP } from 'node:net'
import { landingScript } from './routes/landing/assets.js'
import { apiListenHost, corsOrigin, logLevel, readRelayTlsFile, RuntimeConfigError } from './services/runtime-config.js'
import { createGracefulShutdown } from './services/graceful-shutdown.js'
import { requestIdFromHeader } from './services/request-id.js'

export interface BuildServerOptions extends FastifyServerOptions {
  prisma?: PrismaClient
}

export const API_VERSION = '0.1.44'

export function signalingListenHost(value?: string): string {
  const host = value?.trim() || '127.0.0.1'
  if (isIP(host) === 0) throw new RuntimeConfigError('SIGNALING_LISTEN_HOST', 'must be an explicit IP address')
  return host
}

export function listenPort(name: string, value: string | undefined, fallback: number): number {
  const configured = value?.trim()
  if (!configured) return fallback
  if (!/^\d+$/.test(configured)) throw new RuntimeConfigError(name, 'must be an integer between 1 and 65535')
  const port = Number(configured)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new RuntimeConfigError(name, 'must be an integer between 1 and 65535')
  }
  return port
}

export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const { prisma, ...fastifyOptions } = options
  const server = Fastify({
    logger: { level: logLevel(process.env.LOG_LEVEL) },
    genReqId: request => requestIdFromHeader(request.headers['x-request-id']),
    ...fastifyOptions,
    logController: new LogController({ disableRequestLogging: true }),
  })

  server.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id)
    if (request.url.startsWith('/api/v1/')) reply.header('cache-control', 'no-store')
  })

  server.addHook('onResponse', async (request, reply) => {
    request.log.info({
      requestId: request.id,
      method: request.method,
      route: request.routeOptions.url ?? 'unmatched',
      statusCode: reply.statusCode,
      durationMs: reply.elapsedTime,
    }, 'Request completed')
  })

  const desktopOrigin = corsOrigin(process.env.CORS_ORIGIN)
  server.register(cors, {
    origin: desktopOrigin && ((origin, done) => done(null, origin === desktopOrigin)),
    methods: ['GET', 'HEAD', 'POST'],
    allowedHeaders: ['authorization', 'content-type', 'idempotency-key', 'x-api-key', 'x-request-id'],
    credentials: false,
    strictPreflight: true,
  })
  server.register(helmet, {
    enableCSPNonces: true,
    contentSecurityPolicy: process.env.NODE_ENV === 'production' ? {
      directives: {
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        styleSrcAttr: ["'none'"],
      },
    } : false,
    hsts: process.env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
  })
  const jwtSecret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'remotedesk-dev-secret-change-me')
  if (process.env.NODE_ENV === 'production' && (jwtSecret.length < 32 || !jwtSecret.trim())) {
    throw new RuntimeConfigError('JWT_SECRET', 'with at least 32 characters is required in production')
  }
  server.register(jwt, {
    secret: jwtSecret,
    sign: { algorithm: 'HS256' },
    verify: { algorithms: ['HS256'], cache: false },
  })
  registerIdempotencyHooks(server)

  server.get('/assets/landing.js', {
    schema: {
      operationId: 'getLandingScript',
      summary: 'JavaScript local da landing page oficial',
      tags: ['landing'],
    },
  }, async (_request, reply) => {
    return reply
      .type('application/javascript; charset=utf-8')
      .header('cache-control', 'public, max-age=3600')
      .header('x-content-type-options', 'nosniff')
      .send(landingScript)
  })

  server.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'Domus RemoteDesk API',
        version: API_VERSION,
        description: [
          'API de suporte remoto do Domus RemoteDesk. A versão desta publicação acompanha o release. O contrato HTTP de suporte usa o prefixo `/api/v1`.',
          '## Começar',
          'Operadores obtêm um JWT em `POST /api/v1/auth/login`. Hosts se identificam por prova de posse da chave e usam a credencial emitida para a máquina. Use **Authorize** para enviar o JWT exigido pela operação.',
          '## Sessões de suporte',
          'Gerar um convite, resgatá-lo ou registrar uma decisão faz parte da autorização. Tela e entrada dependem também de consentimento local e de um canal nativo autenticado.',
          '## Operação',
          'Consulte `/healthz` para a versão em execução, `/readyz` para a prontidão do banco e `/download/info` para a versão e o SHA-256 do instalador publicado.',
        ].join('\n\n'),
      },
      servers: [{ url: '/', description: 'Origem que serve esta documentação' }],
      tags: [
        { name: 'service', description: 'Disponibilidade, prontidão do banco e versão da API.' },
        { name: 'download', description: 'Metadados, versão, integridade e download do instalador Windows x64.' },
        { name: 'auth', description: 'Login e gerenciamento da identidade criptográfica do operador.' },
        { name: 'support', description: 'Cadastro do host sem conta, convites, vínculos e pedidos de suporte.' },
        { name: 'devices', description: 'Catálogo de dispositivos e registro administrativo de atividade.' },
        { name: 'device access', description: 'Concessões administrativas por dispositivo. A sessão ainda exige consentimento local.' },
        { name: 'agent pairing', description: 'Pareamento de uso único com prova de posse de chave.' },
        { name: 'agent auth', description: 'Autenticação de agentes pareados por desafio de uso único.' },
        { name: 'session authorization', description: 'Verificação das condições para solicitar uma sessão.' },
        { name: 'session requests', description: 'Solicitações, decisões do host e eventos de auditoria.' },
        { name: 'admin diagnostics', description: 'Consulta auditada de diagnósticos, restrita a administradores.' },
        { name: 'sessions', description: 'Rotas antigas de sessão mantidas para compatibilidade e atualmente indisponíveis.' },
        { name: 'mcp', description: 'Rotas antigas da API de suporte, atualmente indisponíveis. O servidor MCP de diagnóstico tem endereço próprio.' },
        { name: 'landing', description: 'Página pública do RemoteDesk.' },
      ],
      components: { securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Use o JWT do operador ou do agente conforme a credencial exigida pela operação.' },
        apiKey: { type: 'apiKey', name: 'x-api-key', in: 'header', description: 'Cabeçalho das operações legadas.' },
      } },
    },
  })
  server.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: { deepLinking: true, filter: true, displayRequestDuration: true, docExpansion: 'list', persistAuthorization: false },
    // Swagger UI injects the static CSS for its SVG logo. Verify this hash when upgrading it.
    transformStaticCSP: (header) => header.replace(
      /(^|;\s*)style-src\s+/,
      "$&'sha256-RL3ie0nH+Lzz2YNqQN83mnU0J1ot4QL7b99vMdIX99w=' ",
    ),
  })

  // Per-IP limit before authentication; bounded per-process storage.
  const buckets = new Map<string, { count: number; reset: number }>()
  server.addHook('onRequest', async (request, reply) => {
    const key = request.ip
    const now = Date.now()
    const windowMs = 60_000
    const limit = 120
    if (buckets.size >= 10000) {
      for (const [entry, bucket] of buckets) if (bucket.reset <= now) buckets.delete(entry)
      if (buckets.size >= 10000 && !buckets.has(key)) return reply.status(503).send({ error: 'Rate limit capacity reached' })
    }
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

  server.register(async (service) => {
    service.get('/', {
      schema: {
        operationId: 'redirectToLanding',
        summary: 'Redireciona para a página do RemoteDesk',
        tags: ['landing'],
        response: { 302: { description: 'Redirecionamento para /site', type: 'null' } },
      },
    }, async (_request, reply) => reply.redirect('/site'))
    const healthResponse = { type: 'object', properties: { status: { type: 'string' }, service: { type: 'string' }, timestamp: { type: 'string' }, version: { type: 'string' } } }
  service.get('/healthz', { schema: { operationId: 'healthz', summary: 'Liveness check', tags: ['service'], response: { 200: healthResponse } } }, async () => ({ status: 'ok', service: 'domus-remotedesk-api', timestamp: new Date().toISOString(), version: API_VERSION }))
  service.get('/readyz', { schema: { operationId: 'readyz', summary: 'Readiness check', description: 'Checks connectivity to the configured database.', tags: ['service'], response: { 200: { type: 'object', properties: { status: { type: 'string' } } }, 503: { type: 'object', properties: { status: { type: 'string' } } } } } }, async (request, reply) => {
    try {
      await (prisma ?? defaultPrisma).$queryRaw`SELECT 1`
      return { status: 'ready' }
    } catch {
      return reply.status(503).send({ status: 'not-ready' })
    }
  })
  service.get('/health', { schema: { operationId: 'health', summary: 'Liveness check (alias)', tags: ['service'], response: { 200: healthResponse } } }, async () => ({ status: 'ok', service: 'domus-remotedesk-api', timestamp: new Date().toISOString(), version: API_VERSION }))
  service.get('/openapi.json', { schema: { operationId: 'getOpenapi', summary: 'Get OpenAPI document', tags: ['service'] } }, async () => server.swagger())
  })

  server.register(deviceRoutes, { prisma, prefix: '/api/v1/devices' })
  server.register(loginRoutes, { prisma, prefix: '/api/v1/auth' })
  server.register(supportRoutes, { prisma, prefix: '/api/v1/support' })
  server.register(operatorIdentityRoutes, { prisma, prefix: '/api/v1/operator-identity' })
  server.register(deviceGrantRoutes, { prisma, prefix: '/api/v1/device-access' })
  server.register(agentPairingRoutes, { prisma, prefix: '/api/v1/agent-pairing' })
  server.register(agentAuthRoutes, { prisma, prefix: '/api/v1/agent-auth' })
  server.register(sessionAuthorizationRoutes, { prisma, prefix: '/api/v1/session-authorization' })
  server.register(sessionRequestRoutes, { prisma, prefix: '/api/v1/session-requests' })
  server.register(sessionRoutes, { prisma, prefix: '/api/v1/sessions' })
  server.register(mcpRoutes, { prisma, prefix: '/api/v1/mcp' })
  server.register(adminDiagnosticsRoutes, { prisma, prefix: '/api/v1/admin/diagnostics' })
  server.register(downloadRoutes)
  server.register(landingRoutes)

  server.setErrorHandler((error, request, reply) => {
    const err = error as { statusCode?: number; message?: string; code?: string; validation?: Array<{ keyword?: string; params?: { missingProperty?: string }; message?: string }> }
    const statusCode = typeof err.statusCode === 'number' && Number.isInteger(err.statusCode) &&
      err.statusCode >= 400 && err.statusCode <= 599 ? err.statusCode : 500
    if (statusCode >= 500) {
      request.log.error({ requestId: request.id, statusCode, route: request.routeOptions.url }, 'Request failed')
      return reply.status(statusCode).send({
        type: `https://remotedesk/errors/${statusCode}`,
        title: statusCode === 503 ? 'Service Unavailable' : 'Internal Server Error',
        status: statusCode,
        code: statusCode === 503 ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_ERROR',
        requestId: request.id,
      })
    }
    // Contrato de erro de validação (400): o Ajv valida o schema ANTES dos preHandlers
    // (validação-before-auth — payload inválido sem credencial retorna 400, não 401).
    // Normaliza o formato padrão do Fastify para o contrato { error, code } usado pelos
    // handlers manuais, mantendo as mensagens canônicas esperadas pelos testes Tier-2.
    if (statusCode === 400 && err.code === 'FST_ERR_VALIDATION' && Array.isArray(err.validation)) {
      const missing = err.validation
        .filter((v) => v.keyword === 'required' && v.params?.missingProperty)
        .map((v) => String(v.params?.missingProperty))
      const url = request.url.split('?')[0]
      let errorMessage = err.message || 'Request validation failed'
      if (request.method === 'POST' && url === '/api/v1/devices' && missing.length > 0) {
        errorMessage = 'Missing required fields: id, clientCompanyId, hostname, osName, osVersion, publicKeyEd25519'
      } else if (request.method === 'POST' && url === '/api/v1/sessions' && missing.length > 0) {
        errorMessage = 'Missing required session parameters: deviceId, ipOrigin, ipTarget'
      } else if (request.method === 'POST' && url === '/api/v1/sessions/audit' && missing.length > 0) {
        errorMessage = 'Missing required audit event parameters'
      } else if (missing.length > 0) {
        errorMessage = `Missing required properties: ${missing.join(', ')}`
      }
      return reply.status(400).send({
        error: errorMessage,
        code: 'FST_ERR_VALIDATION',
        message: err.message,
        requestId: request.id,
      })
    }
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
    let relay: ReturnType<typeof createSignalingRelay> | undefined
    let stage = 'http-configuration'
    try {
      const port = listenPort('PORT', process.env.PORT, 3001)
      const host = apiListenHost(process.env.API_HOST)
      if (process.env.SIGNALING_RELAY_ENABLED === 'true') {
        stage = 'relay-tls'
        const cert = readRelayTlsFile('SIGNALING_TLS_CERT_PATH', process.env.SIGNALING_TLS_CERT_PATH)
        const key = readRelayTlsFile('SIGNALING_TLS_KEY_PATH', process.env.SIGNALING_TLS_KEY_PATH)
        relay = createSignalingRelay({ db: defaultPrisma, verifyToken: token => server.jwt.verify<Record<string, unknown>>(token),
          tls: { cert, key },
          onOperationalEvent: event => {
            const data = { component: 'signaling-relay', ...event }
            if (event.type.startsWith('connection_')) server.log.debug(data, 'Signaling relay connection changed')
            else server.log.info(data, 'Signaling relay room changed')
          } })
      }
      server.addHook('onClose', async () => {
        await relay?.closeRelay()
        await defaultPrisma.$disconnect()
      })
      stage = 'http-plugins'
      await server.ready()
      if (relay) {
        stage = 'relay-listen'
        const activeRelay = relay
        const relayHost = signalingListenHost(process.env.SIGNALING_LISTEN_HOST)
        const relayPort = listenPort('SIGNALING_PORT', process.env.SIGNALING_PORT, 3002)
        await new Promise<void>((resolve, reject) => { activeRelay.once('error', reject); activeRelay.listen(relayPort, relayHost, () => { activeRelay.off('error', reject); resolve() }) })
        server.log.info({ component: 'signaling-relay', host: relayHost, port: relayPort }, 'Signaling relay listening')
      }
      stage = 'http-listen'
      await server.listen({ port, host })
      const shutdown = createGracefulShutdown({ close: () => server.close(), log: server.log })
      process.once('SIGTERM', () => { void shutdown('SIGTERM') })
      process.once('SIGINT', () => { void shutdown('SIGINT') })
    } catch (err) {
      server.log.error({ stage, ...(err instanceof RuntimeConfigError ? { setting: err.setting } : {}) }, 'API startup failed')
      try { await server.close() } catch {}
      process.exit(1)
    }
  }
  start()
}
