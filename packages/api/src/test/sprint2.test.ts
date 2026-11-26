import { afterEach, describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildServer } from '../server.js'
import { createMockPrisma } from './mockPrisma.js'

import { accountHeaders } from './authFixture.js'

describe('Sprint 2 gaps — RBAC, idempotency, docs, MCP, security', () => {
  let app: FastifyInstance
  let OP: Awaited<ReturnType<typeof accountHeaders>>
  let VIEWER: Awaited<ReturnType<typeof accountHeaders>>
  beforeEach(async () => {
    const prisma = createMockPrisma()
    app = buildServer({ prisma, logger: false })
    await app.ready()
    OP = await accountHeaders(app, prisma, 'OPERATOR')
    VIEWER = await accountHeaders(app, prisma, 'CLIENT_VIEWER')
  })
  afterEach(async () => { await app.close() })

  it('401 sem credencial; viewer pode ler o seu catálogo, mas não escrever', async () => {
    const noAuth = await app.inject({ method: 'GET', url: '/api/v1/devices' })
    expect(noAuth.statusCode).toBe(401)
    const forbidden = await app.inject({
      method: 'POST', url: '/api/v1/devices', headers: VIEWER,
      payload: { id: '111222333', clientCompanyId: 'c1', hostname: 'H', osName: 'W', osVersion: '1', publicKeyEd25519: 'k' },
    })
    expect(forbidden.statusCode).toBe(403)
    const ok = await app.inject({ method: 'GET', url: '/api/v1/devices', headers: VIEWER })
    expect(ok.statusCode).toBe(200)
    expect(ok.json()).toEqual([])
  })

  it('idempotencia protegida é bloqueada até o replay ser autorizado', async () => {
    const payload = { id: '444555666', clientCompanyId: 'c1', hostname: 'H', osName: 'W', osVersion: '1', publicKeyEd25519: 'k' }
    const h = { ...OP, 'idempotency-key': 'idem-1' }
    const r1 = await app.inject({ method: 'POST', url: '/api/v1/devices', headers: h, payload })
    expect(r1.statusCode).toBe(503)
    const r2 = await app.inject({ method: 'POST', url: '/api/v1/devices', headers: h, payload })
    expect(r2.statusCode).toBe(503)
    const r3 = await app.inject({ method: 'POST', url: '/api/v1/devices', headers: h, payload: { ...payload, hostname: 'OTHER' } })
    expect(r3.statusCode).toBe(503)
  })

  it('/docs e /openapi.json expostos', async () => {
    const docs = await app.inject({ method: 'GET', url: '/docs' })
    expect([200, 302]).toContain(docs.statusCode)
    const spec = await app.inject({ method: 'GET', url: '/openapi.json' })
    expect(spec.statusCode).toBe(200)
    const json = JSON.parse(spec.body)
    expect(Object.keys(json.paths || {}).some((p) => p.includes('/devices'))).toBe(true)
  })

  it('MCP: 401 sem auth; 503 mesmo com OPERATOR', async () => {
    const noAuth = await app.inject({ method: 'POST', url: '/api/v1/mcp/commands', payload: { deviceId: 'd1', command: 'exec' } })
    expect(noAuth.statusCode).toBe(401)
    const cmd = await app.inject({ method: 'POST', url: '/api/v1/mcp/commands', headers: OP, payload: { deviceId: 'd1', command: 'exec' } })
    expect(cmd.statusCode).toBe(503)
    const state = await app.inject({ method: 'GET', url: '/api/v1/mcp/state?deviceId=d1', headers: OP })
    expect(state.statusCode).toBe(503)
    const shot = await app.inject({ method: 'POST', url: '/api/v1/mcp/screenshot', headers: OP, payload: { deviceId: 'd1' } })
    expect(shot.statusCode).toBe(503)
  })

  it('security headers presentes (helmet)', async () => {
    const r = await app.inject({ method: 'GET', url: '/healthz' })
    expect(r.headers['x-content-type-options']).toBe('nosniff')
    expect(r.headers['x-frame-options']).toBeDefined()
  })
})
