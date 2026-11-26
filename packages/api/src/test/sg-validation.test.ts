import { afterEach, describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildServer } from '../server.js'
import { createMockPrisma } from './mockPrisma.js'

import { accountHeaders } from './authFixture.js'

/**
 * Suíte permanente de validação de segurança/contrato.
 * Regra: validação de payload/schema pode ocorrer antes do guard de auth em algumas rotas;
 * isso NÃO deve ser mascarado — payload inválido sem credencial pode retornar 400.
 * Guards/auth/RBAC são validados com payloads/parâmetros válidos.
 */
describe('API validation-before-auth and security contract (permanent)', () => {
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

  it('validação antes de auth: payload inválido sem credencial não deve ser mascarado como 401', async () => {
    const badDevice = await app.inject({ method: 'POST', url: '/api/v1/devices', payload: {} })
    expect(badDevice.statusCode).toBe(400)

    const badSession = await app.inject({ method: 'POST', url: '/api/v1/sessions', payload: {} })
    expect(badSession.statusCode).toBe(400)

    const badMcpCmd = await app.inject({ method: 'POST', url: '/api/v1/mcp/commands', payload: {} })
    expect(badMcpCmd.statusCode).toBe(400)
  })

  it('JWT guard com payload válido: 401 sem credencial; 403 viewer em escrita; leitura protegida exige auth', async () => {
    const device = { id: '777000111', clientCompanyId: 'c1', hostname: 'H', osName: 'W', osVersion: '1', publicKeyEd25519: 'k' }
    await app.inject({ method: 'POST', url: '/api/v1/devices', headers: OP, payload: device })

    for (const u of ['/api/v1/devices', '/api/v1/mcp/state?deviceId=d1']) {
      const r = await app.inject({ method: 'GET', url: u })
      expect(r.statusCode, u).toBe(401)
    }
    expect((await app.inject({ method: 'POST', url: '/api/v1/mcp/commands', payload: { deviceId: 'd1', command: 'x' } })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/api/v1/mcp/screenshot', payload: { deviceId: 'd1' } })).statusCode).toBe(401)

    // escrita com credencial insuficiente (viewer) deve ser 403 mesmo com payload válido
    expect((await app.inject({ method: 'POST', url: '/api/v1/devices', headers: VIEWER, payload: { id: '888000111', clientCompanyId: 'c1', hostname: 'H', osName: 'W', osVersion: '1', publicKeyEd25519: 'k' } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'POST', url: '/api/v1/sessions', headers: VIEWER, payload: { deviceId: '777000111', operatorId: 'op1', ipOrigin: '1.1.1.1', ipTarget: '2.2.2.2' } })).statusCode).toBe(403)
  })

  it('RBAC matriz coerente devices/sessions/mcp', async () => {
    const body = { id: '999000111', clientCompanyId: 'c1', hostname: 'H', osName: 'W', osVersion: '1', publicKeyEd25519: 'k' }
    expect((await app.inject({ method: 'GET', url: '/api/v1/devices', headers: VIEWER })).statusCode).toBe(200)
    expect((await app.inject({ method: 'POST', url: '/api/v1/devices', headers: VIEWER, payload: body })).statusCode).toBe(403)
    expect((await app.inject({ method: 'POST', url: '/api/v1/devices', headers: OP, payload: body })).statusCode).toBe(403)
    expect((await app.inject({ method: 'GET', url: '/api/v1/mcp/state?deviceId=d1', headers: VIEWER })).statusCode).toBe(503)
    expect((await app.inject({ method: 'POST', url: '/api/v1/mcp/commands', headers: VIEWER, payload: { deviceId: 'd1', command: 'x' } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'POST', url: '/api/v1/mcp/screenshot', headers: VIEWER, payload: { deviceId: 'd1' } })).statusCode).toBe(403)
  })

  it('headers de segurança e docs públicos disponíveis', async () => {
    const h = await app.inject({ method: 'GET', url: '/healthz' })
    expect(h.statusCode).toBe(200)
    expect(h.headers['x-content-type-options']).toBe('nosniff')
    expect(h.headers['x-request-id']).toBeTruthy()
    expect([200, 302]).toContain((await app.inject({ method: 'GET', url: '/docs/' })).statusCode)
    expect((await app.inject({ method: 'GET', url: '/openapi.json' })).statusCode).toBe(200)
  })

  it('rate-limit retorna 429 sob rajada', async () => {
    let saw429 = false
    for (let i = 0; i < 130; i++) {
      const r = await app.inject({ method: 'GET', url: '/healthz' })
      if (r.statusCode === 429) { saw429 = true; break }
    }
    expect(saw429).toBe(true)
  })
})
