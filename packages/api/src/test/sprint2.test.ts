import { describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildServer } from '../server.js'
import { createMockPrisma } from './mockPrisma.js'

const OP = { 'x-test-role': 'OPERATOR' }
const VIEWER = { 'x-test-role': 'CLIENT_VIEWER' }

describe('Sprint 2 gaps — RBAC, idempotency, docs, MCP, security', () => {
  let app: FastifyInstance
  beforeEach(async () => {
    app = buildServer({ prisma: createMockPrisma(), logger: false })
    await app.ready()
  })

  it('401 sem credencial; 403 viewer em escrita; 200 viewer em leitura', async () => {
    const noAuth = await app.inject({ method: 'GET', url: '/api/v1/devices' })
    expect(noAuth.statusCode).toBe(401)
    const forbidden = await app.inject({
      method: 'POST', url: '/api/v1/devices', headers: VIEWER,
      payload: { id: '111222333', clientCompanyId: 'c1', hostname: 'H', osName: 'W', osVersion: '1', publicKeyEd25519: 'k' },
    })
    expect(forbidden.statusCode).toBe(403)
    const ok = await app.inject({ method: 'GET', url: '/api/v1/devices', headers: VIEWER })
    expect(ok.statusCode).toBe(200)
  })

  it('idempotencia: mesmo key+body replays; key reuse com body diferente = 422', async () => {
    const payload = { id: '444555666', clientCompanyId: 'c1', hostname: 'H', osName: 'W', osVersion: '1', publicKeyEd25519: 'k' }
    const h = { ...OP, 'idempotency-key': 'idem-1' }
    const r1 = await app.inject({ method: 'POST', url: '/api/v1/devices', headers: h, payload })
    expect(r1.statusCode).toBe(201)
    const r2 = await app.inject({ method: 'POST', url: '/api/v1/devices', headers: h, payload })
    expect(r2.statusCode).toBe(201)
    expect(r2.headers['x-idempotent-replayed']).toBe('true')
    expect(r2.body).toBe(r1.body)
    const r3 = await app.inject({ method: 'POST', url: '/api/v1/devices', headers: h, payload: { ...payload, hostname: 'OTHER' } })
    expect(r3.statusCode).toBe(422)
  })

  it('/docs e /openapi.json expostos', async () => {
    const docs = await app.inject({ method: 'GET', url: '/docs' })
    expect([200, 302]).toContain(docs.statusCode)
    const spec = await app.inject({ method: 'GET', url: '/openapi.json' })
    expect(spec.statusCode).toBe(200)
    const json = JSON.parse(spec.body)
    expect(Object.keys(json.paths || {}).some((p) => p.includes('/devices'))).toBe(true)
  })

  it('MCP: 401 sem auth; 200 comandos/state/screenshot com OPERATOR', async () => {
    const noAuth = await app.inject({ method: 'POST', url: '/api/v1/mcp/commands', payload: { deviceId: 'd1', command: 'exec' } })
    expect(noAuth.statusCode).toBe(401)
    const cmd = await app.inject({ method: 'POST', url: '/api/v1/mcp/commands', headers: OP, payload: { deviceId: 'd1', command: 'exec' } })
    expect(cmd.statusCode).toBe(200)
    expect(JSON.parse(cmd.body).accepted).toBe(true)
    const state = await app.inject({ method: 'GET', url: '/api/v1/mcp/state?deviceId=d1', headers: OP })
    expect(state.statusCode).toBe(200)
    const shot = await app.inject({ method: 'POST', url: '/api/v1/mcp/screenshot', headers: OP, payload: { deviceId: 'd1' } })
    expect(shot.statusCode).toBe(200)
    expect(JSON.parse(shot.body).real).toBe(false)
  })

  it('security headers presentes (helmet)', async () => {
    const r = await app.inject({ method: 'GET', url: '/healthz' })
    expect(r.headers['x-content-type-options']).toBe('nosniff')
    expect(r.headers['x-frame-options']).toBeDefined()
  })
})
