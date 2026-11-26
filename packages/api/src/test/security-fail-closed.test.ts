import { describe, it, expect } from 'vitest'
import { buildServer } from '../server.js'
import { createMockPrisma } from './mockPrisma.js'
import { accountHeaders } from './authFixture.js'

describe('fail-closed remote access', () => {
  it('rejects session and MCP operations even with an operator role', async () => {
    const prisma = createMockPrisma()
    const app = buildServer({ prisma, logger: false })
    try {
      await app.ready()
      const headers = await accountHeaders(app, prisma, 'OPERATOR')
      for (const request of [
        { method: 'POST' as const, url: '/api/v1/sessions', payload: { deviceId: 'd', operatorId: 'o', ipOrigin: '1', ipTarget: '2' } },
        { method: 'POST' as const, url: '/api/v1/sessions/audit', payload: { sessionId: 's', deviceId: 'd', operatorId: 'o', eventType: 'CONSENT_GRANTED', ipOrigin: '1', ipTarget: '2' } },
        { method: 'GET' as const, url: '/api/v1/sessions/s/audit' },
        { method: 'PATCH' as const, url: '/api/v1/sessions/s/end' },
        { method: 'POST' as const, url: '/api/v1/mcp/commands', payload: { deviceId: 'd', command: 'click' } },
        { method: 'GET' as const, url: '/api/v1/mcp/state?deviceId=d' },
        { method: 'POST' as const, url: '/api/v1/mcp/screenshot', payload: { deviceId: 'd' } },
      ]) {
        const response = await app.inject({ ...request, headers })
        expect(response.statusCode, request.url).toBe(503)
        expect(response.json().code).toBe('REMOTE_ACCESS_UNAVAILABLE')
      }
    } finally { await app.close() }
  })
  it('does not bypass the IP limit with arbitrary API keys', async () => {
    const app = buildServer({ prisma: createMockPrisma(), logger: false })
    try {
      let status = 0
      for (let i = 0; i < 121; i++) status = (await app.inject({ url: '/healthz', headers: { 'x-api-key': `random-${i}` } })).statusCode
      expect(status).toBe(429)
    } finally { await app.close() }
  })
})
