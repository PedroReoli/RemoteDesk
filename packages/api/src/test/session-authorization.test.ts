import { expect, it } from 'vitest'
import type { PrismaClient } from '@remotedesk/database'
import { buildServer } from '../server.js'

it('checks the caller grant but never claims host consent or opens a session', async () => {
  let grantActive = true
  let identityActive = true
  const db = {
    user: { findUnique: async ({ where }: any) => where.id === 'op' ? { id: 'op', role: 'OPERATOR', isActive: true, deletedAt: null } : null },
    device: { findUnique: async ({ where }: any) => where.id === 'd1' ? { id: 'd1', deletedAt: null } : null },
    agentIdentity: { findUnique: async () => ({ expiresAt: new Date('2099-01-01'), revokedAt: identityActive ? null : new Date() }) },
    deviceGrant: { findUnique: async ({ where }: any) => where.deviceId_userId_scope.userId === 'op' && where.deviceId_userId_scope.scope === 'VIEW' && grantActive ? { revokedAt: null } : null },
  } as unknown as PrismaClient
  const app = buildServer({ prisma: db, logger: false }); await app.ready()
  try {
    const headers = { authorization: `Bearer ${app.jwt.sign({ sub: 'op' }, { expiresIn: '15m' })}` }
    const check = (data: unknown, h: Record<string, string> = headers) => app.inject({ method: 'POST', url: '/api/v1/session-authorization/check', headers: h, payload: data as any })
    expect((await check({ deviceId: 'd1', scope: 'VIEW' }, {})).statusCode).toBe(401)
    expect((await check({ deviceId: 'd1', scope: 'CONTROL' })).statusCode).toBe(403)
    expect((await check({ deviceId: 'd1', scope: 'CONTROL', operatorId: 'someone-else' })).statusCode).toBe(403)
    const allowed = await check({ deviceId: 'd1', scope: 'VIEW' })
    expect(allowed.statusCode).toBe(200)
    expect(allowed.json()).toEqual({ authorized: false, reason: 'HOST_CONSENT_AND_TRANSPORT_REQUIRED' })
    identityActive = false
    expect((await check({ deviceId: 'd1', scope: 'VIEW' })).json()).toEqual({ authorized: false, reason: 'AGENT_IDENTITY_UNAVAILABLE' })
    grantActive = false
    expect((await check({ deviceId: 'd1', scope: 'VIEW' })).statusCode).toBe(403)
  } finally { await app.close() }
})
