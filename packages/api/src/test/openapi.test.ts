import { expect, it, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { API_VERSION, buildServer, listenPort, signalingListenHost } from '../server.js'
import { createMockPrisma } from './mockPrisma.js'
import { apiListenHost, corsOrigin, logLevel } from '../services/runtime-config.js'

it('validates operational API configuration without permissive fallbacks', () => {
  expect(apiListenHost()).toBe('127.0.0.1')
  expect(apiListenHost(' 0.0.0.0 ')).toBe('0.0.0.0')
  expect(() => apiListenHost('localhost')).toThrow('explicit IP address')
  expect(logLevel()).toBe('info')
  expect(logLevel(' WARN ')).toBe('warn')
  expect(() => logLevel('verbose')).toThrow('LOG_LEVEL')
  expect(corsOrigin()).toBe(false)
  expect(corsOrigin('https://support.example.com')).toBe('https://support.example.com')
  expect(corsOrigin('http://tauri.localhost')).toBe('http://tauri.localhost')
  expect(corsOrigin('http://localhost:1420')).toBe('http://localhost:1420')
  expect(corsOrigin('http://127.0.0.1:1420')).toBe('http://127.0.0.1:1420')
  expect(corsOrigin('http://[::1]:1420')).toBe('http://[::1]:1420')
  for (const origin of [
    '*', 'https://*.example.com', 'null', 'http://example.com', 'http://tauri.localhost.example.com',
    'https://example.com/path', 'https://example.com?query=1', 'https://example.com#hash',
    'https://user@example.com', 'http://localhost:65536', 'https://example.com,https://other.example.com',
  ]) {
    expect(() => corsOrigin(origin)).toThrow('CORS_ORIGIN')
  }
})

it('allows the configured desktop origin without enabling browser credentials', async () => {
  vi.stubEnv('CORS_ORIGIN', 'http://tauri.localhost')
  const app = buildServer({ prisma: createMockPrisma(), logger: false })
  try {
    const response = await app.inject({
      method: 'OPTIONS', url: '/api/v1/session-requests/',
      headers: {
        origin: 'http://tauri.localhost',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type,idempotency-key,x-unlisted',
      },
    })
    expect(response.statusCode).toBe(204)
    expect(response.headers['access-control-allow-origin']).toBe('http://tauri.localhost')
    expect(response.headers['access-control-allow-credentials']).toBeUndefined()
    expect(response.headers['access-control-allow-methods']).toBe('GET, HEAD, POST')
    expect(String(response.headers['access-control-allow-headers']).split(',').map(header => header.trim())).toEqual([
      'authorization', 'content-type', 'idempotency-key', 'x-api-key', 'x-request-id',
    ])
    expect(response.headers.vary).toContain('Origin')
    const allowed = await app.inject({ url: '/healthz', headers: { origin: 'http://tauri.localhost' } })
    expect(allowed.statusCode).toBe(200)
    expect(allowed.headers['access-control-allow-origin']).toBe('http://tauri.localhost')
    expect(allowed.headers.vary).toContain('Origin')
    for (const origin of ['http://tauri.localhost:1420', 'https://tauri.localhost', 'http://localhost:1420', 'https://unlisted.example.invalid', 'null']) {
      const headers = { origin, 'access-control-request-method': 'GET' }
      const preflight = await app.inject({ method: 'OPTIONS', url: '/healthz', headers })
      expect(preflight.headers['access-control-allow-origin']).toBeUndefined()
      expect(preflight.headers['access-control-allow-credentials']).toBeUndefined()
      const actual = await app.inject({ url: '/healthz', headers: { origin } })
      expect(actual.statusCode).toBe(200)
      expect(actual.headers['access-control-allow-origin']).toBeUndefined()
      expect(actual.headers.vary).toContain('Origin')
    }
    const publicResponse = await app.inject({ url: '/healthz' })
    expect(publicResponse.statusCode).toBe(200)
    expect(publicResponse.headers['access-control-allow-origin']).toBeUndefined()
  } finally {
    await app.close()
    vi.unstubAllEnvs()
  }
})

it('does not authorize a browser origin when CORS is unconfigured', async () => {
  vi.stubEnv('CORS_ORIGIN', undefined)
  const app = buildServer({ prisma: createMockPrisma(), logger: false })
  try {
    const response = await app.inject({ url: '/healthz', headers: { origin: 'http://tauri.localhost' } })
    expect(response.statusCode).toBe(200)
    expect(response.headers['access-control-allow-origin']).toBeUndefined()
  } finally {
    await app.close()
    vi.unstubAllEnvs()
  }
})

it('keeps a directly started signaling relay on loopback unless an IP is explicit', () => {
  expect(signalingListenHost()).toBe('127.0.0.1')
  expect(signalingListenHost(' 127.0.0.1 ')).toBe('127.0.0.1')
  expect(signalingListenHost('0.0.0.0')).toBe('0.0.0.0')
  expect(() => signalingListenHost('localhost')).toThrow('explicit IP address')
})

it('rejects malformed or out-of-range API and relay ports instead of using defaults', () => {
  expect(listenPort('PORT', undefined, 3001)).toBe(3001)
  expect(listenPort('SIGNALING_PORT', ' 3002 ', 1)).toBe(3002)
  for (const value of ['0', '65536', '-1', '1.5', 'abc']) {
    expect(() => listenPort('SIGNALING_PORT', value, 3002)).toThrow('between 1 and 65535')
  }
})

it('pins JWT verification to uncached HS256 and rejects weak production secrets', async () => {
  const previousEnvironment = process.env.NODE_ENV
  const previousSecret = process.env.JWT_SECRET
  try {
    process.env.NODE_ENV = 'production'
    process.env.JWT_SECRET = 'too-short'
    expect(() => buildServer({ prisma: createMockPrisma(), logger: false })).toThrow('at least 32 characters')

    process.env.JWT_SECRET = 'production-test-secret-with-32-characters'
    const app = buildServer({ prisma: createMockPrisma(), logger: false })
    try {
      await app.ready()
      expect(app.jwt.options.sign.algorithm).toBe('HS256')
      expect(app.jwt.options.verify.algorithms).toEqual(['HS256'])
      expect(app.jwt.options.verify.cache).toBe(false)
      const header = Buffer.from(JSON.stringify({ alg: 'HS384', typ: 'JWT' })).toString('base64url')
      const payload = Buffer.from(JSON.stringify({ sub: 'test', exp: Math.floor(Date.now() / 1000) + 60 })).toString('base64url')
      const unsigned = `${header}.${payload}`
      const signature = createHmac('sha384', process.env.JWT_SECRET!).update(unsigned).digest('base64url')
      const wrongAlgorithm = `${unsigned}.${signature}`
      expect(() => app.jwt.verify(wrongAlgorithm)).toThrow()
    } finally {
      await app.close()
    }
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousEnvironment
    if (previousSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previousSecret
  }
})

it('documents the API paths against the correct server base', async () => {
  const app = buildServer({ prisma: createMockPrisma(), logger: false })
  try {
    const response = await app.inject({ method: 'GET', url: '/openapi.json' })
    expect(response.statusCode).toBe(200)
    const spec = response.json()
    const landing = await app.inject({ method: 'GET', url: '/' })
    expect(landing.statusCode).toBe(302)
    expect(landing.headers.location).toBe('/site')
    expect(spec.info.version).toBe(API_VERSION)
    expect(spec.info.description).toContain('/api/v1')
    const operationIds = Object.values(spec.paths as Record<string, Record<string, { operationId?: string }>>)
      .flatMap(path => Object.values(path).map(operation => operation.operationId))
    expect(operationIds).not.toContain(undefined)
    expect(new Set(operationIds).size).toBe(operationIds.length)
    expect(spec.tags.map((tag: { name: string }) => tag.name)).toEqual(expect.arrayContaining(['download', 'support', 'admin diagnostics']))
    expect(spec.paths['/download'].get.responses['200'].content['application/vnd.microsoft.portable-executable'].schema.format).toBe('binary')
    expect(spec.paths['/api/v1/support/redeem'].post.responses['201'].content['application/json'].schema.required)
      .toEqual(expect.arrayContaining(['request', 'hostPublicKey', 'hostname', 'mode']))
    expect(spec.servers[0].url).toBe('/')
    expect(spec.paths['/api/v1/devices/'].get.security).toEqual([{ bearerAuth: [] }])
    expect(spec.paths['/api/v1/mcp/commands'].post).toBeDefined()
    expect(spec.paths['/api/v1/mcp/commands'].post.responses['503']).toBeDefined()
    expect(spec.paths['/api/v1/sessions/'].post.responses['503']).toBeDefined()
    expect(spec.paths['/api/v1/mcp/commands'].post.responses['200']).toBeUndefined()
    expect(spec.paths['/api/v1/sessions/'].post.responses['201']).toBeUndefined()
    expect(spec.paths['/api/v1/auth/login'].post.operationId).toBe('login')
    expect(spec.paths['/api/v1/device-access/grant'].post.security).toEqual([{ bearerAuth: [] }])
    expect(spec.paths['/api/v1/agent-pairing/invitations'].post.security).toEqual([{ bearerAuth: [] }])
    expect(spec.paths['/api/v1/agent-pairing/accept'].post.operationId).toBe('acceptAgentPairing')
    expect(spec.paths['/api/v1/agent-auth/challenge'].post.operationId).toBe('createAgentChallenge')
    expect(spec.paths['/api/v1/agent-auth/challenge'].post.requestBody.content['application/json'].schema.required).toEqual(expect.arrayContaining(['deviceId', 'timestamp', 'clientNonce', 'signature']))
    expect(spec.paths['/api/v1/session-authorization/check'].post.operationId).toBe('checkSessionAuthorization')
    expect(spec.paths['/api/v1/agent-auth/me'].get.security).toEqual([{ bearerAuth: [] }])
    expect(spec.paths['/api/v1/session-requests/'].post.operationId).toBe('createSessionRequest')
    expect(spec.paths['/api/v1/session-requests/'].post.parameters).toEqual(expect.arrayContaining([expect.objectContaining({ in: 'header', name: 'idempotency-key' })]))
    expect(spec.paths['/api/v1/session-requests/mine/{id}/audit'].get.operationId).toBe('getOwnSessionRequestAudit')
    expect(spec.paths['/api/v1/session-requests/{id}/native-events'].post.operationId).toBe('recordNativeSessionEvent')
    expect(spec.paths['/api/v1/session-requests/{id}/native-events'].post.responses['200'].content['application/json'].schema.properties.resolution.enum).toEqual(['STARTED', 'STOPPED', 'NOT_STARTED'])
    expect(spec.paths['/api/v1/session-requests/{id}/decision'].post.operationId).toBe('decideSessionRequest')
    for (const [path, method] of [
      ['/healthz', 'get'], ['/health', 'get'], ['/readyz', 'get'], ['/openapi.json', 'get'],
      ['/api/v1/devices/', 'get'], ['/api/v1/devices/', 'post'], ['/api/v1/devices/{id}', 'get'],
      ['/api/v1/devices/{id}/heartbeat', 'post'], ['/api/v1/sessions/', 'post'],
      ['/api/v1/sessions/audit', 'post'], ['/api/v1/sessions/{id}/end', 'patch'],
      ['/api/v1/sessions/{id}/audit', 'get'], ['/api/v1/mcp/commands', 'post'],
      ['/api/v1/mcp/state', 'get'], ['/api/v1/mcp/screenshot', 'post'],
    ]) {
      expect(spec.paths[path]?.[method]?.operationId, `${method} ${path}`).toBeTruthy()
    }
  } finally {
    await app.close()
  }
})

it('validates Prisma enums and accepts the existing lowercase codec', async () => {
  const prisma = createMockPrisma()
  await prisma.user.upsert({
    where: { id: 'schema-admin' }, update: {},
    create: { id: 'schema-admin', email: 'schema@example.invalid', name: 'Schema Admin', role: 'ADMIN', passwordHash: 'test-only' },
  })
  const app = buildServer({ prisma, logger: false })
  await app.ready()
  const headers = { authorization: 'Bearer ' + app.jwt.sign({ sub: 'schema-admin' }, { expiresIn: '15m' }) }
  const device = { id: '123456789', clientCompanyId: 'c1', hostname: 'host', osName: 'Windows', osVersion: '11', publicKeyEd25519: 'key' }
  try {
    const invalidCodec = await app.inject({ method: 'POST', url: '/api/v1/devices', headers, payload: { ...device, codec: 'invalid' } })
    expect(invalidCodec.statusCode).toBe(400)
    const created = await app.inject({ method: 'POST', url: '/api/v1/devices', headers, payload: { ...device, codec: 'h264' } })
    expect(created.statusCode).toBe(201)
    expect(created.json().codec).toBe('H264')
    const invalidEvent = await app.inject({ method: 'POST', url: '/api/v1/sessions/audit', headers, payload: {
      sessionId: 's', deviceId: device.id, operatorId: 'op', eventType: 'INVALID', ipOrigin: '1', ipTarget: '2',
    } })
    expect(invalidEvent.statusCode).toBe(400)
  } finally {
    await app.close()
  }
})
